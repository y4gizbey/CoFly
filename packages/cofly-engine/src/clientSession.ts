import {
  decodeAvatar, decodePose, encodeAvatar, encodePose, parseHostMessage,
  type AvatarPose, type Clearance, type ClearanceField, type HostMessage, type PeerMessage, type Pose, type Presence, type SecureLink, type SessionState, type SharedPlan,
  type TransferAction,
} from '@cofly/protocol';
import { ControlSync } from './controlSync.js';
import { FlightLoop } from './flightLoop.js';
import type { EventLog } from './journal.js';
import { KeyHistory, type AircraftLoad } from './keyHistory.js';
import type { SimPort } from './port.js';

export interface ClientCallbacks {
  changed(): void;
  plan(shared: SharedPlan): void;
  clearance(clearance: Clearance): void;
  voice(from: number, frame: Uint8Array): void;
  signal(message: Extract<HostMessage, { t: 'signal' }>): void;
  welcomed(link: SecureLink): void;
  lost(reason: string): void;
  ended(reason: 'ended' | 'full' | 'catalog', hostApp?: string): void;
}

/** Katılan pilotun tarafı. Bağlantı koptuğunda kimlik ve jeton korunur, yeni bağlantıyla devam edilir. */
export class ClientSession {
  state: SessionState | null = null;
  self: string | null = null;
  readonly controls: ControlSync;
  readonly flight: FlightLoop;
  private link: SecureLink | null = null;
  private token: string | null = null;
  private synced = false;
  private avatars = new Set<number>();

  constructor(
    private readonly port: SimPort, private readonly name: string, private readonly appVersion: string,
    private readonly log: EventLog, private readonly cb: ClientCallbacks, private readonly now: () => number,
    private readonly history = new KeyHistory(),
    private readonly plan: () => SharedPlan | null = () => null,
  ) {
    this.controls = new ControlSync(port, () => this.self ?? '', {
      set: (id, v, n) => this.send({ t: 'set', id, v, n }),
      press: (id) => {
        if (this.isKey(id)) this.history.sent(id);
        this.send({ t: 'press', id });
      },
      missedKey: (id) => this.history.sent(id),
      axis: (id, v, n, settled) => {
        const message: PeerMessage = { t: 'axis', id, v, n };
        if (settled) this.send(message);
        else this.link?.sendFast('message', Buffer.from(JSON.stringify(message)));
        return true;
      },
      derived: (values) => this.send({ t: 'derived', epoch: this.state?.epoch ?? 0, values }),
    }, now, false, (id) => this.state?.crew.find((m) => m.id === id));
    this.flight = new FlightLoop(port, now);
  }

  private isKey(id: string): boolean { return this.port.controls.get(id)?.kind === 'key'; }
  /** Kuyrukta bekleyen tuşlar kaybolmadan eşitlemeyi durdurur. */
  private suspend(): void {
    this.synced = false;
    this.history.postpone(this.controls.takeWaitingKeys());
    this.controls.reset();
  }

  get currentLink(): SecureLink | null { return this.link; }

  attach(link: SecureLink): void {
    this.link = link;
    this.synced = false;
    link.onReliable = (raw) => this.receive(link, raw);
    link.onFast = (kind, body) => {
      if (kind === 'pose') {
        const pose = decodePose(body);
        if (pose && this.synced) this.flight.incoming(pose);
      } else if (kind === 'voice' && body.length > 1) this.cb.voice(body[0], body.subarray(1));
      else if (kind === 'avatar' && body.length > 1) {
        const pose = decodeAvatar(body.subarray(1));
        if (!pose) return;
        this.avatars.add(body[0]);
        this.port.setRemoteAvatar(body[0], pose.active ? pose : null);
      } else if (kind === 'message') {
        const message = parseHostMessage(body);
        if (message?.t === 'axis') this.controls.remoteAxis(message.id, message.v, message.by, message.n);
      }
    };
    link.onClose = (reason) => {
      if (this.link !== link) return;
      this.detach();
      this.cb.lost(reason);
    };
    this.send({ t: 'hello', name: this.name, app: this.appVersion, catalog: this.port.catalogId, token: this.token,
      planId: this.plan()?.id ?? null, presence: this.port.presence });
  }

  private detach(): void {
    this.link = null;
    this.suspend();
    // Kopan taraf uçağını kendi başına uçurmaya devam edebilir.
    this.flight.stop();
    this.clearAvatars();
  }
  private clearAvatars(): void {
    for (const index of this.avatars) this.port.setRemoteAvatar(index, null);
    this.avatars.clear();
  }

  private receive(link: SecureLink, raw: Uint8Array): void {
    const message = parseHostMessage(raw);
    if (!message) {
      this.log.add('warning', 'protocol.invalid', { name: 'host' });
      return;
    }
    switch (message.t) {
      case 'welcome':
        this.self = message.you;
        this.token = message.token;
        if (message.app !== this.appVersion) this.log.add('warning', 'version.differs', { mine: this.appVersion, theirs: message.app });
        this.applyState(message.state);
        this.cb.welcomed(link);
        this.offerPlan(message.planId);
        break;
      case 'state': this.applyState(message.state); break;
      case 'set': this.controls.remoteSet(message.id, message.v, message.rev, message.by, message.n); break;
      case 'press':
        if (this.isKey(message.id)) this.history.received(message.id, message.by === this.self);
        this.controls.remotePress(message.id, message.by);
        break;
      case 'axis': this.controls.remoteAxis(message.id, message.v, message.by, message.n); break;
      case 'derived': if (message.epoch === this.state?.epoch) this.controls.remoteDerived(message.values); break;
      case 'snapshot': {
        const { values, journalId, journal, journalComplete } = message.snapshot;
        this.suspend();
        this.synced = true;
        const missing = this.history.resume(journalId, journal, journalComplete);
        this.controls.applySnapshot(values, missing);
        this.applyAuthority();
        this.log.add('info', 'sync.snapshot', { controls: values.length, keys: missing.length });
        if (!this.history.complete) this.log.add('warning', 'sync.mcduIncomplete');
        this.cb.changed();
        break;
      }
      case 'plan': this.cb.plan(message.shared); break;
      case 'clearance': this.cb.clearance(message.clearance); break;
      case 'signal': this.cb.signal(message); break;
      case 'refused': this.finish(message.reason, message.app); break;
      case 'ended': this.finish('ended'); break;
    }
  }

  /** Oturumda henüz plan yoksa katılanın önceden aldığı plan ortak plan olur. */
  private offerPlan(sessionPlan: string | null): void {
    const own = this.plan();
    if (sessionPlan === null && own) this.setPlan(own);
  }

  private finish(reason: 'ended' | 'full' | 'catalog', hostApp?: string): void {
    const link = this.link;
    this.detach();
    link?.close(reason);
    this.cb.ended(reason, hostApp);
  }

  private applyState(state: SessionState): void {
    const before = this.state;
    this.state = state;
    if (before && before.flying !== state.flying) {
      this.log.add('info', 'transfer.done', { name: state.crew.find((m) => m.id === state.flying)?.name ?? '?' });
    }
    this.applyAuthority();
    this.cb.changed();
  }

  private applyAuthority(): void {
    if (!this.state || !this.synced) return;
    const flying = this.state.flying === this.self;
    this.flight.setAuthority(flying, this.state.epoch);
    this.controls.setFlying(flying);
  }

  localPresence(presence: Presence): void {
    if (presence.sim !== 'ready') {
      this.suspend();
      this.flight.stop();
    }
    this.send({ t: 'presence', presence });
  }
  aircraftLoaded(load: AircraftLoad): void {
    this.suspend();
    this.history.loaded(load);
    this.flight.stop();
    this.send({ t: 'resync' });
  }
  resync(): void { this.send({ t: 'resync' }); }
  setPlan(shared: SharedPlan): void { this.send({ t: 'plan', shared }); }
  setClearance(field: ClearanceField, value: string): void { this.send({ t: 'clearance', field, value }); }
  transfer(action: TransferAction, to: string | null): void { this.send({ t: 'transfer', action, to }); }
  localPose(pose: Omit<Pose, 'epoch' | 'seq'>): void {
    const out = this.synced ? this.flight.outgoing(pose) : null;
    if (out) this.link?.sendFast('pose', encodePose(out));
  }
  localAvatar(pose: AvatarPose): void { this.link?.sendFast('avatar', encodeAvatar(pose)); }
  localVoice(frame: Uint8Array): void { this.link?.sendFast('voice', frame); }
  frame(): void { if (this.synced) this.flight.frame(this.port.presence.sim === 'ready'); }
  tick(): void { this.controls.tick(); }

  signal(message: Extract<PeerMessage, { t: 'signal' }>): void { this.send(message); }

  close(): void {
    const link = this.link;
    this.send({ t: 'bye' });
    this.detach();
    if (link) setTimeout(() => link.close('left'), 300);
  }
  private send(message: PeerMessage): void { this.link?.send(message); }
}
