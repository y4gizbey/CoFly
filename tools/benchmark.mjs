// CoFly oturumu açıkken ve kapalıyken simülatörün kare hızını dönüşümlü ölçer.
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { CoFlyEngine } from '../packages/cofly-engine/dist/index.js';
import { MockTransport, SimAdapter, SimConnectTransport } from '../packages/cofly-simbridge/dist/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const role = process.argv[2];
if (role === 'real' || role === 'mock') {
  const port = new SimAdapter(role === 'real' ? new SimConnectTransport('CoFly Benchmark') : new MockTransport());
  const engine = new CoFlyEngine({ port, appVersion: 'bench', relayUrl: null, p2p: false, discoveryPort: 48998 });
  port.start();
  while (port.presence.sim !== 'ready') await sleep(100);
  if (role === 'real') process.send({ code: await engine.createSession('A') });
  else await engine.joinSession(process.argv[3], 'B');
  let cpu;
  process.on('message', (m) => {
    if (m === 'start') cpu = { at: performance.now(), use: process.cpuUsage() };
    if (m === 'stop') {
      const use = process.cpuUsage(cpu.use);
      process.send({ core: (use.user + use.system) / 10 / (performance.now() - cpu.at), rss: process.memoryUsage().rss / 1048576 });
    }
    if (m === 'quit') { engine.dispose(); port.stop(); setTimeout(() => process.exit(0), 600); }
  });
} else {
  const sc = createRequire(import.meta.url)('node-simconnect');
  const { handle } = await sc.open('CoFly Frame Counter', sc.Protocol.SunRise);
  handle.subscribeToSystemEvent(1, 'Frame');
  let frames = 0;
  handle.on('eventFrame', () => { frames++; });
  const seconds = 9;
  const fps = async () => { const n = frames; const t = performance.now(); await sleep(seconds * 1000); return ((frames - n) * 1000) / (performance.now() - t); };
  const self = new URL(import.meta.url).pathname.slice(1);
  const once = (child) => new Promise((r) => child.once('message', r));
  const off = [];
  const on = [];
  for (let round = 0; round < 2; round++) {
    off.push(await fps());
    const a = fork(self, ['real']);
    const { code } = await once(a);
    const b = fork(self, ['mock', code]);
    await sleep(4500);
    a.send('start');
    on.push(await fps());
    const result = once(a);
    a.send('stop');
    const { core, rss } = await result;
    console.log(`motor işlemi: tek çekirdeğin %${core.toFixed(2)}'si, ${rss.toFixed(0)} MB`);
    b.send('quit');
    a.send('quit');
    await sleep(1500);
  }
  off.push(await fps());
  const avg = (l) => l.reduce((x, y) => x + y, 0) / l.length;
  console.log('kapalı', off.map((x) => x.toFixed(2)).join(' '), '| açık', on.map((x) => x.toFixed(2)).join(' '), `| fark %${(((avg(off) - avg(on)) / avg(off)) * 100).toFixed(2)}`);
  process.exit(0);
}
