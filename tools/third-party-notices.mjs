// Uygulamayla dağıtılan paketlerin lisans metinlerini toplar: node tools/third-party-notices.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
// Arayüz paketleri derlemeye gömüldüğü için devDependencies altında durur; onlar burada tek tek sayılır.
const queue = ['react', 'react-dom', 'lucide-react', '@fontsource/barlow', '@fontsource/barlow-semi-condensed', '@fontsource/b612-mono'];
for (const name of ['desktop', 'engine', 'protocol', 'relay', 'simbridge']) queue.push(...Object.keys(read(join(root, `packages/cofly-${name}/package.json`)).dependencies ?? {}));

const seen = new Set();
const sections = [];
while (queue.length) {
  const name = queue.shift();
  if (name.startsWith('@cofly/') || seen.has(name)) continue;
  seen.add(name);
  const folder = join(root, 'node_modules', name);
  const pkg = read(join(folder, 'package.json'));
  queue.push(...Object.keys(pkg.dependencies ?? {}));
  const files = readdirSync(folder).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).sort();
  const texts = files.map((f) => readFileSync(join(folder, f), 'utf8'));
  // LGPL, dayandığı GPL metninin de birlikte verilmesini ister; paket yalnızca LGPL'yi içerir.
  if (/^LGPL-3/.test(pkg.license)) texts.push(readFileSync(join(root, 'licenses/GPL-3.0.txt'), 'utf8'));
  if (!files.length) throw new Error(`${name} paketinde lisans dosyası yok`);
  const license = typeof pkg.license === 'string' ? pkg.license : pkg.licenses?.map((l) => l.type).join(', ') ?? 'LICENSE';
  const source = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? pkg.homepage ?? '').replace(/^git\+/, '').replace(/^git:/, 'https:');
  sections.push({ name, text: [`${name} ${pkg.version}`, `License: ${license}`, `Source: ${source}`, '', ...texts.map((t) => t.replace(/\r\n/g, '\n').trim())].join('\n') });
}
sections.sort((a, b) => a.name.localeCompare(b.name, 'en'));
const line = `\n\n${'-'.repeat(78)}\n\n`;
writeFileSync(join(root, 'THIRD_PARTY_NOTICES.txt'), `CoFly includes the following third-party software. Electron and Chromium notices are\nshipped separately as LICENSE.electron.txt and LICENSES.chromium.html.${line}${sections.map((s) => s.text).join(line)}\n`);
console.log(sections.map((s) => s.text.split('\n').slice(0, 2).join(' | ')).join('\n'));
