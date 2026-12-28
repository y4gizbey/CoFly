// Otomatik internet bağlantısını gerçek buluşma aktarıcıları ve tünel servisleriyle dener. Yerel ağ keşfi bilinçli olarak
// ayrılır; iki uç aynı bilgisayarda olduğundan farklı ağlar arasındaki NAT geçişini kanıtlamaz.
// Kullanım: node tools/internet-check.mjs [p2p|relay]
import { CoFlyEngine } from '../packages/cofly-engine/dist/index.js';
import { MockTransport, SimAdapter } from '../packages/cofly-simbridge/dist/index.js';

const mode = process.argv[2] ?? 'p2p';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const make = (discoveryPort) => {
  const sim = new MockTransport();
  const port = new SimAdapter(sim);
  const engine = new CoFlyEngine({ port, appVersion: 'test', relayUrl: null, internet: {}, p2p: mode === 'p2p', discoveryPort });
  port.start();
  return { sim, engine };
};
const base = mode === 'p2p' ? 49110 : 49120;
const [a, b] = [make(base), make(base + 1)];
await sleep(1500);
let at = performance.now();
const lap = () => { const ms = Math.round(performance.now() - at); at = performance.now(); return `${ms} ms`; };
const code = await a.engine.createSession('Kaptan');
console.log('oturum açıldı', lap());
try {
  await b.engine.joinSession(code, 'Yardımcı');
  while (b.engine.state.status !== 'connected') await sleep(10);
  console.log('katıldı', lap(), 'yol', b.engine.state.quality[0].path);
  const delays = [];
  for (let i = 0; i < 40; i++) {
    const t = performance.now();
    a.sim.user('L:ini_apu_master_switch', i % 2 ? 0 : 1);
    while ((b.sim.vars.get('L:ini_apu_master_switch') ?? 0) !== (i % 2 ? 0 : 1) && performance.now() - t < 4000) await sleep(2);
    delays.push(performance.now() - t);
    await sleep(60);
  }
  delays.sort((x, y) => x - y);
  console.log('kontrol gecikmesi ortanca', Math.round(delays[20]), 'en yüksek', Math.round(delays[39]), 'ms', JSON.stringify(b.engine.state.quality[0]));
} catch (e) { console.log('BAĞLANAMADI', e.message, lap()); }
for (const [n, s] of [['host', a], ['katılan', b]]) console.log(n, s.engine.state.internet, s.engine.events().map((e) => e.code).join(' '));
process.exit(0);
