import { createSocket, type Socket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { isLocator, type FrameChannel, RELAY_MAX_FRAME } from '@cofly/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import { wsChannel } from './wsChannel.js';

export const DISCOVERY_PORT = 47824;
const MAGIC = 'cofly2';

/** Aynı ağdaki oyuncular relay'e ve internete ihtiyaç duymadan birbirini bulur. */
export class LanHost {
  private constructor(private readonly server: WebSocketServer, private readonly udp: Socket | null, readonly port: number) {}

  static async open(locator: string, onPeer: (c: FrameChannel) => void, discoveryPort = DISCOVERY_PORT): Promise<LanHost> {
    const server = new WebSocketServer({ port: 0, maxPayload: RELAY_MAX_FRAME, perMessageDeflate: false });
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    server.on('connection', (socket) => {
      if (server.clients.size > 8) socket.terminate();
      else onPeer(wsChannel(socket, 'lan'));
    });
    const { port } = server.address() as { port: number };
    const udp = createSocket({ type: 'udp4', reuseAddr: true });
    const bound = await new Promise<boolean>((resolve) => {
      udp.once('error', () => resolve(false));
      udp.bind(discoveryPort, () => resolve(true));
    });
    if (bound) {
      udp.on('error', () => {});
      udp.on('message', (data, from) => {
        if (data.length <= 32 && data.toString('utf8') === `${MAGIC}?${locator}`) udp.send(`${MAGIC}!${locator}:${port}`, from.port, from.address);
      });
    }
    return new LanHost(server, bound ? udp : null, port);
  }

  get discoverable(): boolean { return this.udp !== null; }
  close(): void {
    this.udp?.close();
    for (const client of this.server.clients) client.close();
    this.server.close();
  }
}

function broadcastTargets(): string[] {
  const targets = new Set(['255.255.255.255', '127.0.0.1']);
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const ip = net.address.split('.').map(Number);
      const mask = net.netmask.split('.').map(Number);
      targets.add(ip.map((part, i) => (part & mask[i]) | (~mask[i] & 255)).join('.'));
    }
  }
  return [...targets];
}

export function joinViaLan(locator: string, timeoutMs = 1200, discoveryPort = DISCOVERY_PORT): Promise<FrameChannel | null> {
  if (!isLocator(locator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const udp = createSocket('udp4');
    let done = false;
    const finish = (channel: FrameChannel | null): void => {
      if (done) {
        channel?.close();
        return;
      }
      done = true;
      clearTimeout(timer);
      clearInterval(repeat);
      udp.close();
      resolve(channel);
    };
    const ask = (): void => {
      for (const target of broadcastTargets()) udp.send(`${MAGIC}?${locator}`, discoveryPort, target, () => {});
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const repeat = setInterval(ask, 300);
    udp.on('error', () => finish(null));
    const tried = new Set<string>();
    udp.on('message', (data, from) => {
      const match = new RegExp(`^${MAGIC}!${locator}:(\\d{1,5})$`).exec(data.toString('utf8'));
      const url = match ? `ws://${from.address}:${match[1]}` : null;
      if (!url || tried.has(url)) return;
      tried.add(url);
      const socket = new WebSocket(url, { maxPayload: RELAY_MAX_FRAME, perMessageDeflate: false, handshakeTimeout: 2000 });
      socket.once('open', () => finish(wsChannel(socket, 'lan')));
      socket.on('error', () => {});
    });
    udp.bind(0, () => {
      udp.setBroadcast(true);
      ask();
    });
  });
}
