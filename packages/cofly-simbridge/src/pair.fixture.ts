import assert from 'node:assert/strict';
import { after } from 'node:test';
import { acceptLink, createJoinCode, deriveAuthKey, memoryChannelPair, openLink, type MemoryNetwork } from '@cofly/protocol';
import type { Clearance, SharedPlan } from '@cofly/protocol';
import { ClientSession, EventLog, HostSession } from '@cofly/engine';
import { MockTransport, SimAdapter } from './index.js';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export async function until(what: string, check: () => boolean, ms = 6000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) assert.fail(`beklenen durum oluşmadı: ${what}`);
    await sleep(15);
  }
}
/** Tekrarlanabilir kayıp düzeni için basit tohumlu üreteç. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const cleanups: (() => void)[] = [];
after(() => { for (const c of cleanups) c(); });

export async function cockpit(): Promise<{ sim: MockTransport; port: SimAdapter }> {
  const sim = new MockTransport();
  const port = new SimAdapter(sim);
  port.start();
  cleanups.push(() => port.stop());
  await until('uçak hazır', () => port.presence.sim === 'ready');
  return { sim, port };
}

function wire(port: SimAdapter, session: () => HostSession | ClientSession | null): void {
  port.events = {
    change: (id, v) => session()?.controls.localChange(id, v),
    press: (id) => session()?.controls.localPress(id),
    pose: (p) => session()?.localPose(p),
    frame: () => session()?.frame(),
    avatar: (p) => session()?.localAvatar(p),
    presence: (p) => session()?.localPresence(p),
    aircraftLoaded: (load) => session()?.aircraftLoaded(load),
  };
  const timer = setInterval(() => session()?.tick(), 20);
  cleanups.push(() => clearInterval(timer));
}

export async function pair(network: MemoryNetwork = {}, prepare?: (host: MockTransport, client: MockTransport) => Promise<void> | void) {
  const [a, b] = await Promise.all([cockpit(), cockpit()]);
  const now = (): number => performance.now();
  let host: HostSession | null = null;
  let client: ClientSession | null = null;
  const shared = { host: { plan: null as SharedPlan | null, clearance: null as Clearance | null }, client: { plan: null as SharedPlan | null, clearance: null as Clearance | null }, plans: 0 };
  wire(a.port, () => host);
  wire(b.port, () => client);
  host = new HostSession(a.port, 'Kaptan', '1.0.0', new EventLog(() => {}), {
    changed() {}, plan: (p) => { shared.host.plan = p; }, clearance: (c) => { shared.host.clearance = c; }, voice() {}, signal() {}, peerReady() {},
  }, now);
  await prepare?.(a.sim, b.sim);
  const key = await deriveAuthKey(createJoinCode());
  let welcomed = false;
  client = new ClientSession(b.port, 'Yardımcı', '1.0.0', new EventLog(() => {}), {
    changed() {}, plan: (p) => { shared.client.plan = p; shared.plans++; }, clearance: (c) => { shared.client.clearance = c; }, voice() {}, signal() {}, welcomed: () => { welcomed = true; }, lost() {}, ended() {},
  }, now, undefined, () => shared.client.plan);
  const connect = async (): Promise<void> => {
    welcomed = false;
    // El sıkışma gerçekte sıralı ve kayıpsız WebSocket üzerinden yapılır; kayıp ondan sonra başlar.
    const live: MemoryNetwork = network.random ? { random: network.random } : {};
    const [x, y] = memoryChannelPair(live);
    const [hl, cl] = await Promise.all([acceptLink(x, key), openLink(y, key)]);
    Object.assign(live, network);
    host!.attach(hl);
    client!.attach(cl);
    await until('karşılama', () => welcomed);
  };
  await connect();
  cleanups.push(() => { client!.close(); host!.close(); });
  return { a, b, host, client, connect, shared };
}
