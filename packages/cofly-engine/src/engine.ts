import { randomBytes } from 'node:crypto';
import {
  HandshakeError, PROTOCOL_MAJOR, acceptLink, createJoinCode, deriveAuthKey, formatJoinCode, openLink, parseJoinCode, sharePlan,
  type Clearance, type ClearanceField, type FlightPlan, type FrameChannel, type JoinCode, type SecureLink, type SharedPlan, type TransferAction,
} from '@cofly/protocol';
import { ClientSession } from './clientSession.js';
import { HostSession, cleanName } from './hostSession.js';
import { EventLog } from './journal.js';
import { KeyHistory } from './keyHistory.js';
import { InternetHost, joinViaInternet, type InternetOptions } from './net/internet.js';
import { LanHost, joinViaLan } from './net/lan.js';
import { DEFAULT_STUN, PeerUpgrade } from './net/p2p.js';
import { RelayError, RelayHost, joinViaRelay } from './net/relay.js';
import type { SimPort } from './port.js';
import type { EngineState, LogEntry, SessionStatus } from './types.js';

export interface EngineOptions {
  port: SimPort;
  appVersion: string;
  /** İsteğe bağlı özel relay; boş bırakılırsa yerel ağ ve otomatik internet bağlantısı kullanılır. */
  relayUrl: string | null;
  /** null: internet üzerinden kodla buluşma kapalı. */
  internet?: Pick<InternetOptions, 'signals' | 'tunnels'> | null;
  stun?: string[];
  p2p?: boolean;
  discoveryPort?: number;
  now?: () => number;
}

const TICK_MS = 20;
const RETRY_MS = [500, 1000, 2000, 4000, 8000];
const RECONNECT_LIMIT_MS = 10 * 60_000;

/** Uygulamanın tek giriş noktası: oturum açma, katılma, yeniden bağlanma ve simülatör olaylarının dağıtımı. */
export class CoFlyEngine {
  private readonly history = new KeyHistory();
  readonly log = new EventLog(() => this.onChange());
  private status: SessionStatus = 'idle';
  private host: HostSession | null = null;
  private client: ClientSession | null = null;
  private relay: RelayHost | null = null;
  private relayOnline = false;
  private lan: LanHost | null = null;
  private internet: InternetHost | null = null;
  private code: JoinCode | null = null;
  private authKey: Buffer | null = null;
  private resume = '';
  private plan: SharedPlan | null = null;
  private clearance: Clearance | null = null;
  private lastError: EngineState['lastError'] = null;
  private readonly upgrades = new Map<string, PeerUpgrade>();
  /** Her yeni oturumda artar; eski oturumdan kalan zamanlayıcılar bununla ayıklanır. */
  private generation = 0;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly now: () => number;

  onChange: () => void = () => {};
  onVoice: (from: number, frame: Uint8Array) => void = () => {};

  constructor(private readonly options: EngineOptions) {
    this.now = options.now ?? (() => performance.now());
    const { port } = options;
    port.events = {
      change: (id, value) => this.session?.controls.localChange(id, value),
      press: (id) => {
        if (this.session) this.session.controls.localPress(id);
        else if (port.controls.get(id)?.kind === 'key') this.history.add(id);
      },
      pose: (pose) => this.session?.localPose(pose),
      frame: () => this.session?.frame(),
      avatar: (pose) => this.session?.localAvatar(pose),
      presence: (presence) => {
        this.session?.localPresence(presence);
        this.onChange();
      },
      aircraftLoaded: (load) => {
        if (this.session) this.session.aircraftLoaded(load);
        else this.history.loaded(load);
        this.onChange();
      },
    };
    this.timer = setInterval(() => this.session?.tick(), TICK_MS);
  }

  private get session(): HostSession | ClientSession | null { return this.host ?? this.client; }
  configure(options: Partial<Pick<EngineOptions, 'relayUrl' | 'stun' | 'p2p' | 'internet'>>): void { Object.assign(this.options, options); }

  // ---- Oturum açma ----

  async createSession(name: string): Promise<string> {
    this.reset();
    const generation = this.generation;
    this.setStatus('opening');
    this.code = createJoinCode();
    this.resume = randomBytes(16).toString('hex');
    this.authKey = await deriveAuthKey(this.code);
    if (generation !== this.generation) throw new EngineError('cancelled');
    this.host = new HostSession(this.options.port, cleanName(name), this.options.appVersion, this.log, {
      changed: () => this.onChange(),
      plan: (plan) => this.setPlanState(plan),
      clearance: (clearance) => this.setClearanceState(clearance),
      voice: (from, frame) => this.onVoice(from, frame),
      signal: (peer, message) => this.upgrades.get(peer)?.receive(message),
      peerReady: (peer, link) => this.upgrade(peer, link, true, (m) => link.send(m)),
    }, this.now, this.history, this.plan, this.clearance);
    const accept = (channel: FrameChannel): void => void this.accept(channel);
    try {
      this.lan = await LanHost.open(this.code.locator, accept, this.options.discoveryPort);
      if (!this.lan.discoverable) this.log.add('warning', 'lan.discoveryBusy');
    } catch {
      this.log.add('warning', 'lan.unavailable');
    }
    await this.openRelay(accept, true);
    if (generation !== this.generation) throw new EngineError('cancelled');
    if (this.options.internet) this.internet = new InternetHost(this.authKey, this.internetOptions, accept, {
      change: () => this.onChange(),
      relay: (opened) => this.log.add(opened ? 'info' : 'warning', opened ? 'tunnel.opened' : 'tunnel.failed'),
    });
    if (!this.lan && !this.relayOnline && !this.internet) {
      this.reset();
      throw this.fail('session.noTransport');
    }
    this.setStatus('hosting');
    return formatJoinCode(this.code);
  }

  private get internetOptions(): InternetOptions { return { ...this.options.internet, stun: this.options.stun, p2p: this.options.p2p }; }

  private async openRelay(accept: (c: FrameChannel) => void, first: boolean): Promise<void> {
    const url = this.options.relayUrl;
    const generation = this.generation;
    if (!url || !this.code) return;
    for (let attempt = 0; generation === this.generation; attempt++) {
      try {
        const relay = await RelayHost.open(url, this.code.locator, this.resume, accept, () => {
          if (generation !== this.generation) return;
          this.relayOnline = false;
          this.log.add('warning', 'relay.lost');
          void this.openRelay(accept, false);
        });
        if (generation !== this.generation) return relay.close();
        this.relay = relay;
        this.relayOnline = true;
        this.log.add('info', 'relay.online');
        return;
      } catch (error) {
        const code = error instanceof RelayError ? error.code : 'unreachable';
        if (first && code === 'taken') {
          // Oda adresi çakıştı; kod henüz paylaşılmadığı için yenisi seçilir.
          this.lan?.close();
          this.code = createJoinCode();
          this.authKey = await deriveAuthKey(this.code);
          this.lan = await LanHost.open(this.code.locator, accept, this.options.discoveryPort).catch(() => null);
          continue;
        }
        if (attempt === 0) this.log.add('warning', 'relay.unavailable', { code });
        // İlk açılışta kullanıcı bekletilmez; relay arka planda denenmeye devam eder.
        if (first) return void setTimeout(() => { if (generation === this.generation) void this.openRelay(accept, false); }, 5000);
        await sleep(RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)] * 2);
      }
    }
  }

  private async accept(channel: FrameChannel): Promise<void> {
    const { authKey, host } = this;
    if (!authKey || !host) return channel.close();
    try {
      const link = await acceptLink(channel, authKey);
      if (this.host === host) host.attach(link);
      else link.close();
    } catch (error) {
      if (error instanceof HandshakeError && error.reason === 'version') {
        this.log.add('warning', 'handshake.version', { theirs: error.remoteVersion ?? '?' });
      } else if (error instanceof HandshakeError) this.log.add('warning', 'handshake.rejected');
    }
  }

  // ---- Katılma ----

  async joinSession(input: string, name: string): Promise<void> {
    const code = parseJoinCode(input);
    if (!code) throw this.fail('join.badCode');
    this.reset();
    const generation = this.generation;
    this.code = code;
    this.setStatus('joining');
    this.authKey = await deriveAuthKey(code);
    try {
      const link = await this.connect(generation);
      this.client = this.createClient(cleanName(name));
      this.client.attach(link);
    } catch (error) {
      if (generation !== this.generation) throw new EngineError('cancelled');
      this.reset();
      throw this.fail(connectErrorCode(error));
    }
  }

  private async connect(generation: number): Promise<SecureLink> {
    const { code, authKey } = this;
    if (!code || !authKey) throw new EngineError('cancelled');
    const channel = await joinViaLan(code.locator, 1200, this.options.discoveryPort)
      ?? await this.reachOut(code, authKey, generation);
    if (generation !== this.generation) {
      channel.close();
      throw new EngineError('cancelled');
    }
    return openLink(channel, authKey);
  }

  /** Özel relay ile otomatik bağlantı aynı anda denenir; ilk açılan yol kazanır. */
  private async reachOut(code: JoinCode, authKey: Buffer, generation: number): Promise<FrameChannel> {
    const { relayUrl, internet } = this.options;
    const abort = new AbortController();
    const watch = setInterval(() => { if (generation !== this.generation) abort.abort(); }, 200);
    const tries = [
      ...(relayUrl ? [joinViaRelay(relayUrl, code.locator)] : []),
      ...(internet ? [joinViaInternet(authKey, this.internetOptions, abort.signal)] : []),
    ];
    try {
      const winner = await Promise.any(tries);
      for (const attempt of tries) void attempt.then((channel) => { if (channel !== winner) channel.close(); }, () => {});
      return winner;
    } catch (error) {
      const reasons = error instanceof AggregateError ? error.errors.filter((e): e is RelayError => e instanceof RelayError) : [];
      throw reasons.find((e) => e.code !== 'notFound' && e.code !== 'unreachable') ?? reasons.find((e) => e.code === 'notFound') ?? reasons[0] ?? new RelayError('notFound');
    } finally {
      clearInterval(watch);
      abort.abort();
    }
  }

  private createClient(name: string): ClientSession {
    return new ClientSession(this.options.port, name, this.options.appVersion, this.log, {
      changed: () => this.onChange(),
      plan: (plan) => this.setPlanState(plan),
      clearance: (clearance) => this.setClearanceState(clearance),
      voice: (from, frame) => this.onVoice(from, frame),
      signal: (message) => this.upgrades.get('host')?.receive(message),
      welcomed: (link) => {
        this.setStatus('connected');
        this.upgrade('host', link, false, (m) => this.client?.signal(m));
      },
      lost: (reason) => void this.reconnect(reason),
      ended: (reason, hostApp) => {
        this.reset();
        if (reason === 'ended') this.log.add('info', 'session.ended');
        else this.fail(`session.refused.${reason}`, { mine: this.options.appVersion, theirs: hostApp ?? '?' });
        this.onChange();
      },
    }, this.now, this.history, () => this.plan);
  }

  private async reconnect(reason: string): Promise<void> {
    const generation = this.generation;
    this.log.add('warning', 'session.lost', { reason });
    this.setStatus('reconnecting');
    const started = this.now();
    for (let attempt = 0; generation === this.generation && this.now() - started < RECONNECT_LIMIT_MS; attempt++) {
      await sleep(RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
      if (generation !== this.generation) return;
      try {
        const link = await this.connect(generation);
        if (generation !== this.generation || !this.client) return link.close();
        this.client.attach(link);
        this.log.add('info', 'session.restored', { attempts: attempt + 1 });
        return;
      } catch (error) {
        if (error instanceof HandshakeError && error.reason !== 'malformed') break;
      }
    }
    if (generation !== this.generation) return;
    this.reset();
    this.fail('session.reconnectFailed');
  }

  private upgrade(peer: string, link: SecureLink, initiator: boolean, send: (m: Parameters<ClientSession['signal']>[0]) => void): void {
    this.upgrades.get(peer)?.close();
    // LAN ve buluşma hattıyla kurulan bağlantı zaten doğrudandır.
    if (this.options.p2p === false || link.quality.path === 'lan' || link.quality.path === 'p2p') return;
    const upgrade = new PeerUpgrade(link, initiator, this.options.stun ?? DEFAULT_STUN, send, (code) => {
      this.log.add(code === 'p2p.connected' ? 'info' : 'warning', code);
      this.onChange();
    });
    this.upgrades.set(peer, upgrade);
    void upgrade.start();
  }

  // ---- Kullanıcı işlemleri ----

  leave(): void {
    if (this.status === 'idle') return;
    this.reset();
    this.log.add('info', 'session.left');
    this.onChange();
  }

  transfer(action: TransferAction, to: string | null = null): void {
    if (this.host) this.host.transfer('host', action, to);
    else this.client?.transfer(action, to);
  }

  /** false: bu plan zaten oturumda. */
  sharePlan(plan: FlightPlan, by: string): boolean {
    const shared = sharePlan(plan, cleanName(by));
    if (shared.id === this.plan?.id) return false;
    this.setPlanState(shared);
    if (this.host) this.host.setPlan(shared);
    else this.client?.setPlan(shared);
    return true;
  }

  setClearance(field: ClearanceField, value: string, by: string): void {
    if (this.host) this.host.setClearance(field, value.slice(0, 200), cleanName(by));
    else this.client?.setClearance(field, value.slice(0, 200));
  }

  /** Host kendi durumunu yeniden yayınlar, katılan taraf host'tan tam görüntü ister. */
  resync(): void {
    if (this.host) {
      this.host.controls.adoptLocal();
      this.host.publish();
      for (const { member } of this.host.links()) this.host.requestResync(member);
    } else this.client?.resync();
    this.log.add('info', 'sync.requested');
  }

  sendVoice(frame: Uint8Array): void { this.session?.localVoice(frame); }
  events(): LogEntry[] { return this.log.list(); }
  clearError(): void {
    this.lastError = null;
    this.onChange();
  }

  get state(): EngineState {
    const s = this.session;
    const links = this.host ? this.host.links() : this.client?.currentLink ? [{ member: 'host', link: this.client.currentLink }] : [];
    const flight = s?.flight.status;
    return {
      status: this.status, self: this.host ? 'host' : this.client?.self ?? null,
      joinCode: this.host && this.code ? formatJoinCode(this.code) : null,
      relayOnline: this.relayOnline, internet: !this.internet ? 'off' : this.internet.ready ? 'ready' : 'connecting', session: s?.state ?? null, presence: this.options.port.presence,
      quality: links.map(({ member, link }) => ({ member, ...link.quality })),
      sync: {
        following: flight?.following ?? false, poseStale: flight?.stale ?? false, poseDelayMs: flight?.delayMs ?? 0,
        replaying: s?.controls.replaying ?? 0,
        journalComplete: this.history.complete,
        diverged: s ? [...s.controls.diverged].map(([id, d]) => ({ id, ...d })) : [],
      },
      plan: this.plan?.plan ?? null, planBy: this.plan?.by ?? null, clearance: this.clearance, lastError: this.lastError,
    };
  }

  dispose(): void {
    this.reset();
    clearInterval(this.timer);
  }

  private setPlanState(shared: SharedPlan): void {
    if (this.plan?.id !== shared.id) this.log.add('info', 'plan.received', { name: shared.by, origin: shared.plan.origin, destination: shared.plan.destination });
    this.plan = shared;
    this.onChange();
  }
  private setClearanceState(clearance: Clearance): void {
    this.clearance = clearance;
    this.onChange();
  }
  private setStatus(status: SessionStatus): void {
    this.status = status;
    if (status !== 'idle') this.lastError = null;
    this.onChange();
  }
  private fail(code: string, detail: Record<string, string | number> = {}): EngineError {
    this.lastError = { code, detail };
    this.log.add('error', code, detail);
    return new EngineError(code);
  }

  private reset(): void {
    this.generation++;
    for (const upgrade of this.upgrades.values()) upgrade.close();
    this.upgrades.clear();
    this.host?.close();
    this.client?.close();
    this.host = null;
    this.client = null;
    // Kapanış mesajlarının gidebilmesi için soketler kısa bir süre sonra kapatılır.
    const { lan, relay, internet } = this;
    setTimeout(() => {
      lan?.close();
      relay?.close();
      internet?.close();
    }, 400);
    this.lan = null;
    this.relay = null;
    this.internet = null;
    this.relayOnline = false;
    this.code = null;
    this.authKey = null;
    this.status = 'idle';
  }
}

export class EngineError extends Error {
  constructor(readonly code: string) { super(code); }
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function connectErrorCode(error: unknown): string {
  if (error instanceof HandshakeError && error.reason === 'version') {
    const theirs = Number(error.remoteVersion?.split('.')[0]);
    return theirs > PROTOCOL_MAJOR ? 'join.versionOlder' : theirs < PROTOCOL_MAJOR ? 'join.versionNewer' : 'join.version';
  }
  if (error instanceof HandshakeError) return 'join.rejected';
  if (error instanceof RelayError) return `join.${error.code}`;
  return 'join.unreachable';
}
