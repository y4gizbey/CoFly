// AIRCRAFT_SUPPORT.md içindeki kontrol tablosunu profilden üretir: node tools/aircraft-table.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { a320neoV2 } from '../packages/cofly-simbridge/dist/a320neoV2.js';

const file = new URL('../AIRCRAFT_SUPPORT.md', import.meta.url);
const EVIDENCE = { verified: 'Okuma ve yazma', readable: 'Yalnızca okuma', documented: 'Denenmedi', failed: 'Yazma başarısız' };
const KIND = { state: 'Konum', press: 'Basış', key: 'MCDU tuşu', axis: 'Sürekli', derived: 'Uçuran pilottan izlenir' };
const target = (t) => t.from === 'lever' ? `THROTTLE${t.engine}_* olayları` : (t.from === 'input' || t.to === 'input' ? `InputEvent ${t.name}` : t.to === 'event' ? `Olay ${t.zero ? `${t.name} / ${t.zero}` : t.name}` : t.to === 'none' || !t.name ? 'yok' : t.name);
const groups = new Map();
for (const c of a320neoV2.controls) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
const lines = [];
for (const [group, controls] of groups) {
  if (group.startsWith('mcdu')) {
    const keys = (e) => controls.filter((c) => (c.evidence === 'verified') === e).map((c) => c.id.split('.')[1]);
    lines.push(`### ${group}`, '', `${controls.length} tuş, \`L:INI_${group.toUpperCase()}_<TUŞ>\` üzerinden okunur ve yazılır; geçmişi saklanır. Gerçek uçakta denenen: ${keys(true).length}.`);
    if (keys(false).length) lines.push(`Denendiği sayfada işlevi olmadığı için tepkisi görülemeyen: ${keys(false).join(', ')}.`);
    lines.push('');
    continue;
  }
  lines.push(`### ${group}`, '', '| Kontrol | Okuma | Yazma | Eşitleme | Gerçek uçakta |', '| --- | --- | --- | --- | --- |');
  for (const c of controls) lines.push(`| ${c.label.tr} | \`${target(c.read)}\` | \`${target(c.write)}\` | ${KIND[c.kind]} | ${EVIDENCE[c.evidence]} |`);
  lines.push('');
}
lines.push('### Eşitlenmeyenler', '', '| Kontrol | Neden |', '| --- | --- |', ...a320neoV2.unsupported.map((u) => `| ${u.label.tr} | ${u.reason.tr} |`), '');
const count = (e) => a320neoV2.controls.filter((c) => c.evidence === e).length;
const summary = `Toplam ${a320neoV2.controls.length} kontrol: ${count('verified')} okuma ve yazma denendi, ${count('readable')} yalnızca okuma denendi, ${count('documented')} denenmedi, ${count('failed')} yazma başarısız.`;
const text = readFileSync(file, 'utf8').replace(/(<!-- tablo -->)[\s\S]*(<!-- \/tablo -->)/, () => `<!-- tablo -->\n${summary}\n\n${lines.join('\n')}<!-- /tablo -->`);
writeFileSync(file, text);
console.log(summary);
