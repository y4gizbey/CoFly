import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PEER_PREFIX, RELAY_VERSION, type RelayReply } from '@cofly/protocol';
import { WebSocket } from 'ws';
import { RelayServer, type RelayOptions } from './relayServer.js';

const RESUME = 'a'.repeat(32);
async function withRelay(options: RelayOptions, run: (url: string) => Promise<void>): Promise<void> {
  const server = new RelayServer({ host: '127.0.0.1', port: 0, ...options });
  const port = await server.start();
  try { await run(`127.0.0.1:${port}`); } finally { await server.stop(); }
}
class Peer {
  readonly inbox: (RelayReply | Buffer)[] = [];
  private waiting: (() => void) | null = null;
  closed = false;
  constructor(readonly ws: WebSocket) {
    ws.on('message', (d, binary) => { this.inbox.push(binary ? (d as Buffer) : JSON.parse(d.toString())); this.waiting?.(); });
    ws.on('close', () => { this.closed = true; this.waiting?.(); });
  }
  static async open(host: string, first?: object): Promise<Peer> {
    const peer = new Peer(new WebSocket(`ws://${host}`));
    await new Promise((r, x) => { peer.ws.once('open', r); peer.ws.once('error', x); });
    if (first) peer.ws.send(JSON.stringify(first));
    return peer;
  }
  async next(): Promise<RelayReply | Buffer | null> {
    while (!this.inbox.length && !this.closed) await new Promise<void>((r) => { this.waiting = r; });
    return this.inbox.shift() ?? null;
  }
}
const host = (locator: string, resume = RESUME): object => ({ t: 'host', v: RELAY_VERSION, locator, resume });
const join = (locator: string): object => ({ t: 'join', v: RELAY_VERSION, locator });

test('çerçeveleri yalnızca ilgili uca taşır', () => withRelay({}, async (url) => {
  const h = await Peer.open(url, host('ABCD'));
  assert.deepEqual(await h.next(), { t: 'hosted' });
  const p = await Peer.open(url, join('ABCD'));
  assert.deepEqual(await p.next(), { t: 'joined' });
  const note = (await h.next()) as { t: string; peer: number };
  assert.equal(note.t, 'peer');
  p.ws.send(Buffer.from('merhaba'));
  const up = (await h.next()) as Buffer;
  assert.equal(up.readUInt32BE(0), note.peer);
  assert.equal(up.subarray(PEER_PREFIX).toString(), 'merhaba');
  h.ws.send(Buffer.concat([up.subarray(0, PEER_PREFIX), Buffer.from('selam')]));
  assert.equal(((await p.next()) as Buffer).toString(), 'selam');
}));

test('oda adresi başkasına verilmez, sahibi geri alabilir', () => withRelay({}, async (url) => {
  const h = await Peer.open(url, host('ABCD'));
  await h.next();
  const thief = await Peer.open(url, host('ABCD', 'b'.repeat(32)));
  assert.deepEqual(await thief.next(), { t: 'error', code: 'taken' });
  h.ws.terminate();
  const back = await Peer.open(url, host('ABCD'));
  assert.deepEqual(await back.next(), { t: 'hosted' });
}));

test('olmayan oda, bozuk istek ve deneme sınırı reddedilir', () => withRelay({ maxAttemptsPerMinute: 2 }, async (url) => {
  assert.deepEqual(await (await Peer.open(url, join('ZZZZ'))).next(), { t: 'error', code: 'notFound' });
  assert.deepEqual(await (await Peer.open(url, { t: 'hack' })).next(), { t: 'error', code: 'protocol' });
  await (await Peer.open(url, join('ZZZZ'))).next();
  assert.deepEqual(await (await Peer.open(url, join('ZZZZ'))).next(), { t: 'error', code: 'busy' });
}));

test('IP başına bağlantı sınırı ve sağlık ucu', () => withRelay({ maxConnectionsPerIp: 1 }, async (url) => {
  await Peer.open(url);
  assert.deepEqual(await (await Peer.open(url)).next(), { t: 'error', code: 'busy' });
  const health = await fetch(`http://${url}/healthz`);
  assert.equal(((await health.json()) as { ok: boolean }).ok, true);
}));
