// Konum olarak yazılamayan kontrolleri (basış, MCDU tuşu, otopilot kipleri, Mach ve track kadranı) gerçek uçak ↔ sahte uçak oturumunda iki yönde dener.
// Kullanım: node tools/real-sim-modes.mjs [adım adları]   Adımlar: keys calls warning dials ap approach athr loc gear thrust levers apu pressure fire following
// athr, loc ve gear yalnızca havada denenebilir.
import { CoFlyEngine } from '../packages/cofly-engine/dist/index.js';
import { MockTransport, SimAdapter, SimConnectTransport } from '../packages/cofly-simbridge/dist/index.js';

const steps = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => {
  const start = performance.now();
  while (performance.now() - start < ms) {
    if (check()) return Math.round(performance.now() - start);
    await sleep(5);
  }
  return null;
};
const real = new SimAdapter(new SimConnectTransport('CoFly Mode Test'));
const mockSim = new MockTransport();
const mock = new SimAdapter(mockSim);
const hand = new SimConnectTransport('CoFly Cockpit Hand');
const options = { appVersion: 'test', relayUrl: null, p2p: false, discoveryPort: 48997 };
const A = new CoFlyEngine({ port: real, ...options });
const B = new CoFlyEngine({ port: mock, ...options });

// Kokpitteki eli temsil eden bağlantı aynı zamanda sonucu CoFly'dan bağımsız okur.
const WATCH = ['L:ini_ap1_on', 'L:ini_ap2_on', 'L:ini_autothrottle_armed', 'L:ini_localizer_button', 'L:ini_approach_button', 'L:ini_airspeed_is_mach',
  'L:ini_track_fpa_state', 'L:ini_master_warning_capt_top', 'L:INI_CALL_ALL_BUTTON', 'L:INI_CALL_FWD_BUTTON',
  'L:ini_apu_run', 'L:ini_apu_n1', 'L:ini_apu_flap_percent', 'GENERAL ENG COMBUSTION:1', 'GENERAL ENG COMBUSTION:2', 'L:ini_engine1_tla_n1', 'L:ini_engine2_tla_n1', 'L:INI_MCDU1_LSK2R', 'L:INI_MCDU1_LSK3R', 'L:INI_MCDU2_LSK2R', 'L:INI_MCDU2_LSK3L'];
const seen = new Map();
const highs = new Map();
let handReady = false;
let motion = null;
hand.events = {
  loaded: () => { handReady = true; hand.watch(WATCH.map((name) => ({ name, unit: 'number', epsilon: 0.01 }))); },
  value: (i, v) => { if (process.env.TRACE) console.log(Math.round(performance.now()), WATCH[i], v); seen.set(WATCH[i], v); if (v >= 0.5) highs.set(WATCH[i], (highs.get(WATCH[i]) ?? 0) + 1); },
  // Devirden önce iki uçak aynı yerde olmalı; yoksa gerçek uçak sahtenin konumuna taşınır.
  frame: (f) => { motion = f.motion; if (A.state.session?.flying === 'host') mockSim.motion = { ...f.motion }; },
};
const received = [];
const setVar = mockSim.setVar.bind(mockSim);
mockSim.setVar = (name, unit, value) => { if (value === 1) received.push(name); setVar(name, unit, value); };
real.start(); mock.start(); hand.start();
if ((await until(() => real.presence.sim === 'ready' && mock.presence.sim === 'ready' && handReady, 20_000)) === null) {
  console.log('Uçak hazır değil:', real.presence.sim);
  process.exit(1);
}
await B.joinSession(await A.createSession('Gerçek'), 'Sahte');
await until(() => B.state.sync.replaying === 0 && B.state.status === 'connected', 5000);
await sleep(2500);

let pass = 0;
let total = 0;
const report = (name, ms) => { total++; if (ms !== null) pass++; console.log(ms === null ? 'BAŞARISIZ' : 'geçti    ', name, ms === null ? '' : `${ms} ms`); return ms !== null; };
const on = (name) => (seen.get(name) ?? 0) >= 0.5;
const mockOn = (name) => (mockSim.vars.get(name) ?? 0) >= 0.5;
const press = (name) => hand.setVar(name, 'number', 1);

/** Sonucu bir değişkende görünen düğme: önce gerçek kokpitte, sonra sahte uçta basılır. */
const toggle = async (id, button, result) => {
  const start = on(result);
  press(button);
  report(`${id} gerçek→sahte ${start ? 'kapat' : 'aç'}`, await until(() => on(result) !== start && mockOn(result) === on(result), 3000));
  await sleep(1500);
  const middle = on(result);
  mockSim.user(button, 1);
  report(`${id} sahte→gerçek ${middle ? 'kapat' : 'aç'}`, await until(() => on(result) !== middle && mockOn(result) === on(result), 3000));
  await sleep(1500);
  report(`${id} başlangıca döndü`, on(result) === start && mockOn(result) === start ? 0 : null);
};
/** Uçuran sahteyken yalnızca sonuç değişir, düğmeye basılmaz; gerçek uçak farkı kendisi kapatmalıdır. */
const follow = async (id, result) => {
  for (const value of [on(result) ? 0 : 1, on(result) ? 1 : 0]) {
    mockSim.user(result, value);
    report(`${id} uçuran sahte, gerçek uçak ${value ? 'devreye aldı' : 'devreden çıkardı'}`, await until(() => on(result) === (value === 1), 6000));
    await sleep(1800);
    report(`${id} ${value ? 'devrede' : 'devre dışı'} kaldı`, on(result) === (value === 1) ? 0 : null);
  }
};
const handover = async (toMock) => {
  if (toMock) { A.transfer('offer', B.state.self); await sleep(200); B.transfer('accept'); } else { B.transfer('offer', 'host'); await sleep(200); A.transfer('accept'); }
  report(toMock ? 'kontrol sahte uca geçti' : 'kontrol gerçek uca döndü', await until(() => (A.state.session?.flying === 'host') !== toMock, 3000));
  await sleep(1500);
};
const mode = async (id, button, result) => {
  await toggle(`${id} düğmesi`, button, result);
  await handover(true);
  await follow(id, result);
  await handover(false);
};
const ALL = {
  async keys() {
    for (const [u, key, page] of [[1, 'LSK2R', 'FPLAN'], [1, 'LSK3R', 'PERF'], [2, 'LSK2R', 'FPLAN'], [2, 'LSK3L', 'PERF']]) {
      const name = `L:INI_MCDU${u}_${key}`;
      press(`L:INI_MCDU${u}_${page}`);
      await sleep(1000);
      mockSim.keys.length = 0;
      press(name);
      report(`mcdu${u}.${key} (${page}) gerçek→sahte`, await until(() => mockSim.keys.includes(`${u}:${key}`), 2500));
      await sleep(800);
      press(`L:INI_MCDU${u}_${page}`);
      await sleep(1000);
      const count = highs.get(name) ?? 0;
      const sent = performance.now();
      mockSim.user(name, 1);
      const ms = await until(() => (highs.get(name) ?? 0) > count && !on(name), 1200);
      // 1,6 saniyede bırakan CoFly'dır; daha erken sıfırlayan uçağın kendisidir.
      report(`mcdu${u}.${key} (${page}) sahte→gerçek, uçak işledi`, ms !== null && performance.now() - sent < 1200 ? ms : null);
      await sleep(500);
    }
  },
  async calls() {
    for (const key of ['ALL', 'FWD']) {
      const name = `L:INI_CALL_${key}_BUTTON`;
      received.length = 0;
      press(name);
      setTimeout(() => hand.setVar(name, 'number', 0), 400);
      report(`call.${key} gerçek→sahte`, await until(() => received.includes(name), 2000));
      await sleep(1000);
      const count = highs.get(name) ?? 0;
      mockSim.user(name, 1);
      report(`call.${key} sahte→gerçek basıldı`, await until(() => (highs.get(name) ?? 0) > count, 2000));
      report(`call.${key} gerçek uçakta bırakıldı`, await until(() => !on(name), 3000));
    }
  },
  async warning() {
    const light = 'L:ini_master_warning_capt_top';
    // Otopilotlar APPR kuruluyken ayrılınca uçak kalıcı uyarı verir; arıza çıkarmaya gerek kalmaz.
    const raise = async () => {
      if (!on('L:ini_approach_button')) { press('L:AP7_BUTTON'); await sleep(900); }
      for (const n of [1, 2, 2, 1]) { press(`L:INI_AP${n}_BUTTON`); await sleep(900); }
      press('L:AP7_BUTTON');
      return until(() => on(light), 9000);
    };
    if (on(light)) { press('L:INI_MASTER_WARNING_COMMAND'); await sleep(800); }
    report('otopilotlar ayrılınca master warning yandı', await raise());
    received.length = 0;
    press('L:INI_MASTER_WARNING_COMMAND');
    report('warn.warning gerçek→sahte', await until(() => received.includes('L:INI_MASTER_WARNING_COMMAND') && !on(light), 2000));
    await sleep(1000);
    report('otopilotlar ayrılınca master warning yandı', await raise());
    await sleep(500);
    mockSim.user('L:INI_MASTER_WARNING_COMMAND', 1);
    report('warn.warning sahte→gerçek, ışık söndü', await until(() => !on(light), 2000));
    await sleep(500);
  },
  async dials() {
    const dial = async (id, variable, values) => {
      const close = (port, v) => Math.abs((port.read(id) ?? NaN) - v) <= real.controls.get(id).epsilon;
      mockSim.user(variable, values[0]);
      report(`${id} sahte→gerçek ${values[0]}`, await until(() => close(real, values[0]), 2500));
      await sleep(300);
      hand.setVar(variable, 'number', values[1]);
      report(`${id} gerçek→sahte ${values[1]}`, await until(() => close(mock, values[1]), 2500));
      await sleep(300);
    };
    press('L:INI_SPD_MACH_BUTTON');
    report('Mach göstergesi iki uçta', await until(() => on('L:ini_airspeed_is_mach') && mockOn('L:ini_airspeed_is_mach'), 3000));
    await sleep(1000);
    await dial('fcu.mach', 'L:ini_airspeed_dial', [0.52, 0.61]);
    mockSim.user('L:INI_SPD_MACH_BUTTON', 1);
    report('hız göstergesine dönüş', await until(() => !on('L:ini_airspeed_is_mach') && !mockOn('L:ini_airspeed_is_mach'), 3000));
    await sleep(1000);
    press('L:INI_FCU_HDG_VS_COMMAND');
    report('track göstergesi iki uçta', await until(() => on('L:ini_track_fpa_state') && mockOn('L:ini_track_fpa_state'), 3000));
    await sleep(1000);
    await dial('fcu.track', 'L:ini_trk_dial', [140, 215]);
    mockSim.user('L:INI_FCU_HDG_VS_COMMAND', 1);
    report('baş göstergesine dönüş', await until(() => !on('L:ini_track_fpa_state') && !mockOn('L:ini_track_fpa_state'), 3000));
    await sleep(500);
  },
  ap: async () => { await mode('AP 1', 'L:INI_AP1_BUTTON', 'L:ini_ap1_on'); await mode('AP 2', 'L:INI_AP2_BUTTON', 'L:ini_ap2_on'); },
  approach: () => mode('APPR', 'L:AP7_BUTTON', 'L:ini_approach_button'),
  athr: () => mode('A/THR', 'L:AP8_BUTTON', 'L:ini_autothrottle_armed'),
  /** Kol yerdeyken çekilmemelidir; yalnızca havada ve 220 knot altında denenir. */
  async gear() {
    if (real.presence.sim !== 'ready' || motion?.onGround !== false) { report('gear.lever atlandı, uçak havada değil', null); return; }
    const both = (v) => Math.abs((real.read('gear.lever') ?? NaN) - v) < 0.1 && Math.abs((mock.read('gear.lever') ?? NaN) - v) < 0.1;
    mockSim.user('L:ini_gear_handle_status', 0);
    report('gear.lever sahte→gerçek yukarı', await until(() => both(0), 3000));
    await sleep(500);
    hand.sendEvent('GEAR_DOWN', 1);
    report('gear.lever gerçek→sahte aşağı', await until(() => both(1), 3000));
    await sleep(500);
    hand.sendEvent('GEAR_UP', 1);
    report('gear.lever gerçek→sahte yukarı', await until(() => both(0), 3000));
    await sleep(500);
    mockSim.user('L:ini_gear_handle_status', 1);
    report('gear.lever sahte→gerçek aşağı', await until(() => both(1), 3000));
  },
  /** Yakıt ve trim düğme değildir; değerleri her an uçuran pilottan izlenir. */
  async following() {
    const list = real.activeProfile.controls.filter((c) => /^(fuel\.qty\.|fctl\.(pitch|rudder)Trim)/.test(c.id));
    const before = new Map(list.map((c) => [c.id, real.read(c.id)]));
    const goal = (c) => before.get(c.id) + (c.group === 'fuel' ? (before.get(c.id) > 40 ? -20 : 20) : c.id === 'fctl.pitchTrim' ? 1 : 0.05);
    const at = (port, c, v) => Math.abs((port.read(c.id) ?? NaN) - v) <= c.epsilon;
    for (const c of list) {
      hand.setVar(c.read.name, c.read.unit, goal(c));
      report(`${c.id} uçuran gerçek, sahte izledi`, await until(() => at(real, c, goal(c)) && at(mock, c, goal(c)), 4000));
    }
    await handover(true);
    for (const c of list) {
      mockSim.user(c.read.name, before.get(c.id));
      report(`${c.id} uçuran sahte, gerçek izledi`, await until(() => at(real, c, before.get(c.id)), 6000));
    }
    await handover(false);
  },
  /** Kol, uçağın kendi hesapladığı kol karşılığı N1 ile denetlenir; motorlar çalışıyor olmalıdır. */
  async thrust() {
    const n1 = (n) => seen.get(`L:ini_engine${n}_tla_n1`) ?? NaN;
    const axis = (percent) => Math.round(percent * 327.68 - 16384);
    for (const n of [1, 2]) {
      const id = `engine.thrust${n}`;
      const at = (port, v) => Math.abs((port.read(id) ?? NaN) - v) < 0.5;
      hand.sendEvent(`THROTTLE${n}_AXIS_SET_EX1`, axis(33));
      report(`${id} gerçek→sahte %33`, await until(() => at(mock, 33), 2500));
      await sleep(1300);
      const expected = n1(n);
      hand.sendEvent(`THROTTLE${n}_AXIS_SET_EX1`, axis(38));
      report(`${id} gerçek→sahte %38`, await until(() => at(mock, 38), 2500));
      await sleep(1300);
      const other = n1(3 - n);
      mockSim.userInput(`ENGINE_THROTTLE_${n}`, 33);
      report(`${id} sahte→gerçek %33, uçağın N1 hedefi ${expected.toFixed(1)}`, await until(() => Math.abs(n1(n) - expected) < 0.6, 3000));
      report(`${id} diğer kol yerinde`, Math.abs(n1(3 - n) - other) < 0.6 ? 0 : null);
      await sleep(1300);
      hand.setInput(`ENGINE_THROTTLE_${n}`, 0.0833);
      report(`${id} kokpitten sürükleme gerçek→sahte CL`, await until(() => at(mock, 54.2), 2500));
      await sleep(1300);
    }
  },
  /** Kol çekilince motor veya APU gerçekten durur; ardından uçuşu yeniden başlatmak gerekir. */
  async pressure() {
    const press = 'L:INI_CABIN_MAN_PRESS_BUTTON';
    const both = (v) => real.read('air.pressureMode') === v && mock.read('air.pressureMode') === v;
    const start = real.read('air.pressureMode');
    hand.setVar(press, 'number', 1);
    report('air.pressureMode gerçek→sahte', await until(() => both(1 - start), 3000));
    await sleep(1200);
    mockSim.user(press, 1);
    report('air.pressureMode sahte→gerçek', await until(() => both(start), 3000));
  },
  /** Motorlar kapalıyken de kolun yeri yalnızca olaylardan ve kol karşılığı N1 hedefinden anlaşılır. */
  async levers() {
    for (const n of [1, 2]) {
      const id = `engine.thrust${n}`;
      const n1 = () => seen.get(`L:ini_engine${n}_tla_n1`) ?? NaN;
      const at = (port, v) => Math.abs((port.read(id) ?? NaN) - v) < 0.5;
      const idle = n1();
      mockSim.userInput(`ENGINE_THROTTLE_${n}`, 62.5);
      report(`${id} motor kapalı, sahte→gerçek (N1 hedefi ${idle.toFixed(1)} üstüne)`, await until(() => at(real, 62.5) && n1() > idle + 30, 3000));
      await sleep(1300);
      hand.sendEvent(`THROTTLE${n}_AXIS_SET_EX1`, Math.round((100 / 6) * 327.68 - 16384));
      report(`${id} motor kapalı, gerçek→sahte rölanti`, await until(() => at(mock, 100 / 6), 3000));
      await sleep(1000);
    }
  },
  /** APU kapalı, elektrik açık olmalıdır. APU'yu sahte uçaktan basılan düğmeyle gerçekten başlatır ve kapalı bırakır. */
  async apu() {
    const master = 'L:ini_apu_master_switch';
    const start = 'L:ini_apu_start_button';
    const both = (id, v) => real.read(id) === v && mock.read(id) === v;
    hand.setVar(master, 'number', 1);
    report('apu.master gerçek→sahte', await until(() => both('apu.master', 1), 3000));
    await sleep(500);
    hand.setVar(start, 'number', 1);
    report('apu.start gerçek→sahte yandı', await until(() => both('apu.start', 1), 3000));
    await sleep(500);
    hand.setVar(start, 'number', 0);
    report('apu.start gerçek→sahte söndü', await until(() => both('apu.start', 0), 3000));
    // Hava girişi kapağı açılmadan basılan start uçakta sonuç vermez.
    await until(() => seen.get('L:ini_apu_flap_percent') > 0.99, 20_000);
    mockSim.user(start, 1);
    report('apu.start sahte→gerçek', await until(() => both('apu.start', 1), 3000));
    report('apu.start gerçek uçakta APU hızlandı', await until(() => (seen.get('L:ini_apu_n1') ?? 0) > 10, 25_000));
    mockSim.user(master, 0);
    report('apu.master sahte→gerçek kapatma', await until(() => both('apu.master', 0), 3000));
  },
  async fire() {
    for (const key of ['apu', 'eng2', 'eng1']) {
      const name = `L:ini_fire_handle_${key}`;
      const both = (v) => real.read(`fire.${key}`) === v && mock.read(`fire.${key}`) === v;
      const running = key === 'apu' ? 'L:ini_apu_run' : `GENERAL ENG COMBUSTION:${key.at(-1)}`;
      const before = seen.get(running);
      mockSim.user(name, 1);
      report(`fire.${key} sahte→gerçek çekildi`, await until(() => both(1), 2500));
      report(`fire.${key} gerçek uçakta durdurdu (${running} ${before})`, before > 0 ? await until(() => seen.get(running) < before * 0.9, 20_000) : null);
      hand.setVar(name, 'number', 0);
      report(`fire.${key} gerçek→sahte itildi`, await until(() => both(0), 2500));
      await sleep(300);
      hand.setVar(name, 'number', 1);
      report(`fire.${key} gerçek→sahte çekildi`, await until(() => both(1), 2500));
      await sleep(300);
      mockSim.user(name, 0);
      report(`fire.${key} sahte→gerçek itildi`, await until(() => both(0), 2500));
      await sleep(300);
    }
  },
  loc: () => mode('LOC', 'L:AP6_BUTTON', 'L:ini_localizer_button'),
};
for (const step of steps.length ? steps : ['keys', 'calls', 'warning', 'dials', 'ap', 'approach']) await ALL[step]();
console.log(`sonuç ${pass}/${total}, uyuşmayan gerçek ${JSON.stringify(A.state.sync.diverged)} sahte ${JSON.stringify(B.state.sync.diverged)}`);
A.leave();
B.leave();
await sleep(700);
process.exit(pass === total ? 0 : 1);
