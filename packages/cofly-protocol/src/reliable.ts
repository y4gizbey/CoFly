const MAX_FRAGMENT = 32 * 1024;
const MAX_MESSAGE = 1024 * 1024;
const MAX_REORDER = 2048;

interface Pending { seq: number; body: Buffer; sentAt: number; attempts: number }

/**
 * Sıralı ve kayıpsız mesaj hattı. Alttaki yol değişebildiği (relay -> P2P) için taşıyıcının kendi
 * güvenilirliğine dayanmaz: onaylanmayan her parça hangi yol açıksa oradan yeniden gönderilir.
 */
export class ReliableLane {
  private nextSeq = 0;
  private expected = 0;
  private readonly unacked = new Map<number, Pending>();
  private readonly reorder = new Map<number, Uint8Array>();
  private partial: Buffer[] = [];
  private partialSize = 0;
  private ackDirty = false;
  retransmits = 0;

  constructor(
    private readonly transmit: (body: Buffer) => void,
    private readonly sendAck: (cumulative: number) => void,
    private readonly deliver: (message: Buffer) => void,
    private readonly now: () => number,
  ) {}

  get backlog(): number { return this.unacked.size; }
  oldestAgeMs(): number {
    const first = this.unacked.values().next().value as (Pending & { firstSentAt?: number }) | undefined;
    return first ? this.now() - (first.firstSentAt ?? first.sentAt) : 0;
  }

  send(message: Uint8Array): void {
    if (message.length > MAX_MESSAGE) throw new RangeError('message too large');
    let offset = 0;
    do {
      const chunk = message.subarray(offset, offset + MAX_FRAGMENT);
      offset += chunk.length;
      const body = Buffer.alloc(5 + chunk.length);
      body.writeUInt32BE(this.nextSeq, 0);
      body[4] = offset < message.length ? 1 : 0;
      body.set(chunk, 5);
      const now = this.now();
      const pending: Pending & { firstSentAt: number } = { seq: this.nextSeq++, body, sentAt: now, firstSentAt: now, attempts: 1 };
      this.unacked.set(pending.seq, pending);
      this.transmit(body);
    } while (offset < message.length);
  }

  receive(body: Uint8Array): boolean {
    if (body.length < 5) return false;
    const seq = Buffer.from(body.buffer, body.byteOffset, 4).readUInt32BE(0);
    this.ackDirty = true;
    if (seq < this.expected || this.reorder.has(seq)) return true;
    if (seq > this.expected + MAX_REORDER) return false;
    this.reorder.set(seq, body);
    for (let next = this.reorder.get(this.expected); next; next = this.reorder.get(this.expected)) {
      this.reorder.delete(this.expected++);
      const chunk = Buffer.from(next.subarray(5));
      this.partialSize += chunk.length;
      if (this.partialSize > MAX_MESSAGE) return false;
      this.partial.push(chunk);
      if (next[4] === 0) {
        const message = this.partial.length === 1 ? this.partial[0] : Buffer.concat(this.partial);
        this.partial = [];
        this.partialSize = 0;
        this.deliver(message);
      }
    }
    return true;
  }

  acknowledge(cumulative: number): void {
    for (const seq of this.unacked.keys()) {
      if (seq >= cumulative) break;
      this.unacked.delete(seq);
    }
  }

  /** Kısa aralıklarla çağrılır; onayları birleştirir ve gecikenleri yeniden gönderir. */
  tick(rttMs: number): void {
    if (this.ackDirty) {
      this.ackDirty = false;
      this.sendAck(this.expected);
    }
    const now = this.now();
    const base = Math.min(1000, Math.max(80, rttMs * 1.5 + 40));
    let burst = 0;
    for (const pending of this.unacked.values()) {
      if (now - pending.sentAt < base * Math.min(8, 1.6 ** (pending.attempts - 1))) continue;
      pending.sentAt = now;
      pending.attempts++;
      this.retransmits++;
      this.transmit(pending.body);
      if (++burst >= 32) break;
    }
  }
}
