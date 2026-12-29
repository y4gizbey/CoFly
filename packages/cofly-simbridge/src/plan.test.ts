import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { sharePlan, type FlightPlan } from '@cofly/protocol';
import { CoFlyEngine } from '@cofly/engine';
import { MockTransport, SimAdapter } from './index.js';
import { pair, seeded, sleep, until } from './pair.fixture.js';

const planTo = (destination: string, ofpText: string | null = null): FlightPlan => ({
  origin: 'LTBJ', destination, alternate: 'LTFE', originRunway: '34L', destinationRunway: '36C', airline: 'THY', flightNumber: '2312', callsign: 'THY2312',
  aircraftIcao: 'A20N', registration: 'TC-LSA', route: 'KUDAK UT32 ELMAL', sid: 'KUDAK1A', star: null,
  waypoints: [{ ident: 'KUDAK', airway: null, lat: 38, lon: 27.4, altitudeFt: 9000 }], cruiseAltitudeFt: 23000, costIndex: 20, distanceNm: 210,
  enrouteSeconds: 2900, weightUnit: 'kg', blockFuel: 5300, takeoffFuel: 5100, landingFuel: 3300, zeroFuelWeight: 57000, takeoffWeight: 62100,
  payload: 13000, passengers: 141, generatedAt: '2026-12-29T14:00:00Z', airac: '2613', ofpText,
});

let discovery = 48300;
const cleanups: (() => void)[] = [];
after(() => { for (const c of cleanups) c(); setTimeout(() => process.exit(), 600).unref(); });
async function pilots(): Promise<[CoFlyEngine, CoFlyEngine]> {
  const discoveryPort = discovery++;
  const make = (): CoFlyEngine => {
    const port = new SimAdapter(new MockTransport());
    const engine = new CoFlyEngine({ port, appVersion: '1.0.0', relayUrl: null, p2p: false, discoveryPort });
    port.start();
    cleanups.push(() => { engine.dispose(); port.stop(); });
    return engine;
  };
  return [make(), make()];
}

describe('ortak uçuş planı', { concurrency: true }, () => {
  test('oturumdan önce host tarafında alınan plan katılana kendiliğinden gelir', async () => {
    const [a, b] = await pilots();
    assert.equal(a.sharePlan(planTo('LTAI'), 'Kaptan'), true);
    assert.equal(a.sharePlan(planTo('LTAI'), 'Kaptan'), false, 'aynı plan yeniden paylaşılmamalı');
    await b.joinSession(await a.createSession('Kaptan'), 'Yardımcı');
    await until('plan katılanda', () => b.state.plan?.destination === 'LTAI');
    assert.equal(b.state.planBy, 'Kaptan');
    assert.deepEqual(b.state.plan, planTo('LTAI'));
  });

  test('oturumdan önce katılanın aldığı plan hosta gider; sonraki güncelleme iki tarafta görünür', async () => {
    const [a, b] = await pilots();
    b.sharePlan(planTo('LTAI'), 'Yardımcı');
    await b.joinSession(await a.createSession('Kaptan'), 'Yardımcı');
    await until('plan hostta', () => a.state.plan?.destination === 'LTAI');
    assert.equal(a.state.planBy, 'Yardımcı');
    a.sharePlan(planTo('LTFM'), 'Kaptan');
    await until('güncel plan katılanda', () => b.state.plan?.destination === 'LTFM' && b.state.planBy === 'Kaptan');
  });

  test('iki pilotun da planı varsa oturumun planı geçerlidir', async () => {
    const [a, b] = await pilots();
    a.sharePlan(planTo('LTAI'), 'Kaptan');
    b.sharePlan(planTo('LTFM'), 'Yardımcı');
    await b.joinSession(await a.createSession('Kaptan'), 'Yardımcı');
    await until('ortak plan', () => b.state.plan?.destination === 'LTAI');
    assert.equal(a.state.plan?.destination, 'LTAI');
  });

  test('kopup dönene aynı plan yeniden gönderilmez, değişmişse gönderilir; büyük OFP kayıplı ağda bütün gelir', async () => {
    const { host, client, connect, shared } = await pair({ delayMs: 20, loss: 0.1, random: seeded(21) });
    const ofp = 'OFP satırı ğüşiöç 0123456789\n'.repeat(7000);
    host.setPlan(sharePlan(planTo('LTAI', ofp), 'Kaptan'));
    await until('büyük plan', () => shared.client.plan?.plan.ofpText === ofp, 20_000);
    const received = shared.plans;
    client.currentLink?.close('test');
    await connect();
    await sleep(600);
    assert.equal(shared.plans, received);
    client.currentLink?.close('test');
    host.setPlan(sharePlan(planTo('LTFM'), 'Kaptan'));
    await connect();
    await until('kaçırılan plan', () => shared.client.plan?.plan.destination === 'LTFM');
  });

  test('içeriğiyle uyuşmayan kimlikli plan kabul edilmez', async () => {
    const { host, shared } = await pair();
    host.setPlan({ ...sharePlan(planTo('LTAI'), 'Kaptan'), id: 'sahte' });
    assert.equal(shared.host.plan, null);
  });
});
