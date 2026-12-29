import { randomBytes } from 'node:crypto';
import {
  decodeAvatar, decodePose, encodeAvatar, encodePose, parsePeerMessage, planIdOf,
  type AvatarPose, type Clearance, type ClearanceField, type ControlTransfer, type CrewMember, type FastKind, type HostMessage, type PeerMessage, type Pose,
  type Presence, type SecureLink, type SessionState, type SharedPlan, type Snapshot, type TransferAction,
} from '@cofly/protocol';
import { ControlSync } from './controlSync.js';
import { FlightLoop } from './flightLoop.js';
import type { EventLog } from './journal.js';
import { KeyHistory, type AircraftLoad } from './keyHistory.js';
import type { SimPort } from './port.js';
import { RateLimiter } from './rateLimiter.js';

export const MAX_CREW = 4;
const HELLO_TIMEOUT_MS = 6000;
const TRANSFER_TIMEOUT_MS = 20000;
const FLYING_GRACE_MS = 5000;
const AXIS_LEASE_MS = 600;
const AXIS_RELEASE_MS = 100;
export const HOST_ID = 'host';

interface Peer {
  member: CrewMember;
  token: string;
  link: SecureLink | null;
  lostAt: number;
  synced: boolean;
  limiter: RateLimiter;
}

export interface SessionCallbacks {
  changed(): void;
  plan(shared: SharedPlan): void;
  clearance(clearance: Clearance): void;
  voice(from: number, frame: Uint8Array): void;
  signal(peerId: string, message: Extract<PeerMessage, { t: 'signal' }>): void;
  peerReady(peerId: string, link: SecureLink): void;
}

/** Oturumun tek sıralama noktası: kokpit komutları, roller ve kontrol devri burada karara bağlanır. */
export class HostSession {
  readonly state: SessionState;
  readonly controls: ControlSync;
  readonly flight: FlightLoop;
  private readonly peers = new Map<string, Peer>();
  private readonly revisions = new Map<string, number>();
  private readonly leases = new Map<string, { holder: string; until: number; v: number; n: number }>();
  private revision = 0;
  private transferDeadline = 0;

  constructor(
    private readonly port: SimPort, name: string, private readonly appVersion: string,
    private readonly log: EventLog, private readonly cb: SessionCallbacks, private readonly now: () => number,
    private readonly history = new KeyHistory(),
    /** Oturum açılmadan önce alınan plan da katılan pilota gider. */
    private plan: SharedPlan | null = null,
    private clearance: Clearance | null = null,
  ) {
    this.state = {
      epoch: 1, flying: HOST_ID, transfer: null,
      crew: [{ ...port.presence, id: HOST_ID, index: 0, name, role: 'captain', online: true, rttMs: null }],
    };
    this.controls = new ControlSync(port, () => HOST_ID, {
      set: (id, v, n) => this.orderSet(HOST_ID, id, v, n),
      press: (id) => this.orderPress(HOST_ID, id),
      missedKey: (id) => this.history.add(id),
      axis: (id, v, n, settled) => this.orderAxis(HOST_ID, id, v, n, settled),
      derived: (values) => this.broadcastSynced({ t: 'derived', epoch: this.state.epoch, values }),
    }, now, true, (id) => this.member(id));
    this.flight = new FlightLoop(port, now);
    this.flight.setAuthority(true, 1);
    this.controls.adoptLocal();
    this.controls.setFlying(true);
  }

  // ---- Bağlantılar ----

  attach(link: SecureLink): void {
    const timer = setTimeout(() => link.close('hello'), HELLO_TIMEOUT_MS);
    link.onReliable = (raw) => {
      clearTimeout(timer);
      const message = parsePeerMessage(raw);
      if (message?.t !== 'hello') return link.close('protocol');
      this.welcome(link, message);
    };
    link.onClose = () => clearTimeout(timer);
  }

  private welcome(link: SecureLink, hello: Extract<PeerMessage, { t: 'hello' }>): void {
    const refuse = (reason: 'full' | 'catalog'): void => {
      link.send({ t: 'refused', reason, app: this.appVersion } satisfies HostMessage);
      this.log.add('warning', `session.refused.${reason}`, { name: cleanName(hello.name), theirs: hello.app, mine: this.appVersion });
      setTimeout(() => link.close(reason), 500);
    };
    if (hello.catalog !== this.port.catalogId) return refuse('catalog');
    let peer = [...this.peers.values()].find((p) => hello.token !== null && p.token === hello.token);
    if (peer) {
      const old = peer.link;
      peer.link = null;
      old?.close('replaced');
    } else {
      for (const [id, p] of this.peers) if (this.peers.size >= MAX_CREW - 1 && !p.member.online) this.remove(id);
      if (this.peers.size >= MAX_CREW - 1) return refuse('full');
      const used = new Set(this.state.crew.map((m) => m.index));
      const index = [1, 2, 3].find((i) => !used.has(i))!;
      const pilotFree = !this.state.crew.some((m) => m.role === 'firstOfficer');
      peer = {
        member: { ...hello.presence, id: randomBytes(4).toString('hex'), index, name: cleanName(hello.name),
          role: pilotFree ? 'firstOfficer' : 'observer', seat: pilotFree ? 'right' : 'jump', online: true, rttMs: null },
        token: randomBytes(16).toString('hex'), link: null, lostAt: 0, synced: false, limiter: new RateLimiter(this.now),
      };
      this.peers.set(peer.member.id, peer);
      this.state.crew.push(peer.member);
    }
    const p = peer;
    const id = p.member.id;
    p.link = link;
    p.synced = false;
    Object.assign(p.member, hello.presence, { seat: p.member.seat, online: true, name: cleanName(hello.name) });
    link.onReliable = (raw) => this.receive(p, raw);
    link.onFast = (kind, body) => this.receiveFast(p, kind, body);
    link.onClose = (reason) => { if (p.link === link) this.lost(p, reason); };
    link.send({ t: 'welcome', you: id, token: p.token, app: this.appVersion, planId: this.plan?.id ?? null, state: this.state } satisfies HostMessage);
    if (this.plan && this.plan.id !== hello.planId) link.send({ t: 'plan', shared: this.plan } satisfies HostMessage);
    if (this.clearance) link.send({ t: 'clearance', clearance: this.clearance } satisfies HostMessage);
    this.log.add('info', 'crew.joined', { name: p.member.name });
    this.publish();
    this.syncIfReady(p);
    this.cb.peerReady(id, link);
  }

  private lost(peer: Peer, reason: string): void {
    peer.link = null;
    peer.synced = false;
    peer.lostAt = this.now();
    peer.member.online = false;
    peer.member.rttMs = null;
    this.port.setRemoteAvatar(peer.member.index, null);
    if (this.state.transfer && [this.state.transfer.from, this.state.transfer.to].includes(peer.member.id)) this.state.transfer = null;
    this.log.add('warning', 'crew.lost', { name: peer.member.name, reason });
    this.publish();
  }

  private remove(id: string): void {
    this.peers.delete(id);
    this.state.crew = this.state.crew.filter((m) => m.id !== id);
  }

  link(id: string): SecureLink | null { return this.peers.get(id)?.link ?? null; }
  links(): { member: string; link: SecureLink }[] {
    return [...this.peers.values()].flatMap((p) => (p.link ? [{ member: p.member.id, link: p.link }] : []));
  }

  // ---- Gelen mesajlar ----

  private receive(peer: Peer, raw: Uint8Array): void {
    const message = parsePeerMessage(raw);
    if (!message) {
      this.log.add('warning', 'protocol.invalid', { name: peer.member.name });
      return;
    }
    const id = peer.member.id;
    if (!peer.limiter.allow()) {
      // Sınır aşıldığında tek tek düşürmek durumu bozar; tam eşitleme istenir.
      peer.synced = false;
      this.log.add('warning', 'protocol.flood', { name: peer.member.name });
      setTimeout(() => this.syncIfReady(peer), 1000);
      return;
    }
    const crew = peer.member.role !== 'observer' && peer.synced;
    switch (message.t) {
      case 'set': if (crew) this.orderSet(id, message.id, message.v, message.n); break;
      case 'press': if (crew) this.orderPress(id, message.id); break;
      case 'axis': if (crew) this.orderAxis(id, message.id, message.v, message.n, true); break;
      case 'derived':
        if (crew && this.state.flying === id && message.epoch === this.state.epoch) {
          this.controls.remoteDerived(message.values);
          this.broadcastSynced({ t: 'derived', epoch: message.epoch, values: message.values }, id);
        }
        break;
      case 'transfer': this.transfer(id, message.action, message.to); break;
      case 'presence': this.presence(peer, message.presence); break;
      case 'resync': this.requestResync(id); break;
      case 'plan': if (peer.member.role !== 'observer') this.setPlan({ ...message.shared, by: peer.member.name }); break;
      case 'clearance': if (peer.member.role !== 'observer') this.setClearance(message.field, message.value, peer.member.name); break;
      case 'signal': this.cb.signal(id, message); break;
      case 'bye': {
        const link = peer.link;
        this.lost(peer, 'left');
        this.remove(id);
        if (this.state.flying === id) this.giveControl(HOST_ID);
        this.publish();
        link?.close('left');
        break;
      }
      case 'hello': break;
    }
  }

  private receiveFast(peer: Peer, kind: FastKind, body: Buffer): void {
    const { id, index } = peer.member;
    if (kind === 'pose') {
      const pose = decodePose(body);
      if (!pose || this.state.flying !== id || pose.epoch !== this.state.epoch) return;
      this.flight.incoming(pose);
      this.fanOutFast('pose', body, id);
    } else if (kind === 'voice') {
      this.cb.voice(index, body);
      this.fanOutFast('voice', Buffer.concat([Buffer.from([index]), body]), id);
    } else if (kind === 'avatar') {
      const pose = decodeAvatar(body);
      if (!pose) return;
      this.port.setRemoteAvatar(index, pose.active ? pose : null);
      this.fanOutFast('avatar', Buffer.concat([Buffer.from([index]), body]), id);
    } else {
      const message = parsePeerMessage(body);
      if (message?.t === 'axis' && peer.synced && peer.member.role !== 'observer') this.orderAxis(id, message.id, message.v, message.n, false);
    }
  }

  // ---- Kokpit komutlarının sıralanması ----

  private orderSet(by: string, id: string, v: number, n: number): void {
    if (this.port.controls.get(id)?.kind !== 'state') return;
    const rev = ++this.revision;
    this.revisions.set(id, rev);
    this.controls.remoteSet(id, v, rev, by, n);
    this.broadcastSynced({ t: 'set', id, v, rev, by, n });
  }

  private orderPress(by: string, id: string): void {
    const kind = this.port.controls.get(id)?.kind;
    if (kind !== 'press' && kind !== 'key') return;
    if (kind === 'key') this.history.add(id);
    this.controls.remotePress(id, by);
    this.broadcastSynced({ t: 'press', id, by });
  }

  private orderAxis(by: string, id: string, v: number, n: number, settled: boolean): boolean {
    if (this.port.controls.get(id)?.kind !== 'axis') return true;
    const now = this.now();
    const lease = this.leases.get(id);
    if (lease && lease.holder !== by && now < lease.until) {
      // Reddedilen son değer geçerli değerle yanıtlanır; yoksa iki kokpit farklı kalırdı.
      if (settled) this.peers.get(by)?.link?.send({ t: 'axis', id, v: lease.v, by: lease.holder, n: lease.n } satisfies HostMessage);
      return false;
    }
    // Son değer geldiyse kol durmuştur; karşı pilot beklemeden devralabilir.
    this.leases.set(id, { holder: by, until: now + (settled ? AXIS_RELEASE_MS : AXIS_LEASE_MS), v, n });
    this.controls.remoteAxis(id, v, by, n);
    const message: HostMessage = { t: 'axis', id, v, by, n };
    if (settled) this.broadcastSynced(message);
    else {
      const body = Buffer.from(JSON.stringify(message));
      for (const p of this.peers.values()) if (p.synced && p.member.id !== by) p.link?.sendFast('message', body);
    }
    return true;
  }

  // ---- Kontrol devri ----

  transfer(by: string, action: TransferAction, to: string | null): void {
    const { flying, transfer } = this.state;
    const actor = this.member(by);
    if (!actor || actor.role === 'observer') return;
    if (action === 'request' && by !== flying) {
      if (!this.canFly(by)) return void this.log.add('warning', 'transfer.notReady', { name: actor.name });
      if (!this.member(flying)?.online) return this.giveControl(by);
      this.propose({ from: by, to: flying, kind: 'request', expiresInMs: TRANSFER_TIMEOUT_MS });
    } else if (action === 'offer' && by === flying && to && to !== by) {
      if (!this.canFly(to)) return void this.log.add('warning', 'transfer.notReady', { name: this.member(to)?.name ?? '?' });
      this.propose({ from: by, to, kind: 'offer', expiresInMs: TRANSFER_TIMEOUT_MS });
    } else if (transfer && action === 'accept' && by === transfer.to) {
      const next = transfer.kind === 'request' ? transfer.from : transfer.to;
      if (this.canFly(next)) this.giveControl(next);
      else this.clearTransfer();
    } else if (transfer && ((action === 'decline' && by === transfer.to) || (action === 'cancel' && by === transfer.from))) {
      this.log.add('info', `transfer.${action}`, { name: actor.name });
      this.clearTransfer();
    }
  }

  private propose(transfer: ControlTransfer): void {
    this.state.transfer = transfer;
    this.transferDeadline = this.now() + TRANSFER_TIMEOUT_MS;
    this.publish();
  }
  private clearTransfer(): void {
    this.state.transfer = null;
    this.publish();
  }

  private giveControl(id: string): void {
    this.state.flying = id;
    this.state.epoch++;
    this.state.transfer = null;
    this.applyAuthority();
    this.log.add('info', 'transfer.done', { name: this.member(id)?.name ?? '?' });
    this.publish();
  }

  private applyAuthority(): void {
    const own = this.state.flying === HOST_ID;
    this.flight.setAuthority(own, this.state.epoch);
    this.controls.setFlying(own);
  }

  private canFly(id: string): boolean {
    if (id === HOST_ID) return this.port.presence.sim === 'ready';
    const peer = this.peers.get(id);
    return Boolean(peer?.synced && peer.member.online && peer.member.role !== 'observer');
  }

  // ---- Durum ve eşitleme ----

  private presence(peer: Peer, presence: Presence): void {
    const { seat } = peer.member;
    const reloaded = presence.sim !== 'ready' || presence.aircraft?.title !== peer.member.aircraft?.title;
    Object.assign(peer.member, presence, { seat: presence.seat === 'jump' && peer.member.role !== 'observer' ? seat : presence.seat });
    if (reloaded) peer.synced = false;
    this.publish();
    this.syncIfReady(peer);
  }

  localPresence(presence: Presence): void {
    Object.assign(this.member(HOST_ID)!, presence);
    if (presence.sim !== 'ready') {
      this.flight.release();
      for (const p of this.peers.values()) p.synced = false;
    }
    this.publish();
    for (const p of this.peers.values()) this.syncIfReady(p);
  }

  /** Uçak yeniden yüklendiğinde FMS sıfırlanır; eski tuş geçmişi artık onu tarif etmez. */
  aircraftLoaded(load: AircraftLoad): void {
    this.history.loaded(load);
    if (load !== 'resumed') this.controls.reset();
    this.revisions.clear();
    this.controls.adoptLocal();
    this.controls.setFlying(this.state.flying === HOST_ID);
    for (const p of this.peers.values()) {
      p.synced = false;
      this.syncIfReady(p);
    }
  }

  private syncIfReady(peer: Peer): void {
    if (!peer.link || peer.synced) return;
    const mine = this.port.presence;
    const theirs = peer.member;
    if (mine.sim !== 'ready' || theirs.sim !== 'ready') return;
    if (!mine.aircraft?.profileId || mine.aircraft.profileId !== theirs.aircraft?.profileId) {
      this.log.add('warning', 'aircraft.mismatch', { name: theirs.name, theirs: theirs.aircraft?.title ?? '-', mine: mine.aircraft?.title ?? '-' });
      return;
    }
    peer.synced = true;
    peer.link.send({ t: 'snapshot', snapshot: this.snapshot() } satisfies HostMessage);
  }

  snapshot(): Snapshot {
    return { epoch: this.state.epoch, values: this.controls.values((id) => this.revisions.get(id) ?? 0),
      journalId: this.history.id, journal: [...this.history.keys], journalComplete: this.history.complete };
  }
  requestResync(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.synced = false;
    this.syncIfReady(peer);
  }

  /** Aynı anda gelen iki plandan son sıralanan geçerlidir; gönderene de yollanır ki iki taraf aynı planda kalsın. */
  setPlan(shared: SharedPlan): void {
    if (shared.id === this.plan?.id || shared.id !== planIdOf(shared.plan)) return;
    this.plan = shared;
    this.cb.plan(shared);
    this.broadcast({ t: 'plan', shared });
  }

  /** Alanlar tek tek sıralanır; iki pilot aynı anda farklı alanları yazınca biri ötekini silmez. */
  setClearance(field: ClearanceField, value: string, by: string): void {
    const clearance: Clearance = { by, fields: { ...(this.clearance?.fields ?? emptyClearance()), [field]: value } };
    this.clearance = clearance;
    this.cb.clearance(clearance);
    this.broadcast({ t: 'clearance', clearance });
  }

  // ---- Yerel simülatörden gelenler ----

  localPose(pose: Omit<Pose, 'epoch' | 'seq'>): void {
    const out = this.flight.outgoing(pose);
    if (out && this.peers.size > 0) this.fanOutFast('pose', encodePose(out), HOST_ID);
  }
  localAvatar(pose: AvatarPose): void { this.fanOutFast('avatar', Buffer.concat([Buffer.from([0]), encodeAvatar(pose)]), HOST_ID); }
  localVoice(frame: Uint8Array): void { this.fanOutFast('voice', Buffer.concat([Buffer.from([0]), frame]), HOST_ID); }
  frame(): void { this.flight.frame(this.port.presence.sim === 'ready'); }

  tick(): void {
    const now = this.now();
    this.controls.tick();
    if (this.state.transfer && now > this.transferDeadline) {
      this.log.add('info', 'transfer.expired');
      this.clearTransfer();
    }
    const pilot = this.peers.get(this.state.flying);
    if (pilot && !pilot.member.online && now - pilot.lostAt > FLYING_GRACE_MS) {
      this.log.add('warning', 'transfer.takeover', { name: pilot.member.name });
      this.giveControl(HOST_ID);
    }
    for (const p of this.peers.values()) p.member.rttMs = p.link?.quality.rttMs ?? null;
  }

  publish(): void {
    this.broadcast({ t: 'state', state: this.state });
    this.cb.changed();
  }

  close(): void {
    this.broadcast({ t: 'ended' });
    this.flight.stop();
    this.controls.reset();
    for (const p of this.peers.values()) {
      this.port.setRemoteAvatar(p.member.index, null);
      const link = p.link;
      p.link = null;
      if (link) setTimeout(() => link.close('ended'), 300);
    }
    this.peers.clear();
  }

  private member(id: string): CrewMember | undefined { return this.state.crew.find((m) => m.id === id); }
  private broadcast(message: HostMessage): void { for (const p of this.peers.values()) p.link?.send(message); }
  private broadcastSynced(message: HostMessage, except?: string): void {
    for (const p of this.peers.values()) if (p.synced && p.member.id !== except) p.link?.send(message);
  }
  private fanOutFast(kind: FastKind, body: Uint8Array, except: string): void {
    for (const p of this.peers.values()) if (p.link && p.member.id !== except) p.link.sendFast(kind, body);
  }
}

export const emptyClearance = (): Clearance['fields'] => ({ atis: '', runway: '', squawk: '', altitude: '', frequency: '', route: '', remarks: '' });
export const cleanName = (name: string): string => name.replace(/[\p{C}<>]/gu, '').trim().slice(0, 32) || 'Pilot';
