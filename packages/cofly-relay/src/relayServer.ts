import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import {
  PEER_PREFIX, RELAY_MAX_FRAME, RELAY_VERSION, parseRelayRequest, type RelayReply,
} from '@cofly/protocol';
import { WebSocketServer, type WebSocket } from 'ws';

export interface RelayOptions {
  host?: string;
  port?: number;
  maxRooms?: number;
  maxPeersPerRoom?: number;
  maxConnectionsPerIp?: number;
  /** Bir IP'nin dakikada deneyebileceği oda açma ve katılma sayısı; oda adresi taramasını engeller. */
  maxAttemptsPerMinute?: number;
  maxBytesPerSecond?: number;
  resumeGraceMs?: number;
  /** Yalnızca güvenilen bir ters vekil arkasında açılmalı; aksi hâlde istemci IP'sini taklit edebilir. */
  trustProxy?: boolean;
  log?: (event: string, detail: Record<string, string | number>) => void;
}

interface Client {
  socket: WebSocket;
  ip: string;
  alive: boolean;
  budget: number;
  refilledAt: number;
  room: Room | null;
  peerId: number;
}
interface Room {
  locator: string;
  resumeHash: Buffer;
  host: Client | null;
  peers: Map<number, Client>;
  nextPeer: number;
  expiry: NodeJS.Timeout | null;
}

const BACKLOG_DROP = 512 * 1024;
const BACKLOG_CLOSE = 4 * 1024 * 1024;
const hash = (value: string): Buffer => createHash('sha256').update(value).digest();

/** İçeriği okuyamayan aktarma sunucusu. Yalnızca oda adresini bilir ve şifreli çerçeveleri taşır. */
export class RelayServer {
  private readonly options: Required<RelayOptions>;
  private readonly http: Server;
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Room>();
  private readonly clients = new Set<Client>();
  private readonly attempts = new Map<string, { count: number; since: number }>();
  private heartbeat: NodeJS.Timeout | null = null;

  constructor(options: RelayOptions = {}) {
    this.options = {
      host: '0.0.0.0', port: 8787, maxRooms: 2000, maxPeersPerRoom: 3, maxConnectionsPerIp: 12, maxAttemptsPerMinute: 30,
      maxBytesPerSecond: 512 * 1024, resumeGraceMs: 120_000, trustProxy: false, log: () => {}, ...options,
    };
    this.http = createServer((req, res) => {
      const ok = req.method === 'GET' && req.url === '/healthz';
      res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(ok ? JSON.stringify({ ok: true, rooms: this.rooms.size, connections: this.clients.size }) : '{}');
    });
    this.wss = new WebSocketServer({ server: this.http, maxPayload: RELAY_MAX_FRAME + PEER_PREFIX, perMessageDeflate: false });
    this.wss.on('connection', (socket, req) => this.accept(socket, this.addressOf(req)));
  }

  async start(): Promise<number> {
    await new Promise<void>((resolve, reject) => {
      this.http.once('error', reject);
      this.http.listen(this.options.port, this.options.host, resolve);
    });
    this.heartbeat = setInterval(() => this.sweep(), 15_000);
    const address = this.http.address();
    return typeof address === 'object' && address ? address.port : this.options.port;
  }

  async stop(): Promise<void> {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const room of this.rooms.values()) if (room.expiry) clearTimeout(room.expiry);
    for (const client of this.clients) {
      // Aksi hâlde kapanan bağlantı silinmiş oda için yeniden bekleme zamanlayıcısı kurar ve süreç açık kalır.
      client.room = null;
      client.socket.terminate();
    }
    this.rooms.clear();
    this.wss.close();
    await new Promise<void>((resolve) => this.http.close(() => resolve()));
  }

  private addressOf(req: IncomingMessage): string {
    const forwarded = this.options.trustProxy ? req.headers['x-forwarded-for'] : undefined;
    const last = typeof forwarded === 'string' ? forwarded.split(',').at(-1)?.trim() : undefined;
    return last || req.socket.remoteAddress || 'unknown';
  }

  private accept(socket: WebSocket, ip: string): void {
    const sameIp = [...this.clients].filter((c) => c.ip === ip).length;
    if (sameIp >= this.options.maxConnectionsPerIp) {
      this.reply(socket, { t: 'error', code: 'busy' });
      socket.close(1013);
      return;
    }
    const client: Client = { socket, ip, alive: true, budget: this.options.maxBytesPerSecond * 2, refilledAt: Date.now(), room: null, peerId: -1 };
    this.clients.add(client);
    const idle = setTimeout(() => { if (!client.room) socket.close(1008); }, 10_000);
    socket.on('pong', () => { client.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearTimeout(idle);
      this.clients.delete(client);
      this.leave(client);
    });
    socket.on('message', (data, isBinary) => {
      const bytes = data as Buffer;
      if (!this.spend(client, bytes.length)) return;
      if (isBinary) this.forward(client, bytes);
      else this.control(client, bytes.toString('utf8'));
    });
  }

  private spend(client: Client, bytes: number): boolean {
    const now = Date.now();
    const rate = this.options.maxBytesPerSecond;
    client.budget = Math.min(rate * 2, client.budget + ((now - client.refilledAt) / 1000) * rate);
    client.refilledAt = now;
    if (client.budget < bytes) return false;
    client.budget -= bytes;
    return true;
  }

  private control(client: Client, raw: string): void {
    const request = parseRelayRequest(raw);
    if (!request) return this.refuse(client, 'protocol');
    if (request.t === 'drop') {
      const room = client.room;
      if (room?.host === client) room.peers.get(request.peer)?.socket.close(1000);
      return;
    }
    if (client.room) return this.refuse(client, 'protocol');
    if (request.v !== RELAY_VERSION) return this.refuse(client, 'version');
    if (!this.allowAttempt(client.ip)) return this.refuse(client, 'busy');
    if (request.t === 'host') this.openRoom(client, request.locator, request.resume);
    else this.joinRoom(client, request.locator);
  }

  private allowAttempt(ip: string): boolean {
    const now = Date.now();
    const entry = this.attempts.get(ip);
    if (!entry || now - entry.since > 60_000) {
      this.attempts.set(ip, { count: 1, since: now });
      return true;
    }
    return ++entry.count <= this.options.maxAttemptsPerMinute;
  }

  private openRoom(client: Client, locator: string, resume: string): void {
    const digest = hash(resume);
    let room = this.rooms.get(locator);
    if (room) {
      if (!timingSafeEqual(room.resumeHash, digest)) return this.refuse(client, 'taken');
      if (room.expiry) clearTimeout(room.expiry);
      room.expiry = null;
      const old = room.host;
      if (old) {
        old.room = null;
        old.socket.close(1000);
      }
      room.host = client;
    } else {
      if (this.rooms.size >= this.options.maxRooms) return this.refuse(client, 'busy');
      room = { locator, resumeHash: digest, host: client, peers: new Map(), nextPeer: 1, expiry: null };
      this.rooms.set(locator, room);
      this.options.log('room.opened', { rooms: this.rooms.size });
    }
    client.room = room;
    this.reply(client.socket, { t: 'hosted' });
  }

  private joinRoom(client: Client, locator: string): void {
    const room = this.rooms.get(locator);
    if (!room?.host) return this.refuse(client, 'notFound');
    if (room.peers.size >= this.options.maxPeersPerRoom) return this.refuse(client, 'full');
    client.room = room;
    client.peerId = room.nextPeer++;
    room.peers.set(client.peerId, client);
    this.reply(client.socket, { t: 'joined' });
    this.reply(room.host.socket, { t: 'peer', peer: client.peerId });
  }

  private forward(client: Client, data: Buffer): void {
    const room = client.room;
    if (!room) return;
    if (room.host === client) {
      if (data.length <= PEER_PREFIX) return;
      const target = room.peers.get(data.readUInt32BE(0));
      if (target) this.push(target, data.subarray(PEER_PREFIX));
    } else if (room.host) {
      const prefix = Buffer.alloc(PEER_PREFIX);
      prefix.writeUInt32BE(client.peerId, 0);
      this.push(room.host, Buffer.concat([prefix, data]));
    }
  }

  /** Yavaş alıcıda çerçeve düşürülür; kritik mesajları uçlar kendi aralarında yeniden gönderir. */
  private push(target: Client, data: Buffer): void {
    if (target.socket.readyState !== target.socket.OPEN) return;
    if (target.socket.bufferedAmount > BACKLOG_CLOSE) target.socket.terminate();
    else if (target.socket.bufferedAmount < BACKLOG_DROP) target.socket.send(data, { binary: true });
  }

  private leave(client: Client): void {
    const room = client.room;
    client.room = null;
    if (!room) return;
    if (room.host === client) {
      room.host = null;
      // Host kısa süreli koparsa aynı adresi geri alabilmeli; bu sürede oda başkasına verilmez.
      for (const peer of room.peers.values()) {
        peer.room = null;
        this.refuse(peer, 'hostLeft');
      }
      room.peers.clear();
      room.expiry = setTimeout(() => this.rooms.delete(room.locator), this.options.resumeGraceMs);
    } else if (room.peers.delete(client.peerId) && room.host) this.reply(room.host.socket, { t: 'gone', peer: client.peerId });
  }

  private refuse(client: Client, code: Extract<RelayReply, { t: 'error' }>['code']): void {
    this.reply(client.socket, { t: 'error', code });
    client.socket.close(1008);
  }
  private reply(socket: WebSocket, message: RelayReply): void {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }

  private sweep(): void {
    const now = Date.now();
    for (const [ip, entry] of this.attempts) if (now - entry.since > 60_000) this.attempts.delete(ip);
    for (const client of this.clients) {
      if (!client.alive) client.socket.terminate();
      else {
        client.alive = false;
        client.socket.ping();
      }
    }
  }
}
