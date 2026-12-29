/** Uçuş kontrolünü elinde tutan simülatörün anlık konum ve hareket durumu. */
export interface Pose {
  epoch: number;
  seq: number;
  /** Gönderenin monoton saati, ms. */
  time: number;
  lat: number;
  lon: number;
  altFt: number;
  aglFt: number;
  pitchDeg: number;
  bankDeg: number;
  headingDeg: number;
  /** Gövde eksenlerinde hız, ft/s. */
  velX: number;
  velY: number;
  velZ: number;
  /** Gövde açısal hızı, rad/s. */
  rotX: number;
  rotY: number;
  rotZ: number;
  elevator: number;
  aileron: number;
  rudder: number;
  /** Motorların o an aldığı güç komutu (0..1, ters itkide eksi). Kol konumu değil, kol ve A/THR'nin ortak sonucudur. */
  throttle1: number;
  throttle2: number;
  onGround: boolean;
}

const FLOATS = ['altFt', 'aglFt', 'pitchDeg', 'bankDeg', 'headingDeg', 'velX', 'velY', 'velZ', 'rotX', 'rotY', 'rotZ',
  'elevator', 'aileron', 'rudder', 'throttle1', 'throttle2'] as const;
export const POSE_SIZE = 4 + 4 + 8 + 8 + 8 + FLOATS.length * 4 + 1;

export function encodePose(pose: Pose): Buffer {
  const buf = Buffer.alloc(POSE_SIZE);
  buf.writeUInt32BE(pose.epoch >>> 0, 0);
  buf.writeUInt32BE(pose.seq >>> 0, 4);
  buf.writeDoubleBE(pose.time, 8);
  buf.writeDoubleBE(pose.lat, 16);
  buf.writeDoubleBE(pose.lon, 24);
  let o = 32;
  for (const key of FLOATS) { buf.writeFloatBE(pose[key], o); o += 4; }
  buf[o] = pose.onGround ? 1 : 0;
  return buf;
}

export function decodePose(data: Uint8Array): Pose | null {
  if (data.length !== POSE_SIZE) return null;
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const pose = {
    epoch: buf.readUInt32BE(0), seq: buf.readUInt32BE(4), time: buf.readDoubleBE(8),
    lat: buf.readDoubleBE(16), lon: buf.readDoubleBE(24), onGround: buf[POSE_SIZE - 1] === 1,
  } as Pose;
  let o = 32;
  for (const key of FLOATS) { pose[key] = buf.readFloatBE(o); o += 4; }
  return isPlausiblePose(pose) ? pose : null;
}

/** Fiziksel sınırların dışındaki değerler simülatöre asla yazılmamalı. */
export function isPlausiblePose(p: Pose): boolean {
  if (!Number.isFinite(p.time) || !FLOATS.every((k) => Number.isFinite(p[k]))) return false;
  return Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && p.altFt > -2000 && p.altFt < 70000
    && Math.abs(p.pitchDeg) <= 90 && Math.abs(p.bankDeg) <= 180
    && Math.hypot(p.velX, p.velY, p.velZ) < 2000 && Math.hypot(p.rotX, p.rotY, p.rotZ) < 10
    && Math.abs(p.throttle1) <= 1.5 && Math.abs(p.throttle2) <= 1.5;
}
