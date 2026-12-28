import type { FrameChannel, SecureLink } from '@cofly/protocol';

type Signal = { t: 'signal'; kind: 'offer' | 'answer' | 'candidate'; sdp: string; mid: string };
type DataChannelModule = typeof import('node-datachannel');
type PeerConnection = import('node-datachannel').PeerConnection;
type DataChannel = import('node-datachannel').DataChannel;

export const DEFAULT_STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'];
const UPGRADE_TIMEOUT_MS = 20_000;
let loaded: Promise<DataChannelModule | null> | null = null;

/** Yerel modül yüklenemezse oturum relay üzerinden sürer; P2P bir hızlandırmadır, ön koşul değildir. */
function loadModule(): Promise<DataChannelModule | null> {
  loaded ??= import('node-datachannel').then((m) => m, () => null);
  return loaded;
}

/** Süreç kapanmadan önce çağrılmalı; yerel modülün iş parçacıkları açık kalırsa kapanış sırasında bellek hatası verebilir. */
export async function releaseNativeNetwork(): Promise<void> {
  (await loaded)?.cleanup();
}

/** Hızlı ve sıralı iki veri kanalını tek bir çerçeve yoluna çevirir. */
class ChannelPair {
  private channels: { fast?: DataChannel; safe?: DataChannel } = {};
  path: FrameChannel | null = null;

  constructor(pc: PeerConnection, initiator: boolean, private readonly onReady: (path: FrameChannel) => void, private readonly onLost: () => void, private readonly close: () => void) {
    if (initiator) {
      this.register('safe', pc.createDataChannel('safe'));
      this.register('fast', pc.createDataChannel('fast', { unordered: true, maxRetransmits: 0 }));
    } else {
      pc.onDataChannel((channel) => {
        const name = channel.getLabel();
        if (name === 'safe' || name === 'fast') this.register(name, channel);
      });
    }
  }

  private register(name: 'safe' | 'fast', channel: DataChannel): void {
    this.channels[name] = channel;
    channel.onOpen(() => this.ready());
    channel.onClosed(() => this.onLost());
    if (channel.isOpen()) this.ready();
  }

  private ready(): void {
    const { fast, safe } = this.channels;
    if (this.path || !fast?.isOpen() || !safe?.isOpen()) return;
    const path: FrameChannel = {
      kind: 'p2p',
      get open() { return fast.isOpen() && safe.isOpen(); },
      onFrame: null,
      onClose: null,
      send(frame, reliable) {
        const channel = reliable ? safe : fast;
        try {
          if (!reliable && channel.bufferedAmount() > 128 * 1024) return false;
          return channel.sendMessageBinary(frame);
        } catch {
          return false;
        }
      },
      close: () => this.close(),
    };
    this.path = path;
    this.onReady(path);
    // Yolun sahibi dinlemeye başladıktan sonra bağlanır; o ana dek gelenler yerel modülde bekler.
    for (const channel of [fast, safe]) channel.onMessage((data) => { if (typeof data !== 'string') path.onFrame?.(Buffer.from(data as Uint8Array)); });
  }
}

function closeQuietly(pc: PeerConnection | null): void {
  try {
    pc?.close();
  } catch {
    // Yerel nesne zaten kapanmış olabilir.
  }
}

/**
 * Şifreli oturum kurulduktan sonra doğrudan UDP yolu dener (ICE, NAT hole punching). Teklif ve adresler
 * şifreli hattan geçtiği için relay eşlerin adres adaylarını göremez.
 */
export class PeerUpgrade {
  private pc: PeerConnection | null = null;
  private readonly queue: Signal[] = [];
  private pair: ChannelPair | null = null;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly link: SecureLink, private readonly initiator: boolean, private readonly stun: string[],
    private readonly signal: (message: Signal) => void, private readonly status: (code: 'p2p.connected' | 'p2p.failed' | 'p2p.lost') => void,
  ) {}

  async start(): Promise<void> {
    const module = await loadModule();
    if (!module || this.closed) {
      if (!module) this.status('p2p.failed');
      return;
    }
    const pc = new module.PeerConnection('cofly', { iceServers: this.stun });
    this.pc = pc;
    pc.onLocalDescription((sdp, type) => this.signal({ t: 'signal', kind: type === 'answer' ? 'answer' : 'offer', sdp, mid: '' }));
    pc.onLocalCandidate((sdp, mid) => this.signal({ t: 'signal', kind: 'candidate', sdp, mid }));
    pc.onStateChange((state) => { if (state === 'failed' || state === 'closed' || state === 'disconnected') this.drop(); });
    this.pair = new ChannelPair(pc, this.initiator, (path) => {
      this.link.addPath(path);
      this.status('p2p.connected');
    }, () => this.drop(), () => this.close());
    for (const message of this.queue.splice(0)) this.receive(message);
    this.timer = setTimeout(() => {
      if (!this.pair?.path) {
        this.status('p2p.failed');
        this.close();
      }
    }, UPGRADE_TIMEOUT_MS);
  }

  receive(message: Signal): void {
    if (this.closed) return;
    if (!this.pc) {
      if (this.queue.length < 64) this.queue.push(message);
      return;
    }
    try {
      if (message.kind === 'candidate') this.pc.addRemoteCandidate(message.sdp, message.mid);
      else this.pc.setRemoteDescription(message.sdp, message.kind);
    } catch {
      this.close();
    }
  }

  private drop(): void {
    const path = this.pair?.path;
    if (!path) return;
    this.pair = null;
    path.onClose?.('p2p');
    if (!this.closed) this.status('p2p.lost');
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.pair = null;
    closeQuietly(this.pc);
    this.pc = null;
  }
}

const GATHER_MS = 3000;

/**
 * Oturum daha kurulmadan, yalnızca buluşma hattıyla kurulan doğrudan bağlantı. Adres adayları teklifin içinde
 * tek mesajda gider; böylece mesajların sırası ve yinelenmesi sorun olmaz.
 */
export class DirectPeer {
  private pc: PeerConnection | null = null;
  private pair: ChannelPair | null = null;
  private ended = false;

  constructor(private readonly stun: string[], private readonly onPath: (path: FrameChannel) => void, private readonly onEnd: () => void) {}

  /** offer null ise teklif, değilse ona yanıt üretir. Yerel modül yoksa null döner. */
  async start(offer: string | null): Promise<string | null> {
    const module = await loadModule();
    if (!module || this.ended) {
      this.end();
      return null;
    }
    const pc = new module.PeerConnection('cofly', { iceServers: this.stun });
    this.pc = pc;
    const gathered = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, GATHER_MS);
      pc.onGatheringStateChange((state) => {
        if (state !== 'complete') return;
        clearTimeout(timer);
        resolve();
      });
    });
    pc.onStateChange((state) => { if (state === 'failed' || state === 'closed' || state === 'disconnected') this.end(); });
    this.pair = new ChannelPair(pc, offer === null, this.onPath, () => this.end(), () => this.end());
    if (offer !== null && !this.remote(offer, 'offer')) return null;
    await gathered;
    return this.ended ? null : pc.localDescription()?.sdp ?? null;
  }

  accept(answer: string): void { this.remote(answer, 'answer'); }

  /** Yol açılmadıysa denemeden vazgeçer; açılmış yola dokunmaz. */
  abandon(): void { if (!this.pair?.path) this.end(); }

  private remote(sdp: string, type: 'offer' | 'answer'): boolean {
    try {
      this.pc?.setRemoteDescription(sdp, type);
      return true;
    } catch {
      this.end();
      return false;
    }
  }

  private end(): void {
    if (this.ended) return;
    this.ended = true;
    this.pair?.path?.onClose?.('p2p');
    closeQuietly(this.pc);
    this.pc = null;
    this.onEnd();
  }
}
