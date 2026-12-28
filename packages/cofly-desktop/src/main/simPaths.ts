import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SimInstall } from '../shared/api.js';

/** MSFS 2024'ün paket klasörünü, simülatörün kendi ayar dosyasından okur. */
export function findSimInstalls(env: NodeJS.ProcessEnv, manual: string): SimInstall[] {
  const found: SimInstall[] = [];
  const add = (edition: SimInstall['edition'], packages: string): void => {
    if (found.some((f) => f.packages.toLowerCase() === packages.toLowerCase())) return;
    const community = join(packages, 'Community');
    found.push({ edition, packages, community, exists: existsSync(community) });
  };
  if (manual) add('custom', manual);
  const configs: [SimInstall['edition'], string | undefined, string[]][] = [
    ['store', env.LOCALAPPDATA, ['Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt']],
    ['steam', env.APPDATA, ['Microsoft Flight Simulator 2024', 'UserCfg.opt']],
  ];
  for (const [edition, root, parts] of configs) {
    if (!root) continue;
    try {
      const path = parsePackagesPath(readFileSync(join(root, ...parts), 'utf8'));
      if (path) add(edition, path);
    } catch {
      // Bu sürüm kurulu değil.
    }
  }
  return found;
}
export const parsePackagesPath = (config: string): string | null => /^\s*InstalledPackagesPath\s+"([^"]+)"/m.exec(config)?.[1] ?? null;
