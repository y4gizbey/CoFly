import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import electronPath from 'electron';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { RelayServer } from '@cofly/relay';

// Gerçek Electron pencereleri, sahte uçak ve yerel relay ile uçtan uca deneme.
const shots = process.env.COFLY_SHOTS;
const dir = mkdtempSync(join(tmpdir(), 'cofly-e2e-'));
const relay = new RelayServer({ host: '127.0.0.1', port: 0 });
interface Seat { app: ElectronApplication; page: Page; errors: string[] }
let captain: Seat;
let officer: Seat;

async function open(name: string, language: 'tr' | 'en', relayUrl: string): Promise<Seat> {
  const data = join(dir, name);
  mkdirSync(data);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ language, pilotName: name, relayUrl, internet: false }));
  const app = await _electron.launch({
    executablePath: electronPath as unknown as string, cwd: join(import.meta.dirname, '..'),
    args: ['.', '--mock', `--user-data-dir=${data}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(only);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForSelector('.topbar');
  return { app, page, errors };
}
const shot = async (seat: Seat, name: string): Promise<void> => { if (shots) await seat.page.screenshot({ path: join(shots, `${name}.png`) }); };
const go = (seat: Seat, index: number): Promise<void> => seat.page.locator('.topbar nav button').nth(index).click();

const only = process.env.COFLY_TIMEOUT ? Number(process.env.COFLY_TIMEOUT) : 8000;
before(async () => {
  const url = `ws://127.0.0.1:${await relay.start()}`;
  [captain, officer] = await Promise.all([open('Deniz', 'tr', url), open('Robin', 'en', url)]);
});
after(async () => {
  for (const s of [captain, officer]) if (s?.errors.length) console.log(s.errors);
  await Promise.allSettled([captain?.app.close(), officer?.app.close()]);
  await relay.stop();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

test('oturum açılır, kodla katılınır, kontrol devredilir', async () => {
  const c = captain.page;
  const o = officer.page;
  await c.getByText('Uçak hazır').waitFor();
  await shot(captain, 'dashboard-idle');
  await o.getByLabel('Join code').fill('YANLIS');
  await o.getByRole('button', { name: 'Join', exact: true }).click();
  await o.getByRole('alert').getByText('That code is not valid').waitFor();
  await shot(officer, 'dashboard-error');
  await c.getByRole('button', { name: 'Oturum aç' }).click();
  const code = await c.locator('.code-row output').innerText();
  await o.getByLabel('Join code').fill(code);
  await o.getByRole('button', { name: 'Join', exact: true }).click();
  await o.getByText('Deniz has control').waitFor();
  await c.getByText('Robin').first().waitFor();
  await shot(captain, 'dashboard-live');
  await o.getByRole('button', { name: 'Request control' }).click();
  await c.getByRole('alertdialog').getByText('Robin uçuş kontrolünü istiyor').waitFor();
  await shot(captain, 'dashboard-transfer');
  await c.getByRole('button', { name: 'Kabul et' }).click();
  await o.getByText('You have control').waitFor();
});

test('tüm sayfalar açılır, ses karşı tarafa ulaşır', async () => {
  await go(captain, 2);
  await captain.page.getByRole('heading', { name: 'Intercom' }).waitFor();
  await captain.page.waitForTimeout(800);
  const received = officer.page.evaluate(() => new Promise<number>((resolve) => {
    let n = 0;
    const off = window.cofly.onVoice(() => { n++; });
    setTimeout(() => { off(); resolve(n); }, 2000);
  }));
  await captain.page.locator('h1').click();
  await captain.page.keyboard.down('v');
  await captain.page.waitForTimeout(1000);
  await shot(captain, 'crew');
  await captain.page.keyboard.up('v');
  const frames = await received;
  assert.ok(frames > 25 && frames < 75, `bas konuş süresince çerçeve gelmeli, geldi: ${frames}`);
  for (const [index, name] of [[1, 'plan-empty'], [3, 'diagnostics'], [4, 'settings']] as const) {
    await go(captain, index);
    await captain.page.waitForTimeout(500);
    await shot(captain, name);
  }
});

test('ayar değişikliği kaydedilir, geçersiz relay reddedilir', async () => {
  const p = officer.page;
  await go(officer, 4);
  await p.getByLabel('Your name').fill('Robin K');
  await p.getByLabel('Your name').press('Enter');
  await p.getByRole('button', { name: 'Connection' }).click();
  await p.getByLabel('Your own relay (optional)').fill('ws://relay.example.com');
  await p.getByLabel('Your own relay (optional)').press('Enter');
  await p.getByText('Use an address that starts with wss://').waitFor();
  await shot(officer, 'settings-connection');
  await p.getByRole('button', { name: 'About' }).click();
  for (const name of ['Yağız Efe Ağcahan', 'Rahmi Çınar Sarı', 'Emir Kaya']) await p.getByText(name, { exact: true }).waitFor();
  // Gerçek tarayıcı açılmasın diye yalnızca istenen adres kaydedilir.
  await officer.app.evaluate(({ shell }) => { shell.openExternal = async (url) => { (globalThis as { opened?: string }).opened = url; }; });
  await p.getByRole('button', { name: 'Support CoFly' }).click();
  await assert.doesNotReject(async () => {
    for (let i = 0; i < 50; i++) {
      if (await officer.app.evaluate(() => (globalThis as { opened?: string }).opened) === 'https://github.com/sponsors/Sefflex') return;
      await p.waitForTimeout(40);
    }
    throw new Error('sponsor bağlantısı açılmadı');
  });
  await shot(officer, 'settings-about');
  const settings = await p.evaluate(async () => (await window.cofly.getState()).settings);
  assert.equal(settings.pilotName, 'Robin K');
  assert.ok(settings.relayUrl.startsWith('ws://127.0.0.1'));
});

test('ATC izin notu iki pilotta da görünür', async () => {
  await go(captain, 1);
  await go(officer, 1);
  await captain.page.getByLabel('Squawk').fill('4271');
  await captain.page.getByLabel('Squawk').press('Enter');
  await officer.page.locator('input[data-field="squawk"][value="4271"]').waitFor();
  await officer.page.getByLabel('Runway', { exact: true }).fill('34L');
  await officer.page.getByLabel('Runway', { exact: true }).press('Enter');
  await captain.page.locator('input[data-field="runway"][value="34L"]').waitFor();
  assert.equal(await captain.page.getByLabel('Squawk').inputValue(), '4271');
  await captain.page.getByText('Son düzenleyen: Robin').waitFor();
  await shot(captain, 'atc');
});

test('ses karakteri oturum sürerken değişir, mikrofon testi kaydı çalar', async () => {
  const p = officer.page;
  await go(officer, 4);
  await p.getByRole('button', { name: 'Audio' }).click();
  await p.getByLabel('Mode').selectOption({ label: 'Aviation Radio' });
  await p.getByLabel('Effect strength').waitFor();
  await p.getByLabel('Push-to-talk clicks').click();
  await p.getByRole('button', { name: 'Record 4 seconds' }).click();
  await p.getByText('Speak now.').waitFor();
  await p.getByText('Playing your recording.').waitFor();
  await shot(officer, 'settings-audio');
  await p.getByRole('button', { name: 'Play again' }).and(p.locator(':enabled')).waitFor();
  const { audio } = await p.evaluate(async () => (await window.cofly.getState()).settings);
  assert.deepEqual([audio.effect, audio.pttTones, audio.effectLevel], ['radio', true, 70]);
});

test('güncelleme ekranı açılır, kaynaktan çalışan uygulama kurulum yapmaz', async () => {
  const p = officer.page;
  await go(officer, 4);
  await p.getByRole('button', { name: 'Updates' }).click();
  await p.getByRole('button', { name: 'Check for updates' }).waitFor();
  await p.getByText('It downloads and installs only when you ask').waitFor();
  await shot(officer, 'settings-update');
  assert.deepEqual(await p.evaluate(() => window.cofly.downloadUpdate()), { ok: false, code: 'update.notPackaged' });
  assert.deepEqual(await p.evaluate(() => window.cofly.installUpdate()), { ok: false, code: 'update.inSession' });
});

test('dar pencerede yatay taşma olmaz ve sayfalar hata vermez', async () => {
  const win = await captain.app.browserWindow(captain.page);
  await win.evaluate((w) => w.setSize(430, 860));
  for (let i = 0; i < 5; i++) {
    await go(captain, i);
    await captain.page.waitForTimeout(250);
    const overflow = await captain.page.evaluate(() => { const m = document.querySelector('main')!; return m.scrollWidth - m.clientWidth; });
    assert.ok(overflow <= 0, `sayfa ${i} taşıyor: ${overflow}px`);
    await shot(captain, `mobile-${i}`);
  }
  assert.deepEqual([...captain.errors, ...officer.errors], []);
});

test('kaptan bitirince diğer pilot başa döner', async () => {
  await go(captain, 0);
  await captain.page.getByRole('button', { name: 'Oturumu bitir' }).click();
  await go(officer, 0);
  await officer.page.getByRole('button', { name: 'Create session' }).waitFor();
});
