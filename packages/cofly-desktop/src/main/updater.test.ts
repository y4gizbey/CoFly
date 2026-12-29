import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Updater, isNewer, parseRelease, signatureOf, type Signature, type UpdaterOptions } from './updater.js';

// GitHub'ın yerine geçen yerel sunucu; istekler gerçek HTTP üzerinden gider.
const installer = Buffer.alloc(3_000_000, 7);
const sha256 = createHash('sha256').update(installer).digest('hex');
const root = mkdtempSync(join(tmpdir(), 'cofly-update-'));
let served = installer;
let cut = false;
let hang = false;
let reply: { status: number; body: unknown };
let server: Server;
let base = '';
const release = (tag = 'v1.3.0', digest = `sha256:${sha256}`): object => ({
  tag_name: tag, draft: false, prerelease: false, body: 'Yenilikler\n<!-- protocol: 3.0 -->',
  assets: [{ name: 'CoFly-Setup-x64.exe', size: installer.length, digest, browser_download_url: `https://github.com/y4gizbey/CoFly/releases/download/${tag}/CoFly-Setup-x64.exe` }],
});
before(async () => {
  server = createServer((req, res) => {
    if (req.url!.startsWith('/repos/')) return void res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
    res.writeHead(200, { 'content-length': served.length });
    if (hang) return void res.write(served.subarray(0, 1000));
    if (cut) {
      res.write(served.subarray(0, 1_000_000), () => res.destroy());
      return;
    }
    res.end(served);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(root, { recursive: true, force: true });
});

const unsigned: Signature = { status: 'NotSigned', publisher: null };
function create(options: Partial<UpdaterOptions> = {}): { updater: Updater; phases: string[]; launched: string[]; dir: string } {
  served = installer;
  cut = hang = false;
  reply = { status: 200, body: release() };
  const dir = options.dir ?? mkdtempSync(join(root, 'u-'));
  const phases: string[] = [];
  const launched: string[] = [];
  const updater: Updater = new Updater({
    version: '1.2.0', protocol: '3.0', dir, executable: 'CoFly.exe', signatureOf: async () => unsigned, launch: async (file) => { launched.push(file); },
    fetch: (url, init) => fetch(base + new URL(url).pathname, init), onChange: () => { if (phases.at(-1) !== updater.state.phase) phases.push(updater.state.phase); }, ...options,
  });
  return { updater, phases, launched, dir };
}

test('sürümler sayısal karşılaştırılır, ön sürüm yeni sayılmaz', () => {
  assert.ok(isNewer('v1.10.0', '1.9.9') && isNewer('2.0.0', '1.99.99') && isNewer('1.2.1', '1.2.0'));
  assert.ok(!isNewer('1.2.0', '1.2.0') && !isNewer('1.1.9', '1.2.0') && !isNewer('v2.0.0-beta.1', '1.2.0') && !isNewer('latest', '1.2.0'));
});

test('yalnızca beklenen depodaki özetli kurulum dosyası kabul edilir', () => {
  const parsed = parseRelease(release());
  assert.deepEqual([parsed.version, parsed.sha256, parsed.protocol, parsed.notes], ['1.3.0', sha256, '3.0', 'Yenilikler']);
  const change = (patch: object): object => { const r = release() as { assets: object[] }; return { ...r, assets: [{ ...r.assets[0], ...patch }] }; };
  assert.throws(() => parseRelease(change({ browser_download_url: 'https://github.com/baskasi/CoFly/releases/download/v1.3.0/CoFly-Setup-x64.exe' })), /update.badResponse/);
  assert.throws(() => parseRelease(change({ digest: null })), /update.noDigest/);
  assert.throws(() => parseRelease(change({ size: 1e12 })), /update.badResponse/);
  assert.throws(() => parseRelease({ ...release(), prerelease: true }), /update.badResponse/);
  assert.throws(() => parseRelease({ ...release(), assets: [] }), /update.noInstaller/);
  assert.throws(() => parseRelease(null), /update.badResponse/);
});

test('denetler, indirir, doğrular ve istenince kurulumu başlatır', async () => {
  const { updater, phases, launched, dir } = create();
  await updater.check();
  assert.equal(updater.state.version, '1.3.0');
  assert.equal(updater.state.compatible, true);
  assert.equal(await updater.install(), false, 'indirilmeden kurulmamalı');
  await updater.download();
  assert.deepEqual(phases, ['checking', 'available', 'downloading', 'verifying', 'ready']);
  assert.equal(updater.state.received, installer.length);
  assert.equal(launched.length, 0, 'kullanıcı istemeden kurulmamalı');
  assert.equal(await updater.install(), true);
  assert.deepEqual(readFileSync(launched[0]), installer);
  // Yeni sürüm açılınca kayıt ve kurulum dosyası temizlenir.
  const next = create({ dir, version: '1.3.0' });
  assert.equal(next.updater.recover(), 'installed');
  assert.deepEqual(readdirSync(dir), []);
});

test('kurulum tamamlanmadıysa eski sürüm bunu bildirir ve yeniden denenebilir', async () => {
  const first = create();
  await first.updater.check();
  await first.updater.download();
  await first.updater.install();
  const again = create({ dir: first.dir });
  assert.equal(again.updater.recover(), 'failed');
  assert.equal(again.updater.state.error, 'update.notInstalled');
  await again.updater.check(true);
  assert.equal(again.updater.state.phase, 'available');
  assert.equal(again.updater.state.error, 'update.notInstalled', 'hata, yeniden denenene kadar görünür kalmalı');
  await again.updater.download();
  assert.equal(again.updater.state.phase, 'ready');
  assert.equal(create({ dir: first.dir }).updater.recover(), null, 'kurulum başlatılmadıysa sonuç yoktur');
});

test('kurulum izni verilmezse uygulama açık kalır ve yeniden indirmeden denenir', async () => {
  let exit = (): void => {};
  const { updater, dir } = create({ launch: async (_file, onExit) => { exit = onExit; } });
  await updater.check();
  await updater.download();
  assert.equal(await updater.install(), true);
  assert.equal(updater.state.phase, 'installing');
  exit();
  assert.deepEqual([updater.state.phase, updater.state.error], ['ready', 'update.notInstalled']);
  assert.deepEqual(readdirSync(dir), ['CoFly-Setup-1.3.0.exe']);
  assert.equal(await updater.install(), true);
});

test('bozuk, yarım ve değiştirilmiş dosya kurulmaz', async () => {
  const { updater, dir, launched } = create();
  await updater.check();
  served = Buffer.from(installer);
  served[10] ^= 1;
  await updater.download();
  assert.deepEqual([updater.state.phase, updater.state.error], ['failed', 'update.corrupt']);
  assert.deepEqual(readdirSync(dir), []);
  served = installer;
  cut = true;
  await updater.download();
  assert.equal(updater.state.error, 'update.interrupted');
  cut = false;
  await updater.download();
  assert.equal(updater.state.phase, 'ready');
  writeFileSync(join(dir, 'CoFly-Setup-1.3.0.exe'), 'baska');
  assert.equal(await updater.install(), false);
  assert.equal(updater.state.error, 'update.corrupt');
  assert.equal(launched.length, 0);
});

test('imza kuralları', async () => {
  const run = async (next: Signature, current: Signature): Promise<[string, boolean | null]> => {
    const { updater } = create({ signatureOf: async (file) => (file === 'CoFly.exe' ? current : next) });
    await updater.check();
    await updater.download();
    return [updater.state.error ?? updater.state.phase, updater.state.signed];
  };
  const signed: Signature = { status: 'Valid', publisher: 'CN=CoFly' };
  assert.deepEqual(await run(unsigned, unsigned), ['ready', false]);
  assert.deepEqual(await run(signed, unsigned), ['ready', true]);
  assert.deepEqual(await run(signed, signed), ['ready', true]);
  assert.equal((await run(unsigned, signed))[0], 'update.badSignature');
  assert.equal((await run({ status: 'Valid', publisher: 'CN=Baska' }, signed))[0], 'update.badSignature');
  assert.equal((await run({ status: 'HashMismatch', publisher: 'CN=CoFly' }, unsigned))[0], 'update.badSignature');
});

test('indirme durdurulur ve baştan alınabilir', async () => {
  const { updater, dir } = create();
  await updater.check();
  hang = true;
  const running = updater.download();
  await new Promise((resolve) => setTimeout(resolve, 100));
  updater.cancel();
  await running;
  assert.deepEqual([updater.state.phase, updater.state.error, existsSync(join(dir, 'CoFly-Setup-1.3.0.exe.part'))], ['available', null, false]);
  hang = false;
  await updater.download();
  assert.equal(updater.state.phase, 'ready');
});

test('ağ hatası açılışta sessiz, elle denetimde görünürdür', async () => {
  const { updater } = create();
  reply = { status: 503, body: {} };
  await updater.check(true);
  assert.deepEqual([updater.state.phase, updater.state.error], ['idle', null]);
  await updater.check();
  assert.deepEqual([updater.state.phase, updater.state.error], ['failed', 'update.unavailable']);
  reply = { status: 403, body: {} };
  await updater.check();
  assert.equal(updater.state.error, 'update.rateLimited');
  reply = { status: 200, body: release('v1.2.0') };
  await updater.check();
  assert.equal(updater.state.phase, 'current');
  reply = { status: 200, body: { ...release('v1.4.0'), body: '<!-- protocol: 4.0 -->' } };
  await updater.check();
  assert.equal(updater.state.compatible, false);
});

test('Windows imza durumu gerçek dosyalardan okunur', { skip: process.platform !== 'win32' }, async () => {
  const signed = await signatureOf(join(process.env.SystemRoot!, 'explorer.exe'));
  assert.equal(signed.status, 'Valid');
  assert.match(signed.publisher ?? '', /Microsoft/);
  const plain = join(root, 'duz.exe');
  writeFileSync(plain, readFileSync(process.execPath).subarray(0, 4096));
  assert.notEqual((await signatureOf(plain)).status, 'Valid');
});
