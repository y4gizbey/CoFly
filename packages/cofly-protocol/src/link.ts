import { FrameCipher } from './cipher.js';
import type { FrameChannel } from './channel.js';
import type { SessionKeys } from './handshake.js';
import { ReliableLane } from './reliable.js';

const enum Kind { Reliable, Ack, Message, Pose, Voice, Avatar, Ping, Pong }
export type FastKind = 'message' | 'pose' | 'voice' | 'avatar';
const FAST: Record<FastKind, Kind> = { message: Kind.Message, pose: Kind.Pose, voice: Kind.Voice, avatar: Kind.Avatar };
const FAST_NAME: Partial<Record<Kind, FastKind>> = {
  [Kind.Message]: 'message', [Kind.Pose]: 'pose', [Kind.Voice]: 'voice', [Kind.Avatar]: 'avatar',
};

const TICK_MS = 20;
const PING_MS = 1000;
const PING_WINDOW = 30;
export const LINK_TIMEOUT_MS = 6000;

export interface LinkQuality { rttMs: number | null; jitterMs: number; lossPercent: number; path: FrameChannel['kind'] | null; retransmits: number; rejected: number }

/** El sıkışması bitmiş, şifreli ve birden çok taşıma yolunu aynı anda kullanabilen bağlantı. */
export class SecureLink {
  private readonly cipher: FrameCipher;
  private readonly lane: ReliableLane;
  private readonly paths: FrameChannel[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly pings = new Map<number, { at: number; answered: boolean }>();
  private pingId = 0;
  private lastPing = 0;
  private lastReceived: number;
  private rtt: number | null = null;
  private jitter = 0;
  private rejected = 0;
  private closed = false;
  bytesSent = 0;
  bytesReceived = 0;

  onReliable: (message: Buffer) => void = () => {};
  onFast: (kind: FastKind, body: Buffer) => void = () => {};
  onClose: (reason: string) => void = () => {};

  constructor(keys: SessionKeys, first: FrameChannel, private readonly now: () => number = () => performance.now()) {
    this.cipher = new FrameCipher(keys);
    this.lastReceived = now();
    this.lane = new ReliableLane(
      (body) => this.transmit(Kind.Reliable, body, true),
      (cumulative) => {
        const body = Buffer.alloc(4);
        body.writeUInt32BE(cumulative, 0);
        this.transmit(Kind.Ack, body, false);
      },
      (message) => { if (!this.closed) this.onReliable(message); },
      now,
    );
    this.addPath(first);
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  /** Sonradan eklenen yol tercih edilir; kapanırsa önceki yola dönülür. */
  addPath(channel: FrameChannel): void {
    this.paths.push(channel);
    channel.onFrame = (frame) => this.receive(frame);
    channel.onClose = (reason) => {
      const i = this.paths.indexOf(channel);
      if (i >= 0) this.paths.splice(i, 1);
      if (this.paths.length === 0) this.finish(reason);
    };
  }

  get quality(): LinkQuality {
    const settled = [...this.pings.values()].filter((p) => p.answered || this.now() - p.at > 2000);
    const lost = settled.filter((p) => !p.answered).length;
    return {
      rttMs: this.rtt === null ? null : Math.round(this.rtt), jitterMs: Math.round(this.jitter * 10) / 10,
      lossPercent: settled.length ? Math.round((lost / settled.length) * 1000) / 10 : 0,
      path: this.active()?.kind ?? null, retransmits: this.lane.retransmits, rejected: this.rejected,
    };
  }

  send(message: object): void {
    if (!this.closed) this.lane.send(Buffer.from(JSON.stringify(message)));
  }

  sendFast(kind: FastKind, body: Uint8Array): void {
    if (!this.closed) this.transmit(FAST[kind], body, false);
  }

  close(reason = 'closed'): void {
    if (this.closed) return;
    const open = [...this.paths];
    this.finish(reason);
    for (const path of open) path.close(reason);
  }

  private active(): FrameChannel | undefined {
    for (let i = this.paths.length - 1; i >= 0; i--) if (this.paths[i].open) return this.paths[i];
    return undefined;
  }

  private transmit(kind: Kind, body: Uint8Array, reliable: boolean): void {
    const plain = Buffer.allocUnsafe(body.length + 1);
    plain[0] = kind;
    plain.set(body, 1);
    const frame = this.cipher.seal(plain);
    if (this.active()?.send(frame, reliable)) this.bytesSent += frame.length;
  }

  private receive(frame: Uint8Array): void {
    if (this.closed) return;
    const plain = this.cipher.unseal(frame);
    if (!plain || plain.length === 0) {
      this.rejected++;
      return;
    }
    this.lastReceived = this.now();
    this.bytesReceived += frame.length;
    const kind = plain[0] as Kind;
    const body = plain.subarray(1);
    if (kind === Kind.Reliable) {
      if (!this.lane.receive(body)) this.rejected++;
    } else if (kind === Kind.Ack && body.length === 4) this.lane.acknowledge(body.readUInt32BE(0));
    else if (kind === Kind.Ping && body.length === 4) this.transmit(Kind.Pong, body, false);
    else if (kind === Kind.Pong && body.length === 4) this.pong(body.readUInt32BE(0));
    else {
      const name = FAST_NAME[kind];
      if (name) this.onFast(name, body);
      else this.rejected++;
    }
  }

  private pong(id: number): void {
    const ping = this.pings.get(id);
    if (!ping || ping.answered) return;
    ping.answered = true;
    const sample = this.now() - ping.at;
    if (this.rtt === null) this.rtt = sample;
    else {
      this.jitter += (Math.abs(sample - this.rtt) - this.jitter) / 8;
      this.rtt += (sample - this.rtt) / 8;
    }
  }

  private tick(): void {
    const now = this.now();
    if (now - this.lastReceived > LINK_TIMEOUT_MS) {
      this.close('timeout');
      return;
    }
    if (now - this.lastPing >= PING_MS) {
      this.lastPing = now;
      const id = this.pingId++;
      this.pings.set(id, { at: now, answered: false });
      if (this.pings.size > PING_WINDOW) this.pings.delete(this.pings.keys().next().value!);
      const body = Buffer.alloc(4);
      body.writeUInt32BE(id, 0);
      this.transmit(Kind.Ping, body, false);
    }
    this.lane.tick(this.rtt ?? 100);
  }

  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    this.onClose(reason);
  }
}
