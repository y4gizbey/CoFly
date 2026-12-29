import { isPlausiblePose, type AvatarPose, type Pose } from '@cofly/protocol';
import * as sc from 'node-simconnect';
import { calibrationReader } from './throttleCalibration.js';
import type { RawFrame, SimIdentity, SimTransport, TransportEvents, WatchedVar } from './transport.js';

const RETRY_MS = 5000;
const USER = sc.SimConnectConstants.OBJECT_ID_USER;
const CHUNK = 200;
const GROUP_PRIORITY = 1;
const DEF_IDENTITY = 1;
const DEF_FRAME = 2;
const DEF_MOTION = 3;
const DEF_AVATAR_READ = 4;
const DEF_AVATAR_WRITE = 5;
const REQ_INPUTS = 6;
const DEF_POWER = 7;
const WATCH_BASE = 100;
const DYNAMIC_BASE = 1000;
const INPUT_REQUEST_BASE = 100_000;
const EV_PAUSE = 1;
const EV_LOADED = 2;
const EV_PTT_DOWN = 3;
const EV_PTT_UP = 4;
const EV_SECOND = 5;
const PTT_GROUP = 1;
const OBSERVE_GROUP = 2;
const OWN_EVENT_MS = 1000;

const MOTION: [string, string][] = [
  ['PLANE LATITUDE', 'degrees'], ['PLANE LONGITUDE', 'degrees'], ['PLANE ALTITUDE', 'feet'],
  ['PLANE PITCH DEGREES', 'degrees'], ['PLANE BANK DEGREES', 'degrees'], ['PLANE HEADING DEGREES TRUE', 'degrees'],
  ['VELOCITY BODY X', 'feet per second'], ['VELOCITY BODY Y', 'feet per second'], ['VELOCITY BODY Z', 'feet per second'],
  ['ROTATION VELOCITY BODY X', 'radians per second'], ['ROTATION VELOCITY BODY Y', 'radians per second'], ['ROTATION VELOCITY BODY Z', 'radians per second'],
  ['ELEVATOR POSITION', 'position'], ['AILERON POSITION', 'position'], ['RUDDER POSITION', 'position'],
];
/** Motorun aldığı güç komutu. Takip eden uçakta sürekli yazılınca uçağın kendi FADEC komutunun yerine geçer; N1, N2, EGT ve yakıt akışı motor modelinden çıkar. */
const POWER: [string, string][] = [
  ['GENERAL ENG THROTTLE LEVER POSITION:1', 'percent over 100'], ['GENERAL ENG THROTTLE LEVER POSITION:2', 'percent over 100'],
];
/** Karenin başında yazılan güç, uçağın o karedeki kendi komutuyla ezilir. Kareden bağımsız ve daha sık yazım, komutu uçaktan sonraya da denk getirir. */
const POWER_INTERVAL_MS = 8;
const FRAME_EXTRA: [string, string][] = [
  ['PLANE ALT ABOVE GROUND', 'feet'], ['GROUND ALTITUDE', 'feet'], ['SIM ON GROUND', 'bool'], ['CAMERA STATE', 'number'], ['IS AVATAR', 'bool'],
];
const AVATAR: [string, string][] = [
  ['PLANE LATITUDE', 'degrees'], ['PLANE LONGITUDE', 'degrees'], ['PLANE ALTITUDE', 'feet'], ['PLANE HEADING DEGREES TRUE', 'degrees'],
];
const FREEZE_EVENTS = ['FREEZE_LATITUDE_LONGITUDE_SET', 'FREEZE_ALTITUDE_SET', 'FREEZE_ATTITUDE_SET'];

interface AvatarObject { objectId: number | null; title: string; pending: AvatarPose | null }

export class SimConnectTransport implements SimTransport {
  events: Partial<TransportEvents> = {};
  private handle: sc.SimConnectConnection | null = null;
  private running = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private nextId = DYNAMIC_BASE;
  private readonly writers = new Map<string, number>();
  private readonly eventIds = new Map<string, number>();
  private readonly observed = new Map<number, string>();
  /** İzlenen olaylardan CoFly'ın kendi gönderdikleri; SimConnect bunları da geri bildirir. */
  private ownEvents: { id: number; data: number; until: number }[] = [];
  private readonly inputHash = new Map<string, bigint>();
  private readonly inputName = new Map<bigint, string>();
  private readonly avatars = new Map<number, AvatarObject>();
  private readonly avatarRequests = new Map<number, number>();
  private readonly sent = new Map<number, string>();
  private watched: WatchedVar[] = [];
  private watchChunks = 0;
  private identity: SimIdentity | null = null;
  private reload = false;
  private inputStable = 0;
  private inputTimer: ReturnType<typeof setTimeout> | null = null;
  private pttInput: string | null = null;
  private version = '';
  private power: [number, number] | null = null;
  private muted: string | null = null;
  private powerTimer: ReturnType<typeof setInterval> | null = null;
  readonly throttleCalibration = calibrationReader();

  constructor(private readonly appName = 'CoFly') {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.connect();
  }
  stop(): void {
    this.running = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const handle = this.handle;
    if (handle) {
      for (const key of [...this.avatars.keys()]) this.setAvatarObject(key, '', null);
      this.dropped();
      handle.close();
    }
  }

  private async connect(): Promise<void> {
    if (!this.running) return;
    try {
      const { recvOpen, handle } = await sc.open(this.appName, sc.Protocol.SunRise);
      if (!this.running) return handle.close();
      this.version = `${recvOpen.applicationVersionMajor}.${recvOpen.applicationVersionMinor}.${recvOpen.applicationBuildMajor}`;
      this.attach(handle);
    } catch {
      this.scheduleRetry();
    }
  }
  private scheduleRetry(): void {
    if (this.running) this.retry = setTimeout(() => void this.connect(), RETRY_MS);
  }

  private attach(handle: sc.SimConnectConnection): void {
    this.handle = handle;
    const lost = (): void => {
      if (this.handle !== handle) return;
      this.dropped();
      this.scheduleRetry();
    };
    handle.on('quit', lost);
    handle.on('close', lost);
    handle.on('error', lost);
    handle.on('exception', (e) => {
      const what = this.sent.get(e.sendId);
      if (what) this.events.problem?.('sim.rejected', { what, code: e.exception });
    });
    handle.on('simObjectData', (r) => this.onData(r));
    handle.on('event', (r) => this.onEvent(r.clientEventId, r.data));
    handle.on('eventEx1', (r) => this.onEvent(r.clientEventId, r.data[0]));
    handle.on('eventFilename', (r) => { if (r.clientEventId === EV_LOADED) this.reloaded(); });
    handle.on('assignedObjectID', (r) => this.onAvatarCreated(r.requestID, r.objectID));
    handle.on('inputEventsList', (r) => {
      for (const d of r.inputEventDescriptors) {
        this.inputHash.set(d.name, d.inputEventIdHash);
        this.inputName.set(d.inputEventIdHash, d.name);
      }
    });
    handle.on('subscribeInputEvent', (r) => {
      const name = this.inputName.get(r.inputEventIdHash);
      if (name && typeof r.value === 'number') this.events.input?.(name, r.value);
    });
    handle.on('getInputEvent', (r) => {
      const name = [...this.inputHash.keys()][r.requestID - INPUT_REQUEST_BASE];
      if (name && typeof r.value === 'number') this.events.input?.(name, r.value);
    });

    const f64 = sc.SimConnectDataType.FLOAT64;
    handle.addToDataDefinition(DEF_IDENTITY, 'TITLE', null, sc.SimConnectDataType.STRING256);
    handle.addToDataDefinition(DEF_IDENTITY, 'ATC MODEL', null, sc.SimConnectDataType.STRING256);
    for (const [n, u] of [...MOTION, ...POWER, ...FRAME_EXTRA]) handle.addToDataDefinition(DEF_FRAME, n, u, f64);
    for (const [n, u] of MOTION) handle.addToDataDefinition(DEF_MOTION, n, u, f64);
    for (const [n, u] of POWER) handle.addToDataDefinition(DEF_POWER, n, u, f64);
    for (const [n, u] of [...AVATAR, ['SIM ON GROUND', 'bool'] as [string, string]]) handle.addToDataDefinition(DEF_AVATAR_READ, n, u, f64);
    for (const [n, u] of AVATAR) handle.addToDataDefinition(DEF_AVATAR_WRITE, n, u, f64);
    handle.subscribeToSystemEvent(EV_PAUSE, 'Pause_EX1');
    handle.subscribeToSystemEvent(EV_LOADED, 'AircraftLoaded');
    handle.subscribeToSystemEvent(EV_SECOND, '4sec');
    handle.requestDataOnSimObject(DEF_FRAME, DEF_FRAME, USER, sc.SimConnectPeriod.VISUAL_FRAME);
    this.applyPushToTalk();
    this.events.link?.(true);
    this.requestIdentity();
  }

  private dropped(): void {
    this.holdPower(false);
    this.handle = null;
    this.identity = null;
    this.reload = false;
    this.watchChunks = 0;
    this.nextId = DYNAMIC_BASE;
    if (this.inputTimer) clearTimeout(this.inputTimer);
    for (const map of [this.writers, this.eventIds, this.observed, this.inputHash, this.inputName, this.avatars, this.avatarRequests, this.sent]) map.clear();
    this.ownEvents = [];
    this.events.link?.(false);
  }

  /** Aynı uçak yeniden yüklenince adı değişmez; bildirim ayrıca tutulur. */
  private reloaded(): void {
    this.reload = true;
    this.requestIdentity();
  }
  private requestIdentity(): void {
    this.handle?.requestDataOnSimObject(DEF_IDENTITY, DEF_IDENTITY, USER, sc.SimConnectPeriod.ONCE);
  }

  private onEvent(id: number, data: number): void {
    if (id === EV_PAUSE) this.events.paused?.(data !== 0);
    else if (id === EV_PTT_DOWN) this.events.pushToTalk?.(true);
    else if (id === EV_PTT_UP) this.events.pushToTalk?.(false);
    // AircraftLoaded her yükleme yolunda gelmediği için kimlik seyrek aralıklarla da denetlenir.
    else if (id === EV_SECOND) this.requestIdentity();
    else if (id === EV_LOADED) this.reloaded();
    else {
      const name = this.observed.get(id);
      if (name && !this.isOwn(id, data | 0)) this.events.simEvent?.(name, data | 0);
    }
  }

  private isOwn(id: number, data: number): boolean {
    const now = performance.now();
    this.ownEvents = this.ownEvents.filter((e) => e.until > now);
    const at = this.ownEvents.findIndex((e) => e.id === id && e.data === data);
    if (at >= 0) this.ownEvents.splice(at, 1);
    return at >= 0;
  }

  private onData(r: sc.RecvSimObjectData): void {
    const { data } = r;
    if (r.requestID === DEF_FRAME) this.onFrame(data);
    else if (r.requestID === DEF_IDENTITY) {
      const next: SimIdentity = { title: data.readString256(), model: data.readString256(), version: this.version };
      if (!next.title || (!this.reload && this.identity?.title === next.title && this.identity.model === next.model)) return;
      const fresh = this.reload || this.identity !== null;
      this.reload = false;
      this.identity = next;
      this.loadInputs(() => this.events.loaded?.(next, fresh));
    } else if (r.requestID === DEF_AVATAR_READ) {
      const [lat, lon, altFt, headingDeg, ground] = [0, 0, 0, 0, 0].map(() => data.readFloat64());
      this.events.avatar?.({ active: true, lat, lon, altFt, headingDeg, onGround: ground !== 0 });
    } else if (r.requestID >= WATCH_BASE && r.requestID < DYNAMIC_BASE) {
      for (let i = 0; i < r.defineCount; i++) this.events.value?.(data.readInt32(), data.readFloat64());
    }
  }

  private onFrame(d: sc.RawBuffer): void {
    const v = [...MOTION, ...POWER, ...FRAME_EXTRA].map(() => d.readFloat64());
    const frame: RawFrame = {
      motion: {
        time: performance.now(), lat: v[0], lon: v[1], altFt: v[2], pitchDeg: v[3], bankDeg: v[4], headingDeg: v[5],
        velX: v[6], velY: v[7], velZ: v[8], rotX: v[9], rotY: v[10], rotZ: v[11], elevator: v[12], aileron: v[13], rudder: v[14],
        throttle1: v[15], throttle2: v[16], aglFt: v[17], onGround: v[19] !== 0,
      },
      groundFt: v[18], cameraState: v[20], avatar: v[21] !== 0,
    };
    this.events.frame?.(frame);
    if (frame.avatar) this.handle?.requestDataOnSimObjectType(DEF_AVATAR_READ, DEF_AVATAR_READ, 0, sc.SimObjectType.USER_AVATAR);
  }

  /** Uçak yüklenirken kokpit eventleri parça parça oluşur; sayı sabitlenince hazır kabul edilir. */
  private loadInputs(done: () => void): void {
    const handle = this.handle;
    if (!handle) return;
    if (this.inputTimer) clearTimeout(this.inputTimer);
    this.inputHash.clear();
    this.inputName.clear();
    this.inputStable = 0;
    let previous = -1;
    let rounds = 0;
    const poll = (): void => {
      if (this.handle !== handle) return;
      const count = this.inputHash.size;
      this.inputStable = count > 0 && count === previous ? this.inputStable + 1 : 0;
      previous = count;
      if (this.inputStable >= 2 || ++rounds > 30) {
        handle.subscribeInputEvent(0n);
        done();
        return;
      }
      handle.enumerateInputEvents(REQ_INPUTS);
      this.inputTimer = setTimeout(poll, 1000);
    };
    poll();
  }

  watch(vars: WatchedVar[]): void {
    const handle = this.handle;
    this.watched = vars;
    if (!handle) return;
    for (let c = 0; c < this.watchChunks; c++) {
      handle.requestDataOnSimObject(WATCH_BASE + c, WATCH_BASE + c, USER, sc.SimConnectPeriod.NEVER);
      handle.clearDataDefinition(WATCH_BASE + c);
    }
    this.watchChunks = Math.ceil(vars.length / CHUNK);
    const flags = sc.DataRequestFlag.DATA_REQUEST_FLAG_CHANGED | sc.DataRequestFlag.DATA_REQUEST_FLAG_TAGGED;
    vars.forEach((v, i) => {
      const id = handle.addToDataDefinition(WATCH_BASE + Math.floor(i / CHUNK), v.name, v.unit, sc.SimConnectDataType.FLOAT64, v.epsilon, i);
      this.remember(id, v.name);
    });
    for (let c = 0; c < this.watchChunks; c++) handle.requestDataOnSimObject(WATCH_BASE + c, WATCH_BASE + c, USER, sc.SimConnectPeriod.VISUAL_FRAME, flags);
    [...this.inputHash.values()].forEach((hash, i) => handle.getInputEvent(INPUT_REQUEST_BASE + i, hash));
  }

  observe(events: string[]): void {
    const handle = this.handle;
    if (!handle) return;
    const known = new Set(this.observed.values());
    for (const name of events) {
      if (known.has(name)) continue;
      const id = this.nextId++;
      this.observed.set(id, name);
      // Aynı olay ikinci bir kimliğe bağlanırsa SimConnect başkalarının gönderdiklerini bildirmeyi bırakıyor; gönderim de bu kimliği kullanır.
      this.eventIds.set(name, id);
      this.remember(handle.mapClientEventToSimEvent(id, name), name);
      handle.addClientEventToNotificationGroup(OBSERVE_GROUP, id, false);
    }
    handle.setNotificationGroupPriority(OBSERVE_GROUP, GROUP_PRIORITY);
  }

  private remember(sendId: number, what: string): void {
    this.sent.set(sendId, what);
    if (this.sent.size > 3000) this.sent.delete(this.sent.keys().next().value!);
  }

  setVar(name: string, unit: string, value: number): void {
    const handle = this.handle;
    if (!handle || !Number.isFinite(value)) return;
    const key = `${name}|${unit}`;
    let def = this.writers.get(key);
    if (def === undefined) {
      def = this.nextId++;
      this.writers.set(key, def);
      this.remember(handle.addToDataDefinition(def, name, unit, sc.SimConnectDataType.FLOAT64), name);
    }
    this.remember(handle.setDataOnSimObject(def, USER, floats([value])), name);
  }

  sendEvent(name: string, value: number, index = 0): void {
    const handle = this.handle;
    if (!handle) return;
    let id = this.eventIds.get(name);
    if (id === undefined) {
      id = this.nextId++;
      this.eventIds.set(name, id);
      this.remember(handle.mapClientEventToSimEvent(id, name), name);
    }
    if (this.observed.has(id)) this.ownEvents.push({ id, data: value | 0, until: performance.now() + OWN_EVENT_MS });
    // Uçak, spoiler ve flap olaylarını yalnızca klasik paketten dinler; EX1 yalnızca ikinci parametre gerektiğinde kullanılır.
    const flag = sc.EventFlag.EVENT_FLAG_GROUPID_IS_PRIORITY;
    this.remember(index === 0
      ? handle.transmitClientEvent(USER, id, value >>> 0, GROUP_PRIORITY, flag)
      : handle.transmitClientEventEx(USER, id, GROUP_PRIORITY, flag, value >>> 0, index), name);
  }

  setInput(name: string, value: number): void {
    const hash = this.inputHash.get(name);
    if (hash === undefined || !this.handle) return;
    this.remember(this.handle.setInputEvent(hash, value), name);
  }

  setFrozen(frozen: boolean): void {
    for (const name of FREEZE_EVENTS) this.sendEvent(name, frozen ? 1 : 0);
    this.holdPower(frozen);
  }

  /** Takip sürdükçe motorlara tek komut gider: uçuran uçağınki. Takip bitince uçağın kendi kolu ve A/THR'si yeniden geçerli olur. */
  private holdPower(on: boolean): void {
    if (this.powerTimer) clearInterval(this.powerTimer);
    this.powerTimer = null;
    this.power = null;
    if (!on) this.muted = null;
    if (on) this.powerTimer = setInterval(() => {
      if (this.muted) this.setVar(this.muted, 'number', 0);
      if (this.power) this.handle?.setDataOnSimObject(DEF_POWER, USER, floats(this.power));
    }, POWER_INTERVAL_MS);
  }
  muteAutothrust(name: string | null): void { this.muted = name; }

  writeMotion(p: Pose): void {
    if (!this.handle || !isPlausiblePose(p)) return;
    this.handle.setDataOnSimObject(DEF_MOTION, USER, floats([
      p.lat, p.lon, p.altFt, p.pitchDeg, p.bankDeg, p.headingDeg, p.velX, p.velY, p.velZ, p.rotX, p.rotY, p.rotZ, p.elevator, p.aileron, p.rudder,
    ]));
    if (this.powerTimer) this.power = [p.throttle1, p.throttle2];
  }

  setPilotCamera(option: number): void {
    this.setVar('CAMERA VIEW TYPE AND INDEX:0', 'number', 1);
    this.setVar('CAMERA VIEW TYPE AND INDEX:1', 'number', option);
  }

  // ---- Diğer pilotun uçak dışındaki temsili ----

  setAvatarObject(key: number, title: string, pose: AvatarPose | null): void {
    const handle = this.handle;
    if (!handle) return;
    const existing = this.avatars.get(key);
    if (!pose || !title) {
      if (!existing) return;
      this.avatars.delete(key);
      if (existing.objectId !== null) handle.aIRemoveObject(existing.objectId, this.nextId++);
      return;
    }
    if (existing) {
      if (existing.objectId === null) existing.pending = pose;
      else handle.setDataOnSimObject(DEF_AVATAR_WRITE, existing.objectId, floats([pose.lat, pose.lon, pose.altFt, pose.headingDeg]));
      return;
    }
    const at = new sc.InitPosition();
    Object.assign(at, { latitude: pose.lat, longitude: pose.lon, altitude: pose.altFt, heading: pose.headingDeg, onGround: pose.onGround });
    const request = this.nextId++;
    this.avatars.set(key, { objectId: null, title, pending: pose });
    this.avatarRequests.set(request, key);
    this.remember(handle.aICreateSimulatedObjectEx1(title, '', at, request), title);
  }

  private onAvatarCreated(request: number, objectId: number): void {
    const key = this.avatarRequests.get(request);
    this.avatarRequests.delete(request);
    if (key === undefined) return;
    const avatar = this.avatars.get(key);
    // Nesne oluşurken pilot kokpite döndüyse artık istenmiyor demektir.
    if (!avatar) return void this.handle?.aIRemoveObject(objectId, this.nextId++);
    avatar.objectId = objectId;
    this.handle?.aIReleaseControl(objectId, this.nextId++);
  }

  // ---- Bas konuş ----

  bindPushToTalk(input: string | null): void {
    this.pttInput = input;
    this.applyPushToTalk();
  }
  private applyPushToTalk(): void {
    const handle = this.handle;
    if (!handle) return;
    handle.setInputGroupState(PTT_GROUP, false);
    handle.clearInputGroup(PTT_GROUP);
    if (!this.pttInput) return;
    if (!this.eventIds.has('ptt')) {
      this.eventIds.set('ptt', EV_PTT_DOWN);
      for (const id of [EV_PTT_DOWN, EV_PTT_UP]) {
        handle.mapClientEventToSimEvent(id);
        handle.addClientEventToNotificationGroup(PTT_GROUP, id, false);
      }
      handle.setNotificationGroupPriority(PTT_GROUP, sc.NotificationPriority.HIGHEST);
    }
    this.remember(handle.mapInputEventToClientEventEx1(PTT_GROUP, this.pttInput, EV_PTT_DOWN, 1, EV_PTT_UP, 0, false), this.pttInput);
    handle.setInputGroupPriority(PTT_GROUP, sc.NotificationPriority.HIGHEST);
    handle.setInputGroupState(PTT_GROUP, true);
  }
}

function floats(values: number[]): { buffer: sc.RawBuffer; arrayCount: number; tagged: boolean } {
  const buffer = new sc.RawBuffer(values.length * 8);
  for (const value of values) buffer.writeFloat64(value);
  return { buffer, arrayCount: 0, tagged: false };
}
