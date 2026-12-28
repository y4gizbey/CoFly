const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const { WebSocketServer, WebSocket } = require('ws');
const {
  autoInstallAllCommunities,
  copyBridgeToCommunity,
} = require('./communityInstaller.cjs');
const { fetchSimBriefOfp } = require('./simbriefFetcher.cjs');
const { CoflySimConnectBridge } = require('./simconnectBridge.cjs');

const COFLY_PROTOCOL_VERSION = 'COFLY/1.0';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function seatForRole(role) {
  if (role === 'PILOT') return 'CAPTAIN_LEFT';
  if (role === 'COPILOT') return 'FIRST_OFFICER_RIGHT';
  return 'OBSERVER_JUMPSEAT';
}

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

// ============================================================================
// Gömülü CoFly Relay Sunucusu (Tam Özellikli: Gaz, AP, MCDU, SimBrief, Telsiz, Avatar)
// ============================================================================
let relayServer = null;
let relayWss = null;
let relayPort = 8787;

function createInitialSnapshot(code, aircraftId, clientId) {
  return {
    roomCode: code,
    snapshotVersion: 1,
    timestampMs: Date.now(),
    aircraftId,
    activeControlClientId: clientId,
    variables: {},
    controls: {
      elevator: 0,
      aileron: 0,
      rudder: 0,
      elevatorTrim: 0.05,
      throttle1: 0,
      throttle2: 0,
      flapsIndex: 0,
      spoilers: 0,
      gearDown: true,
      parkingBrake: true,
    },
    telemetry: {
      lat: 41.2753,
      lon: 28.7519,
      altFeet: 325,
      headingDeg: 355,
      pitchDeg: 0,
      bankDeg: 0,
      iasKnots: 0,
      vsFpm: 0,
      groundSpeedKnots: 0,
      onGround: true,
    },
    simbrief: null,
    mcdu: {
      activePage: 'INIT',
      scratchpad: '',
      fromTo: 'LTFM/LTAC',
      fltNbr: 'TK2150',
      altIcao: 'LTBJ',
      costIndex: '25',
      crzFl: 'FL330',
      zfw: '58.4',
      blockFuel: '6.8',
      v1: '138',
      vr: '141',
      v2: '145',
      flapsThs: '1/UP0.2',
      flexTemp: '54',
      waypoints: [
        { ident: 'LTFM', cstrAlt: '325FT', cstrSpd: '---' },
        { ident: 'TUDBU', cstrAlt: 'FL120', cstrSpd: '250KT' },
        { ident: 'BAG', cstrAlt: 'FL330', cstrSpd: '.78M' },
        { ident: 'LTAC', cstrAlt: '3125FT', cstrSpd: '140KT' },
      ],
      timestampMs: Date.now(),
    },
    radios: {
      com1ActiveMhz: '122.800',
      com1StandbyMhz: '118.100',
      com2ActiveMhz: '121.500',
      com2StandbyMhz: '119.750',
      com1Tx: true,
      com2Tx: false,
      com1Rx: true,
      com2Rx: true,
      xpndrCode: '2000',
      xpndrMode: 'TARA',
      pttActiveCallsign: null,
    },
    avatars: {},
  };
}

function startEmbeddedRelay(port = 8787) {
  return new Promise((resolve) => {
    const rooms = new Map();
    const socketToPeer = new Map();

    const send = (ws, msg) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    };

    const broadcastToRoom = (room, msg, excludeId) => {
      const encoded = JSON.stringify(msg);
      for (const peer of room.peers.values()) {
        if (excludeId && peer.info.clientId === excludeId) continue;
        if (peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.send(encoded);
        }
      }
    };

    const broadcastPeerList = (room) => {
      broadcastToRoom(room, {
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'PEER_LIST',
        roomCode: room.roomCode,
        peers: Array.from(room.peers.values()).map((p) => p.info),
      });
    };

    const server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            service: 'CoFly Embedded Relay',
            protocol: COFLY_PROTOCOL_VERSION,
            status: 'ok',
            rooms: rooms.size,
            clients: socketToPeer.size,
          })
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('CoFly Embedded Relay is running.\n');
    });

    const wss = new WebSocketServer({ noServer: true });
    wss.on('error', () => {});

    server.on('upgrade', (request, socket, head) => {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    });

    wss.on('connection', (ws) => {
      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.protocol !== COFLY_PROTOCOL_VERSION) return;

        switch (msg.type) {
          case 'PING':
            send(ws, {
              protocol: COFLY_PROTOCOL_VERSION,
              type: 'PONG',
              clientId: msg.clientId,
              seq: msg.seq,
              sentAtMs: msg.sentAtMs,
              serverTimeMs: Date.now(),
            });
            break;

          case 'CREATE_ROOM': {
            let code = generateRoomCode();
            while (rooms.has(code)) code = generateRoomCode();
            const room = {
              roomCode: code,
              aircraftId: msg.aircraftId,
              peers: new Map(),
              snapshot: createInitialSnapshot(code, msg.aircraftId, msg.clientId),
            };
            rooms.set(code, room);
            const peer = {
              ws,
              roomCode: code,
              info: {
                clientId: msg.clientId,
                callsign: msg.callsign || 'TC-CFL',
                role: 'PILOT',
                seat: 'CAPTAIN_LEFT',
                hasControl: true,
                isWalkaround: false,
                pingMs: 0,
                transport: 'RELAY_WS',
                joinedAtMs: Date.now(),
              },
            };
            room.peers.set(msg.clientId, peer);
            socketToPeer.set(ws, peer);
            send(ws, {
              protocol: COFLY_PROTOCOL_VERSION,
              type: 'ROOM_JOINED',
              roomCode: code,
              clientId: msg.clientId,
              peers: [peer.info],
              snapshot: room.snapshot,
              transport: 'RELAY_WS',
            });
            break;
          }

          case 'JOIN_ROOM': {
            const code = String(msg.roomCode || '').trim().toUpperCase();
            const room = rooms.get(code);
            if (!room) {
              send(ws, {
                protocol: COFLY_PROTOCOL_VERSION,
                type: 'ERROR',
                code: 'ROOM_NOT_FOUND',
                message: `Oda bulunamadı: ${code}`,
              });
              return;
            }
            const hasCaptain = Array.from(room.peers.values()).some(
              (p) => p.info.clientId !== msg.clientId && p.info.role === 'PILOT'
            );
            const assignedRole = hasCaptain ? 'COPILOT' : msg.preferredRole || 'PILOT';
            const peer = {
              ws,
              roomCode: code,
              info: {
                clientId: msg.clientId,
                callsign: msg.callsign || 'TC-FO2',
                role: assignedRole,
                seat: seatForRole(assignedRole),
                hasControl: room.peers.size === 0,
                isWalkaround: false,
                pingMs: 0,
                transport: 'RELAY_WS',
                joinedAtMs: Date.now(),
              },
            };
            room.peers.set(msg.clientId, peer);
            socketToPeer.set(ws, peer);
            send(ws, {
              protocol: COFLY_PROTOCOL_VERSION,
              type: 'ROOM_JOINED',
              roomCode: code,
              clientId: msg.clientId,
              peers: Array.from(room.peers.values()).map((p) => p.info),
              snapshot: room.snapshot,
              transport: 'RELAY_WS',
            });
            broadcastPeerList(room);
            break;
          }

          case 'COCKPIT_EVENT': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender || sender.info.role === 'OBSERVER') return;
            room.snapshot.variables[msg.event.varName] = {
              layer: msg.event.layer,
              value: msg.event.value,
              unit: msg.event.unit,
              originId: msg.event.originId,
              timestampMs: msg.event.timestampMs,
            };
            room.snapshot.snapshotVersion++;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'THROTTLE_SYNC': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender || sender.info.role === 'OBSERVER') return;
            room.snapshot.controls = {
              ...room.snapshot.controls,
              throttle1: msg.throttle1,
              throttle2: msg.throttle2,
              ...(msg.flapsIndex !== undefined ? { flapsIndex: msg.flapsIndex } : {}),
              ...(msg.spoilers !== undefined ? { spoilers: msg.spoilers } : {}),
              ...(msg.gearDown !== undefined ? { gearDown: msg.gearDown } : {}),
              ...(msg.parkingBrake !== undefined ? { parkingBrake: msg.parkingBrake } : {}),
            };
            room.snapshot.snapshotVersion++;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'FLIGHT_CONTROLS': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender || !sender.info.hasControl) return;
            room.snapshot.controls = msg.controls;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'TELEMETRY': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender || !sender.info.hasControl) return;
            room.snapshot.telemetry = msg.telemetry;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'SIMBRIEF_SYNC': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender) return;
            room.snapshot.simbrief = msg.plan;
            room.snapshot.snapshotVersion++;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'MCDU_UPDATE': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender || sender.info.role === 'OBSERVER') return;
            room.snapshot.mcdu = msg.mcdu;
            room.snapshot.snapshotVersion++;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'RADIO_UPDATE': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender || sender.info.role === 'OBSERVER') return;
            room.snapshot.radios = msg.radios;
            room.snapshot.snapshotVersion++;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'AVATAR_UPDATE': {
            const room = rooms.get(msg.roomCode);
            const sender = socketToPeer.get(ws);
            if (!room || !sender) return;
            sender.info.isWalkaround = msg.avatar.isWalkaround;
            sender.info.seat = msg.avatar.seat;
            room.snapshot.avatars[msg.avatar.clientId] = msg.avatar;
            broadcastToRoom(room, msg, sender.info.clientId);
            break;
          }

          case 'REQUEST_SNAPSHOT': {
            const room = rooms.get(msg.roomCode);
            if (!room) return;
            send(ws, {
              protocol: COFLY_PROTOCOL_VERSION,
              type: 'STATE_SNAPSHOT',
              roomCode: room.roomCode,
              snapshot: room.snapshot,
            });
            break;
          }

          case 'HANDOVER_START': {
            const room = rooms.get(msg.roomCode);
            if (!room) return;
            for (const p of room.peers.values()) {
              p.info.hasControl = p.info.clientId === msg.handover.toClientId;
            }
            room.snapshot.activeControlClientId = msg.handover.toClientId;
            broadcastToRoom(room, msg);
            broadcastPeerList(room);
            break;
          }

          case 'ROLE_CHANGE': {
            const room = rooms.get(msg.roomCode);
            if (!room) return;
            const target = room.peers.get(msg.targetClientId);
            if (target) {
              target.info.role = msg.newRole;
              target.info.seat = seatForRole(msg.newRole);
              broadcastPeerList(room);
            }
            break;
          }

          case 'P2P_SIGNAL': {
            const room = rooms.get(msg.roomCode);
            if (!room) return;
            const target = room.peers.get(msg.toClientId);
            if (target) send(target.ws, msg);
            break;
          }
        }
      });

      const onClose = () => {
        const peer = socketToPeer.get(ws);
        if (!peer) return;
        socketToPeer.delete(ws);
        const room = rooms.get(peer.roomCode);
        if (!room) return;
        room.peers.delete(peer.info.clientId);
        if (room.snapshot?.avatars) {
          delete room.snapshot.avatars[peer.info.clientId];
        }
        if (room.peers.size === 0) {
          rooms.delete(peer.roomCode);
        } else {
          broadcastPeerList(room);
        }
      };

      ws.on('close', onClose);
      ws.on('error', onClose);
    });

    server.on('error', () => {
      resolve({ started: false, port });
    });

    server.listen(port, '0.0.0.0', () => {
      relayServer = server;
      relayWss = wss;
      relayPort = port;
      resolve({ started: true, port });
    });
  });
}

let mainWindow = null;
const simBridge = new CoflySimConnectBridge();
let communityInstallStatus = { detectedCount: 0, installed: [], errors: [] };

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function wireSimBridgeEvents() {
  simBridge.on('status', (st) => sendToRenderer('cofly:sim-status', st));
  simBridge.on('telemetry', (tel) => sendToRenderer('cofly:sim-telemetry', tel));
  simBridge.on('throttle-change', (thr) => sendToRenderer('cofly:sim-throttle', thr));
  simBridge.on('simvar-change', (sv) => sendToRenderer('cofly:sim-var', sv));
  simBridge.on('cockpit-input-event', (ie) => sendToRenderer('cofly:sim-input-event', ie));
  simBridge.on('radios-change', (rad) => sendToRenderer('cofly:sim-radios', rad));
  simBridge.on('walkaround-change', (wa) => sendToRenderer('cofly:sim-walkaround', wa));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 920,
    minWidth: 1080,
    minHeight: 740,
    title: 'CoFly — MSFS 2020 & 2024 Shared Cockpit',
    backgroundColor: '#070b12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const indexPath = path.join(__dirname, '..', 'dist', 'index.html');
  mainWindow.loadFile(indexPath);
}

app.whenReady().then(async () => {
  // 1) Gömülü CoFly Relay başlat
  await startEmbeddedRelay(8787);

  // 2) MSFS 2020 / 2024 Community klasörünü otomatik bul ve cofly-wasm-bridge modülünü otomatik kur!
  communityInstallStatus = autoInstallAllCommunities(__dirname);

  // 3) Gerçek MSFS SimConnect otomatik bağlantısını başlat
  wireSimBridgeEvents();
  simBridge.startAutoConnect();

  // IPC Servisleri
  ipcMain.handle('cofly:get-host-info', () => ({
    lanIp: getLocalLanIp(),
    relayPort,
    relayUrl: `ws://${getLocalLanIp()}:${relayPort}`,
    communityStatus: communityInstallStatus,
    simConnected: simBridge.connected,
    simName: simBridge.simName,
    inputEventsCount: simBridge.inputEventsByName.size,
  }));

  ipcMain.handle('cofly:install-community-auto', () => {
    communityInstallStatus = autoInstallAllCommunities(__dirname);
    return communityInstallStatus;
  });

  ipcMain.handle('cofly:install-community-pick', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'MSFS Community Klasörünü Seçin',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths?.[0]) {
      return { canceled: true, status: communityInstallStatus };
    }
    const chosen = result.filePaths[0];
    const dest = copyBridgeToCommunity(chosen, __dirname);
    communityInstallStatus = {
      detectedCount: 1,
      installed: [{ sim: 'Manuel Seçim', communityPath: chosen, installedPath: dest }],
      errors: [],
    };
    return { canceled: false, status: communityInstallStatus };
  });

  ipcMain.handle('cofly:open-community-folder', (_, folderPath) => {
    if (folderPath) {
      shell.openPath(folderPath);
    }
  });

  ipcMain.handle('cofly:fetch-simbrief', async (_, pilotInput) => {
    return await fetchSimBriefOfp(pilotInput);
  });

  // Renderer -> SimConnect Köprü Komutları
  ipcMain.on('cofly:sim-apply-throttle', (_, payload) => simBridge.applyRemoteThrottle(payload));
  ipcMain.on('cofly:sim-apply-var', (_, { varName, value }) => simBridge.applyRemoteSimVar(varName, value));
  ipcMain.on('cofly:sim-apply-input-event', (_, { name, value }) => simBridge.applyRemoteInputEvent(name, value));
  ipcMain.on('cofly:sim-apply-radios', (_, radios) => simBridge.applyRemoteRadios(radios));
  ipcMain.on('cofly:sim-mcdu-key', (_, keyName) => simBridge.triggerMcduKey(keyName));
  ipcMain.on('cofly:sim-apply-seat', (_, seat) => simBridge.applySeatCamera(seat));
  ipcMain.on('cofly:sim-crew-visibility', (_, twoCrew) => simBridge.applyCockpitCrewVisibility(twoCrew));
  ipcMain.on('cofly:sim-remote-avatar', (_, avatar) => simBridge.updateRemoteWalkaroundAvatar(avatar));
  ipcMain.on('cofly:sim-set-freeze', (_, shouldFreeze) => simBridge.setControlFreeze(shouldFreeze));
  ipcMain.on('cofly:sim-apply-pos', (_, tel) => simBridge.applyRemoteAircraftPosition(tel));

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  simBridge.stop();
  if (relayWss) relayWss.close();
  if (relayServer) relayServer.close();
  if (process.platform !== 'darwin') app.quit();
});
