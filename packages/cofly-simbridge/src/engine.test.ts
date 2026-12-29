import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { CoFlyEngine } from '@cofly/engine';
import { RelayServer } from '@cofly/relay';
import { MockTransport, SimAdapter } from './index.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(what: string, check: () => boolean, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) assert.fail(`beklenen durum oluşmadı: ${what}`);
    await sleep(20);
  }
}
const cleanups: (() => unknown)[] = [];
after(async () => { for (const c of cleanups.reverse()) await c(); setTimeout(() => process.exit(), 600).unref(); });

let discovery = 48100;
test('önceki CoFly çöktüğü için donmuş kalan uçak yeni bağlantıda serbest kalır', async () => {
  const sim = new MockTransport();
  sim.frozen = true;
  const port = new SimAdapter(sim);
  port.start();
  cleanups.push(() => port.stop());
  await until('uçak', () => port.presence.sim === 'ready');
  assert.equal(sim.frozen, false);
});
async function pilot(options: { relayUrl?: string | null; discoveryPort?: number; p2p?: boolean }, fresh = true) {
  const sim = new MockTransport();
  sim.loadedFresh = fresh;
  const port = new SimAdapter(sim);
  const engine = new CoFlyEngine({ port, appVersion: '1.0.0', relayUrl: null, p2p: false, ...options });
  port.start();
  cleanups.push(() => { engine.dispose(); port.stop(); });
  await until('uçak', () => port.presence.sim === 'ready');
  return { sim, engine };
}
async function relay(port = 0): Promise<{ server: RelayServer; url: string; port: number }> {
  const server = new RelayServer({ host: '127.0.0.1', port });
  const actual = await server.start();
  return { server, port: actual, url: `ws://127.0.0.1:${actual}` };
}

test('yerel ağda katılma koduyla bağlanır', async () => {
  const discoveryPort = discovery++;
  const [a, b] = await Promise.all([pilot({ discoveryPort }), pilot({ discoveryPort })]);
  const code = await a.engine.createSession('Kaptan');
  await b.engine.joinSession(code, 'Yardımcı');
  await until('bağlı', () => b.engine.state.status === 'connected');
  assert.equal(b.engine.state.quality[0]?.path, 'lan');
  a.sim.user('L:ini_apu_master_switch', 1);
  await until('eşitleme', () => b.sim.vars.get('L:ini_apu_master_switch') === 1);
});

test('relay üzerinden bağlanır, relay yeniden başlayınca kendiliğinden toparlanır', async () => {
  let r = await relay();
  cleanups.push(() => r.server.stop());
  const [a, b] = await Promise.all([pilot({ relayUrl: r.url, discoveryPort: discovery++ }), pilot({ relayUrl: r.url, discoveryPort: discovery++ })]);
  const code = await a.engine.createSession('Kaptan');
  await b.engine.joinSession(code, 'Yardımcı');
  await until('bağlı', () => b.engine.state.status === 'connected');
  assert.equal(b.engine.state.quality[0]?.path, 'relay');
  await r.server.stop();
  await until('kopuş fark edildi', () => b.engine.state.status === 'reconnecting');
  a.sim.user('L:ini_beacon_light_switch', 1);
  a.sim.user('L:ini_apu_master_switch', 1);
  r = await relay(r.port);
  await until('yeniden bağlandı', () => b.engine.state.status === 'connected', 25_000);
  await until('kaçırılan değişiklik', () => b.sim.vars.get('L:ini_apu_master_switch') === 1);
  assert.equal(a.engine.state.session?.crew.length, 2);
});

test('relay bağlantısı doğrudan bağlantıya yükselir', async () => {
  const r = await relay();
  cleanups.push(() => r.server.stop());
  const options = (): { relayUrl: string; p2p: boolean; discoveryPort: number; stun: string[] } => ({ relayUrl: r.url, p2p: true, stun: [], discoveryPort: discovery++ });
  const [a, b] = await Promise.all([pilot(options()), pilot(options())]);
  await b.engine.joinSession(await a.engine.createSession('Kaptan'), 'Yardımcı');
  await until('p2p', () => b.engine.state.quality[0]?.path === 'p2p' && a.engine.state.quality[0]?.path === 'p2p', 15_000);
  b.sim.user('L:ini_apu_master_switch', 1);
  await until('eşitleme', () => a.sim.vars.get('L:ini_apu_master_switch') === 1);
});

test('yanlış kod, geçersiz kod ve olmayan oturum anlaşılır hata verir', async () => {
  const r = await relay();
  cleanups.push(() => r.server.stop());
  const [a, b] = await Promise.all([pilot({ relayUrl: r.url, discoveryPort: discovery++ }), pilot({ relayUrl: r.url, discoveryPort: discovery++ })]);
  await assert.rejects(b.engine.joinSession('abc', 'X'), { code: 'join.badCode' });
  const code = await a.engine.createSession('Kaptan');
  const last = code.at(-1)!;
  await assert.rejects(b.engine.joinSession(code.slice(0, -1) + (last === 'A' ? 'B' : 'A'), 'X'), { code: 'join.rejected' });
  const first = code[0];
  await assert.rejects(b.engine.joinSession((first === 'A' ? 'B' : 'A') + code.slice(1), 'X'), { code: 'join.notFound' });
  assert.equal(b.engine.state.status, 'idle');
});

test('host kapatınca katılan taraf serbest kalır', async () => {
  const discoveryPort = discovery++;
  const [a, b] = await Promise.all([pilot({ discoveryPort }), pilot({ discoveryPort })]);
  await b.engine.joinSession(await a.engine.createSession('Kaptan'), 'Yardımcı');
  await until('takip', () => b.sim.frozen);
  a.engine.leave();
  await until('oturum bitti', () => b.engine.state.status === 'idle');
  assert.equal(b.sim.frozen, false);
});

test('oturumdan önce girilen MCDU planı katılana geçer, menüye girip çıkmak geçmişi silmez', async () => {
  const discoveryPort = discovery++;
  const [a, b] = await Promise.all([pilot({ discoveryPort }), pilot({ discoveryPort })]);
  for (const k of ['INIT', 'L', 'T']) { a.sim.user(`L:INI_MCDU1_${k}`, 1); await sleep(50); }
  a.sim.cameraState = 12;
  await sleep(100);
  a.sim.cameraState = 2;
  await sleep(100);
  await b.engine.joinSession(await a.engine.createSession('Kaptan'), 'Yardımcı');
  await until('plan', () => b.sim.keys.length === 3);
  assert.deepEqual(b.sim.keys, a.sim.keys);
  assert.equal(b.engine.state.sync.journalComplete, true);
});

test('CoFly açılmadan önce yüklenmiş uçakta MCDU geçmişi kesin sayılmaz', async () => {
  const discoveryPort = discovery++;
  const [a, b] = await Promise.all([pilot({ discoveryPort }, false), pilot({ discoveryPort })]);
  await b.engine.joinSession(await a.engine.createSession('Kaptan'), 'Yardımcı');
  await until('eşitlendi', () => b.engine.events().some((e) => e.code === 'sync.mcduIncomplete'));
  assert.equal(b.engine.state.sync.journalComplete, false);
});
