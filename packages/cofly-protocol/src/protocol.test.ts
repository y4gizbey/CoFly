import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ClientHandshake, FrameCipher, HostHandshake, acceptLink, createJoinCode, decodePose, deriveAuthKey, encodePose, formatJoinCode,
  memoryChannelPair, openLink, parseHostMessage, parseJoinCode, parsePeerMessage, type Pose, type SecureLink,
} from './index.js';

const pose: Pose = {
  epoch: 3, seq: 9, time: 1234.5, lat: 40.9769, lon: 28.8146, altFt: 163, aglFt: 0, pitchDeg: -1, bankDeg: 0.5, headingDeg: 174,
  velX: 0, velY: 0, velZ: 12, rotX: 0, rotY: 0.01, rotZ: 0, elevator: 0.1, aileron: 0, rudder: 0, throttle1: 0.62, throttle2: 0.6, onGround: true,
};

function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

test('katılma kodu biçimlenir ve geri okunur', () => {
  const code = createJoinCode();
  assert.deepEqual(parseJoinCode(formatJoinCode(code).toLowerCase()), code);
  assert.equal(parseJoinCode('ABCD-0OI-1234'), null);
  assert.equal(parseJoinCode('ABCD'), null);
});

test('yanlış kod el sıkışmasında reddedilir', async () => {
  const good = await deriveAuthKey({ locator: 'ABCD', secret: 'AAAAAAA' });
  const bad = await deriveAuthKey({ locator: 'ABCD', secret: 'AAAAAAB' });
  const [a, b] = memoryChannelPair();
  const results = await Promise.allSettled([acceptLink(a, good), openLink(b, bad)]);
  for (const r of results) {
    assert.equal(r.status, 'rejected');
    assert.equal((r as PromiseRejectedResult).reason.reason, 'code');
  }
});

test('farklı ana protokol sürümü anlaşılır biçimde reddedilir', async () => {
  const key = await deriveAuthKey({ locator: 'ABCD', secret: 'AAAAAAA' });
  const client = new ClientHandshake(key);
  const hello = Uint8Array.from(client.hello);
  hello[1] = 9;
  const step = new HostHandshake(key).consume(hello);
  assert.equal(step.error?.reason, 'version');
  assert.equal(client.consume(step.reply!).error?.reason, 'version');
});

test('şifreleyici tekrar edilen ve değiştirilen çerçeveyi reddeder', () => {
  const k1 = Buffer.alloc(32, 1);
  const k2 = Buffer.alloc(32, 2);
  const a = new FrameCipher({ send: k1, receive: k2 });
  const b = new FrameCipher({ send: k2, receive: k1 });
  const first = a.seal(Buffer.from('bir'));
  const second = a.seal(Buffer.from('iki'));
  assert.equal(b.unseal(second)?.toString(), 'iki');
  assert.equal(b.unseal(first)?.toString(), 'bir');
  assert.equal(b.unseal(first), null);
  const tampered = a.seal(Buffer.from('uc'));
  tampered[10] ^= 1;
  assert.equal(b.unseal(tampered), null);
});

test('poz kodlaması değerleri korur, imkânsız değerleri eler', () => {
  const out = decodePose(encodePose(pose))!;
  assert.equal(out.lat, pose.lat);
  assert.equal(out.lon, pose.lon);
  assert.ok(Math.abs(out.rotY - 0.01) < 1e-6);
  assert.equal(decodePose(encodePose({ ...pose, lat: 120 })), null);
  assert.equal(decodePose(encodePose({ ...pose, velZ: Number.NaN })), null);
  assert.equal(decodePose(Buffer.alloc(3)), null);
});

test('geçersiz mesajlar ayrıştırılmaz', () => {
  const enc = (v: unknown): Buffer => Buffer.from(JSON.stringify(v));
  assert.ok(parsePeerMessage(enc({ t: 'set', id: 'elec.bat1', v: 1, n: 1 })));
  assert.equal(parsePeerMessage(enc({ t: 'set', id: 'elec.bat1', v: null, n: 1 })), null);
  assert.equal(parsePeerMessage(enc({ t: '__proto__' })), null);
  assert.equal(parsePeerMessage(enc({ t: 'welcome' })), null);
  assert.equal(parseHostMessage(Buffer.from('{bozuk')), null);
});

test('yüzde 20 kayıp, yineleme ve sıra bozulmasında kritik mesajlar eksiksiz ve sıralı gelir', async () => {
  const key = await deriveAuthKey({ locator: 'ABCD', secret: 'AAAAAAA' });
  let lossy = false;
  const random = seeded(7);
  // El sıkışması güvenilir taşıyıcıda yapılır; kayıp, bağlantı kurulduktan sonra başlar.
  const network = { delayMs: 15, jitterMs: 25, get loss() { return lossy ? 0.2 : 0; }, get duplicate() { return lossy ? 0.05 : 0; }, random };
  const [a, b] = memoryChannelPair(network);
  const [host, client]: SecureLink[] = await Promise.all([acceptLink(a, key), openLink(b, key)]);
  lossy = true;
  const got: number[] = [];
  let big = 0;
  client.onReliable = (m) => {
    const v = JSON.parse(m.toString()) as { i?: number; big?: string };
    if (v.big) big = v.big.length;
    else got.push(v.i!);
  };
  for (let i = 0; i < 300; i++) host.send({ i });
  host.send({ big: 'x'.repeat(200_000) });
  const deadline = Date.now() + 15000;
  while (big === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(got, Array.from({ length: 300 }, (_, i) => i));
  assert.equal(big, 200_000);
  assert.ok(host.quality.retransmits > 0);
  host.close();
  client.close();
});
