import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { DEFAULT_CALIBRATION, LEVER, calibrationReader, parseCalibration, toAxis, toShared } from './index.js';
import { pair, seeded, sleep, until } from './pair.fixture.js';

// Sahte uçakla çalışır; uçağın gerçek tepkileri TEST_REPORT.md içindeki ölçümlerden alınmıştır.
const L = (name: string): string => `L:${name}`;

/** iniBuilds'in yazdığı dosyanın biçimi. idle ve sonrası verilen değerlerle değiştirilir. */
const throttleFile = (over: Record<string, number> = {}, reverse = false): string => {
  const stops: Record<string, number> = {
    reverse_min: -1, reverse_max: -0.95, reverse_idle_min: -0.85, reverse_idle_max: -0.75, idle_min: -0.55, idle_max: -0.45,
    climb_min: -0.05, climb_max: 0.05, flexmct_min: 0.45, flexmct_max: 0.55, toga_min: 0.95, toga_max: 1, ...over,
  };
  const axis = Object.entries(stops).map(([k, v]) => `${k} = ${v.toFixed(6)}`).join('\r\n');
  return `[throttle]\r\nreverse_on_axis = ${reverse}\r\n[axis_1]\r\n${axis}\r\n[axis_2]\r\n${axis}\r\n`;
};
/** Rölantisi eksenin en altında, CL kademesi yukarıda olan bir donanım. */
const OTHER = { idle_min: -1, idle_max: -0.9, climb_min: 0.2, climb_max: 0.3, flexmct_min: 0.6, flexmct_max: 0.7 };

describe('gaz kalibrasyonu', { concurrency: true }, () => {
  test('varsayılan dosya birebir, farklı dosya kademeleri karşılıklı eşler', () => {
    const same = parseCalibration(throttleFile())!;
    for (const v of [25, 40, 50, 63, 75, 99]) assert.ok(Math.abs(toShared(v, 1, same) - v) < 0.01);
    const other = parseCalibration(throttleFile(OTHER))!;
    assert.ok(Math.abs(toShared(62.5, 1, other) - LEVER.climb) < 0.01);
    assert.ok(Math.abs(toAxis(LEVER.flex, 2, other) - 82.5) < 0.01);
    for (let v = 23; v <= 100; v += 3.5) assert.ok(Math.abs(toShared(toAxis(v, 1, other), 1, other) - v) < 0.01, `gidiş dönüş ${v}`);
  });
  test('eksik, bozuk veya sırası karışık dosya kullanılmaz', () => {
    assert.equal(parseCalibration(''), null);
    assert.equal(parseCalibration(throttleFile({ climb_min: 0.9 })), null);
    assert.equal(parseCalibration(throttleFile().replace(/toga_max.*/g, '')), null);
  });
  test('dosya bulunur, değişince yeniden okunur', () => {
    const root = mkdtempSync(join(tmpdir(), 'cofly-throttle-'));
    try {
      let time = 0;
      const read = calibrationReader({ APPDATA: root }, () => time);
      assert.deepEqual(read(), DEFAULT_CALIBRATION);
      const file = join(root, 'Microsoft Flight Simulator 2024', 'WASM', 'MSFS2024', 'microsoft-aircraft-a320neo', 'work', 'ThrottleData.ini');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, throttleFile(OTHER));
      time = 10_000;
      assert.ok(Math.abs(toShared(62.5, 1, read()) - LEVER.climb) < 0.01);
      writeFileSync(file, throttleFile());
      utimesSync(file, new Date(), new Date(Date.now() + 5000));
      time = 20_000;
      assert.ok(Math.abs(toShared(50, 1, read()) - LEVER.climb) < 0.01);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('uçak sistemleri', { concurrency: 4 }, () => {
  test('farklı kalibrasyonlu iki pilotun kolları aynı kademede durur', async () => {
    const { a, b } = await pair({ delayMs: 40, jitterMs: 20, loss: 0.1, random: seeded(3) }, (_, client) => { client.calibration = parseCalibration(throttleFile(OTHER))!; });
    const mode = (side: typeof a): number | undefined => side.sim.vars.get(L('ini_engine1_mode'));
    a.sim.userInput('ENGINE_THROTTLE_1', 50);
    await until('katılan CL kademesinde', () => b.sim.vars.get(L('ini_lever_in_cl')) === 1);
    assert.ok(Math.abs(b.sim.inputs.get('ENGINE_THROTTLE_1')! - 62.5) < 0.5, 'katılanın ekseni kendi aralığında olmalı');
    await sleep(700);
    b.sim.userInput('ENGINE_THROTTLE_1', 82.5);
    await until('host FLX kademesinde', () => mode(a) === 2);
    await sleep(700);
    a.sim.userInput('ENGINE_THROTTLE_1', 100);
    await until('katılan TOGA kademesinde', () => mode(b) === 1);
  });

  test('kol hiç oynatılmadan da ilk eşitlemede aynı kademeye gelir', async () => {
    const { b } = await pair({}, (host) => { for (const n of [1, 2]) host.user(L(`ini_engine${n}_mode`), 3); host.user(L('ini_lever_in_cl'), 1); });
    await until('katılan CL kademesinde', () => b.sim.vars.get(L('ini_lever_in_cl')) === 1);
  });

  test('takip eden uçağın motorları uçuranın güç komutunu alır, devirde yön döner', async () => {
    const { a, b, host, client } = await pair({ delayMs: 30, random: seeded(4) });
    Object.assign(a.sim.motion, { throttle1: 0.62, throttle2: 0.41 });
    b.sim.motion.throttle1 = 0.9;
    await until('güç katılanda', () => Math.abs(b.sim.motion.throttle1 - 0.62) < 0.01 && Math.abs(b.sim.motion.throttle2 - 0.41) < 0.01);
    client.transfer('request', null);
    await until('istek', () => host.state.transfer !== null);
    host.transfer('host', 'accept', null);
    await until('devir', () => a.sim.frozen && !b.sim.frozen);
    b.sim.motion.throttle1 = 0.3;
    await until('güç hostta', () => Math.abs(a.sim.motion.throttle1 - 0.3) < 0.01);
    await sleep(300);
    assert.ok(Math.abs(b.sim.motion.throttle1 - 0.3) < 0.001, 'uçuran uçağa güç yazılmamalı');
  });

  test('A/THR kurulu durumdan etkin duruma geçince karşı uçakta düğmeye basılmaz', async () => {
    const { a, b } = await pair();
    for (const { sim } of [a, b]) sim.user(L('ini_autothrottle_armed'), 1);
    await sleep(300);
    let presses = 0;
    const setVar = b.sim.setVar.bind(b.sim);
    b.sim.setVar = (name, unit, value) => { if (name === L('AP8_BUTTON') && value === 1) presses++; setVar(name, unit, value); };
    a.sim.user(L('ini_at_on'), 1);
    a.sim.user(L('ini_autothrottle_armed'), 0);
    await sleep(2500);
    assert.equal(presses, 0);
    a.sim.user(L('ini_at_on'), 0);
    await until('A/THR kapanınca katılan da kapatır', () => presses === 1 && b.port.read('fcu.athrEngaged') === 0);
  });

  test('izleyen uçağın etkin A/THR’si motorlara karışmaz, düğme ve devir doğru çalışır', async () => {
    const { a, b, host, client } = await pair();
    for (const { sim } of [a, b]) sim.user(L('ini_at_on'), 1);
    await until('izleyen susturuldu', () => b.sim.autothrustMuted && !a.sim.autothrustMuted);
    let presses = 0;
    const setVar = b.sim.setVar.bind(b.sim);
    b.sim.setVar = (name, unit, value) => {
      if (name === L('AP8_BUTTON') && value === 1) {
        presses++;
        assert.equal(b.sim.autothrustMuted, false, 'susturulmuşken düğmeye basılmamalı');
        b.sim.user(L('ini_at_on'), 0);
      }
      setVar(name, unit, value);
    };
    await sleep(2500);
    assert.equal(b.port.read('fcu.athrEngaged'), 1, 'susturma A/THR kapandı sanılmamalı');
    assert.equal(presses, 0);
    a.sim.user(L('ini_at_on'), 0);
    await until('kapatma izlendi', () => presses === 1);
    for (const { sim } of [a, b]) { sim.user(L('ini_autothrottle_armed'), 0); sim.user(L('ini_at_on'), 1); }
    await until('yeniden susturuldu', () => b.sim.autothrustMuted);
    client.transfer('request', null);
    await until('istek', () => host.state.transfer !== null);
    host.transfer('host', 'accept', null);
    await until('devirden sonra susturma yer değiştirdi', () => a.sim.autothrustMuted && !b.sim.autothrustMuted);
    assert.equal(b.sim.vars.get(L('ini_at_on')), 1, 'A/THR yeni uçuranda sürmeli');
  });

  test('ters itki uçurandan izlenir ve tek kez uygulanır', async () => {
    const { a, b } = await pair();
    a.sim.userInput('ENGINE_THROTTLE_1', 25);
    await until('kol rölantide', () => b.port.read('engine.reverse') === 0);
    a.sim.toggleReverse();
    await until('ters itki', () => b.sim.reverse);
    await sleep(2500);
    assert.equal(b.sim.reverse, true);
  });

  test('takoz, kapak, kapı ve yük iki yönde eşitlenir', async () => {
    const { a, b } = await pair({ delayMs: 30, loss: 0.1, random: seeded(6) });
    a.sim.user('COVER ON:1', 1);
    b.sim.user('COVER ON:0', 1);
    b.sim.user('INTERACTIVE POINT GOAL:6', 1);
    a.sim.user(L('ini_pax_economy_1'), 4200);
    await until('ekipman', () => b.sim.vars.get('COVER ON:1') === 1 && a.sim.vars.get('COVER ON:0') === 1
      && a.sim.vars.get('INTERACTIVE POINT GOAL:6') === 1 && b.sim.vars.get(L('ini_pax_economy_1')) === 4200);
    await sleep(100);
    a.sim.user('COVER ON:0', 0);
    await until('takoz kaldırıldı', () => b.sim.vars.get('COVER ON:0') === 0);
  });

  test('pilot dışarıda yürürken yaptığı işlem de paylaşılır', async () => {
    const { a, b } = await pair();
    a.sim.cameraState = 30;
    a.sim.walking = { active: true, lat: 38.2978, lon: 27.1487, altFt: 397, headingDeg: 90, onGround: true };
    await until('host dışarıda', () => a.port.presence.outside);
    assert.equal(a.port.presence.sim, 'ready');
    a.sim.user('COVER ON:2', 1);
    await until('kılıf katılanda', () => b.sim.vars.get('COVER ON:2') === 1);
  });

  test('tablet kalkış değerleri gönder işaretinden önce ulaşır', async () => {
    const { a, b } = await pair({ delayMs: 30, jitterMs: 25, loss: 0.15, random: seeded(8) });
    const order: string[] = [];
    const setVar = b.sim.setVar.bind(b.sim);
    b.sim.setVar = (name, unit, value) => { if (name.startsWith('L:fmgs_')) order.push(name); setVar(name, unit, value); };
    for (const [name, value] of [['fmgs_send_to_perf', 1], ['fmgs_v1_perf', 140], ['fmgs_vr_perf', 141], ['fmgs_v2_perf', 145], ['fmgs_flex_perf', 45]] as const) a.sim.user(L(name), value);
    await until('gönder işareti', () => b.sim.vars.get(L('fmgs_send_to_perf')) === 1);
    assert.equal(order.at(-1), L('fmgs_send_to_perf'));
    assert.equal(b.sim.vars.get(L('fmgs_v2_perf')), 145);
    assert.equal(b.sim.vars.get(L('fmgs_flex_perf')), 45);
  });

  test('yunuslama trimi yerde eşitlenir, havada otomatik trime bırakılır', async () => {
    const { a, b } = await pair();
    b.sim.user('ELEVATOR TRIM POSITION', 2.5);
    await until('trim hostta', () => Math.abs((a.sim.vars.get('ELEVATOR TRIM POSITION') ?? 0) - 2.5) < 0.01);
    Object.assign(a.sim.motion, { altFt: 2000, onGround: false });
    await until('katılan havada', () => !b.sim.motion.onGround);
    await sleep(200);
    a.sim.user('ELEVATOR TRIM POSITION', -1);
    await sleep(600);
    assert.ok(Math.abs(b.sim.vars.get('ELEVATOR TRIM POSITION')! - 2.5) < 0.01, 'havada yazılmamalı');
  });

  test('yakıtı motorlar kapalıyken iki pilot da yükler, çalışırken uçuran uçak belirler', async () => {
    const { a, b } = await pair();
    const tank = 'FUEL TANK LEFT MAIN QUANTITY';
    for (const { sim } of [a, b]) sim.user('GENERAL ENG COMBUSTION:1', 0);
    await sleep(200);
    b.sim.user(tank, 900);
    await until('yakıt hostta', () => a.sim.vars.get(tank) === 900);
    for (const { sim } of [a, b]) sim.user('GENERAL ENG COMBUSTION:1', 1);
    await sleep(200);
    a.sim.user(tank, 850);
    await until('tüketim katılanda', () => b.sim.vars.get(tank) === 850);
  });

  test('hızlı yazılan MCDU tuşları karşı uçakta hiç üst üste binmez', async () => {
    const { a, b } = await pair({ delayMs: 50, jitterMs: 45, loss: 0.2, duplicate: 0.1, random: seeded(12) });
    const typed = ['9', '3', '7', '2', 'LSK1L', '1', '4', '0', 'SLASH', '5', 'LSK2L', 'PERF'];
    for (const [i, k] of typed.entries()) { a.sim.user(L(`INI_MCDU${i % 5 === 4 ? 2 : 1}_${k}`), 1); await sleep(18); }
    await until('tuşlar', () => b.sim.keys.length >= typed.length);
    const own = (unit: number): string[] => typed.filter((_, i) => (i % 5 === 4 ? 2 : 1) === unit).map((k) => `${unit}:${k}`);
    for (const unit of [1, 2]) assert.deepEqual(b.sim.keys.filter((k) => k.startsWith(`${unit}:`)), own(unit));
    assert.equal(b.sim.overlappingKeys, 0);
  });

  test('MCDU sayfası tuşlar bitince eşitlenir, üniteler birbirini etkilemez', async () => {
    const { a, b } = await pair({ delayMs: 30, random: seeded(7) });
    b.sim.user(L('ini_fmc_page2'), 4);
    await until('ünite 2 hostta', () => a.sim.vars.get(L('ini_fmc_page2')) === 4);
    a.sim.user(L('INI_MCDU1_PERF'), 1);
    a.sim.user(L('ini_fmc_page1'), 17);
    await until('ünite 1 katılanda', () => b.sim.vars.get(L('ini_fmc_page1')) === 17);
    assert.equal(b.sim.keys.length, 1);
    assert.equal(b.sim.vars.get(L('ini_fmc_page2')), 4);
    await sleep(1500);
    assert.equal(a.sim.vars.get(L('ini_fmc_page1')), 17);
  });

  test('ATC yanıtı aynı durumdaki pencerede tekrarlanır, durumlar ayrışınca basılmaz', async () => {
    const { a, b } = await pair();
    const problems: string[] = [];
    b.port.external = { problem: (code) => problems.push(code) };
    a.sim.events.simEvent?.('ATC_MENU_2', 0);
    await until('yanıt katılanda', () => b.sim.atcKeys.length === 1);
    assert.deepEqual([b.sim.atcKeys, a.sim.atcKeys], [['ATC_MENU_2'], []]);
    a.sim.user('ATC CLEARED TAXI', 1);
    await until('durum görünür', () => b.port.presence.atc?.taxi === false && a.port.presence.atc?.taxi === true);
    await sleep(300);
    a.sim.events.simEvent?.('ATC_MENU_1', 0);
    await until('uyarı', () => problems.includes('atc.mismatch'));
    assert.equal(b.sim.atcKeys.length, 1);
    b.sim.user('ATC CLEARED TAXI', 1);
    a.port.shareAtc = false;
    await sleep(300);
    a.sim.events.simEvent?.('ATC_MENU_3', 0);
    await sleep(400);
    assert.equal(b.sim.atcKeys.length, 1, 'paylaşım kapalıyken yanıt iletilmemeli');
  });

  test('ortak izin notları alan alan birleşir, kopup dönene de gelir', async () => {
    const { host, client, connect, shared } = await pair({ delayMs: 40, random: seeded(9) });
    host.setClearance('squawk', '2341', 'Kaptan');
    client.setClearance('runway', '34L');
    await until('iki alan iki tarafta', () => [shared.host, shared.client].every((s) => s.clearance?.fields.squawk === '2341' && s.clearance.fields.runway === '34L'));
    client.currentLink?.close('test');
    host.setClearance('altitude', 'FL250', 'Kaptan');
    await connect();
    await until('kaçırılan not', () => shared.client.clearance?.fields.altitude === 'FL250');
  });
});
