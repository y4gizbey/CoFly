// Bir ucu gerçek simülatör, diğer ucu sahte uçak olan bir oturumda iki yönlü eşitlemeyi dener.
// Yazdığı her değeri eski hâline getirir. Yalnızca motorları kapalı, park hâlindeki uçakta çalıştırılmalıdır.
import { CoFlyEngine } from '../packages/cofly-engine/dist/index.js';
import { MockTransport, SimAdapter, SimConnectTransport } from '../packages/cofly-simbridge/dist/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => {
  const start = performance.now();
  while (performance.now() - start < ms) {
    if (check()) return Math.round(performance.now() - start);
    await sleep(5);
  }
  return null;
};
const real = new SimAdapter(new SimConnectTransport('CoFly Session Test'));
const mockSim = new MockTransport();
const mock = new SimAdapter(mockSim);
// "Kokpitte elle yapılan" değişiklikler için oturumdan habersiz ikinci bağlantı.
const hand = new SimConnectTransport('CoFly Cockpit Hand');
const A = new CoFlyEngine({ port: real, appVersion: 'test', relayUrl: null, p2p: false, discoveryPort: 48999 });
const B = new CoFlyEngine({ port: mock, appVersion: 'test', relayUrl: null, p2p: false, discoveryPort: 48999 });
real.start();
mock.start();
let handReady = false;
hand.events = { loaded: () => { handReady = true; } };
hand.start();
if ((await until(() => real.presence.sim === 'ready' && mock.presence.sim === 'ready' && handReady, 20_000)) === null) {
  console.log('Uçak hazır değil:', real.presence.sim);
  process.exit(1);
}
await B.joinSession(await A.createSession('Gerçek'), 'Sahte');
await until(() => B.state.sync.replaying === 0 && B.state.status === 'connected', 5000);
await sleep(2500);
console.log('oturum', B.state.status, 'sahte uçta fark', B.state.sync.diverged.length);
let pass = 0;
let total = 0;
const report = (name, ms) => { total++; if (ms !== null) pass++; console.log(ms === null ? 'BAŞARISIZ' : 'geçti    ', name, ms === null ? '' : `${ms} ms`); };
const close = (port, id, v, eps) => Math.abs((port.read(id) ?? NaN) - v) <= eps;

const states = [
  ['light.strobe', (v) => (v === 0 ? 1 : 0)], ['efis.cpt.range', (v) => (v === 2 ? 3 : 2)], ['adirs.ir1Mode', (v) => (v === 0 ? 1 : 0)], ['elec.gen1', (v) => (v ? 0 : 1)],
  ['air.pack1', (v) => (v ? 0 : 1)], ['fcu.heading', () => 123], ['fcu.altitude', () => 7000], ['fcu.fd1', (v) => (v ? 0 : 1)], ['xpdr.code', () => 4721], ['efis.cpt.baro', () => 1003],
  ['fctl.elac1', (v) => (v ? 0 : 1)], ['engine.mode', (v) => (v === 1 ? 2 : 1)], ['com1.standby', () => 121.5], ['gpws.terrain', (v) => (v ? 0 : 1)],
  ['fctl.flaps', (v) => (v === 3 ? 2 : 3)],
];
const put = (id, v) => { const r = mock['defs'].get(id).read; r.from === 'input' ? mockSim.userInput(r.name, v) : mockSim.user(r.name, v); };
for (const [id, next] of states) {
  const old = real.read(id);
  if (old === undefined) { console.log('atlandı  ', id, 'gösterge modu kapalı'); continue; }
  const eps = real.controls.get(id).epsilon;
  const goal = next(old);
  put(id, goal);
  report(`sahte → gerçek ${id} ${old} → ${goal}`, await until(() => close(real, id, goal, eps), 3000));
  await sleep(150);
  put(id, old);
  report(`geri alma ${id}`, await until(() => close(real, id, old, eps), 3000));
}
for (const n of [1, 2]) {
  const id = `engine.thrust${n}`;
  const other = `engine.thrust${3 - n}`;
  const before = real.read(other);
  mockSim.userInput(`ENGINE_THROTTLE_${n}`, 62.5);
  report(`sahte → gerçek ${id} 62.5`, await until(() => close(real, id, 62.5, 0.6), 3000));
  report(`${other} yerinde`, close(real, other, before, 0.6) ? 0 : null);
  await sleep(700);
  hand.setInput(`ENGINE_THROTTLE_${n}`, 0);
  report(`gerçek → sahte ${id} rölanti`, await until(() => close(mock, id, 16.67, 0.6), 3000));
  await sleep(500);
}
mockSim.keys.length = 0;
for (const key of ['A', '1', 'CLR', 'CLR']) {
  hand.setVar(`L:INI_MCDU1_${key}`, 'number', 1);
  await sleep(350);
}
report('gerçek → sahte MCDU A 1 CLR CLR', await until(() => mockSim.keys.join() === '1:A,1:1,1:CLR,1:CLR', 2500));
console.log('  gelen tuşlar', mockSim.keys.join(' '));
const strobe = real.read('light.strobe');
const moved = strobe === 1 ? 0 : 1;
hand.setInput('AIRLINER_LT_STROBE', moved);
report('gerçek → sahte strobe', await until(() => close(mock, 'light.strobe', moved, 0.1), 2000));
await sleep(300);
hand.setInput('AIRLINER_LT_STROBE', strobe);
report('geri alma strobe', await until(() => close(mock, 'light.strobe', strobe, 0.1), 2000));
const flaps = real.read('fctl.flaps');
hand.setInput('HANDLING_FLAPS', (flaps === 1 ? 2 : 1) * 4096);
report('gerçek → sahte flap', await until(() => close(mock, 'fctl.flaps', flaps === 1 ? 2 : 1, 0.1), 2000));
await sleep(300);
hand.setInput('HANDLING_FLAPS', flaps * 4096);
report('geri alma flap', await until(() => close(mock, 'fctl.flaps', flaps, 0.1), 2000));
console.log(`sonuç ${pass}/${total}`);
console.log('gerçek uçta uyuşmayan:', JSON.stringify(A.state.sync.diverged));
console.log('uyarılar:', A.events().filter((e) => e.level !== 'info').map((e) => `${e.code} ${JSON.stringify(e.detail)}`).join(' | ') || 'yok');
A.leave();
B.leave();
await sleep(700);
process.exit(0);
