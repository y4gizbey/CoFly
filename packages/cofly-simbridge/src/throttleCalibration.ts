import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Uçak, gaz ekseninin hangi aralığını hangi kademe saydığını her bilgisayarda ayrı bir dosyadan okur. Ham eksen
 * değeri olduğu gibi paylaşılırsa bir pilotun CL kademesi ötekinde ara konuma düşer ve motorlar farklı güç üretir.
 * Bu yüzden ağda varsayılan kalibrasyonun ölçeği taşınır; her bilgisayar kendi aralıklarına çevirir.
 */
export interface AxisRanges { points: number[]; idle: number }
export interface ThrottleCalibration { reverseOnAxis: boolean; axes: [AxisRanges, AxisRanges] }

const STOPS = ['reverse_min', 'reverse_max', 'reverse_idle_min', 'reverse_idle_max', 'idle_min', 'idle_max', 'climb_min', 'climb_max',
  'flexmct_min', 'flexmct_max', 'toga_min', 'toga_max'];
const IDLE_AT = STOPS.indexOf('idle_min');
/** Kademelerin ortak ölçekteki yeri: varsayılan kalibrasyonda eksenin yüzdesi. */
const SHARED = [0, 2.5, 7.5, 12.5, 22.5, 27.5, 47.5, 52.5, 72.5, 77.5, 97.5, 100];
export const LEVER = { idle: 25, climb: 50, flex: 75, toga: 100 } as const;

const standard = (): AxisRanges => ({ points: [...SHARED], idle: SHARED[IDLE_AT] });
export const DEFAULT_CALIBRATION: ThrottleCalibration = { reverseOnAxis: false, axes: [standard(), standard()] };

const percent = (axis: number): number => (axis + 1) * 50;

/** Dosya eksik veya tutarsızsa null döner; yanlış aralıkla kol oynatmaktansa varsayılan kullanılır. */
export function parseCalibration(text: string): ThrottleCalibration | null {
  const sections = new Map<string, Map<string, string>>();
  let current = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const section = /^\s*\[(\w+)\]/.exec(raw);
    const entry = /^\s*(\w+)\s*=\s*(\S+)/.exec(raw);
    if (section) sections.set(section[1], (current = new Map()));
    else if (entry) current.set(entry[1], entry[2]);
  }
  const reverseOnAxis = sections.get('throttle')?.get('reverse_on_axis') === 'true';
  const axis = (name: string): AxisRanges | null => {
    const values = STOPS.map((stop) => percent(Number(sections.get(name)?.get(stop) ?? Number.NaN)));
    const used = reverseOnAxis ? values : values.slice(IDLE_AT);
    const ordered = used.every((v, i) => v >= 0 && v <= 100 && (i === 0 || v >= used[i - 1]));
    return ordered ? { points: values, idle: values[IDLE_AT] } : null;
  };
  const first = axis('axis_1');
  const second = axis('axis_2') ?? first;
  return first && second ? { reverseOnAxis, axes: [first, second] } : null;
}

function interpolate(value: number, from: number[], to: number[]): number {
  if (value <= from[0]) return to[0];
  for (let i = 1; i < from.length; i++) {
    if (value > from[i]) continue;
    const span = from[i] - from[i - 1];
    return span <= 0 ? to[i] : to[i - 1] + ((value - from[i - 1]) / span) * (to[i] - to[i - 1]);
  }
  return to[to.length - 1];
}
const used = (points: number[], c: ThrottleCalibration): number[] => (c.reverseOnAxis ? points : points.slice(IDLE_AT));

/** Bu bilgisayardaki eksen yüzdesini ortak ölçeğe çevirir. */
export function toShared(axisPercent: number, engine: number, c: ThrottleCalibration): number {
  return interpolate(axisPercent, used(c.axes[engine - 1].points, c), used(SHARED, c));
}
/** Ortak ölçekteki kol konumunu bu bilgisayarın eksenine çevirir. Ekseninde ters itki olmayan taraf en fazla rölantiye iner. */
export function toAxis(shared: number, engine: number, c: ThrottleCalibration): number {
  return interpolate(shared, used(SHARED, c), used(c.axes[engine - 1].points, c));
}

const PACKAGE = 'microsoft-aircraft-a320neo';
const FILE = ['WASM', 'MSFS2024', PACKAGE, 'work', 'ThrottleData.ini'];
const RECHECK_MS = 3000;

const modifiedAt = (file: string): number => {
  try { return statSync(file).mtimeMs; } catch { return 0; }
};

/** Dosyanın yeri Microsoft Store ve Steam kurulumlarında farklıdır; uçak yazdıkça yeniden okunur. */
export function calibrationReader(env: NodeJS.ProcessEnv = process.env, now: () => number = Date.now): () => ThrottleCalibration {
  const files = [
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalState', ...FILE),
    env.APPDATA && join(env.APPDATA, 'Microsoft Flight Simulator 2024', ...FILE),
  ].filter((f): f is string => Boolean(f));
  let checkedAt = -Infinity;
  let version = '';
  let current = DEFAULT_CALIBRATION;
  return () => {
    if (now() - checkedAt < RECHECK_MS) return current;
    checkedAt = now();
    const newest = files.map((file) => ({ file, at: modifiedAt(file) })).sort((a, b) => b.at - a.at)[0];
    const next = newest?.at ? `${newest.file}|${newest.at}` : '';
    if (next === version) return current;
    version = next;
    try {
      current = (next && parseCalibration(readFileSync(newest.file, 'utf8'))) || DEFAULT_CALIBRATION;
    } catch {
      current = DEFAULT_CALIBRATION;
    }
    return current;
  };
}
