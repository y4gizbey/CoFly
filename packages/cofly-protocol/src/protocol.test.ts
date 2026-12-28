import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EchoLoopGuard,
  ControlHandoverInterpolator,
  CockpitStateStore,
  createDefaultControls,
} from './index.js';

test('EchoLoopGuard blocks self-origin and suppresses immediate echo', () => {
  const guard = new EchoLoopGuard('pilot-1', { suppressionWindowMs: 300 });

  // Kendi olayını reddetmeli
  const selfAccepted = guard.shouldAcceptRemoteEvent(
    {
      eventId: 'e1',
      originId: 'pilot-1',
      seq: 1,
      timestampMs: 1000,
      layer: 'A',
      varName: 'A:AUTOPILOT MASTER',
      value: true,
    },
    1000
  );
  assert.equal(selfAccepted, false);

  // Uzaktan gelen geçerli olayı kabul etmeli
  const remoteAccepted = guard.shouldAcceptRemoteEvent(
    {
      eventId: 'e2',
      originId: 'copilot-2',
      seq: 1,
      timestampMs: 1010,
      layer: 'A',
      varName: 'A:AUTOPILOT MASTER',
      value: true,
    },
    1010
  );
  assert.equal(remoteAccepted, true);

  // 50ms sonra simülatörden aynı değer okunursa echo olarak bastırılmalı
  assert.equal(guard.shouldBroadcastLocalChange('A:AUTOPILOT MASTER', true, 1060), false);

  // Kullanıcı 80ms sonra gerçekten kapattıysa (false) bastırmadan yayınlamalı
  assert.equal(guard.shouldBroadcastLocalChange('A:AUTOPILOT MASTER', false, 1090), true);
});

test('ControlHandoverInterpolator smoothly interpolates throttle and trim', () => {
  const interpolator = new ControlHandoverInterpolator();
  const from = { ...createDefaultControls(), throttle1: 0.2, elevatorTrim: -0.2 };
  const target = { ...createDefaultControls(), throttle1: 0.8, elevatorTrim: 0.4 };

  interpolator.start('ho-1', from, target, 600, 1000);

  const mid = interpolator.sample(1300);
  assert.ok(mid);
  assert.equal(mid.done, false);
  assert.ok(Math.abs(mid.controls.throttle1 - 0.5) < 0.01);
  assert.ok(Math.abs(mid.controls.elevatorTrim - 0.1) < 0.01);

  const end = interpolator.sample(1600);
  assert.ok(end);
  assert.equal(end.done, true);
  assert.equal(end.controls.throttle1, 0.8);
  assert.equal(end.controls.elevatorTrim, 0.4);
});

test('CockpitStateStore creates and restores complete state snapshot', () => {
  const storeA = new CockpitStateStore('CF1234', 'msfs-c172-g1000', 'pilot-1');
  storeA.applyEvent({
    eventId: 'ev-1',
    originId: 'pilot-1',
    seq: 1,
    timestampMs: 2000,
    layer: 'A',
    varName: 'A:LIGHT LANDING',
    value: true,
  });

  const snap = storeA.createSnapshot(2050);
  const storeB = new CockpitStateStore('', '', '');
  storeB.applySnapshot(snap);

  const snapB = storeB.createSnapshot(2100);
  assert.equal(snapB.roomCode, 'CF1234');
  assert.equal(snapB.variables['A:LIGHT LANDING']?.value, true);
});
