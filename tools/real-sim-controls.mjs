// Verilen kalıba uyan konumları, basışları ve MCDU tuşlarını gerçek uçak ↔ sahte uçak oturumunda iki yönde dener; konumları eski değerine döndürür.
// Kullanım: node tools/real-sim-controls.mjs "^(fctl\.speedbrake|brake\.auto)$"
// Park hâlinde, motorlar kapalıyken çalıştırılmalıdır. Yangın kolu, iniş takımı, gaz kolu ve APU start real-sim-modes.mjs ile denenir.
import { CoFlyEngine } from '../packages/cofly-engine/dist/index.js';
import { MockTransport, SimAdapter, SimConnectTransport } from '../packages/cofly-simbridge/dist/index.js';

const pattern = new RegExp(process.argv[2] ?? '.');
const FORBIDDEN = /^(engine\.thrust|fire\.|gear\.|apu\.start)/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms) => {
  const start = performance.now();
  while (performance.now() - start < ms) {
    if (check()) return Math.round(performance.now() - start);
    await sleep(5);
  }
  return null;
};
const real = new SimAdapter(new SimConnectTransport('CoFly Control Test'));
const mockSim = new MockTransport();
const mock = new SimAdapter(mockSim);
// Kokpitteki eli temsil eden, oturumdan habersiz ayrı bağlantı.
const hand = new SimConnectTransport('CoFly Cockpit Hand');
const A = new CoFlyEngine({ port: real, appVersion: 'test', relayUrl: null, p2p: false, discoveryPort: 48998 });
const B = new CoFlyEngine({ port: mock, appVersion: 'test', relayUrl: null, p2p: false, discoveryPort: 48998 });
let handReady = false;
hand.events = { loaded: () => { handReady = true; } };
real.start();
mock.start();
hand.start();
if ((await until(() => real.presence.sim === 'ready' && mock.presence.sim === 'ready' && handReady, 20_000)) === null) {
  console.log('Uçak hazır değil:', real.presence.sim);
  process.exit(1);
}
await B.joinSession(await A.createSession('Gerçek'), 'Sahte');
await until(() => B.state.sync.replaying === 0 && B.state.status === 'connected', 5000);
await sleep(2500);

const near = (port, c, v) => Math.abs((port.read(c.id) ?? NaN) - v) <= Math.max(c.epsilon, 0.02);
const eventValue = (how, v) => how === 'position16k' ? Math.round(v * 16384) : how === 'hertz' ? Math.round(v * 1e6) : how === 'kohlsman' ? Math.round(v * 16)
  : how === 'bcd16' ? Number.parseInt(String(v).padStart(4, '0'), 16) : v;
const byHand = (c, v) => {
  const w = c.write;
  if (w.to === 'var') hand.setVar(w.name, w.unit ?? 'number', v);
  else if (w.to === 'input') hand.setInput(w.name, v * (w.scale ?? 1) + (w.offset ?? 0));
  else if (w.to === 'toggle') hand.setVar(w.name, 'number', 1);
  else hand.sendEvent(w.name, eventValue(w.encode, v), w.index);
};
const byMock = (c, v) => (c.read.from === 'input' ? mockSim.userInput(c.read.name, v) : mockSim.user(c.read.name, v));
const other = (c, v) => {
  if (c.id === 'fctl.speedbrake') return v > 0.4 ? 0 : 0.5;
  if (c.id === 'brake.auto') return v === 2 ? 1 : 2;
  if (c.id.startsWith('com')) return v === 121.5 ? 122.8 : 121.5;
  if (c.id === 'xpdr.code') return v === 4721 ? 1234 : 4721;
  // Adım, eşik payından büyük olmalı; yoksa hiçbir şey değişmeden geçmiş sayılır.
  const step = c.epsilon >= 1 ? c.epsilon * 10 : 1;
  return v >= step ? v - step : v + step;
};
const matching = real.activeProfile.controls.filter((c) => c.write && pattern.test(c.id) && !FORBIDDEN.test(c.id));
const list = matching.filter((c) => c.kind === 'state' || c.kind === 'axis');
const buttons = matching.filter((c) => (c.kind === 'press' || c.kind === 'key') && c.write.to === 'pulse');
let failed = 0;
let skipped = 0;
const times = [];
for (const c of list) {
  const old = real.read(c.id);
  if (old === undefined) { skipped++; console.log('atlandı', c.id); continue; }
  const goal = other(c, old);
  const steps = [];
  byMock(c, goal);
  steps.push(await until(() => near(real, c, goal), 2500));
  await sleep(120);
  byMock(c, old);
  steps.push(await until(() => near(real, c, old), 2500));
  await sleep(120);
  byHand(c, goal);
  steps.push(await until(() => near(mock, c, goal), 2500));
  await sleep(120);
  byHand(c, old);
  steps.push(await until(() => near(mock, c, old) && near(real, c, old), 2500));
  await sleep(120);
  const ok = steps.every((s) => s !== null);
  if (!ok) failed++;
  times.push(...steps.filter((s) => s !== null));
  console.log(ok ? 'geçti    ' : 'BAŞARISIZ', c.id, `${old}↔${goal}`, 'sahte→gerçek', steps.slice(0, 2).join('/'), 'gerçek→sahte', steps.slice(2).join('/'), 'ms');
}
// Basışın karşıya tam bir kez ulaştığı sayılır; gerçek uçaktaki sonuç bağımsız bağlantıdan okunur.
const reached = { real: new Map(), mock: new Map() };
const held = new Map();
const add = (map, name) => map.set(name, (map.get(name) ?? 0) + 1);
const setVar = mockSim.setVar.bind(mockSim);
mockSim.setVar = (name, unit, value) => { if (value === 1) add(reached.mock, name); setVar(name, unit, value); };
if (buttons.length) {
  hand.events.value = (i, v) => { held.set(buttons[i].write.name, v >= 0.5); if (v >= 0.5) add(reached.real, buttons[i].write.name); };
  hand.watch(buttons.map((c) => ({ name: c.write.name, unit: 'number', epsilon: 0.01 })));
  await sleep(500);
}
for (const c of buttons) {
  const { name } = c.write;
  const [r0, m0] = [reached.real.get(name) ?? 0, reached.mock.get(name) ?? 0];
  hand.setVar(name, 'number', 1);
  const toMock = await until(() => (reached.mock.get(name) ?? 0) > m0, 2000);
  // CoFly, karşıdan gelen basıştan sonraki 350 ms içinde aynı düğmeyi yankı sayar.
  await sleep(480);
  // Uçağın kendisi bırakmadığı düğmeleri CoFly bırakır; ikinci basış ondan sonra görülebilir.
  await until(() => !held.get(name), 4000);
  await sleep(100);
  const r1 = reached.real.get(name) ?? 0;
  mockSim.user(name, 1);
  const toReal = await until(() => (reached.real.get(name) ?? 0) > r1, 2000);
  await sleep(330);
  const counts = [(reached.mock.get(name) ?? 0) - m0, (reached.real.get(name) ?? 0) - r0];
  const ok = toMock !== null && toReal !== null && counts[0] === 1 && counts[1] === 2;
  if (!ok) failed++;
  times.push(...[toMock, toReal].filter((t) => t !== null));
  console.log(ok ? 'geçti    ' : 'BAŞARISIZ', c.id, 'basış gerçek→sahte', toMock, 'sahte→gerçek', toReal, 'ms', ok ? '' : `sayılar ${counts}`);
}
times.sort((a, b) => a - b);
console.log(`sonuç ${matching.filter((c) => list.includes(c) || buttons.includes(c)).length - failed - skipped}/${list.length + buttons.length}, atlanan ${skipped}, ortanca ${times[times.length >> 1]} ms, en yüksek ${times.at(-1)} ms, uyuşmayan ${JSON.stringify(A.state.sync.diverged)}`);
A.leave();
B.leave();
await sleep(500);
process.exit(failed ? 1 : 0);
