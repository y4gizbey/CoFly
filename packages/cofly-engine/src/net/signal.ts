import { createHash, randomBytes } from 'node:crypto';
import { schnorr } from '@noble/curves/secp256k1';
import { WebSocket } from 'ws';

/** Birbirinden bağımsız işletilen herkese açık Nostr aktarıcıları; birinin çalışması yeterlidir. */
export const DEFAULT_SIGNALS = [
  'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://offchain.pub', 'wss://relay.snort.social', 'wss://relay.damus.io',
];
/** 20000–29999 arası olaylar geçicidir: aktarıcı saklamaz, yalnızca o an dinleyenlere iletir. */
const EVENT_KIND = 21743;
const MAX_MESSAGE = 64 * 1024;
const PING_MS = 25_000;
const RETRY_MS = [2000, 5000, 15_000, 30_000, 60_000];

/** Aynı konuyu birden çok aktarıcıda dinleyen ve yayınlayan buluşma hattı. İçerik şifreli gelir ve şifreli gider. */
export class SignalLine {
  private readonly sockets = new Map<string, WebSocket>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly secret = randomBytes(32);
  private readonly identity = Buffer.from(schnorr.getPublicKey(this.secret)).toString('hex');
  private readonly pending: string[] = [];
  private closed = false;

  constructor(
    urls: string[], private readonly topic: string, private readonly onMessage: (content: string) => void,
    private readonly onChange: () => void = () => {},
  ) {
    for (const url of urls) this.connect(url, 0);
  }

  get ready(): boolean { return this.sockets.size > 0; }

  publish(content: string): void {
    const event = this.sign(content);
    // Henüz hiçbir aktarıcı açılmadıysa ilk açılana gönderilir.
    if (!this.ready) {
      if (this.pending.length < 8) this.pending.push(event);
      return;
    }
    for (const socket of this.sockets.values()) socket.send(event);
  }

  close(): void {
    this.closed = true;
    for (const timer of this.timers) clearTimeout(timer);
    for (const socket of this.sockets.values()) socket.close();
    this.sockets.clear();
  }

  private sign(content: string): string {
    const at = Math.floor(Date.now() / 1000);
    const tags = [['x', this.topic]];
    const id = createHash('sha256').update(JSON.stringify([0, this.identity, at, EVENT_KIND, tags, content])).digest();
    const sig = Buffer.from(schnorr.sign(id, this.secret)).toString('hex');
    return JSON.stringify(['EVENT', { id: id.toString('hex'), pubkey: this.identity, created_at: at, kind: EVENT_KIND, tags, content, sig }]);
  }

  private connect(url: string, attempt: number): void {
    if (this.closed) return;
    const socket = new WebSocket(url, { handshakeTimeout: 8000, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
    let alive = true;
    let opened = 0;
    const ping = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      if (socket.readyState === socket.OPEN) socket.ping();
    }, PING_MS);
    this.timers.add(ping);
    socket.on('pong', () => { alive = true; });
    socket.on('error', () => {});
    socket.on('open', () => {
      if (this.closed) return socket.close();
      opened = Date.now();
      socket.send(JSON.stringify(['REQ', 'cofly', { kinds: [EVENT_KIND], '#x': [this.topic] }]));
      this.sockets.set(url, socket);
      for (const event of this.pending.splice(0)) socket.send(event);
      this.onChange();
    });
    socket.on('message', (data) => {
      alive = true;
      const content = contentOf(String(data), this.topic, this.identity);
      if (content !== null && !this.closed) this.onMessage(content);
    });
    socket.on('close', () => {
      clearInterval(ping);
      this.timers.delete(ping);
      if (this.sockets.get(url) === socket) this.sockets.delete(url);
      if (this.closed) return;
      this.onChange();
      const next = Date.now() - opened < 60_000 || opened === 0 ? attempt + 1 : 0;
      const retry = setTimeout(() => {
        this.timers.delete(retry);
        this.connect(url, next);
      }, RETRY_MS[Math.min(next, RETRY_MS.length - 1)]);
      this.timers.add(retry);
    });
  }
}

function contentOf(raw: string, topic: string, self: string): string | null {
  try {
    const message: unknown = JSON.parse(raw);
    if (!Array.isArray(message) || message[0] !== 'EVENT') return null;
    const event = message[2] as { kind?: unknown; content?: unknown; pubkey?: unknown; tags?: unknown } | undefined;
    if (event?.kind !== EVENT_KIND || event.pubkey === self || typeof event.content !== 'string' || !Array.isArray(event.tags)) return null;
    return event.tags.some((t) => Array.isArray(t) && t[0] === 'x' && t[1] === topic) ? event.content : null;
  } catch {
    return null;
  }
}
