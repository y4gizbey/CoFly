/** Kokpit dışına çıkan pilotun dünya üzerindeki yeri. */
export interface AvatarPose { active: boolean; lat: number; lon: number; altFt: number; headingDeg: number; onGround: boolean }

export function encodeAvatar(a: AvatarPose): Buffer {
  const buf = Buffer.alloc(25);
  buf[0] = (a.active ? 1 : 0) | (a.onGround ? 2 : 0);
  buf.writeDoubleBE(a.lat, 1);
  buf.writeDoubleBE(a.lon, 9);
  buf.writeFloatBE(a.altFt, 17);
  buf.writeFloatBE(a.headingDeg, 21);
  return buf;
}

export function decodeAvatar(data: Uint8Array): AvatarPose | null {
  if (data.length !== 25) return null;
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const a = { active: (buf[0] & 1) !== 0, onGround: (buf[0] & 2) !== 0, lat: buf.readDoubleBE(1), lon: buf.readDoubleBE(9),
    altFt: buf.readFloatBE(17), headingDeg: buf.readFloatBE(21) };
  const valid = [a.lat, a.lon, a.altFt, a.headingDeg].every(Number.isFinite) && Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180;
  return valid ? a : null;
}
