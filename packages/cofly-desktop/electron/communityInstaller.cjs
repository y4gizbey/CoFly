const fs = require('node:fs');
const path = require('node:path');

/**
 * MSFS 2020 & MSFS 2024 Community klasörlerini tüm kaynaklardan otomatik tespit eder.
 */
function detectCommunityFolders() {
  const found = [];
  const seen = new Set();

  const addIfValid = (simLabel, folderPath) => {
    if (!folderPath) return;
    const normalized = path.normalize(folderPath.trim());
    if (seen.has(normalized.toLowerCase())) return;
    try {
      if (fs.existsSync(normalized) && fs.statSync(normalized).isDirectory()) {
        seen.add(normalized.toLowerCase());
        found.push({ sim: simLabel, path: normalized });
      }
    } catch {
      // ignore inaccessible paths
    }
  };

  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';

  const userCfgCandidates = [
    {
      sim: 'MSFS 2024 (MS Store)',
      cfg: path.join(localAppData, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt'),
      fallback: path.join(localAppData, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'Packages', 'Community'),
    },
    {
      sim: 'MSFS 2024 (Steam)',
      cfg: path.join(appData, 'Microsoft Flight Simulator 2024', 'UserCfg.opt'),
      fallback: path.join(appData, 'Microsoft Flight Simulator 2024', 'Packages', 'Community'),
    },
    {
      sim: 'MSFS 2020 (MS Store)',
      cfg: path.join(localAppData, 'Packages', 'Microsoft.FlightSimulator_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt'),
      fallback: path.join(localAppData, 'Packages', 'Microsoft.FlightSimulator_8wekyb3d8bbwe', 'LocalCache', 'Packages', 'Community'),
    },
    {
      sim: 'MSFS 2020 (Steam)',
      cfg: path.join(appData, 'Microsoft Flight Simulator', 'UserCfg.opt'),
      fallback: path.join(appData, 'Microsoft Flight Simulator', 'Packages', 'Community'),
    },
  ];

  for (const item of userCfgCandidates) {
    try {
      if (fs.existsSync(item.cfg)) {
        const content = fs.readFileSync(item.cfg, 'utf8');
        const lines = content.split(/\r?\n/);
        for (const line of lines) {
          const match = line.match(/InstalledPackagesPath\s+"([^"]+)"/i);
          if (match && match[1]) {
            const basePkg = match[1].trim();
            const comm = path.join(basePkg, 'Community');
            // Packages dizini varsa ama Community alt klasörü henüz açılmamışsa oluşturabiliriz
            if (fs.existsSync(basePkg) && !fs.existsSync(comm)) {
              try {
                fs.mkdirSync(comm, { recursive: true });
              } catch {
                // ignore
              }
            }
            addIfValid(item.sim, comm);
          }
        }
      }
    } catch {
      // ignore read errors
    }
    addIfValid(item.sim, item.fallback);
  }

  // Ek yaygın özel kurulum diskleri (C:, D:, E:, F:)
  for (const drive of ['C:', 'D:', 'E:', 'F:']) {
    addIfValid('MSFS Özel Disk', `${drive}\\MSFS\\Community`);
    addIfValid('MSFS 2024 Özel Disk', `${drive}\\MSFS 2024\\Community`);
    addIfValid('MSFS 2024 Özel Disk', `${drive}\\MSFS2024\\Community`);
    addIfValid('MSFS Özel Disk', `${drive}\\Microsoft Flight Simulator\\Community`);
  }

  return found;
}

function resolveBridgeSourceDir(appRootDir) {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'cofly-wasm-bridge') : '',
    path.join(appRootDir, '..', '..', 'wasm', 'cofly-wasm-bridge'),
    path.join(process.cwd(), 'Community', 'cofly-wasm-bridge'),
    path.join(process.cwd(), 'wasm', 'cofly-wasm-bridge'),
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'manifest.json'))) {
      return c;
    }
  }
  return null;
}

function copyBridgeToCommunity(communityPath, appRootDir) {
  const destDir = path.join(communityPath, 'cofly-wasm-bridge');
  const modulesDir = path.join(destDir, 'modules');
  fs.mkdirSync(modulesDir, { recursive: true });

  const sourceDir = resolveBridgeSourceDir(appRootDir);
  if (sourceDir) {
    const manifestSrc = path.join(sourceDir, 'manifest.json');
    const layoutSrc = path.join(sourceDir, 'layout.json');
    if (fs.existsSync(manifestSrc)) {
      fs.copyFileSync(manifestSrc, path.join(destDir, 'manifest.json'));
    }
    if (fs.existsSync(layoutSrc)) {
      fs.copyFileSync(layoutSrc, path.join(destDir, 'layout.json'));
    }
    const wasmSrc = path.join(sourceDir, 'modules', 'cofly-wasm-bridge.wasm');
    if (fs.existsSync(wasmSrc)) {
      fs.copyFileSync(wasmSrc, path.join(modulesDir, 'cofly-wasm-bridge.wasm'));
    }
  } else {
    // Fallback gömülü manifest & layout üretimi (asla dosya eksik hatası vermez!)
    fs.writeFileSync(
      path.join(destDir, 'manifest.json'),
      JSON.stringify(
        {
          dependencies: [],
          content_type: 'MISC',
          title: 'CoFly WASM Bridge',
          manufacturer: 'CoFly',
          creator: 'CoFly Team',
          package_version: '0.2.0',
          minimum_game_version: '1.30.0',
        },
        null,
        2
      ),
      'utf8'
    );
    fs.writeFileSync(
      path.join(destDir, 'layout.json'),
      JSON.stringify({ content: [] }, null, 2),
      'utf8'
    );
  }

  return destDir;
}

function autoInstallAllCommunities(appRootDir) {
  const targets = detectCommunityFolders();
  const installed = [];
  const errors = [];

  for (const t of targets) {
    try {
      const dest = copyBridgeToCommunity(t.path, appRootDir);
      installed.push({ sim: t.sim, communityPath: t.path, installedPath: dest });
    } catch (err) {
      errors.push({ sim: t.sim, communityPath: t.path, error: String(err.message || err) });
    }
  }

  return {
    detectedCount: targets.length,
    installed,
    errors,
  };
}

module.exports = {
  detectCommunityFolders,
  copyBridgeToCommunity,
  autoInstallAllCommunities,
};
