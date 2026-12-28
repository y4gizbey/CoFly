import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { after, describe, test } from 'node:test';
import { CoFlyEngine } from '@cofly/engine';
import ssh2 from 'ssh2';
import { WebSocketServer, type WebSocket } from 'ws';
import { MockTransport, SimAdapter } from './index.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(what: string, check: () => boolean, ms = 20_000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) assert.fail(`beklenen durum oluşmadı: ${what}`);
    await sleep(20);
  }
}
const cleanups: (() => unknown)[] = [];
after(async () => { for (const c of cleanups.reverse()) await c(); setTimeout(() => process.exit(), 800).unref(); });

/** Nostr'un burada kullanılan kısmı: abone ol, geçici olayı abonelere dağıt. */
async function signalServer(): Promise<{ url: string; seen: string[]; stop(): void }> {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise((r) => server.once('listening', r));
  const topics = new Map<WebSocket, string>();
  const seen: string[] = [];
  server.on('connection', (socket) => socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as [string, string | { tags: string[][] }, { '#x': string[] }];
    if (message[0] === 'REQ') topics.set(socket, message[2]['#x'][0]);
    else if (message[0] === 'EVENT' && typeof message[1] === 'object') {
      seen.push(String(data));
      for (const [other, topic] of topics) if (topic === message[1].tags[0][1]) other.send(JSON.stringify(['EVENT', 'cofly', message[1]]));
    }
  }));
  const stop = (): void => { for (const c of server.clients) c.terminate(); server.close(); };
  cleanups.push(stop);
  return { url: `ws://127.0.0.1:${(server.address() as { port: number }).port}`, seen, stop };
}

/** Tünel servisinin yaptığı iş: SSH ile gelen istemci için dışarıya açık bir port açıp bağlantıları geri taşımak. */
async function tunnelServer(): Promise<{ port: number; dropAll(): void; opened: () => number }> {
  const key = ssh2.utils.generateKeyPairSync('ed25519').private;
  let opened = 0;
  const live = new Set<ssh2.Connection>();
  const server = new ssh2.Server({ hostKeys: [key] }, (client) => {
    live.add(client);
    let origin = '';
    const entry = createServer((socket) => client.forwardOut('', 80, '127.0.0.1', 1, (error, stream) => {
      if (error) return socket.destroy();
      socket.on('error', () => stream.end());
      stream.on('error', () => socket.destroy());
      socket.pipe(stream).pipe(socket);
    }));
    client.on('error', () => {});
    client.on('close', () => { live.delete(client); entry.close(); });
    client.on('authentication', (ctx) => ctx.accept());
    client.on('request', (accept, _reject, name) => {
      if (name !== 'tcpip-forward') return;
      entry.listen(0, '127.0.0.1', () => {
        opened++;
        origin = `http://127.0.0.1:${(entry.address() as { port: number }).port}`;
        accept?.();
      });
    });
    client.on('session', (accept) => accept().on('shell', (ok) => ok().write(`Adres: ${origin}\r\n`)));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  cleanups.push(() => server.close());
  return { port: (server.address() as { port: number }).port, dropAll: () => { for (const c of live) c.end(); }, opened: () => opened };
}
const provider = (port: number) => ({ host: '127.0.0.1', port, user: 'cofly', address: /http:\/\/127\.0\.0\.1:\d+/ });

let discovery = 48300;
async function pilot(signals: string[], tunnels: ReturnType<typeof provider>[], p2p: boolean) {
  const sim = new MockTransport();
  const port = new SimAdapter(sim);
  // Her pilot ayrı keşif portu kullanır; böylece yerel ağ yolu devre dışı kalır.
  const engine = new CoFlyEngine({ port, appVersion: '1.1.0', relayUrl: null, internet: { signals, tunnels }, stun: [], p2p, discoveryPort: discovery++ });
  port.start();
  cleanups.push(() => { engine.dispose(); port.stop(); });
  await until('uçak', () => port.presence.sim === 'ready');
  return { sim, engine };
}

describe('otomatik internet bağlantısı', { concurrency: true }, () => {
  test('kodla bulunur ve doğrudan bağlanır; buluşma hattı kodu ve içeriği görmez', async () => {
    const signal = await signalServer();
    const [a, b] = await Promise.all([pilot([signal.url], [], true), pilot(['ws://127.0.0.1:9', signal.url], [], true)]);
    const code = await a.engine.createSession('Kaptan');
    await until('hazır', () => a.engine.state.internet === 'ready');
    await b.engine.joinSession(code, 'Yardımcı');
    await until('bağlı', () => b.engine.state.status === 'connected');
    assert.equal(b.engine.state.quality[0]?.path, 'p2p');
    assert.equal(a.engine.state.quality[0]?.path, 'p2p');
    a.sim.user('L:ini_apu_master_switch', 1);
    await until('eşitleme', () => b.sim.vars.get('L:ini_apu_master_switch') === 1);
    const wire = signal.seen.join('');
    assert.ok(signal.seen.length >= 2);
    for (const secret of [code, code.replaceAll('-', ''), code.slice(5), 'candidate', '"offer"']) assert.ok(!wire.includes(secret), secret);
    // Buluşma hattı kapansa da kurulmuş oturum sürer.
    signal.stop();
    b.sim.user('L:ini_beacon_light_switch', 1);
    await until('hat kapandıktan sonra eşitleme', () => a.sim.vars.get('L:ini_beacon_light_switch') === 1);
  });

  test('doğrudan yol yoksa yedek sunucu kendiliğinden açılır, tünel koparsa yenisiyle toparlanır', async () => {
    const [signal, tunnel] = await Promise.all([signalServer(), tunnelServer()]);
    // İlk servis ulaşılamaz; sıradakine geçilmelidir.
    const tunnels = [provider(9), provider(tunnel.port)];
    const [a, b] = await Promise.all([pilot([signal.url], tunnels, false), pilot([signal.url], [], false)]);
    await b.engine.joinSession(await a.engine.createSession('Kaptan'), 'Yardımcı');
    await until('bağlı', () => b.engine.state.status === 'connected');
    assert.equal(b.engine.state.quality[0]?.path, 'relay');
    assert.equal(tunnel.opened(), 1);
    tunnel.dropAll();
    await until('kopuş', () => b.engine.state.status === 'reconnecting');
    a.sim.user('L:ini_apu_master_switch', 1);
    await until('yeniden bağlandı', () => b.engine.state.status === 'connected', 30_000);
    await until('kaçırılan değişiklik', () => b.sim.vars.get('L:ini_apu_master_switch') === 1);
    assert.equal(tunnel.opened(), 2);
  });

  test('yanlış kodla kimse bulunamaz', async () => {
    const signal = await signalServer();
    const [a, b] = await Promise.all([pilot([signal.url], [], true), pilot([signal.url], [], true)]);
    const code = await a.engine.createSession('Kaptan');
    const wrong = code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A');
    await assert.rejects(b.engine.joinSession(wrong, 'Yabancı'), /join\.notFound/);
    assert.equal(a.engine.state.session?.crew.length, 1);
  });

  test('buluşma hattına hiç ulaşılamazsa nedeni bildirilir', async () => {
    const b = await pilot(['ws://127.0.0.1:9'], [], true);
    await assert.rejects(b.engine.joinSession('ABCD-EFG-HJKM', 'Yardımcı'), /join\.unreachable/);
  });
});
