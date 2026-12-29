import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Settings, SettingsPatch } from '../shared/api.js';

export const DEFAULTS: Settings = {
  language: 'system', pilotName: '', internet: true, relayUrl: '', p2p: true, simbriefId: '', autoSeat: true, shareAtc: true, avatarModel: '', simPath: '', uiRate: 4,
  audio: { input: 'default', output: 'default', mode: 'ptt', pttKey: 'KeyV', pttSim: '', noiseSuppression: true, echoCancellation: true, autoGain: true, effect: 'normal', effectLevel: 70, pttTones: false },
};

type Check = (value: unknown) => boolean;
const bool: Check = (v) => typeof v === 'boolean';
const str = (max: number, pattern?: RegExp): Check => (v) => typeof v === 'string' && v.length <= max && (!pattern || v === '' || pattern.test(v));
const oneOf = (...options: unknown[]): Check => (v) => options.includes(v);

const TOP: Record<keyof Omit<Settings, 'audio'>, Check> = {
  language: oneOf('system', 'en', 'tr'), pilotName: str(24), relayUrl: (v) => typeof v === 'string' && (v === '' || isRelayUrl(v)),
  internet: bool, p2p: bool, simbriefId: str(64, /^[\w.\- ]+$/), autoSeat: bool, shareAtc: bool, avatarModel: str(128), simPath: str(512), uiRate: oneOf(2, 4, 10),
};
const AUDIO: Record<keyof Settings['audio'], Check> = {
  input: str(256), output: str(256), mode: oneOf('ptt', 'open'), pttKey: str(32, /^[A-Za-z0-9]+$/), pttSim: str(64, /^[\w: +\-]+$/),
  noiseSuppression: bool, echoCancellation: bool, autoGain: bool,
  effect: oneOf('normal', 'intercom', 'radio'), effectLevel: (v) => Number.isInteger(v) && (v as number) >= 10 && (v as number) <= 100, pttTones: bool,
};

/** Şifresiz bağlantı yalnızca aynı makine veya yerel ağdaki relay için kabul edilir. */
export function isRelayUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.protocol === 'wss:') return true;
  return url.protocol === 'ws:' && /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(url.host);
}

/** Bilinmeyen veya geçersiz alanlar atılır; bozuk bir dosya uygulamanın açılmasını engellemez. */
export function mergeSettings(base: Settings, patch: unknown): { settings: Settings; rejected: string[] } {
  const rejected: string[] = [];
  const pick = <T extends object>(target: T, source: unknown, checks: Record<string, Check>, prefix = ''): T => {
    const out = { ...target };
    if (typeof source !== 'object' || source === null) return out;
    for (const [key, value] of Object.entries(source)) {
      if (prefix === '' && key === 'audio') continue;
      if (Object.hasOwn(checks, key) && checks[key](value)) Object.assign(out, { [key]: value });
      else rejected.push(prefix + key);
    }
    return out;
  };
  const settings = pick(base, patch, TOP);
  settings.audio = pick(base.audio, (patch as SettingsPatch | null)?.audio, AUDIO, 'audio.');
  return { settings, rejected };
}

export class SettingsStore {
  current: Settings;
  constructor(private readonly file: string) {
    let saved: unknown = null;
    try {
      if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      saved = null;
    }
    this.current = mergeSettings(DEFAULTS, saved).settings;
  }
  update(patch: unknown): string[] {
    const { settings, rejected } = mergeSettings(this.current, patch);
    this.current = settings;
    mkdirSync(dirname(this.file), { recursive: true });
    // Yazma yarıda kesilirse eski dosya sağlam kalsın diye önce geçici dosyaya yazılır.
    writeFileSync(`${this.file}.tmp`, JSON.stringify(settings, null, 2));
    renameSync(`${this.file}.tmp`, this.file);
    return rejected;
  }
}
