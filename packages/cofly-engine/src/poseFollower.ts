import type { Pose } from '@cofly/protocol';

const MIN_DELAY_MS = 60;
const MAX_DELAY_MS = 350;
const MAX_EXTRAPOLATION_MS = 400;
export const POSE_STALE_MS = 1500;
const BLEND_MS = 600;
const SNAP_DISTANCE_FT = 1500;
const FT_PER_DEG = 364567;
const SCALARS = ['altFt', 'aglFt', 'pitchDeg', 'velX', 'velY', 'velZ', 'rotX', 'rotY', 'rotZ', 'elevator', 'aileron', 'rudder', 'throttle1', 'throttle2'] as const;

interface Offset { lat: number; lon: number; altFt: number; pitchDeg: number; bankDeg: number; headingDeg: number }

/** Ağdan düzensiz gelen pozları, gönderenin zaman çizgisinde sabit bir gecikmeyle yeniden oynatır. */
export class PoseFollower {
  private samples: Pose[] = [];
  private transits: number[] = [];
  private offset: number | null = null;
  private delay = MIN_DELAY_MS;
  private lastArrival = -Infinity;
  private lastSample = -Infinity;
  private output: Pose | null = null;
  private blend: { from: Offset; start: number } | null = null;
  private gap = false;

  reset(): void {
    this.samples = [];
    this.transits = [];
    this.offset = null;
    this.delay = MIN_DELAY_MS;
    this.output = null;
    this.blend = null;
    this.lastArrival = -Infinity;
    this.gap = false;
  }

  get delayMs(): number { return Math.round(this.delay); }
  isStale(now: number): boolean { return now - this.lastArrival > POSE_STALE_MS; }
  get latest(): Pose | null { return this.samples.at(-1) ?? null; }

  push(pose: Pose, now: number): void {
    const last = this.samples.at(-1);
    if (last && (pose.epoch < last.epoch || (pose.epoch === last.epoch && pose.seq <= last.seq))) return;
    if (last && pose.epoch !== last.epoch) this.reset();
    if (now - this.lastArrival > MAX_EXTRAPOLATION_MS && this.output) this.gap = true;
    this.lastArrival = now;
    this.samples.push(pose);
    if (this.samples.length > 40) this.samples.shift();
    this.transits.push(now - pose.time);
    if (this.transits.length > 120) this.transits.shift();
    // Saat farkı en hızlı gelen paketten kestirilir; geri kalanı ağ dalgalanmasıdır.
    const fastest = Math.min(...this.transits);
    this.offset = this.offset === null ? fastest : this.offset + clamp(fastest - this.offset, -2, 2);
    const spread = [...this.transits].sort((a, b) => a - b)[Math.floor(this.transits.length * 0.95)] - fastest;
    const interval = this.samples.length > 1 ? (pose.time - this.samples[0].time) / (this.samples.length - 1) : 40;
    const wanted = clamp(spread + interval * 1.3, MIN_DELAY_MS, MAX_DELAY_MS);
    this.delay += clamp(wanted - this.delay, -0.5, 4);
  }

  sample(now: number): Pose | null {
    if (this.offset === null || this.samples.length === 0) return null;
    const raw = this.evaluate(now - this.offset - this.delay);
    if (this.gap && this.output) {
      this.gap = false;
      const jump = Math.hypot((raw.lat - this.output.lat) * FT_PER_DEG,
        (raw.lon - this.output.lon) * FT_PER_DEG * Math.cos(raw.lat * Math.PI / 180), raw.altFt - this.output.altFt);
      this.blend = jump < SNAP_DISTANCE_FT ? { from: difference(this.output, raw), start: now } : null;
    }
    this.output = this.blend ? this.blended(raw, now) : raw;
    this.lastSample = now;
    return this.output;
  }

  private blended(raw: Pose, now: number): Pose {
    const t = (now - this.blend!.start) / BLEND_MS;
    if (t >= 1) {
      this.blend = null;
      return raw;
    }
    const k = 1 - t * t * (3 - 2 * t);
    const f = this.blend!.from;
    return {
      ...raw, lat: raw.lat + f.lat * k, lon: raw.lon + f.lon * k, altFt: raw.altFt + f.altFt * k,
      pitchDeg: raw.pitchDeg + f.pitchDeg * k, bankDeg: raw.bankDeg + f.bankDeg * k, headingDeg: wrap360(raw.headingDeg + f.headingDeg * k),
    };
  }

  private evaluate(time: number): Pose {
    const s = this.samples;
    let i = s.length - 1;
    while (i > 0 && s[i].time > time) i--;
    const a = s[i];
    const b = s[i + 1];
    if (time <= a.time && i === 0) return a;
    if (b) return mix(a, b, (time - a.time) / (b.time - a.time));
    const prev = s[i - 1];
    if (!prev || a.time - prev.time <= 0) return a;
    const ahead = Math.min(time - a.time, MAX_EXTRAPOLATION_MS);
    const projected = mix(prev, a, 1 + ahead / (a.time - prev.time));
    // Hız ve kumanda yüzeyleri ileri kestirilmez; tahmin yalnızca konum ve duruş içindir.
    return { ...a, lat: projected.lat, lon: projected.lon, altFt: projected.altFt,
      pitchDeg: projected.pitchDeg, bankDeg: projected.bankDeg, headingDeg: projected.headingDeg };
  }
}

function mix(a: Pose, b: Pose, t: number): Pose {
  const out: Pose = { ...b };
  out.lat = a.lat + (b.lat - a.lat) * t;
  out.lon = a.lon + wrap180(b.lon - a.lon) * t;
  for (const key of SCALARS) out[key] = a[key] + (b[key] - a[key]) * t;
  out.bankDeg = wrap180(a.bankDeg + wrap180(b.bankDeg - a.bankDeg) * t);
  out.headingDeg = wrap360(a.headingDeg + wrap180(b.headingDeg - a.headingDeg) * t);
  return out;
}
const difference = (a: Pose, b: Pose): Offset => ({
  lat: a.lat - b.lat, lon: wrap180(a.lon - b.lon), altFt: a.altFt - b.altFt, pitchDeg: a.pitchDeg - b.pitchDeg,
  bankDeg: wrap180(a.bankDeg - b.bankDeg), headingDeg: wrap180(a.headingDeg - b.headingDeg),
});
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrap180 = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;
const wrap360 = (d: number): number => ((d % 360) + 360) % 360;

/** Yere yakınken yükseklik, takip edenin kendi arazisine göre kurulur; arazi farkı uçağı gömmez veya zıplatmaz. */
export function anchorToGround(pose: Pose, localGroundFt: number | null): Pose {
  if (localGroundFt === null || pose.aglFt >= 500) return pose;
  const weight = pose.onGround ? 1 : clamp(1 - (pose.aglFt - 50) / 450, 0, 1);
  return { ...pose, altFt: pose.altFt + (localGroundFt + pose.aglFt - pose.altFt) * weight };
}
