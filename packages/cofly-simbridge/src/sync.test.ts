import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pair, seeded, sleep, until } from './pair.fixture.js';

const L = (n: string): string => `L:${n}`;

test('ilk eşitleme host kokpitini katılana aynen taşır', async () => {
  const { b } = await pair({}, async (sim) => {
    sim.user(L('ini_ovhd_elec_bat_1_pb_is_auto_switch'), 1);
    sim.user(L('ini_altitude_dial'), 12000);
    sim.user('TRANSPONDER CODE:1', 4721);
    await sleep(80);
  });
  await until('akü', () => b.sim.vars.get(L('ini_ovhd_elec_bat_1_pb_is_auto_switch')) === 1);
  await until('irtifa', () => b.sim.vars.get(L('ini_altitude_dial')) === 12000);
  await until('squawk', () => b.sim.vars.get('TRANSPONDER CODE:1') === 4721);
});

test('düğme ve seçiciler iki yönde, kayıplı ağda da eşitlenir', async () => {
  const { a, b, host, client } = await pair({ delayMs: 40, jitterMs: 20, loss: 0.1, duplicate: 0.05, random: seeded(7) });
  a.sim.user(L('ini_apu_master_switch'), 1);
  await until('host → katılan', () => b.sim.vars.get(L('ini_apu_master_switch')) === 1);
  b.sim.userInput('AIRLINER_LT_STROBE', 2);
  b.sim.user(L('ini_strobe_light_switch'), 2);
  await until('katılan → host', () => a.sim.vars.get(L('ini_strobe_light_switch')) === 2);
  assert.equal(host.controls.diverged.size, 0);
  assert.equal(client.controls.diverged.size, 0);
});

test('aynı anda verilen çelişkili komutlar iki tarafta tek sonuca varır', async () => {
  const { a, b } = await pair({ delayMs: 50, jitterMs: 10, random: seeded(3) });
  for (let i = 0; i < 5; i++) {
    a.sim.user(L('ini_altitude_dial'), 5000 + i * 1000);
    b.sim.user(L('ini_altitude_dial'), 20000 + i * 1000);
    await sleep(35);
  }
  await sleep(900);
  const value = a.sim.vars.get(L('ini_altitude_dial'));
  assert.equal(b.sim.vars.get(L('ini_altitude_dial')), value);
  await sleep(400);
  assert.equal(a.sim.vars.get(L('ini_altitude_dial')), value, 'değer salınmamalı');
});

test('gaz kolları ayrı ayrı, iki yönde ve yankısız ilerler', async () => {
  const { a, b } = await pair({ delayMs: 30, jitterMs: 15, loss: 0.1, random: seeded(11) });
  for (let v = 25; v <= 62.5; v += 3) {
    a.sim.userInput('ENGINE_THROTTLE_1', v);
    await sleep(20);
  }
  a.sim.userInput('ENGINE_THROTTLE_1', 62.5);
  await until('THR1 katılanda', () => Math.abs(b.sim.inputs.get('ENGINE_THROTTLE_1')! - 62.5) < 0.4);
  assert.ok(Math.abs(b.sim.inputs.get('ENGINE_THROTTLE_2')! - 16.67) < 0.4, 'THR2 yerinde kalmalı');
  await sleep(700);
  b.sim.userInput('ENGINE_THROTTLE_2', 25);
  await until('THR2 rölantide', () => Math.abs(a.sim.inputs.get('ENGINE_THROTTLE_2')! - 25) < 0.4);
  await sleep(700);
  assert.ok(Math.abs(a.sim.inputs.get('ENGINE_THROTTLE_1')! - 62.5) < 0.4, 'THR1 geri kaymamalı');
});

test('iki pilot aynı kolu hemen hemen aynı anda oynatınca kokpitler aynı yerde kalır', { timeout: 60_000 }, async () => {
  const { a, b } = await pair({ delayMs: 60, jitterMs: 40, loss: 0.15, random: seeded(23) });
  const at = (side: typeof a): number => side.port.read('engine.thrust1') ?? Number.NaN;
  for (const gap of [0, 90, 220, 380]) {
    a.sim.userInput('ENGINE_THROTTLE_1', 87.5);
    await sleep(gap);
    b.sim.userInput('ENGINE_THROTTLE_1', 75);
    await sleep(1800);
    assert.ok(Math.abs(at(a) - at(b)) < 0.4, `${gap} ms arayla: ${at(a)} / ${at(b)}`);
    a.sim.userInput('ENGINE_THROTTLE_1', 30);
    await until('kol geri alındı', () => Math.abs(at(b) - 30) < 0.4);
    await sleep(900);
  }
});

test('motorun aldığı komut gaz kolu sanılmaz, kol olaylarından izlenir', async () => {
  const { a, b } = await pair();
  a.sim.events.simEvent?.('THROTTLE1_INCR', 0);
  assert.equal(a.port.read('engine.thrust1'), undefined, 'yeri bilinmeyen kol için değer uydurulmamalı');
  a.sim.userInput('ENGINE_THROTTLE_1', 54.2);
  await until('CL detenti', () => Math.abs((b.port.read('engine.thrust1') ?? 0) - 54.2) < 0.4);
  // A/THR itkiyi değiştirirken kol yerinde durur.
  a.sim.events.input?.('ENGINE_THROTTLE_1', 30);
  await sleep(400);
  assert.ok(Math.abs(b.port.read('engine.thrust1')! - 54.2) < 0.4);
  a.sim.events.simEvent?.('THROTTLE_CUT', 0);
  await until('iki kol da rölantide', () => [1, 2].every((n) => Math.abs((b.port.read(`engine.thrust${n}`) ?? 0) - 25) < 0.4));
});

test('kokpitte basılı kalmış düğmeye karşıdan gelen basış kaybolmaz', async () => {
  const { a, b } = await pair();
  const name = L('INI_CALL_ALL_BUTTON');
  a.sim.latched.add(name);
  a.sim.user(name, 1);
  await sleep(600);
  assert.equal(a.sim.vars.get(name), 1);
  const writes: number[] = [];
  const setVar = a.sim.setVar.bind(a.sim);
  a.sim.setVar = (n, unit, value) => { if (n === name) writes.push(value); setVar(n, unit, value); };
  b.sim.user(name, 0);
  b.sim.user(name, 1);
  await until('bırakıp yeniden basma', () => writes.includes(1));
  assert.deepEqual(writes.slice(0, 2), [0, 1]);
});

test('yerdeyken iniş takımı kolu yükleme sırasında yukarı görünse de iletilmez', async () => {
  const { a, b } = await pair();
  a.sim.user(L('ini_gear_handle_status'), 0);
  await sleep(400);
  assert.equal(b.port.read('gear.lever'), 1);
});

test('MCDU tuşları sırasıyla ve tam sayıda gelir', async () => {
  const { a, b } = await pair({ delayMs: 40, jitterMs: 30, loss: 0.15, duplicate: 0.1, random: seeded(5) });
  const typed = ['L', 'T', 'B', 'J', 'SLASH', 'L', 'T', 'F', 'M', 'LSK1R'];
  for (const k of typed) {
    a.sim.user(L(`INI_MCDU1_${k}`), 1);
    await sleep(60);
  }
  await until('tuşlar', () => b.sim.keys.length >= typed.length);
  await sleep(500);
  assert.deepEqual(b.sim.keys, typed.map((k) => `1:${k}`));
  assert.deepEqual(a.sim.keys, typed.map((k) => `1:${k}`), 'hosta geri yankılanmamalı');
});

test('geç katılan pilotta MCDU girişleri baştan oynatılır', async () => {
  const typed = ['INIT', 'L', 'T', 'B', 'J', 'LSK1R'];
  const { b } = await pair({}, async (sim) => {
    for (const k of typed) {
      sim.user(L(`INI_MCDU1_${k}`), 1);
      await sleep(50);
    }
  });
  await until('kayıt', () => b.sim.keys.length >= typed.length);
  assert.deepEqual(b.sim.keys, typed.map((k) => `1:${k}`));
});

test('AP düğmesi iki tarafta tek kez etki eder', async () => {
  const { a, b } = await pair({ delayMs: 40, random: seeded(2) });
  b.sim.user(L('INI_AP1_BUTTON'), 1);
  await until('AP1 hostta', () => a.sim.vars.get(L('ini_ap1_on')) === 1);
  await sleep(2500);
  assert.equal(a.sim.vars.get(L('ini_ap1_on')), 1);
  assert.equal(b.sim.vars.get(L('ini_ap1_on')), 1);
});

test('takip eden uçak düzgün ilerler, geri sıçramaz', async () => {
  const { a, b } = await pair({ delayMs: 60, jitterMs: 25, loss: 0.05, random: seeded(9) });
  Object.assign(a.sim.motion, { altFt: 9000, velZ: 420, velY: 20, onGround: false, headingDeg: 0 });
  await sleep(2500);
  b.sim.written.length = 0;
  await sleep(2000);
  const lats = b.sim.written.map((w) => w.pose.lat);
  assert.ok(lats.length > 60, `yeterli kare yazılmalı (${lats.length})`);
  const backwards = lats.filter((v, i) => i > 0 && v < lats[i - 1] - 1e-9).length;
  assert.equal(backwards, 0);
  const lagFt = (a.sim.motion.lat - b.sim.motion.lat) * 364567;
  assert.ok(Math.abs(lagFt) < 420 * 0.5, `gecikme ${lagFt.toFixed(0)} ft`);
});

test('kontrol devrinde uçuşu yöneten değişir ve yön tersine döner', async () => {
  const { a, b, host, client } = await pair({ delayMs: 20 });
  await until('katılan takipte', () => b.sim.frozen);
  host.transfer('host', 'offer', client.self);
  await until('devir teklifi', () => client.state?.transfer?.kind === 'offer');
  assert.equal(host.state.flying, 'host', 'kabul edilmeden devir olmamalı');
  client.transfer('accept', null);
  await until('devir', () => host.state.flying === client.self && client.state?.flying === client.self);
  await until('eski uçuran takipte', () => a.sim.frozen && !b.sim.frozen);
  // Uçuşu yönetenin bağlantısı koparsa host kendiliğinden devralmalı.
  client.currentLink?.close('test');
  await until('host devraldı', () => host.state.flying === 'host' && !a.sim.frozen, 9000);
});

test('kopan pilot dönünce aynı yerini alır ve güncel durumu görür', async () => {
  const { a, b, host, client, connect } = await pair();
  const self = client.self;
  client.currentLink?.close('test');
  await sleep(300);
  a.sim.user(L('ini_apu_master_switch'), 1);
  await sleep(100);
  await connect();
  assert.equal(client.self, self);
  assert.equal(host.state.crew.length, 2);
  await until('kaçırılan değişiklik', () => b.sim.vars.get(L('ini_apu_master_switch')) === 1);
});

test('uçağın kabul etmediği değer karşı tarafı bozmaz, tanılamada görünür', async () => {
  const { a, b, client } = await pair();
  b.sim.stuck.add(L('ini_autobrake_level'));
  a.sim.user(L('ini_autobrake_level'), 2);
  await until('uyuşmazlık kaydı', () => client.controls.diverged.has('brake.auto'));
  assert.equal(a.sim.vars.get(L('ini_autobrake_level')), 2);
});

test('hız Mach gösterimine geçerken yanlış birim yazılmaz', async () => {
  const { a, b } = await pair({ delayMs: 30 });
  a.sim.user(L('ini_airspeed_dial'), 280);
  await until('hız', () => b.sim.vars.get(L('ini_airspeed_dial')) === 280);
  a.sim.user(L('INI_SPD_MACH_BUTTON'), 1);
  await sleep(1200);
  for (const s of [a.sim, b.sim]) {
    assert.equal(s.vars.get(L('ini_airspeed_is_mach')), 1);
    assert.ok(s.vars.get(L('ini_airspeed_dial'))! < 1);
  }
});

test('dışarı çıkan pilot diğer tarafta tek nesneyle gösterilir ve dönünce kaldırılır', async () => {
  const { a, b } = await pair();
  b.port.avatarModel = 'Test Model';
  a.sim.walking = { active: true, lat: 38.2978, lon: 27.1487, altFt: 397, headingDeg: 90, onGround: true };
  await until('görünür', () => b.sim.avatars.size === 1);
  a.sim.walking = null;
  await until('kaldırıldı', () => b.sim.avatars.size === 0);
});

test('kopup dönen pilota yalnızca kaçırdığı MCDU tuşları basılır', async () => {
  const { a, b, client, connect } = await pair();
  const type = async (sim: typeof a.sim, keys: string[]): Promise<void> => {
    for (const k of keys) { sim.user(L(`INI_MCDU1_${k}`), 1); await sleep(50); }
  };
  await type(a.sim, ['INIT', 'L', 'T']);
  await until('katılanda tuşlar', () => b.sim.keys.length === 3);
  await type(b.sim, ['B', 'J']);
  await until('ilk tuşlar', () => a.sim.keys.length === 5 && b.sim.keys.length === 5);
  client.currentLink?.close('test');
  await sleep(300);
  await type(a.sim, ['LSK1R', 'PERF']);
  await connect();
  await until('eksik tuşlar', () => b.sim.keys.length >= 7);
  client.resync();
  await sleep(700);
  assert.deepEqual(b.sim.keys, a.sim.keys);
});

test('hız freni, spoiler kurma ve autobrake iki yönde eşitlenir; kol açılınca kurulu durum iki tarafta da kalkar', async () => {
  const { a, b, host, client } = await pair({ delayMs: 40, jitterMs: 20, loss: 0.05, random: seeded(17) });
  const lever = L('ini_spoilers_handle_position');
  const armed = L('ini_spoilers_armed');
  a.sim.user(armed, 1);
  await until('kurulu', () => b.sim.vars.get(armed) === 1);
  b.sim.user(L('ini_autobrake_level'), 2);
  await until('autobrake', () => a.sim.vars.get(L('ini_autobrake_level')) === 2);
  // Gerçek uçak kolu açarken kurulu durumu kendisi kaldırır; sahte uçakta bunu pilot yapmış gibi veriyoruz.
  b.sim.user(lever, 0.5);
  b.sim.user(armed, 0);
  await until('kol', () => Math.abs((a.sim.vars.get(lever) ?? 0) - 0.5) < 0.01 && a.sim.vars.get(armed) === 0);
  await sleep(500);
  assert.equal(b.sim.vars.get(armed), 0);
  assert.equal(host.controls.diverged.size + client.controls.diverged.size, 0);
});

test('otopilot durumunu düzelten basış karşı kokpite yansımaz', async () => {
  const { a, b } = await pair({ delayMs: 40 });
  a.sim.user(L('INI_AP1_BUTTON'), 1);
  await until('AP1 iki uçakta', () => a.sim.vars.get(L('ini_ap1_on')) === 1 && b.sim.vars.get(L('ini_ap1_on')) === 1);
  await sleep(1200);
  // Katılanın uçağı otopiloti kendisi ayırıyor; düzeltilmesi gereken yalnızca onun uçağıdır.
  b.sim.user(L('ini_ap1_on'), 0);
  let dropped = 0;
  const watch = setInterval(() => { if (a.sim.vars.get(L('ini_ap1_on')) !== 1) dropped++; }, 10);
  await until('AP1 geri geldi', () => b.sim.vars.get(L('ini_ap1_on')) === 1);
  await sleep(2500);
  clearInterval(watch);
  assert.equal(dropped, 0);
  assert.equal(b.sim.vars.get(L('ini_ap1_on')), 1);
});

test('AP 1 yerine AP 2 devredeyken düzeltme iki düğme arasında gidip gelmez', async () => {
  const { a, b, client } = await pair({ delayMs: 40 });
  a.sim.user(L('INI_AP1_BUTTON'), 1);
  await until('AP1 iki uçakta', () => a.sim.vars.get(L('ini_ap1_on')) === 1 && b.sim.vars.get(L('ini_ap1_on')) === 1);
  await sleep(1200);
  b.sim.user(L('ini_ap1_on'), 0);
  b.sim.user(L('ini_ap2_on'), 1);
  await until('AP1 geri geldi', () => b.sim.vars.get(L('ini_ap1_on')) === 1 && b.sim.vars.get(L('ini_ap2_on')) === 0);
  await sleep(2500);
  assert.deepEqual([a, b].map((s) => [s.sim.vars.get(L('ini_ap1_on')), s.sim.vars.get(L('ini_ap2_on')) ?? 0]), [[1, 0], [1, 0]]);
  assert.equal(client.controls.diverged.size, 0);
});

test('hız göstergesi değişirken eski birimdeki değer Mach sayılmaz', async () => {
  const { a, b, host, client } = await pair({ delayMs: 30 });
  a.sim.user(L('INI_SPD_MACH_BUTTON'), 1);
  await until('Mach', () => b.sim.vars.get(L('ini_airspeed_is_mach')) === 1);
  await sleep(500);
  // Gerçek uçak kadranı, gösterge değişkeninden önce güncelleyebilir.
  a.sim.user(L('ini_airspeed_dial'), 250);
  await sleep(60);
  a.sim.user(L('ini_airspeed_is_mach'), 0);
  await sleep(1500);
  assert.ok((b.sim.vars.get(L('ini_airspeed_dial')) ?? 0) < 2, 'hız, Mach kadranına yazılmamalı');
  assert.equal(host.controls.diverged.has('fcu.mach') || client.controls.diverged.has('fcu.mach'), false);
});
