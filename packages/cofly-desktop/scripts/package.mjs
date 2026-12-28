// Kurulum dosyasını üretir. Ortamda bir kod imzalama kimliği varsa exe dosyalarını imzalar ve imzayı doğrular;
// yoksa imzasız üretir ve bunu açıkça yazar. --require-signed verilirse imzasız çıktı hata sayılır.
// --output=<klasör> çıktıyı başka bir yere yazar.
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { Platform, Arch, build } from 'electron-builder';
import pkg from '../package.json' with { type: 'json' };

const env = process.env;
const TIMESTAMP = 'http://timestamp.digicert.com';

/** Parola ve anahtarlar bu dosyaya girmez; yalnızca hangi yöntemin kullanılacağı seçilir. */
function signingFromEnv() {
  if (env.COFLY_AZURE_ENDPOINT) {
    const required = ['COFLY_AZURE_ACCOUNT', 'COFLY_AZURE_PROFILE', 'COFLY_PUBLISHER'];
    const missing = required.filter((name) => !env[name]);
    if (missing.length) throw new Error(`Azure ile imzalama için eksik: ${missing.join(', ')}`);
    return {
      how: 'Azure Artifact Signing',
      win: { azureSignOptions: { endpoint: env.COFLY_AZURE_ENDPOINT, codeSigningAccountName: env.COFLY_AZURE_ACCOUNT, certificateProfileName: env.COFLY_AZURE_PROFILE, publisherName: env.COFLY_PUBLISHER } },
    };
  }
  const signtoolOptions = { signingHashAlgorithms: ['sha256'], rfc3161TimeStampServer: env.COFLY_TIMESTAMP_URL || TIMESTAMP };
  if (env.COFLY_SIGN_THUMBPRINT) {
    const thumbprint = env.COFLY_SIGN_THUMBPRINT.replace(/\s/g, '').toUpperCase();
    if (!/^[0-9A-F]{40}$/.test(thumbprint)) throw new Error('COFLY_SIGN_THUMBPRINT 40 karakterlik SHA-1 parmak izi olmalı');
    return { how: 'Windows sertifika deposu veya donanım anahtarı', win: { signtoolOptions: { ...signtoolOptions, certificateSha1: thumbprint } } };
  }
  if (env.WIN_CSC_LINK || env.CSC_LINK) return { how: 'PFX dosyası', win: { signtoolOptions } };
  return null;
}

const signing = signingFromEnv();
if (!signing && process.argv.includes('--require-signed')) {
  console.error('İmzalama kimliği tanımlı değil. Seçenekler INSTALLATION.md dosyasında.');
  process.exit(1);
}
const output = process.argv.find((a) => a.startsWith('--output='))?.slice('--output='.length);
const config = { ...pkg.build, directories: { ...pkg.build.directories, ...(output ? { output } : {}) } };
// Yalnızca hattı denemek için: sıkıştırma yapmaz, çıktı dağıtılmaz.
if (process.argv.includes('--no-compress')) config.compression = 'store';
const files = await build({
  targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
  config: signing ? { ...config, win: { ...config.win, ...signing.win, signExts: ['.node'], forceCodeSigning: true } } : config,
});
const installer = files.find((f) => f.endsWith('.exe'));
if (!signing) {
  console.log(`\nİMZASIZ: ${installer}\nDağıtım için güvenilir bir kod imzalama sertifikası gerekir; Windows SmartScreen uyarı gösterebilir.`);
} else {
  console.log(`\nİmzalandı (${signing.how}). İmza zinciri doğrulanıyor.`);
  const app = resolve(import.meta.dirname, '..', config.directories.output, 'win-unpacked', `${config.productName}.exe`);
  const check = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(import.meta.dirname, 'verify-signature.ps1'), installer, app], { stdio: 'inherit' });
  process.exit(check.status ?? 1);
}
