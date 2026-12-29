// Sürüm notlarını CHANGELOG.md'den üretir: node tools/release-notes.mjs v1.2.3 <kurulum dosyası> <çıktı>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { PROTOCOL_MAJOR, PROTOCOL_MINOR } from '../packages/cofly-protocol/dist/index.js';
import pkg from '../package.json' with { type: 'json' };

const [tag, installer, output] = process.argv.slice(2);
if (tag !== `v${pkg.version}`) throw new Error(`Etiket ${tag}, sürüm ${pkg.version}: ikisi aynı olmalı`);
const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const section = changelog.split(/^## /m).find((s) => s.startsWith(`${pkg.version}\n`));
if (!section) throw new Error(`CHANGELOG.md içinde ${pkg.version} bölümü yok`);
const docs = `https://github.com/y4gizbey/CoFly/blob/${tag}`;
const hash = createHash('sha256').update(readFileSync(installer)).digest('hex');
writeFileSync(output, `${section.slice(section.indexOf('\n')).trim()}

## Kurulum

Windows 10/11 x64, Microsoft Flight Simulator 2024 ve iniBuilds A320neo V2 gerekir. \`CoFly-Setup-x64.exe\` dosyasını indirip çalıştır. [Ayrıntılar](${docs}/INSTALLATION.md)

Kurulum dosyası imzalı değildir; Windows SmartScreen uyarı gösterebilir.

## Bilinen sınırlar

Denenmeyenler ve uçağın izin vermedikleri: [tam liste](${docs}/KNOWN_LIMITATIONS.md), [desteklenen kontroller](${docs}/AIRCRAFT_SUPPORT.md)

SHA-256: \`${hash}\`

<!-- protocol: ${PROTOCOL_MAJOR}.${PROTOCOL_MINOR} -->
`);
