import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node22', logLevel: 'warning', legalComments: 'none' };
// ssh2'nin isteğe bağlı yerel hızlandırıcıları kurulmaz; kütüphane onlar olmadan Node'un kendi şifrelemesini kullanır.
// node-datachannel yerel ikili taşıdığı için paketlenmeden yüklenir.
await build({
  ...common, entryPoints: ['src/main/main.ts'], outfile: 'app/main.mjs', format: 'esm', external: ['electron', 'node-datachannel', 'cpu-features', '*.node'],
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
});
await build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'app/preload.cjs', format: 'cjs', external: ['electron'] });
