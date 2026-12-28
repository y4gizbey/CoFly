import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { RELAY_MAX_FRAME, type FrameChannel } from '@cofly/protocol';
import { WebSocket } from 'ws';
import { DEFAULT_STUN, DirectPeer } from './p2p.js';
import { RelayError } from './relay.js';
import { DEFAULT_SIGNALS, SignalLine } from './signal.js';
import { DEFAULT_TUNNELS, TunnelHost, type TunnelProvider } from './tunnel.js';
import { wsChannel } from './wsChannel.js';

export interface InternetOptions { signals?: string[]; tunnels?: TunnelProvider[]; stun?: string[]; p2p?: boolean }

type Body =
  | { t: 'offer'; sdp: string }
  | { t: 'answer'; sdp: string }
  | { t: 'needRelay'; broken?: string }
  | { t: 'relay'; url: string | null };
interface Envelope { id: string; from: string; to: string; body: Body }

const RESEND_MS = 2000;
/** Doğrudan bağlantı bu sürede kurulamazsa yedek sunucu da istenir; ikisi birlikte denenmeye devam eder. */
const RELAY_AFTER_MS = 5000;
const NO_HOST_MS = 15_000;
const GIVE_UP_MS = 45_000;
const MAX_PEERS = 4;
const MAX_SDP = 16 * 1024;
const HOST = 'host';

/** Kodu bilmeyenlerin okuyamadığı ve hangi oturuma ait olduğunu çıkaramadığı buluşma mesajları. */
class Rendezvous {
  private readonly key: Buffer;
  private readonly seen = new Set<string>();
  readonly line: SignalLine;

  constructor(authKey: Buffer, urls: string[], private readonly self: string, onBody: (from: string, body: Body) => void, onChange?: () => void) {
    const derive = (label: string): Buffer => createHmac('sha256', authKey).update(`cofly rendezvous ${label}`).digest();
    this.key = derive('key');
    this.line = new SignalLine(urls, derive('topic').toString('hex').slice(0, 40), (content) => {
      const envelope = this.open(content);
      // Aynı mesaj her aktarıcıdan ayrı ayrı gelir.
      if (!envelope || envelope.to !== self || this.seen.has(envelope.id)) return;
      this.seen.add(envelope.id);
      if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value!);
      onBody(envelope.from, envelope.body);
    }, onChange);
  }

  send(to: string, body: Body): void {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    const plain = JSON.stringify({ id: randomBytes(8).toString('hex'), from: this.self, to, body } satisfies Envelope);
    const sealed = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    this.line.publish(Buffer.concat([nonce, cipher.getAuthTag(), sealed]).toString('base64'));
  }

  private open(content: string): Envelope | null {
    try {
      const raw = Buffer.from(content, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(raw.subarray(12, 28));
      const value = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')) as Partial<Envelope>;
      const text = (v: unknown, max: number): boolean => typeof v === 'string' && v.length > 0 && v.length <= max;
      return text(value.id, 32) && text(value.from, 32) && text(value.to, 32) && isBody(value.body) ? (value as Envelope) : null;
    } catch {
      return null;
    }
  }
}

function isBody(value: unknown): value is Body {
  if (typeof value !== 'object' || value === null) return false;
  const b = value as Record<string, unknown>;
  if (b.t === 'offer' || b.t === 'answer') return typeof b.sdp === 'string' && b.sdp.length <= MAX_SDP;
  if (b.t === 'needRelay') return b.broken === undefined || typeof b.broken === 'string';
  return b.t === 'relay' && (b.url === null || (typeof b.url === 'string' && isTunnelUrl(b.url)));
}

/** Şifresiz adres yalnızca aynı bilgisayar için geçerlidir. */
function isTunnelUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return !url.username && !url.password && (url.protocol === 'wss:' || (url.protocol === 'ws:' && url.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}

/** Host tarafı: oturum boyunca buluşma hattını dinler, gelen eşe doğrudan yol veya yedek sunucu adresi verir. */
export class InternetHost {
  private readonly rendezvous: Rendezvous;
  private readonly tunnel: TunnelHost;
  private readonly dials = new Map<string, { peer: DirectPeer; answer: Promise<string | null> }>();
  private closed = false;

  constructor(authKey: Buffer, private readonly options: InternetOptions, private readonly onPeer: (c: FrameChannel) => void,
    private readonly events: { change(): void; relay(opened: boolean): void }) {
    this.tunnel = new TunnelHost(options.tunnels ?? DEFAULT_TUNNELS, onPeer);
    this.rendezvous = new Rendezvous(authKey, options.signals ?? DEFAULT_SIGNALS, HOST, (from, body) => void this.handle(from, body), () => events.change());
  }

  get ready(): boolean { return this.rendezvous.line.ready; }

  private async handle(from: string, body: Body): Promise<void> {
    if (body.t === 'offer' && this.options.p2p !== false) {
      const sdp = await this.answer(from, body.sdp);
      if (sdp && !this.closed) this.rendezvous.send(from, { t: 'answer', sdp });
    } else if (body.t === 'needRelay') {
      const url = await this.tunnel.address(body.broken).catch(() => null);
      if (this.closed) return;
      this.events.relay(url !== null);
      this.rendezvous.send(from, { t: 'relay', url });
    }
  }

  /** Teklif yanıt gelene dek yinelenir; aynı eşe hep aynı yanıt verilir. */
  private answer(from: string, offer: string): Promise<string | null> {
    const known = this.dials.get(from);
    if (known) return known.answer;
    if (this.dials.size >= MAX_PEERS) {
      const [oldest, dial] = this.dials.entries().next().value!;
      this.dials.delete(oldest);
      dial.peer.abandon();
    }
    const peer = new DirectPeer(this.options.stun ?? DEFAULT_STUN, (channel) => this.onPeer(channel), () => { this.dials.delete(from); });
    const dial = { peer, answer: peer.start(offer) };
    this.dials.set(from, dial);
    return dial.answer;
  }

  close(): void {
    this.closed = true;
    this.rendezvous.line.close();
    this.tunnel.close();
    for (const { peer } of this.dials.values()) peer.abandon();
    this.dials.clear();
  }
}

/** Katılan taraf: host'u kodla bulur; önce doğrudan yolu, gerekirse yedek sunucuyu dener. İlk açılan yol kullanılır. */
export function joinViaInternet(authKey: Buffer, options: InternetOptions, signal: AbortSignal): Promise<FrameChannel> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    let done = false;
    let heard = false;
    let answered = false;
    let needRelay = options.p2p === false;
    let relayAnswered = false;
    let broken: string | undefined;
    let offer: string | null = null;
    let peer: DirectPeer | null = null;
    let dialing: WebSocket | null = null;

    const finish = (channel: FrameChannel | null, error?: RelayError): void => {
      if (done) return void channel?.close();
      done = true;
      clearInterval(timer);
      signal.removeEventListener('abort', aborted);
      rendezvous.line.close();
      if (channel?.kind !== 'p2p') peer?.abandon();
      if (channel?.kind !== 'relay') dialing?.terminate();
      if (channel) resolve(channel);
      else reject(error ?? new RelayError('unreachable'));
    };
    const aborted = (): void => finish(null);

    const rendezvous = new Rendezvous(authKey, options.signals ?? DEFAULT_SIGNALS, randomBytes(8).toString('hex'), (from, body) => {
      if (from !== HOST || done) return;
      heard = true;
      if (body.t === 'answer' && !answered) {
        answered = true;
        peer?.accept(body.sdp);
      } else if (body.t === 'relay' && !relayAnswered) {
        relayAnswered = true;
        if (body.url) void dialRelay(body.url);
      }
    });

    const dialRelay = async (url: string): Promise<void> => {
      // Yeni açılan tünel adresinin yayılması birkaç saniye sürebilir.
      for (let attempt = 0; attempt < 4 && !done; attempt++) {
        const channel = await new Promise<FrameChannel | null>((next) => {
          const socket = new WebSocket(url, { maxPayload: RELAY_MAX_FRAME, perMessageDeflate: false, handshakeTimeout: 6000 });
          dialing = socket;
          socket.once('open', () => next(wsChannel(socket, 'relay')));
          socket.on('error', () => next(null));
          socket.once('close', () => next(null));
        });
        if (channel) return finish(channel);
        await new Promise((r) => setTimeout(r, 1000));
      }
      broken = url;
      relayAnswered = false;
    };

    const tick = (): void => {
      const elapsed = performance.now() - started;
      if (!heard && elapsed > NO_HOST_MS) return finish(null, new RelayError(rendezvous.line.ready ? 'notFound' : 'unreachable'));
      if (elapsed > GIVE_UP_MS) return finish(null, new RelayError('noPath'));
      if (elapsed > RELAY_AFTER_MS) needRelay = true;
      if (offer && !answered) rendezvous.send(HOST, { t: 'offer', sdp: offer });
      if (needRelay && !relayAnswered) rendezvous.send(HOST, { t: 'needRelay', ...(broken ? { broken } : {}) });
    };
    const timer = setInterval(tick, RESEND_MS);
    signal.addEventListener('abort', aborted);
    if (signal.aborted) return aborted();
    if (needRelay) return tick();
    peer = new DirectPeer(options.stun ?? DEFAULT_STUN, (channel) => finish(channel), () => { needRelay = true; });
    void peer.start(null).then((sdp) => {
      if (done) return;
      offer = sdp;
      needRelay ||= sdp === null;
      tick();
    });
  });
}
