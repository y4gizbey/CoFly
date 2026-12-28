import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { COFLY_PROTOCOL_VERSION, type CoflyWireMessage } from '@cofly/protocol';
import { CoflyRelayServer } from './relayServer.js';

function waitForMessage(ws: WebSocket, predicate: (m: CoflyWireMessage) => boolean): Promise<CoflyWireMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout waiting for message')), 3000);
    const handler = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as CoflyWireMessage;
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(msg);
      }
    };
    ws.on('message', handler);
  });
}

test('CoFly Relay: room creation, join, cockpit event sync, and snapshot on reconnect', async () => {
  const relay = new CoflyRelayServer({ port: 0, host: '127.0.0.1' });
  const port = await relay.start();

  const pilot = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((r) => pilot.once('open', r));

  const joinedPromise = waitForMessage(pilot, (m) => m.type === 'ROOM_JOINED');
  pilot.send(
    JSON.stringify({
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'CREATE_ROOM',
      clientId: 'pilot-1',
      callsign: 'TC-CFL',
      aircraftId: 'msfs-c172-g1000',
    } satisfies CoflyWireMessage)
  );
  const pilotJoined = await joinedPromise;
  assert.equal(pilotJoined.type, 'ROOM_JOINED');
  const roomCode = pilotJoined.roomCode;

  // Pilot bir kokpit olayı gönderir
  pilot.send(
    JSON.stringify({
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'COCKPIT_EVENT',
      roomCode,
      event: {
        eventId: 'ev-1',
        originId: 'pilot-1',
        seq: 1,
        timestampMs: Date.now(),
        layer: 'A',
        varName: 'A:AUTOPILOT MASTER',
        value: true,
      },
    } satisfies CoflyWireMessage)
  );

  // Co-Pilot sonradan katıldığında State Snapshot içinde AP Master = true görmeli
  const copilot = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((r) => copilot.once('open', r));

  const copilotJoinedPromise = waitForMessage(copilot, (m) => m.type === 'ROOM_JOINED');
  copilot.send(
    JSON.stringify({
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'JOIN_ROOM',
      roomCode,
      clientId: 'copilot-2',
      callsign: 'TC-FO2',
    } satisfies CoflyWireMessage)
  );
  const copilotJoined = await copilotJoinedPromise;
  assert.equal(copilotJoined.type, 'ROOM_JOINED');
  assert.equal(copilotJoined.snapshot?.variables['A:AUTOPILOT MASTER']?.value, true);

  pilot.close();
  copilot.close();
  await relay.stop();
});
