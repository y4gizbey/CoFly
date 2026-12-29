import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initPageFields, keySequence } from './mcduTyping.js';
import { DEFAULTS, isRelayUrl, mergeSettings } from './settings.js';
import { SimBriefError, fetchFlightPlan, parseOfp } from './simbrief.js';
import { parsePackagesPath } from './simPaths.js';

const ofp = {
  fetch: { userid: '42', status: 'Success' }, params: { time_generated: '1790000000', airac: '2613', units: 'kgs', user_id: '42' },
  general: { icao_airline: 'THY', flight_number: '2124', costindex: '30', initial_altitude: '35000', route_distance: '221', route: 'BKZ UA16 ILHAN', sid_ident: 'BKZ1A', star_ident: {} },
  origin: { icao_code: 'LTFM', plan_rwy: '35L' }, destination: { icao_code: 'LTAC', plan_rwy: '03R' }, alternate: [{ icao_code: 'LTAN' }],
  atc: { callsign: 'THY4KM' }, aircraft: { icaocode: 'A20N', reg: 'TCLSA' }, times: { est_time_enroute: '2880' },
  fuel: { plan_ramp: '5200', plan_takeoff: '5000', plan_landing: '3100' }, weights: { est_zfw: '58200', est_tow: '63200', payload: '15100', pax_count: '150' },
  navlog: { fix: [{ ident: 'BKZ', via_airway: 'BKZ1A', pos_lat: '41.1', pos_long: '29.2', altitude_feet: '12000' }, { ident: 'TOC', pos_lat: {}, pos_long: {} }] },
  text: { plan_html: '<div>OFP <b>1</b><br>FUEL &amp; ETA</div><script>alert(1)</script>' },
};

test('SimBrief planı okunur, hesap bilgisi plana girmez', () => {
  const plan = parseOfp(ofp);
  assert.equal(plan.origin, 'LTFM');
  assert.equal(plan.star, null);
  assert.equal(plan.alternate, 'LTAN');
  assert.equal(plan.waypoints.length, 1);
  assert.equal(plan.ofpText, 'OFP 1\nFUEL & ETA');
  assert.ok(!JSON.stringify(plan).includes('"42"'));
});
test('SimBrief hataları ayrıştırılır', async () => {
  const code = (c: string) => (e: unknown): boolean => e instanceof SimBriefError && e.code === c;
  assert.throws(() => parseOfp({ fetch: { status: 'Error: Unknown UserID' } }), code('simbrief.unknownUser'));
  assert.throws(() => parseOfp({ fetch: { status: 'Success' } }), code('simbrief.invalid'));
  await assert.rejects(fetchFlightPlan('x', async () => { throw new Error('ağ'); }), code('simbrief.unreachable'));
  await assert.rejects(fetchFlightPlan(' '), code('simbrief.noId'));
});
test('INIT sayfası tuş dizisi doğrulanmış alanlara yazar', () => {
  const keys = keySequence(initPageFields(parseOfp(ofp)));
  assert.equal(keys.join(' '), 'INIT L T F M SLASH L T A C LSK1R T H Y 2 1 2 4 LSK3L 3 0 LSK5L 3 5 0 LSK6L');
});
test('bozuk ayarlar varsayılana döner, geçersiz alanlar reddedilir', () => {
  const { settings, rejected } = mergeSettings(DEFAULTS, { language: 'de', uiRate: 10, hack: 1, audio: { mode: 'open', input: 5 } });
  assert.equal(settings.language, 'system');
  assert.equal(settings.uiRate, 10);
  assert.equal(settings.audio.mode, 'open');
  assert.deepEqual(rejected.sort(), ['audio.input', 'hack', 'language']);
  assert.deepEqual(mergeSettings(DEFAULTS, null).settings, DEFAULTS);
});
test('ses karakteri ayarları doğrulanır, eski ayar dosyası bozulmaz', () => {
  const old = mergeSettings(DEFAULTS, { audio: { mode: 'open', pttKey: 'KeyB' } }).settings;
  assert.deepEqual([old.audio.mode, old.audio.effect, old.audio.effectLevel, old.shareAtc], ['open', 'normal', 70, true]);
  const { settings, rejected } = mergeSettings(old, { audio: { effect: 'radio', effectLevel: 400, pttTones: 'evet' } });
  assert.equal(settings.audio.effect, 'radio');
  assert.deepEqual(rejected.sort(), ['audio.effectLevel', 'audio.pttTones']);
});

test('şifresiz relay yalnızca yerel ağda kabul edilir', () => {
  for (const url of ['wss://relay.example.com', 'ws://192.168.1.4:8787', 'ws://localhost:8787']) assert.ok(isRelayUrl(url), url);
  for (const url of ['ws://relay.example.com', 'https://x.com', 'wss://a:b@x.com', 'abc']) assert.ok(!isRelayUrl(url), url);
});
test('paket klasörü simülatör ayarından okunur', () => {
  assert.equal(parsePackagesPath('Version 66\nInstalledPackagesPath "D:\\MSFS\\Packages"\n'), 'D:\\MSFS\\Packages');
  assert.equal(parsePackagesPath('Version 66'), null);
});
