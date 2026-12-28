import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  COFLY_PROTOCOL_VERSION,
  CockpitStateStore,
  seatForRole,
  type CoflyWireMessage,
  type CrewRole,
  type PeerInfo,
} from '@cofly/protocol';

interface ConnectedPeer {
  ws: WebSocket;
  info: PeerInfo;
  roomCode: string;
}

interface CoflyRoom {
  roomCode: string;
  aircraftId: string;
  createdAtMs: number;
  peers: Map<string, ConnectedPeer>;
  state: CockpitStateStore;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export interface CoflyRelayOptions {
  port: number;
  host?: string;
}

export class CoflyRelayServer {
  private readonly server: http.Server;
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, CoflyRoom>();
  private readonly socketToPeer = new Map<WebSocket, ConnectedPeer>();
  private readonly host: string;
  private port: number;

  constructor(options: CoflyRelayOptions) {
    this.host = options.host ?? '0.0.0.0';
    this.port = options.port;

    this.server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            service: 'CoFly Relay',
            protocol: COFLY_PROTOCOL_VERSION,
            status: 'ok',
            rooms: this.rooms.size,
            clients: this.socketToPeer.size,
            uptimeSec: Math.floor(process.uptime()),
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('CoFly Relay Server is running.\n');
    });

    this.wss = new WebSocketServer({ noServer: true });
    this.server.on('upgrade', (req, socket, head) => {
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });
    this.wss.on('connection', (ws) => this.handleConnection(ws));
  }

  public start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, this.host, () => {
        const addr = this.server.address();
        if (addr && typeof addr === 'object') {
          this.port = addr.port;
        }
        resolve(this.port);
      });
    });
  }

  public stop(): Promise<void> {
    return new Promise((resolve) => {
      for (const ws of this.socketToPeer.keys()) {
        ws.close();
      }
      this.wss.close(() => {
        this.server.close(() => resolve());
      });
    });
  }

  private handleConnection(ws: WebSocket): void {
    ws.on('message', (raw) => {
      let msg: CoflyWireMessage;
      try {
        msg = JSON.parse(raw.toString()) as CoflyWireMessage;
      } catch {
        this.send(ws, {
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'ERROR',
          code: 'BAD_JSON',
          message: 'Geçersiz JSON paketi.',
        });
        return;
      }

      if (msg.protocol !== COFLY_PROTOCOL_VERSION) {
        this.send(ws, {
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'ERROR',
          code: 'PROTOCOL_MISMATCH',
          message: `Beklenen protokol: ${COFLY_PROTOCOL_VERSION}`,
        });
        return;
      }

      this.handleMessage(ws, msg);
    });

    ws.on('close', () => this.handleDisconnect(ws));
    ws.on('error', () => this.handleDisconnect(ws));
  }

  private handleMessage(ws: WebSocket, msg: CoflyWireMessage): void {
    switch (msg.type) {
      case 'PING': {
        this.send(ws, {
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'PONG',
          clientId: msg.clientId,
          seq: msg.seq,
          sentAtMs: msg.sentAtMs,
          serverTimeMs: Date.now(),
        });
        return;
      }

      case 'CREATE_ROOM': {
        let roomCode = generateRoomCode();
        while (this.rooms.has(roomCode)) {
          roomCode = generateRoomCode();
        }

        const state = new CockpitStateStore(roomCode, msg.aircraftId, msg.clientId);
        const room: CoflyRoom = {
          roomCode,
          aircraftId: msg.aircraftId,
          createdAtMs: Date.now(),
          peers: new Map(),
          state,
        };
        this.rooms.set(roomCode, room);

        // Kaptan Pilot otomatik Kaptan Koltuğunda (Sol) başlar
        this.attachPeerToRoom(ws, room, msg.clientId, msg.callsign, 'PILOT', true);
        return;
      }

      case 'JOIN_ROOM': {
        const code = msg.roomCode.trim().toUpperCase();
        const room = this.rooms.get(code);
        if (!room) {
          this.send(ws, {
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'ERROR',
            code: 'ROOM_NOT_FOUND',
            message: `Oda bulunamadı: ${code}`,
          });
          return;
        }

        const existing = room.peers.get(msg.clientId);
        const hasCaptainAlready = Array.from(room.peers.values()).some(
          (p) => p.info.clientId !== msg.clientId && p.info.role === 'PILOT'
        );
        // Odada Kaptan varsa katılan otomatik Yardımcı Pilot (Sağ Koltuk) olarak başlar!
        const role: CrewRole =
          existing?.info.role ??
          (hasCaptainAlready ? 'COPILOT' : msg.preferredRole ?? 'PILOT');
        const hasControl =
          existing?.info.hasControl ??
          (room.peers.size === 0 && role !== 'OBSERVER');

        this.attachPeerToRoom(ws, room, msg.clientId, msg.callsign, role, hasControl);
        return;
      }

      case 'COCKPIT_EVENT': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender || sender.info.role === 'OBSERVER') return;

        room.state.applyEvent(msg.event);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'THROTTLE_SYNC': {
        // Kaptan veya Yardımcı Pilot gazı ittiğinde her ikisinde de ileri/geri gider!
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender || sender.info.role === 'OBSERVER') return;

        room.state.applyThrottleSync({
          throttle1: msg.throttle1,
          throttle2: msg.throttle2,
          ...(msg.flapsIndex !== undefined ? { flapsIndex: msg.flapsIndex } : {}),
          ...(msg.spoilers !== undefined ? { spoilers: msg.spoilers } : {}),
          ...(msg.gearDown !== undefined ? { gearDown: msg.gearDown } : {}),
          ...(msg.parkingBrake !== undefined ? { parkingBrake: msg.parkingBrake } : {}),
        });
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'FLIGHT_CONTROLS': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender || !sender.info.hasControl) return;

        room.state.setControls(msg.controls);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'TELEMETRY': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender || !sender.info.hasControl) return;

        room.state.setTelemetry(msg.telemetry);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'SIMBRIEF_SYNC': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender) return;

        room.state.setSimBrief(msg.plan);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'MCDU_UPDATE': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender || sender.info.role === 'OBSERVER') return;

        room.state.setMcdu(msg.mcdu);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'RADIO_UPDATE': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender || sender.info.role === 'OBSERVER') return;

        room.state.setRadios(msg.radios);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'AVATAR_UPDATE': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender) return;

        sender.info.isWalkaround = msg.avatar.isWalkaround;
        sender.info.seat = msg.avatar.seat;
        room.state.upsertAvatar(msg.avatar);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'STATE_SNAPSHOT': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const sender = this.socketToPeer.get(ws);
        if (!sender) return;

        room.state.applySnapshot(msg.snapshot);
        this.broadcastToRoom(room, msg, sender.info.clientId);
        return;
      }

      case 'REQUEST_SNAPSHOT': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        this.send(ws, {
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'STATE_SNAPSHOT',
          roomCode: room.roomCode,
          snapshot: room.state.createSnapshot(),
        });
        return;
      }

      case 'HANDOVER_START': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const target = room.peers.get(msg.handover.toClientId);
        if (!target || target.info.role === 'OBSERVER') {
          this.send(ws, {
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'ERROR',
            code: 'INVALID_HANDOVER_TARGET',
            message: 'Kontrol sadece aktif Kaptan veya Yardımcı Pilot rolüne devredilebilir.',
          });
          return;
        }

        for (const peer of room.peers.values()) {
          peer.info.hasControl = peer.info.clientId === msg.handover.toClientId;
        }
        room.state.setActiveControlClient(msg.handover.toClientId);

        this.broadcastToRoom(room, msg);
        this.broadcastPeerList(room);
        return;
      }

      case 'HANDOVER_COMPLETE': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        this.broadcastToRoom(room, msg);
        return;
      }

      case 'ROLE_CHANGE': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const target = room.peers.get(msg.targetClientId);
        if (!target) return;

        target.info.role = msg.newRole;
        target.info.seat = seatForRole(msg.newRole);
        if (msg.newRole === 'OBSERVER' && target.info.hasControl) {
          target.info.hasControl = false;
          const fallback = Array.from(room.peers.values()).find(
            (p) => p.info.clientId !== target.info.clientId && p.info.role !== 'OBSERVER'
          );
          if (fallback) {
            fallback.info.hasControl = true;
            room.state.setActiveControlClient(fallback.info.clientId);
          }
        }
        this.broadcastPeerList(room);
        return;
      }

      case 'P2P_SIGNAL': {
        const room = this.rooms.get(msg.roomCode);
        if (!room) return;
        const target = room.peers.get(msg.toClientId);
        if (target) {
          this.send(target.ws, msg);
        }
        return;
      }

      default:
        return;
    }
  }

  private attachPeerToRoom(
    ws: WebSocket,
    room: CoflyRoom,
    clientId: string,
    callsign: string,
    role: CrewRole,
    hasControl: boolean
  ): void {
    const previous = room.peers.get(clientId);
    if (previous && previous.ws !== ws) {
      this.socketToPeer.delete(previous.ws);
      previous.ws.close();
    }

    const seat = seatForRole(role);
    const peer: ConnectedPeer = {
      ws,
      roomCode: room.roomCode,
      info: {
        clientId,
        callsign: callsign.trim() || 'CoFly-Crew',
        role,
        seat,
        hasControl,
        isWalkaround: false,
        pingMs: 0,
        transport: 'RELAY_WS',
        joinedAtMs: Date.now(),
      },
    };

    room.peers.set(clientId, peer);
    this.socketToPeer.set(ws, peer);

    this.send(ws, {
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'ROOM_JOINED',
      roomCode: room.roomCode,
      clientId,
      peers: Array.from(room.peers.values()).map((p) => p.info),
      snapshot: room.state.createSnapshot(),
      transport: 'RELAY_WS',
    });

    this.broadcastPeerList(room);
  }

  private handleDisconnect(ws: WebSocket): void {
    const peer = this.socketToPeer.get(ws);
    if (!peer) return;
    this.socketToPeer.delete(ws);

    const room = this.rooms.get(peer.roomCode);
    if (!room) return;

    const current = room.peers.get(peer.info.clientId);
    if (current && current.ws === ws) {
      room.peers.delete(peer.info.clientId);
      room.state.removeAvatar(peer.info.clientId);

      if (peer.info.hasControl) {
        const nextController = Array.from(room.peers.values()).find(
          (p) => p.info.role !== 'OBSERVER'
        );
        if (nextController) {
          nextController.info.hasControl = true;
          room.state.setActiveControlClient(nextController.info.clientId);
        }
      }

      if (room.peers.size === 0) {
        setTimeout(() => {
          const check = this.rooms.get(room.roomCode);
          if (check && check.peers.size === 0) {
            this.rooms.delete(room.roomCode);
          }
        }, 60_000).unref();
      } else {
        this.broadcastPeerList(room);
      }
    }
  }

  private broadcastPeerList(room: CoflyRoom): void {
    this.broadcastToRoom(room, {
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'PEER_LIST',
      roomCode: room.roomCode,
      peers: Array.from(room.peers.values()).map((p) => p.info),
    });
  }

  private broadcastToRoom(
    room: CoflyRoom,
    message: CoflyWireMessage,
    excludeClientId?: string
  ): void {
    const encoded = JSON.stringify(message);
    for (const peer of room.peers.values()) {
      if (excludeClientId && peer.info.clientId === excludeClientId) continue;
      if (peer.ws.readyState === WebSocket.OPEN) {
        peer.ws.send(encoded);
      }
    }
  }

  private send(ws: WebSocket, message: CoflyWireMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }
}
