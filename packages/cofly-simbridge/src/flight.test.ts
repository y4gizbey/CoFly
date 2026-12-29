import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sharePlan, type FlightPlan } from '@cofly/protocol';
import { a320neoV2 } from './a320neoV2.js';
import { pair, seeded, sleep, until } from './pair.fixture.js';

// Gerçek simülatör testi değildir: iki sahte uçak, kayıplı ağ üzerinden baştan sona bir uçuşu birlikte uçar.
const defs = new Map(a320neoV2.controls.map((c) => [c.id, c]));
type Rig = Awaited<ReturnType<typeof pair>>;
type Side = 'a' | 'b';

function crew(rig: Rig) {
  const other = (side: Side): Side => (side === 'a' ? 'b' : 'a');
  const pulses = { a: new Map<string, number>(), b: new Map<string, number>() };
  for (const side of ['a', 'b'] as const) {
    const sim = rig[side].sim;
    const setVar = sim.setVar.bind(sim);
    sim.setVar = (name, unit, value) => {
      if (value === 1) pulses[side].set(name, (pulses[side].get(name) ?? 0) + 1);
      setVar(name, unit, value);
    };
  }
  const set = async (side: Side, values: Record<string, number>): Promise<void> => {
    for (const [id, value] of Object.entries(values)) {
      const def = defs.get(id);
      assert.ok(def, `profilde yok: ${id}`);
      const sim = rig[side].sim;
      if (def.read.from === 'lever') sim.userInput(`ENGINE_THROTTLE_${def.read.engine}`, value);
      else if (def.read.from === 'input') sim.userInput(def.read.name, value);
      else sim.user(def.read.name, value);
      await sleep(12);
    }
    for (const [id, value] of Object.entries(values)) {
      await until(`${id} = ${value}`, () => Math.abs((rig[other(side)].port.read(id) ?? Number.NaN) - value) <= defs.get(id)!.epsilon);
    }
  };
  /** Basış karşı uçağa tam bir kez ulaşmalı. */
  const press = async (side: Side, id: string): Promise<void> => {
    const def = defs.get(id);
    assert.ok(def && def.write.to === 'pulse', `basış değil: ${id}`);
    const name = def.write.name;
    const before = pulses[other(side)].get(name) ?? 0;
    rig[side].sim.user(name, 1);
    await until(`${id} basışı`, () => (pulses[other(side)].get(name) ?? 0) === before + 1);
    await sleep(120);
    assert.equal(pulses[other(side)].get(name), before + 1, `${id} birden çok kez basıldı`);
  };
  const type = async (side: Side, unit: 1 | 2, keys: string[]): Promise<void> => {
    const far = rig[other(side)].sim.keys;
    const from = far.length;
    for (const key of keys) { rig[side].sim.user(`L:INI_MCDU${unit}_${key}`, 1); await sleep(45); }
    await until('MCDU tuşları', () => far.length - from >= keys.length);
    assert.deepEqual(far.slice(from), keys.map((k) => `${unit}:${k}`));
  };
  const same = (what: string): void => {
    for (const def of a320neoV2.controls) {
      if (def.kind === 'press' || def.kind === 'key') continue;
      const [x, y] = [rig.a.port.read(def.id), rig.b.port.read(def.id)];
      if (x === undefined && y === undefined) continue;
      assert.ok(Math.abs((x ?? Number.NaN) - (y ?? Number.NaN)) <= def.epsilon, `${what}: ${def.id} farklı (${x} / ${y})`);
    }
  };
  return { set, press, type, same };
}
const fly = (rig: Rig, side: Side, m: Partial<Rig['a']['sim']['motion']>): void => { Object.assign(rig[side].sim.motion, m); };
const near = (rig: Rig, ft: number): boolean => {
  const [p, q] = [rig.a.sim.motion, rig.b.sim.motion];
  return Math.hypot((p.lat - q.lat) * 364567, (p.lon - q.lon) * 364567 * Math.cos((p.lat * Math.PI) / 180), p.altFt - q.altFt) < ft;
};

test('kalkıştan kapanışa ortak uçuş', { timeout: 100_000 }, async (t) => {
  const rig = await pair({ delayMs: 35, jitterMs: 15, loss: 0.03, random: seeded(11) });
  const { set, press, type, same } = crew(rig);
  const { a, b, host, client } = rig;
  await until('katılan takipte', () => b.sim.frozen);

  await t.test('1 cold and dark', () => same('başlangıç'));
  await t.test('2 dış güç ve ADIRS', async () => {
    await set('b', { 'elec.bat1': 1, 'elec.bat2': 1, 'elec.extPower': 1 });
    await set('a', { 'adirs.ir1Mode': 1, 'adirs.ir2Mode': 1, 'adirs.ir3Mode': 1, 'light.navLogo': 1 });
    same('dış güç');
  });
  await t.test('3 SimBrief planı paylaşımı', async () => {
    const plan: FlightPlan = {
      origin: 'LTBJ', destination: 'LTFM', alternate: 'LTBA', originRunway: '16R', destinationRunway: '34L', airline: 'THY', flightNumber: '2321', callsign: 'THY2321',
      aircraftIcao: 'A20N', registration: null, route: 'DCT', sid: null, star: null, waypoints: [], cruiseAltitudeFt: 25000, costIndex: 30, distanceNm: 220,
      enrouteSeconds: 2700, weightUnit: 'kg', blockFuel: 5200, takeoffFuel: 5000, landingFuel: 3000, zeroFuelWeight: 58000, takeoffWeight: 63000, payload: 14000,
      passengers: 150, generatedAt: null, airac: null, ofpText: null,
    };
    client.setPlan(sharePlan(plan, 'Yardımcı'));
    await until('plan iki tarafta', () => [rig.shared.host, rig.shared.client].every((s) => s.plan?.plan.origin === 'LTBJ' && s.plan.plan.route === 'DCT'));
  });
  await t.test('4 elle MCDU girişi, iki ünite ayrı', async () => {
    await type('a', 1, ['INIT', 'L', 'T', 'B', 'J', 'SLASH', 'L', 'T', 'F', 'M', 'LSK1R']);
    await type('b', 2, ['PERF', '1', '4', '5', 'LSK1L']);
  });
  await t.test('5 APU ve motor çalıştırma', async () => {
    await set('b', { 'apu.master': 1, 'apu.bleed': 1, 'fuel.leftPump1': 1, 'fuel.rightPump1': 1, 'light.beacon': 1 });
    await set('b', { 'apu.start': 1 });
    await set('a', { 'engine.mode': 2 });
    await set('a', { 'engine.master2': 1 });
    await set('b', { 'engine.master1': 1 });
    await set('a', { 'engine.mode': 1 });
    same('motor çalıştırma');
  });
  await t.test('6 pushback', async () => {
    await set('a', { 'brake.parking': 0 });
    fly(rig, 'a', { velZ: 4, headingDeg: 340 });
    await sleep(500);
    fly(rig, 'a', { velZ: 0, headingDeg: 70 });
    await until('pushback konumu', () => near(rig, 3) && Math.abs(b.sim.motion.headingDeg - 70) < 1);
  });
  await t.test('7 taksi', async () => {
    await set('b', { 'light.nose': 1, 'light.turnoff': 1 });
    fly(rig, 'a', { velZ: 25 });
    await sleep(700);
    fly(rig, 'a', { headingDeg: 160 });
    await sleep(500);
    await until('taksi konumu', () => near(rig, 12));
  });
  await t.test('8 kalkış', async () => {
    await set('b', { 'light.landingLeft': 2, 'light.landingRight': 2, 'light.strobe': 2 });
    await set('a', { 'engine.thrust1': 87.5, 'engine.thrust2': 87.5 });
    fly(rig, 'a', { velZ: 240, velY: 45, pitchDeg: -12, onGround: false });
    await sleep(500);
    await set('b', { 'gear.lever': 0 });
    await until('tırmanış konumu', () => near(rig, 60) && !b.sim.motion.onGround);
  });
  await t.test('9 CLB detenti ve otomatik pilot', async () => {
    await set('b', { 'engine.thrust1': 75, 'engine.thrust2': 75 });
    await press('b', 'fcu.ap1');
    await until('AP1 iki uçakta', () => a.port.read('fcu.ap1Engaged') === 1 && b.port.read('fcu.ap1Engaged') === 1);
    await set('a', { 'fcu.altitude': 25000, 'fcu.heading': 340 });
    await press('a', 'fcu.altitudePush');
    same('tırmanış');
  });
  await t.test('10 düz uçuş', async () => {
    fly(rig, 'a', { velY: 0, velZ: 700, altFt: 25000, pitchDeg: -2, headingDeg: 340 });
    await until('seyir konumu', () => near(rig, 150));
    b.sim.written.length = 0;
    await sleep(1200);
    const lat = b.sim.written.map((w) => w.pose.lat);
    for (let i = 1; i < lat.length; i++) assert.ok(lat[i] >= lat[i - 1], 'takip eden uçak geri sıçradı');
    assert.ok(lat.length > 25, `az konum yazıldı: ${lat.length}`);
  });
  await t.test('11 uçuş kontrolünün devri', async () => {
    client.transfer('request', null);
    await until('istek', () => host.state.transfer?.kind === 'request');
    host.transfer('host', 'accept', null);
    await until('devir', () => client.state?.flying === client.self && a.sim.frozen && !b.sim.frozen);
    await set('a', { 'fcu.heading': 300 });
    same('devir');
  });
  await t.test('12 alçalma', async () => {
    fly(rig, 'b', { velY: -30, velZ: 480, altFt: 9000, headingDeg: 300 });
    await set('a', { 'fcu.altitude': 3000, 'efis.cpt.baro': 1009, 'efis.fo.baro': 1009, 'sign.seatbelts': 1 });
    await until('alçalma konumu', () => near(rig, 120));
  });
  await t.test('13 uçuş sırasında kopma, host devralır', async () => {
    client.currentLink?.close('test');
    await until('host devraldı', () => host.state.flying === 'host' && !a.sim.frozen, 9000);
    await set('a', {});
    a.sim.user('L:ini_altitude_dial', 2500);
  });
  await t.test('14 geri bağlanma ve toparlanma', async () => {
    await rig.connect();
    await until('kaçırılan irtifa', () => b.port.read('fcu.altitude') === 2500);
    await until('yeniden takip', () => b.sim.frozen);
    await until('iki uçak aynı', () => { try { same('geri bağlanma'); return true; } catch { return false; } });
  });
  await t.test('15 ILS yaklaşma', async () => {
    await press('b', 'fcu.approach');
    await set('b', { 'efis.cpt.ls': 1, 'efis.fo.ls': 1, 'gear.lever': 1 });
    fly(rig, 'a', { velY: -12, velZ: 235, altFt: 1200, headingDeg: 340, pitchDeg: -3 });
    await until('yaklaşma konumu', () => near(rig, 60));
  });
  await t.test('16 iniş ve pistten çıkış', async () => {
    await set('a', { 'engine.thrust1': 25, 'engine.thrust2': 25 });
    fly(rig, 'a', { velY: 0, velZ: 180, altFt: 405, pitchDeg: 0, onGround: true });
    a.sim.toggleReverse();
    await until('ters itki katılanda', () => b.port.read('engine.reverse') === 1);
    a.sim.toggleReverse();
    await until('ters itki kapandı', () => b.port.read('engine.reverse') === 0);
    fly(rig, 'a', { velZ: 20, headingDeg: 70 });
    await until('taksi konumu', () => near(rig, 12) && b.sim.motion.onGround);
    fly(rig, 'a', { velZ: 0 });
  });
  await t.test('17 park ve kapanış', async () => {
    await set('b', { 'brake.parking': 1, 'engine.master1': 0, 'engine.master2': 0, 'light.beacon': 0, 'fuel.leftPump1': 0, 'fuel.rightPump1': 0 });
    await set('a', { 'adirs.ir1Mode': 0, 'adirs.ir2Mode': 0, 'adirs.ir3Mode': 0, 'elec.extPower': 0, 'elec.bat1': 0, 'elec.bat2': 0 });
    same('kapanış');
    await until('park konumu', () => near(rig, 2));
    assert.equal(host.controls.diverged.size + client.controls.diverged.size, 0);
  });
});
