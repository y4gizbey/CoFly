import { CATALOG_ID } from './catalogId.js';
import type { AtcStatus, AvatarPose, Pose, Presence, Seat } from '@cofly/protocol';
import type { AircraftLoad, ControlMeta, SimPort, SimPortEvents } from '@cofly/engine';
import type { AircraftProfile, ControlDef, Datum, Write } from './profile.js';
import { findProfile } from './profiles.js';
import { leverAfter, leverEvents, leverToAxis } from './thrustLever.js';
import { LEVER, toAxis, toShared } from './throttleCalibration.js';
import type { RawFrame, SimIdentity, SimTransport, WatchedVar } from './transport.js';

const MENU_STATES = new Set([9, 10, 11, 12, 13, 19, 29, 30, 32, 33]);
/** Pilot uçağın çevresinde yürürken de bu kamera bildirilir; o sırada uçak yüklü ve kullanılabilir durumdadır. */
const WALKAROUND_STATE = 30;
const POSE_INTERVAL_MS = 30;
const AVATAR_INTERVAL_MS = 100;
const PRESS_DEDUPE_MS = 150;
const PULSE_RETRY_MS = 30;
const PULSE_WAIT_MS = 1600;
/** Yazılan basış simülatörün sonraki karelerinde işlenir. Süre yerine kare sayılır ki takılan simülatörde tuşlar üst üste binmesin. */
const PULSE_FRAMES = 4;
const PULSE_STALL_MS = 5000;
const DEFERRED_MS = 3000;
const CORRECTION_ECHO_MS = 600;
const PILOT_CAMERA: Record<Seat, number> = { left: 2, right: 5, jump: 2 };

const ATC_VARS = { ifr: 'ATC CLEARED IFR', taxi: 'ATC CLEARED TAXI', takeoff: 'ATC CLEARED TAKEOFF', landing: 'ATC CLEARED LANDING',
  selected: 'ATC RUNWAY SELECTED', heading: 'ATC RUNWAY HEADING DEGREES TRUE' };
const ATC_GROUP = 'atc';

const UNMUTE_SETTLE_MS = 250;
/** Düğmenin etkisi görülene kadar A/THR yeniden susturulmaz. */
const MUTE_AGAIN_MS = 1500;

export interface AdapterEvents { problem(code: string, detail: Record<string, string | number>): void; pushToTalk(down: boolean): void }

/** Ham simülatör değerlerini, motorun anladığı kontrol kimliklerine çevirir. Uçağa özel her bilgi profilden gelir. */
export class SimAdapter implements SimPort {
  events: Partial<SimPortEvents> = {};
  external: Partial<AdapterEvents> = {};
  presence: Presence = { sim: 'offline', aircraft: null, paused: false, seat: 'left', outside: false, atc: null };
  controls: ReadonlyMap<string, ControlMeta> = new Map();
  /** Diğer pilot dışarıdayken onu temsil edecek yüklü nesnenin başlığı; boşsa gösterilmez. */
  avatarModel = '';
  /** ATC penceresinde klavyeyle verilen yanıtlar iki pilot arasında paylaşılsın mı. */
  shareAtc = true;

  private profile: AircraftProfile | null = null;
  private defs = new Map<string, ControlDef>();
  private readonly values = new Map<string, number>();
  private slots: { name: string; controls: ControlDef[] }[] = [];
  private byInput = new Map<string, ControlDef[]>();
  private pressByInput = new Map<string, ControlDef>();
  private pressByEvent = new Map<string, ControlDef>();
  private levers: { control: ControlDef; read: Datum & { from: 'lever' }; events: string[] }[] = [];
  /** Kolun bu bilgisayardaki ham eksen yüzdesi; göreli gaz olayları buna göre ilerler. */
  private readonly leverRaw = new Map<string, number>();
  private raw = new Map<string, number>();
  private readonly lastPress = new Map<string, number>();
  private readonly deferred = new Map<string, { value: number; until: number }>();
  private readonly corrected = new Map<string, number>();
  private readonly pulses = new Map<string, { waiting: number; done?: () => void }>();
  private readonly lanes = new Map<string, string[]>();
  /** CoFly'ın yazdığı, uçağın henüz bildirmediği basışlar: değişken → yazıldığı kare. */
  private readonly ownPulses = new Map<string, number>();
  private frames = 0;
  private following = false;
  /** İzleyen uçağın A/THR'si susturulmuşken değişkenin gerçek hali; susturma sırasında okunan 0'lar CoFly'ındır. */
  private mute: { until: number | null; seen: number } | null = null;
  private muteAfter = -Infinity;
  private groundFt: number | null = null;
  private onGround = true;
  private lastPose = -Infinity;
  private lastAvatar = -Infinity;
  private cameraMenu = true;
  private loadedReported = false;
  private load: AircraftLoad = 'unknown';

  constructor(private readonly transport: SimTransport, private readonly now: () => number = () => performance.now()) {
    transport.events = {
      link: (up) => this.onLink(up),
      loaded: (identity, fresh) => this.onLoaded(identity, fresh),
      frame: (frame) => this.onFrame(frame),
      value: (index, value) => this.onValue(index, value),
      input: (name, value) => this.onInput(name, value),
      simEvent: (name, data) => this.onSimEvent(name, data),
      paused: (paused) => this.update({ paused }),
      avatar: (pose) => this.onAvatar(pose),
      pushToTalk: (down) => this.external.pushToTalk?.(down),
      problem: (code, detail) => this.external.problem?.(code, detail),
    };
  }

  get catalogId(): string { return CATALOG_ID; }
  get activeProfile(): AircraftProfile | null { return this.profile; }
  start(): void { this.transport.start(); }
  stop(): void { this.transport.stop(); }

  private update(patch: Partial<Presence>): void {
    const next = { ...this.presence, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.presence)) return;
    this.presence = next;
    this.events.presence?.(next);
  }

  private onLink(up: boolean): void {
    // Önceki CoFly takip sırasında çökmüşse uçak donmuş kalır; yeni bağlantı onu serbest bırakır. Süren takipte ise dondurma yenilenir.
    if (up) this.transport.setFrozen(this.following);
    this.profile = null;
    this.controls = new Map();
    this.values.clear();
    this.raw.clear();
    this.clearQueues();
    this.groundFt = null;
    this.cameraMenu = true;
    this.loadedReported = false;
    this.update({ sim: up ? 'menu' : 'offline', aircraft: null, paused: false, outside: false, atc: null });
  }

  private clearQueues(): void {
    for (const map of [this.deferred, this.pulses, this.lanes, this.ownPulses, this.leverRaw]) map.clear();
    this.mute = null;
    this.transport.muteAutothrust(null);
  }

  /** Menüden dönüş uçağı yeniden yüklemez; yükleme türü yalnızca ilk hazır oluşta bildirilir. */
  private announce(): void {
    const { load } = this;
    this.load = 'resumed';
    this.events.aircraftLoaded?.(load);
  }

  private onLoaded(identity: SimIdentity, fresh: boolean): void {
    this.load = fresh ? 'new' : 'unknown';
    const profile = findProfile(identity.title, identity.model);
    this.profile = profile;
    this.values.clear();
    this.raw.clear();
    this.clearQueues();
    this.loadedReported = false;
    this.bind(profile);
    this.update({ sim: 'loading', aircraft: { profileId: profile?.id ?? null, title: identity.title.slice(0, 256), version: identity.version } });
    // Yeni uçağın ilk değerleri gelmeden hazır sayılmaz; aksi hâlde boş durum paylaşılırdı.
    setTimeout(() => {
      if (this.profile !== profile) return;
      this.loadedReported = true;
      this.refreshPhase();
      if (this.presence.sim === 'ready') this.announce();
    }, 1500);
  }

  private bind(profile: AircraftProfile | null): void {
    this.defs = new Map(profile?.controls.map((c) => [c.id, c]) ?? []);
    this.controls = new Map(profile?.controls.map((c) => [c.id, { id: c.id, kind: c.kind, epsilon: c.epsilon, byButton: c.write.to === 'toggle', lane: c.lane }]) ?? []);
    this.byInput = new Map();
    this.pressByInput = new Map();
    this.pressByEvent = new Map();
    this.levers = [];
    const slots = new Map<string, { name: string; controls: ControlDef[]; watch: WatchedVar }>();
    const slot = (name: string, unit: string, epsilon: number): { controls: ControlDef[]; watch: WatchedVar } => {
      const key = `${name}|${unit}`;
      let s = slots.get(key);
      if (!s) slots.set(key, (s = { name, controls: [], watch: { name, unit, epsilon } }));
      s.watch.epsilon = Math.min(s.watch.epsilon, epsilon);
      return s;
    };
    for (const c of this.defs.values()) {
      const { read } = c;
      if (read.from === 'lever') {
        this.levers.push({ control: c, read, events: leverEvents(read.engine) });
        for (const name of [read.mode, read.climb]) slot(name, 'number', 0.01);
      } else if (read.from === 'input') this.byInput.set(read.name, [...(this.byInput.get(read.name) ?? []), c]);
      else if (read.from === 'event') this.pressByEvent.set(read.name, c);
      else {
        slot(read.name, read.unit, c.epsilon / 3).controls.push(c);
        if (read.also) slot(read.also, read.unit, c.epsilon / 3).controls.push(c);
      }
      if (c.gate) slot(c.gate.name, 'number', 0.01);
      if (c.pressInput) this.pressByInput.set(c.pressInput, c);
    }
    for (const name of Object.values(ATC_VARS)) slot(name, name === ATC_VARS.heading ? 'degrees' : 'bool', 0.5);
    this.slots = [...slots.values()];
    this.transport.watch([...slots.values()].map((s) => s.watch));
    this.transport.observe([...new Set([...this.levers.flatMap((l) => l.events), ...this.pressByEvent.keys()])]);
  }

  private refreshPhase(): void {
    if (this.presence.sim === 'offline') return;
    if (this.cameraMenu) this.update({ sim: 'menu' });
    else if (!this.loadedReported) this.update({ sim: 'loading' });
    else this.update({ sim: this.profile ? 'ready' : 'unsupported' });
  }

  private onFrame(frame: RawFrame): void {
    this.frames++;
    this.groundFt = frame.groundFt;
    if (this.onGround !== frame.motion.onGround) {
      this.onGround = frame.motion.onGround;
      for (const c of this.defs.values()) {
        const value = c.lockedOnGround === undefined ? undefined : this.values.get(c.id);
        if (value !== undefined && this.usable(c, value)) this.events.change?.(c.id, value);
      }
    }
    const menu = MENU_STATES.has(frame.cameraState) && !(frame.avatar && frame.cameraState === WALKAROUND_STATE);
    if (menu !== this.cameraMenu) {
      this.cameraMenu = menu;
      const before = this.presence.sim;
      this.refreshPhase();
      if (before !== 'ready' && this.presence.sim === 'ready') this.announce();
    }
    if (frame.avatar !== this.presence.outside) {
      this.update({ outside: frame.avatar });
      if (!frame.avatar) this.events.avatar?.({ active: false, lat: 0, lon: 0, altFt: 0, headingDeg: 0, onGround: true });
    }
    if (this.presence.sim !== 'ready') return;
    if (frame.motion.time - this.lastPose >= POSE_INTERVAL_MS - 4) {
      this.lastPose = frame.motion.time;
      this.events.pose?.(frame.motion);
    }
    this.settleAutothrust();
    this.events.frame?.();
    if (this.deferred.size > 0) this.applyDeferred();
  }

  private onAvatar(pose: AvatarPose): void {
    const now = this.now();
    if (now - this.lastAvatar < AVATAR_INTERVAL_MS) return;
    this.lastAvatar = now;
    this.events.avatar?.(pose);
  }

  private onValue(index: number, value: number): void {
    const slot = this.slots[index];
    if (!slot) return;
    if (this.mute && slot.name === this.profile?.autothrust?.active) {
      this.mute.seen = value;
      return;
    }
    this.accept(slot, value);
  }
  private accept(slot: { name: string; controls: ControlDef[] }, value: number): void {
    const before = this.raw.get(slot.name);
    this.raw.set(slot.name, value);
    for (const c of slot.controls) this.received(c, this.interpret(c, value));
    if (before === value) return;
    if (slot.name.startsWith('ATC ')) this.update({ atc: this.atcStatus() });
    this.inferLevers(slot.name);
    this.gatesChanged(slot.name);
  }

  /** İki komut aynı motoru sürerse güç dalgalanır; izleyen uçakta A/THR etkin kalır ama motorlara yalnızca uçuran uçağın gücü gider. */
  private settleAutothrust(): void {
    const active = this.profile?.autothrust?.active;
    if (!active) return;
    const now = this.now();
    if (this.mute?.until && now >= this.mute.until) {
      const { seen } = this.mute;
      this.mute = null;
      const slot = this.slots.find((s) => s.name === active);
      if (slot) this.accept(slot, seen);
    }
    if (this.following && !this.mute && now >= this.muteAfter && (this.raw.get(active) ?? 0) >= 0.5) {
      this.mute = { until: null, seen: 1 };
      this.transport.muteAutothrust(active);
    }
  }
  /** Uçağın kendi değerini yeniden yazması birkaç kare sürer; o sırada okunan 0 gerçek durum sayılmaz. */
  private unmuteAutothrust(): void {
    this.transport.muteAutothrust(null);
    if (this.mute) this.mute.until ??= this.now() + UNMUTE_SETTLE_MS;
  }

  private whenUnmuted(def: ControlDef, action: () => void): void {
    this.muteAfter = this.now() + MUTE_AGAIN_MS;
    this.unmuteAutothrust();
    setTimeout(() => { if (this.defs.get(def.id) === def) action(); }, UNMUTE_SETTLE_MS + 60);
  }
  /** Bu düğme, susturulmuş A/THR'nin düğmesi mi. */
  private drivesMuted({ write }: ControlDef): boolean {
    const engaged = this.mute && this.defs.get(this.profile?.autothrust?.control ?? '')?.write;
    return Boolean(engaged && engaged.to === 'toggle' && write.to === 'pulse' && write.name === engaged.name);
  }

  private atcStatus(): AtcStatus {
    const is = (name: string): boolean => (this.raw.get(name) ?? 0) >= 0.5;
    return { ifr: is(ATC_VARS.ifr), taxi: is(ATC_VARS.taxi), takeoff: is(ATC_VARS.takeoff), landing: is(ATC_VARS.landing),
      runwayHeading: is(ATC_VARS.selected) ? Math.round(this.raw.get(ATC_VARS.heading) ?? 0) : null };
  }

  private interpret({ read }: ControlDef, value: number): number {
    if (read.from !== 'var') return value;
    if (read.equals !== undefined) return Math.abs(value - read.equals) < 0.5 ? 1 : 0;
    return read.also ? Math.max(this.raw.get(read.name) ?? 0, this.raw.get(read.also) ?? 0) : value;
  }

  /** Kol oynatılmadan önce konumu bilinmez; uçağın bildirdiği kademe, ilk eşitlemede iki kolun aynı yerde başlamasını sağlar. */
  private inferLevers(name: string): void {
    for (const { control, read } of this.levers) {
      if ((name !== read.mode && name !== read.climb) || this.leverRaw.has(control.id)) continue;
      const mode = this.raw.get(read.mode);
      const at = mode === 1 ? LEVER.toga : mode === 2 ? LEVER.flex : mode === 4 ? LEVER.idle : this.raw.get(read.climb) ? LEVER.climb : undefined;
      if (at === undefined) this.values.delete(control.id);
      else this.values.set(control.id, at);
    }
  }

  private onInput(name: string, value: number): void {
    for (const c of this.byInput.get(name) ?? []) this.received(c, value);
    const press = this.pressByInput.get(name);
    // İlk okuma turu da buradan geçer; uçak hazır olmadan gelen değerler basış sayılmaz.
    if (press && this.presence.sim === 'ready') this.pressed(press);
  }

  private onSimEvent(name: string, data: number): void {
    const press = this.pressByEvent.get(name);
    if (press && this.presence.sim === 'ready' && (press.group !== ATC_GROUP || this.shareAtc)) this.pressed(press);
    const calibration = this.transport.throttleCalibration();
    for (const { control, read, events } of this.levers) {
      if (!events.includes(name)) continue;
      const known = this.values.get(control.id);
      const before = this.leverRaw.get(control.id) ?? (known === undefined ? undefined : toAxis(known, read.engine, calibration));
      const raw = leverAfter(name, data, before);
      if (raw === undefined) continue;
      this.leverRaw.set(control.id, raw);
      // Rölantiye çekme ve tam güç olayları kademenin kendisidir, eksendeki yeri kalibrasyona bağlı değildir.
      this.received(control, name.endsWith('_CUT') ? LEVER.idle : name.endsWith('_FULL') ? LEVER.toga : toShared(raw, read.engine, calibration));
    }
  }

  private received(c: ControlDef, value: number): void {
    const before = this.values.get(c.id);
    if (c.kind === 'press' || c.kind === 'key') {
      this.values.set(c.id, value);
      if (before === undefined || before >= 0.5 || value < 0.5) return;
      if (c.write.to === 'pulse' && this.isOwnPulse(c.write.name)) return;
      this.pressed(c);
      return;
    }
    this.values.set(c.id, value);
    if (this.usable(c, value)) this.events.change?.(c.id, value);
  }

  /** CoFly'ın karşı taraftan aktardığı basış, uçak tarafından geri bildirildiğinde yeniden paylaşılmaz. */
  private isOwnPulse(name: string): boolean {
    const sentAt = this.ownPulses.get(name);
    this.ownPulses.delete(name);
    return sentAt !== undefined && this.frames - sentAt <= PULSE_FRAMES * 2;
  }

  /** Aynı basış hem değişkenden hem kokpit eventinden görülebilir. */
  private pressed(c: ControlDef): void {
    const now = this.now();
    // CoFly'ın durumu düzeltmek için bastığı düğme pilotun basışı değildir; iletilirse karşı uçak ters duruma geçer.
    if (c.write.to === 'pulse' && now < (this.corrected.get(c.write.name) ?? -Infinity)) return;
    if (now - (this.lastPress.get(c.id) ?? -Infinity) < PRESS_DEDUPE_MS && c.kind !== 'key') return;
    this.lastPress.set(c.id, now);
    this.events.press?.(c.id);
  }

  private gateOpen(c: ControlDef): boolean {
    return !c.gate || Math.abs((this.raw.get(c.gate.name) ?? Number.NaN) - c.gate.equals) < 0.5;
  }
  private usable(c: ControlDef, value: number): boolean {
    if (this.onGround && c.lockedOnGround !== undefined && Math.abs(value - c.lockedOnGround) > c.epsilon) return false;
    return this.gateOpen(c) && (!c.valid || (value >= c.valid[0] && value <= c.valid[1]));
  }
  private gatesChanged(name: string): void {
    for (const c of this.defs.values()) {
      if (c.gate?.name !== name || !this.gateOpen(c)) continue;
      const waiting = this.deferred.get(c.id);
      if (waiting) {
        this.deferred.delete(c.id);
        this.perform(c, waiting.value);
      } else {
        const value = this.values.get(c.id);
        if (value !== undefined && this.usable(c, value)) this.events.change?.(c.id, value);
      }
    }
  }
  private applyDeferred(): void {
    const now = this.now();
    for (const [id, d] of this.deferred) if (now > d.until) this.deferred.delete(id);
  }

  // ---- SimPort ----

  read(id: string): number | undefined {
    const def = this.defs.get(id);
    const value = this.values.get(id);
    return def && value !== undefined && this.usable(def, value) ? value : undefined;
  }

  write(id: string, value: number): void {
    const def = this.defs.get(id);
    if (!def || !Number.isFinite(value)) return;
    if (this.mute && id === this.profile?.autothrust?.control) {
      // Uçak düğmeyi A/THR'nin gerçek durumuna göre işler; susturma kalkmadan basılırsa ters sonuç verir.
      this.whenUnmuted(def, () => this.perform(def, value));
      return;
    }
    if (!this.gateOpen(def)) this.deferred.set(id, { value, until: this.now() + DEFERRED_MS });
    else this.perform(def, value);
  }

  private perform(def: ControlDef, value: number): void {
    const w = def.write;
    const current = this.values.get(def.id);
    const differs = current === undefined || Math.abs(current - value) > def.epsilon;
    switch (w.to) {
      case 'var': this.transport.setVar(w.name, w.unit, value); break;
      case 'input': {
        const scaled = value * (w.scale ?? 1) + (w.offset ?? 0);
        this.transport.setInput(w.name, w.nonZero && Math.abs(scaled) < 1 ? 1 : scaled);
        break;
      }
      case 'event':
        if (def.read.from === 'lever') {
          const raw = toAxis(value, def.read.engine, this.transport.throttleCalibration());
          this.transport.sendEvent(w.name, encode(raw, w.encode), w.index);
          // Kolun yeri uçaktan geri okunamaz; gönderilen konum yeni konum kabul edilir.
          this.leverRaw.set(def.id, raw);
          this.values.set(def.id, value);
        } else this.transport.sendEvent(w.zero && value < 0.5 ? w.zero : w.name, encode(value, w.encode), w.index);
        break;
      case 'toggleEvent': if (differs) this.transport.sendEvent(w.name, 1); break;
      case 'toggle':
        if (!differs) break;
        this.corrected.set(w.name, this.now() + CORRECTION_ECHO_MS);
        this.pulse(w.name);
        break;
      case 'pulse': break;
    }
  }

  mayPress(id: string, from: Presence | undefined): boolean {
    if (this.defs.get(id)?.group !== ATC_GROUP) return true;
    if (!this.shareAtc) return false;
    const same = JSON.stringify(from?.atc ?? null) === JSON.stringify(this.presence.atc);
    if (!same) this.external.problem?.('atc.mismatch', {});
    return same;
  }

  press(id: string): void {
    const def = this.defs.get(id);
    if (def?.write.to === 'event') this.transport.sendEvent(def.write.name, 0);
    if (def?.write.to !== 'pulse') return;
    const { name } = def.write;
    if (this.drivesMuted(def)) return this.whenUnmuted(def, () => this.pulse(name));
    if (!def.lane) return this.pulse(name);
    const lane = this.lanes.get(def.lane);
    if (lane) return void lane.push(def.write.name);
    const queue = [def.write.name];
    this.lanes.set(def.lane, queue);
    this.playLane(def.lane, queue);
  }

  /** Tuşlar farklı değişkenlerdir; aynı karede yazılırlarsa uçak basılış sırasıyla değil kendi tarama sırasıyla işler. */
  private playLane(id: string, queue: string[]): void {
    if (this.lanes.get(id) !== queue) return;
    const next = queue.shift();
    if (next === undefined) this.lanes.delete(id);
    else this.pulse(next, () => this.playLane(id, queue));
  }
  isBusy(lane: string): boolean { return this.lanes.has(lane); }

  /**
   * Uçak basışı işleyince değişkeni kendisi sıfırlar; sayfa yüklenirken bu gecikebilir.
   * O sayfada işlevi olmayan tuşlar ise 1'de kalır, bırakılmazsa sonraki basış fark edilmez.
   */
  private pulse(name: string, done?: () => void): void {
    const queue = this.pulses.get(name);
    if (queue) return void queue.waiting++;
    const state = { waiting: 0, done };
    this.pulses.set(name, state);
    const fire = (): void => {
      if (this.pulses.get(name) !== state) return;
      if ((this.raw.get(name) ?? 0) >= 0.5) {
        // Kokpitte basılı kalmış düğmeye yazılan 1 basış sayılmaz; önce bırakılır.
        this.transport.setVar(name, 'number', 0);
        setTimeout(fire, PULSE_RETRY_MS);
        return;
      }
      this.transport.setVar(name, 'number', 1);
      const started = this.now();
      const sentAt = this.frames;
      this.ownPulses.set(name, sentAt);
      let seen = false;
      const watch = (): void => {
        if (this.pulses.get(name) !== state) return;
        const pressed = (this.raw.get(name) ?? 0) >= 0.5;
        seen ||= pressed;
        const elapsed = this.now() - started;
        if (pressed && elapsed >= PULSE_WAIT_MS) this.transport.setVar(name, 'number', 0);
        // Bir karede gelip geçen basış hiç görülmeyebilir; bu durumda kısa süre beklemek yeterlidir.
        else if (pressed || (!seen && this.frames - sentAt < PULSE_FRAMES && elapsed < PULSE_STALL_MS)) return void setTimeout(watch, PULSE_RETRY_MS);
        if (state.waiting-- > 0) return void setTimeout(fire, PULSE_RETRY_MS);
        this.pulses.delete(name);
        if (state.done) setTimeout(state.done, PULSE_RETRY_MS);
      };
      setTimeout(watch, PULSE_RETRY_MS);
    };
    fire();
  }

  setFollowing(on: boolean, release: Pose | null): void {
    // Serbest bırakmadan önce son hız yazılır; uçak durup düşmek yerine uçuşa devam eder.
    if (!on && release) this.transport.writeMotion(release);
    this.following = on;
    if (!on) this.unmuteAutothrust();
    this.transport.setFrozen(on);
  }
  writePose(pose: Pose): void { this.transport.writeMotion(pose); }
  groundAltitudeFt(): number | null { return this.groundFt; }
  setRemoteAvatar(member: number, pose: AvatarPose | null): void { this.transport.setAvatarObject(member, this.avatarModel, pose); }

  setSeat(seat: Seat, moveCamera: boolean): void {
    this.update({ seat });
    if (moveCamera && this.presence.sim === 'ready') this.transport.setPilotCamera(PILOT_CAMERA[seat]);
  }
  bindPushToTalk(input: string | null): void { this.transport.bindPushToTalk(input); }
}

function encode(value: number, how: Extract<Write, { to: 'event' }>['encode'] = 'plain'): number {
  if (how === 'bcd16') return Number.parseInt(String(Math.round(value)).padStart(4, '0'), 16);
  if (how === 'kohlsman') return Math.round(value * 16);
  if (how === 'hertz') return Math.round(value * 1e6);
  if (how === 'axis16k') return leverToAxis(value);
  if (how === 'position16k') return Math.round(Math.min(1, Math.max(0, value)) * 16384);
  return Math.round(value);
}
