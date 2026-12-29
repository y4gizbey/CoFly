import type { AvatarPose, Pose } from '@cofly/protocol';
import { a320neoV2 } from './a320neoV2.js';
import { leverToAxis } from './thrustLever.js';
import { DEFAULT_CALIBRATION, LEVER, toShared, type ThrottleCalibration } from './throttleCalibration.js';
import type { RawMotion, SimTransport, TransportEvents, WatchedVar } from './transport.js';

const FRAME_MS = 16;
const MOMENTARY = /_COMMAND$|_BUTTON$|^L:PUSH_ECAM_|^L:INI_MCDU[12]_|_command$|_CMD$/;

/**
 * Yalnızca testler ve yerel çift örnek için sahte A320neo V2. Gerçek uçakta ölçülen tepkileri taklit eder:
 * komut değişkenleri kendiliğinden sıfırlanır, gaz kolu yazma ölçeği okumadan farklıdır.
 */
export class MockTransport implements SimTransport {
  events: Partial<TransportEvents> = {};
  readonly vars = new Map<string, number>();
  readonly inputs = new Map<string, number>();
  readonly keys: string[] = [];
  readonly atcKeys: string[] = [];
  /** Uçak aynı karede gelen MCDU tuşlarını basılış sırasıyla değil kendi sırasıyla işler; testler bunun hiç yaşanmadığını denetler. */
  overlappingKeys = 0;
  readonly avatars = new Map<number, AvatarPose>();
  frozen = false;
  cameraOption = 2;
  cameraState = 2;
  walking: AvatarPose | null = null;
  groundFt = 397;
  title = 'A320neo V2';
  /** Uçağın bu bilgisayardaki gaz aralıkları. */
  calibration: ThrottleCalibration = DEFAULT_CALIBRATION;
  /** false: CoFly açıldığında uçak zaten yüklüydü. */
  loadedFresh = true;
  /** Yazılan değeri yok sayan değişkenler; uçağın reddettiği durumları denemek için. */
  readonly stuck = new Set<string>();
  motion: RawMotion = {
    time: 0, lat: 38.2977, lon: 27.1486, altFt: 405, aglFt: 8, pitchDeg: -0.3, bankDeg: 0, headingDeg: 160,
    velX: 0, velY: 0, velZ: 0, rotX: 0, rotY: 0, rotZ: 0, elevator: 0, aileron: 0, rudder: 0, throttle1: 0, throttle2: 0, onGround: true,
  };
  written: { at: number; pose: Pose }[] = [];
  private watched: WatchedVar[] = [];
  private dirty = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    for (const n of [1, 2]) this.inputs.set(`ENGINE_THROTTLE_${n}`, 100 / 6);
    this.vars.set('KOHLSMAN SETTING MB:1', 1013.25).set('KOHLSMAN SETTING MB:2', 1013.25).set('TRANSPONDER CODE:1', 2000);
    this.vars.set('L:ini_airspeed_dial', 100).set('L:ini_heading_dial', 251).set('L:ini_altitude_dial', 100).set('L:ini_gear_handle_status', 1).set('BRAKE PARKING POSITION', 1);
  }

  start(): void {
    this.events.link?.(true);
    this.load(this.title, this.loadedFresh);
    this.timer = setInterval(() => this.tick(), FRAME_MS);
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.events.link?.(false);
  }
  load(title: string, fresh = true): void {
    this.title = title;
    this.keys.length = 0;
    this.events.loaded?.({ title, model: 'ATCCOM.AC_MODEL_A20N.0.text', version: 'mock' }, fresh);
  }

  /** Uçağın kendisi bırakmadığı düğmeler. */
  readonly latched = new Set<string>();

  private tick(): void {
    const now = performance.now();
    if (!this.frozen && this.motion.velZ > 0) {
      const feet = this.motion.velZ * (FRAME_MS / 1000);
      const heading = (this.motion.headingDeg * Math.PI) / 180;
      this.motion.lat += (feet * Math.cos(heading)) / 364567;
      this.motion.lon += (feet * Math.sin(heading)) / (364567 * Math.cos((this.motion.lat * Math.PI) / 180));
      this.motion.altFt += this.motion.velY * (FRAME_MS / 1000);
    }
    this.motion.time = now;
    if (this.vars.get('SIM ON GROUND') !== Number(this.motion.onGround)) this.put('SIM ON GROUND', Number(this.motion.onGround));
    this.motion.aglFt = this.motion.altFt - this.groundFt;
    this.events.frame?.({ motion: { ...this.motion }, groundFt: this.groundFt, cameraState: this.cameraState, avatar: this.walking !== null });
    if (this.walking) this.events.avatar?.(this.walking);
    const dirty = this.dirty;
    this.dirty = new Set();
    this.watched.forEach((w, i) => { if (dirty.has(w.name)) this.events.value?.(i, this.vars.get(w.name) ?? 0); });
    for (const name of dirty) if (MOMENTARY.test(name) && !this.latched.has(name) && (this.vars.get(name) ?? 0) !== 0) this.react(name);
  }

  /** Komut değişkeninin uçakta doğurduğu sonuç; ardından değişken sıfırlanır. */
  private react(name: string): void {
    if (/^L:INI_MCDU/.test(name) && [...this.vars].some(([other, v]) => other !== name && v !== 0 && other.startsWith(name.slice(0, 12)))) this.overlappingKeys++;
    this.put(name, 0);
    const mcdu = /^L:INI_MCDU([12])_(\w+)$/.exec(name);
    if (mcdu) this.keys.push(`${mcdu[1]}:${mcdu[2]}`);
    const flip = (v: string): void => this.put(v, this.vars.get(v) ? 0 : 1);
    const autopilot = /^L:INI_AP([12])_BUTTON$/.exec(name);
    if (autopilot) {
      flip(`L:ini_ap${autopilot[1]}_on`);
      // Uçak, APPR kurulu değilken aynı anda tek otopiloti devrede tutar.
      if (this.vars.get(`L:ini_ap${autopilot[1]}_on`) && !this.vars.get('L:ini_approach_button')) this.put(`L:ini_ap${autopilot[1] === '1' ? 2 : 1}_on`, 0);
    }
    else if (name === 'L:AP8_BUTTON') flip('L:ini_autothrottle_armed');
    else if (name === 'L:AP6_BUTTON') flip('L:ini_localizer_button');
    else if (name === 'L:AP7_BUTTON') flip('L:ini_approach_button');
    else if (name === 'L:INI_FCU_HDG_VS_COMMAND') flip('L:ini_track_fpa_state');
    else if (name === 'L:INI_CABIN_MAN_PRESS_BUTTON') flip('L:ini_cabin_man_press');
    else if (name === 'L:INI_SPD_MACH_BUTTON') {
      flip('L:ini_airspeed_is_mach');
      this.put('L:ini_airspeed_dial', this.vars.get('L:ini_airspeed_is_mach') ? 0.4 : 250);
    }
  }

  private put(name: string, value: number): void {
    this.vars.set(name, value);
    this.dirty.add(name);
  }

  /** Pilotun kokpitte bir şeyi elle değiştirmesi. */
  user(name: string, value: number): void { this.put(name, value); }
  userInput(name: string, value: number): void {
    const engine = /^ENGINE_THROTTLE_([12])$/.exec(name)?.[1];
    if (engine) {
      // Gerçek uçakta olduğu gibi kolun yeri yalnızca olaydan anlaşılır.
      this.moveLever(Number(engine), value);
      this.events.simEvent?.(`THROTTLE${engine}_AXIS_SET_EX1`, leverToAxis(value));
      return;
    }
    this.inputs.set(name, value);
    this.events.input?.(name, value);
  }

  /** Kolun yeri bu bilgisayarın eksen yüzdesidir; hangi kademe olduğuna uçak kendi aralıklarına göre karar verir. */
  private moveLever(engine: number, axis: number): void {
    this.inputs.set(`ENGINE_THROTTLE_${engine}`, axis);
    const at = toShared(axis, engine, this.calibration);
    const within = (stop: number): boolean => Math.abs(at - stop) <= 2.5;
    this.put(`L:ini_engine${engine}_mode`, this.reverse ? 5 : within(LEVER.toga) ? 1 : within(LEVER.flex) ? 2 : at <= LEVER.idle + 2.5 ? 4 : 3);
    this.put('L:ini_lever_in_cl', within(LEVER.climb) ? 1 : 0);
  }
  reverse = false;
  toggleReverse(): void {
    this.reverse = !this.reverse;
    for (const n of [1, 2]) this.put(`L:ini_engine${n}_mode`, this.reverse ? 5 : 4);
  }

  observe(): void {}
  watch(vars: WatchedVar[]): void {
    this.watched = vars;
    for (const v of vars) this.dirty.add(v.name);
    for (const [name, value] of this.inputs) this.events.input?.(name, value);
  }
  setVar(name: string, _unit: string, value: number): void { if (!this.stuck.has(name)) this.put(name, value); }
  sendEvent(name: string, value: number, index = 0): void {
    if (name === 'KOHLSMAN_SET') this.put(`KOHLSMAN SETTING MB:${index}`, value / 16);
    else if (name === 'XPNDR_SET') this.put('TRANSPONDER CODE:1', Number(value.toString(16)));
    else if (name === 'TOGGLE_EXTERNAL_POWER') this.put('EXTERNAL POWER ON:1', this.vars.get('EXTERNAL POWER ON:1') ? 0 : 1);
    else if (name === 'GEAR_UP' || name === 'GEAR_DOWN') this.put('L:ini_gear_handle_status', name === 'GEAR_DOWN' ? 1 : 0);
    else if (/^THROTTLE[12]_AXIS_SET_EX1$/.test(name)) this.moveLever(Number(name[8]), (value + 16384) / 327.68);
    else if (name === 'THROTTLE_REVERSE_THRUST_TOGGLE') this.toggleReverse();
    else if (name.startsWith('ATC_MENU_')) this.atcKeys.push(name);
    else if (name === 'PARKING_BRAKE_SET') this.put('BRAKE PARKING POSITION', value);
    else if (name === 'SPOILERS_ARM_SET') this.put('L:ini_spoilers_armed', value);
    else if (name === 'SPOILERS_SET') {
      this.put('L:ini_spoilers_handle_position', value / 16384);
      if (value > 0) this.put('L:ini_spoilers_armed', 0);
    } else if (/^COM\d?_(STBY_)?RADIO_SET_HZ$/.test(name)) {
      this.put(`COM ${name.includes('STBY') ? 'STANDBY' : 'ACTIVE'} FREQUENCY:${/^COM(\d)/.exec(name)?.[1] ?? 1}`, value / 1e6);
    }
  }
  setInput(name: string, value: number): void {
    if (this.stuck.has(name)) return;
    this.userInput(name, value);
    const mirror = MIRROR[name];
    if (mirror) this.put(mirror.variable, (value - mirror.offset) / mirror.scale);
  }
  setFrozen(frozen: boolean): void {
    this.frozen = frozen;
    if (!frozen) this.muteAutothrust(null);
  }
  private muted: { name: string; value: number } | null = null;
  /** Gerçek uçak gibi: susturulan değişken 0 okunur, bırakılınca uçağın iç durumundaki değer geri gelir. */
  muteAutothrust(name: string | null): void {
    if (this.muted?.name === name || (!name && !this.muted)) return;
    if (this.muted) this.put(this.muted.name, this.muted.value);
    this.muted = name ? { name, value: this.vars.get(name) ?? 0 } : null;
    if (name) this.put(name, 0);
  }
  get autothrustMuted(): boolean { return this.muted !== null; }
  writeMotion(pose: Pose): void {
    const { epoch: _epoch, seq: _seq, ...motion } = pose;
    this.motion = { ...this.motion, ...motion };
    this.written.push({ at: performance.now(), pose });
    if (this.written.length > 2000) this.written.shift();
  }
  setPilotCamera(option: number): void { this.cameraOption = option; }
  setAvatarObject(key: number, title: string, pose: AvatarPose | null): void {
    if (pose && title) this.avatars.set(key, pose);
    else this.avatars.delete(key);
  }
  bindPushToTalk(): void {}
  throttleCalibration(): ThrottleCalibration { return this.calibration; }
}

/** Seçici yazıldığında uçağın güncellediği değişken; profilden türetilir ki ikisi ayrışmasın. */
const MIRROR: Record<string, { variable: string; scale: number; offset: number }> = Object.fromEntries(a320neoV2.controls.flatMap((c) =>
  (c.write.to === 'input' && c.read.from === 'var' ? [[c.write.name, { variable: c.read.name, scale: c.write.scale ?? 1, offset: c.write.offset ?? 0 }]] : [])));
