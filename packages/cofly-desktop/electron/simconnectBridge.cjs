const { EventEmitter } = require('node:events');

let simconnectLib = null;
try {
  simconnectLib = require('node-simconnect');
} catch {
  simconnectLib = null;
}

const DEF_LIVE_READ = 10;
const REQ_LIVE_READ = 10;
const DEF_POS_WRITE = 11;
const DEF_THROTTLE_WRITE = 12;
const DEF_CREW_PAYLOAD = 13;
const DEF_AVATAR_POS_WRITE = 14;
const REQ_ENUM_INPUT_EVENTS = 20;
const REQ_ENUM_SIMOBJECTS = 21;
const REQ_SPAWN_WALKAROUND = 22;

const CDA_COFLY_CMD = 100;

function bcdToXpndrString(bcd) {
  const hex = (bcd >>> 0).toString(16).padStart(4, '0').slice(-4);
  return hex.replace(/[^0-7]/g, '0');
}

function xpndrStringToBcd(codeStr) {
  const clean = String(codeStr || '2000')
    .replace(/[^0-7]/g, '0')
    .padStart(4, '0')
    .slice(0, 4);
  return parseInt(clean, 16);
}

function mhzToHz(mhzStr) {
  const num = Number(mhzStr);
  if (!Number.isFinite(num) || num < 118 || num > 137) return 122800000;
  return Math.round(num * 1_000_000);
}

/**
 * CoFly Gerçek MSFS 2020 & MSFS 2024 SimConnect Motoru
 *
 * - Otomatik MSFS 2024 (SunRise) / MSFS 2020 (KittyHawk) bağlantısı
 * - Tüm kokpit tuşları için otomatik InputEvents keşfi & canlı senkronizasyon
 * - Çift yönlü Gaz Kolları (Throttle 1 & 2), Flaps, Spoilers, Gear, Parking Brake
 * - Otomatik Pilot (FCU / MCP) tam senkronizasyon
 * - Kaptan (Sol Koltuk) & Yardımcı Pilot (Sağ Koltuk) otomatik kamera yerleşimi
 * - Uçak içi pilot karakteri görünürlüğü + Shift+C Walkaround dış karakter spawn & hareket
 * - VHF COM1/COM2 & Transponder/Squawk senkronizasyonu
 * - MCDU tuş (InputEvent + WASM H-Event) köprüsü
 */
class CoflySimConnectBridge extends EventEmitter {
  constructor() {
    super();
    this.handle = null;
    this.connected = false;
    this.simName = '';
    this.connecting = false;
    this.pollTimer = null;
    this.hasControl = true;
    this.mySeat = 'CAPTAIN_LEFT';
    this.isFrozen = false;

    this.eventNameToId = new Map();
    this.nextEventId = 1000;

    // MSFS 2024 / SU13+ InputEvents haritası (tüm kokpit düğmeleri)
    this.inputEventsByName = new Map(); // name -> bigint hash
    this.inputEventsByHash = new Map(); // string(hash) -> name
    this.recentRemoteWrites = new Map(); // key -> timestampMs

    // Kamera tanımları ve AI karakter modelleri
    this.cameraDefinitions = [];
    this.availableAvatarTitle = null;
    this.remoteAvatarObjectId = null;
    this.spawningAvatar = false;
    this.pendingAvatarPose = null;

    // Son okunan değerler (değişiklik tespiti için)
    this.lastState = {
      throttle1: null,
      throttle2: null,
      flapsIndex: null,
      spoilers: null,
      gearDown: null,
      parkingBrake: null,
      isWalkaround: false,
      vars: {},
      radios: {
        com1ActiveMhz: '122.800',
        com1StandbyMhz: '118.100',
        com2ActiveMhz: '121.500',
        com2StandbyMhz: '119.750',
        xpndrCode: '2000',
      },
    };
  }

  startAutoConnect() {
    if (!simconnectLib) {
      this.emit('status', { connected: false, simName: 'node-simconnect bulunamadı' });
      return;
    }
    this.tryConnect();
    this.pollTimer = setInterval(() => {
      if (!this.connected && !this.connecting) {
        this.tryConnect();
      }
    }, 3000);
  }

  stop() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.handle) {
      try {
        if (this.remoteAvatarObjectId) {
          this.handle.aIRemoveObject(this.remoteAvatarObjectId, 999);
        }
        this.handle.close();
      } catch {
        // ignore
      }
      this.handle = null;
    }
    this.connected = false;
  }

  async tryConnect() {
    if (!simconnectLib || this.connected || this.connecting) return;
    this.connecting = true;

    const { open, Protocol } = simconnectLib;
    try {
      // Önce MSFS 2024 (SunRise), olmazsa MSFS 2020 (KittyHawk) dene
      let conn;
      try {
        conn = await open('CoFly Shared Cockpit', Protocol.SunRise);
      } catch {
        conn = await open('CoFly Shared Cockpit', Protocol.KittyHawk);
      }

      this.handle = conn.handle;
      this.connected = true;
      this.simName = conn.recvOpen?.applicationName || 'Microsoft Flight Simulator';
      this.connecting = false;

      this.emit('status', {
        connected: true,
        simName: this.simName,
        inputEventsCount: 0,
      });

      this.setupSimConnectSession();
    } catch {
      this.connecting = false;
    }
  }

  markRemoteWrite(key) {
    this.recentRemoteWrites.set(key, Date.now());
  }

  isRecentlyWrittenRemotely(key, windowMs = 480) {
    const ts = this.recentRemoteWrites.get(key);
    if (!ts) return false;
    if (Date.now() - ts > windowMs) {
      this.recentRemoteWrites.delete(key);
      return false;
    }
    return true;
  }

  getOrMapEvent(eventName) {
    if (!this.handle) return null;
    let id = this.eventNameToId.get(eventName);
    if (id === undefined) {
      id = this.nextEventId++;
      this.eventNameToId.set(eventName, id);
      this.handle.mapClientEventToSimEvent(id, eventName);
    }
    return id;
  }

  sendSimEvent(eventName, data = 0) {
    if (!this.handle || !this.connected) return;
    const { SimConnectConstants, EventFlag } = simconnectLib;
    const id = this.getOrMapEvent(eventName);
    if (id === null) return;
    try {
      this.handle.transmitClientEvent(
        SimConnectConstants.OBJECT_ID_USER,
        id,
        Math.round(Number(data) || 0),
        1,
        EventFlag.EVENT_FLAG_GROUPID_IS_PRIORITY
      );
    } catch {
      // ignore
    }
  }

  setupSimConnectSession() {
    if (!this.handle) return;
    const {
      SimConnectDataType,
      SimConnectPeriod,
      SimConnectConstants,
      SimObjectType,
    } = simconnectLib;

    this.inputEventsByName.clear();
    this.inputEventsByHash.clear();
    this.eventNameToId.clear();
    this.cameraDefinitions = [];
    this.remoteAvatarObjectId = null;

    this.handle.on('close', () => {
      this.connected = false;
      this.handle = null;
      this.emit('status', { connected: false, simName: '' });
    });

    this.handle.on('error', () => {
      this.connected = false;
      this.handle = null;
      this.emit('status', { connected: false, simName: '' });
    });

    this.handle.on('exception', () => {
      // SimConnect bireysel paket istisnalarını yut (farklı uçak tiplerinde desteklenmeyen var olabilir)
    });

    // 1. WASM ClientDataArea (COFLY_CMD) eşlemesi (H-Event / LVar RPN desteği için)
    try {
      this.handle.mapClientDataNameToID('COFLY_CMD', CDA_COFLY_CMD);
      this.handle.addToClientDataDefinition(CDA_COFLY_CMD, 0, 128);
    } catch {
      // ignore if WASM not loaded
    }

    // 2. Uçaktaki TÜM kokpit tuşlarını (InputEvents: Overhead, MCDU, AP, Gaz, Işıklar) otomatik keşfet!
    this.handle.on('inputEventsList', (recv) => {
      for (const desc of recv.inputEventDescriptors || []) {
        const hashKey = desc.inputEventIdHash.toString();
        this.inputEventsByName.set(desc.name, desc.inputEventIdHash);
        this.inputEventsByHash.set(hashKey, desc.name);
        try {
          this.handle.subscribeInputEvent(desc.inputEventIdHash);
        } catch {
          // ignore
        }
      }
      this.emit('status', {
        connected: true,
        simName: this.simName,
        inputEventsCount: this.inputEventsByName.size,
      });
      this.applyCockpitCrewVisibility(true);
    });

    this.handle.on('subscribeInputEvent', (recv) => {
      const hashKey = recv.inputEventIdHash.toString();
      const name = this.inputEventsByHash.get(hashKey);
      if (!name) return;
      if (this.isRecentlyWrittenRemotely(`IE:${name}`, 500)) return;

      const val = typeof recv.value === 'number' || typeof recv.value === 'string' ? recv.value : Number(recv.value);
      this.emit('cockpit-input-event', {
        name,
        value: val,
      });
    });

    // 3. Kamera tanımları (Kaptan Sol Koltuk / Yardımcı Pilot Sağ Koltuk için)
    this.handle.on('cameraDefinitionList', (recv) => {
      for (const cd of recv.cameraDefinitions || []) {
        if (cd?.name) this.cameraDefinitions.push(cd.name);
      }
      this.applySeatCamera(this.mySeat);
    });

    // 4. Walkaround (Shift+C) dış karakter modeli keşfi
    this.handle.on('enumerateSimobjectAndLiveryList', (recv) => {
      const entries = recv.simobjectLiveries || [];
      for (const item of entries) {
        const title = String(item.aircraftTitle || '');
        if (
          /pilot|avatar|character|human|marshaller|copilot|passenger/i.test(title) &&
          !/aircraft|cessna|airbus|boeing/i.test(title)
        ) {
          this.availableAvatarTitle = title;
          break;
        }
      }
    });

    this.handle.on('assignedObjectID', (recv) => {
      if (recv.requestID === REQ_SPAWN_WALKAROUND) {
        this.remoteAvatarObjectId = recv.objectID;
        this.spawningAvatar = false;
        try {
          this.handle.aIReleaseControl(this.remoteAvatarObjectId, REQ_SPAWN_WALKAROUND + 1);
        } catch {
          // ignore
        }
        if (this.pendingAvatarPose) {
          this.moveSpawnedAvatar(this.pendingAvatarPose);
        }
      }
    });

    // 5. Canlı Uçak Verileri, Gaz Kolları, AP, Işıklar, Telsiz, Walkaround Kamera Durumu Tanımı
    const readVars = [
      ['PLANE LATITUDE', 'Degrees', SimConnectDataType.FLOAT64],
      ['PLANE LONGITUDE', 'Degrees', SimConnectDataType.FLOAT64],
      ['PLANE ALTITUDE', 'Feet', SimConnectDataType.FLOAT64],
      ['PLANE PITCH DEGREES', 'Degrees', SimConnectDataType.FLOAT64],
      ['PLANE BANK DEGREES', 'Degrees', SimConnectDataType.FLOAT64],
      ['PLANE HEADING DEGREES TRUE', 'Degrees', SimConnectDataType.FLOAT64],
      ['AIRSPEED INDICATED', 'Knots', SimConnectDataType.FLOAT64],
      ['VERTICAL SPEED', 'Feet per minute', SimConnectDataType.FLOAT64],
      ['GROUND VELOCITY', 'Knots', SimConnectDataType.FLOAT64],
      ['SIM ON GROUND', 'Bool', SimConnectDataType.INT32],
      // Gaz kolları & uçuş yüzeyleri
      ['GENERAL ENG THROTTLE LEVER POSITION:1', 'Percent', SimConnectDataType.FLOAT64],
      ['GENERAL ENG THROTTLE LEVER POSITION:2', 'Percent', SimConnectDataType.FLOAT64],
      ['ELEVATOR TRIM POSITION', 'Position', SimConnectDataType.FLOAT64],
      ['FLAPS HANDLE INDEX', 'Number', SimConnectDataType.INT32],
      ['SPOILERS HANDLE POSITION', 'Position', SimConnectDataType.FLOAT64],
      ['GEAR HANDLE POSITION', 'Bool', SimConnectDataType.INT32],
      ['BRAKE PARKING POSITION', 'Bool', SimConnectDataType.INT32],
      // Otomatik Pilot
      ['AUTOPILOT MASTER', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT FLIGHT DIRECTOR ACTIVE:1', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT THROTTLE ARM', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT HEADING LOCK', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT HEADING LOCK DIR:1', 'Degrees', SimConnectDataType.FLOAT64],
      ['AUTOPILOT ALTITUDE LOCK', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT ALTITUDE LOCK VAR:1', 'Feet', SimConnectDataType.FLOAT64],
      ['AUTOPILOT AIRSPEED HOLD', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT AIRSPEED HOLD VAR:1', 'Knots', SimConnectDataType.FLOAT64],
      ['AUTOPILOT VERTICAL HOLD', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT VERTICAL HOLD VAR:1', 'Feet per minute', SimConnectDataType.FLOAT64],
      ['AUTOPILOT NAV1 LOCK', 'Bool', SimConnectDataType.INT32],
      ['AUTOPILOT APPROACH HOLD', 'Bool', SimConnectDataType.INT32],
      // Elektrik & Motor & Işıklar
      ['ELECTRICAL MASTER BATTERY:1', 'Bool', SimConnectDataType.INT32],
      ['ELECTRICAL MASTER BATTERY:2', 'Bool', SimConnectDataType.INT32],
      ['EXTERNAL POWER ON:1', 'Bool', SimConnectDataType.INT32],
      ['FUELSYSTEM VALVE SWITCH:1', 'Bool', SimConnectDataType.INT32],
      ['FUELSYSTEM VALVE SWITCH:2', 'Bool', SimConnectDataType.INT32],
      ['PITOT HEAT SWITCH:1', 'Bool', SimConnectDataType.INT32],
      ['LIGHT BEACON', 'Bool', SimConnectDataType.INT32],
      ['LIGHT STROBE', 'Bool', SimConnectDataType.INT32],
      ['LIGHT NAV', 'Bool', SimConnectDataType.INT32],
      ['LIGHT TAXI', 'Bool', SimConnectDataType.INT32],
      ['LIGHT LANDING', 'Bool', SimConnectDataType.INT32],
      ['LIGHT WING', 'Bool', SimConnectDataType.INT32],
      // Telsizler & Transponder
      ['COM ACTIVE FREQUENCY:1', 'MHz', SimConnectDataType.FLOAT64],
      ['COM STANDBY FREQUENCY:1', 'MHz', SimConnectDataType.FLOAT64],
      ['COM ACTIVE FREQUENCY:2', 'MHz', SimConnectDataType.FLOAT64],
      ['COM STANDBY FREQUENCY:2', 'MHz', SimConnectDataType.FLOAT64],
      ['TRANSPONDER CODE:1', 'BCO16', SimConnectDataType.INT32],
      // Kamera Durumu (Shift+C Walkaround tespiti)
      ['CAMERA STATE', 'Enum', SimConnectDataType.INT32],
    ];

    this.handle.clearDataDefinition(DEF_LIVE_READ);
    for (const [name, unit, dtype] of readVars) {
      this.handle.addToDataDefinition(DEF_LIVE_READ, name, unit, dtype);
    }

    // Yazılabilir Pozisyon Tanımı (PM senkronizasyonu)
    this.handle.clearDataDefinition(DEF_POS_WRITE);
    this.handle.addToDataDefinition(DEF_POS_WRITE, 'PLANE LATITUDE', 'Degrees', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_POS_WRITE, 'PLANE LONGITUDE', 'Degrees', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_POS_WRITE, 'PLANE ALTITUDE', 'Feet', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_POS_WRITE, 'PLANE PITCH DEGREES', 'Degrees', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_POS_WRITE, 'PLANE BANK DEGREES', 'Degrees', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_POS_WRITE, 'PLANE HEADING DEGREES TRUE', 'Degrees', SimConnectDataType.FLOAT64);

    // Yazılabilir Gaz Kolu Tanımı (Her iki pilotta fiziksel kol hareketi!)
    this.handle.clearDataDefinition(DEF_THROTTLE_WRITE);
    this.handle.addToDataDefinition(DEF_THROTTLE_WRITE, 'GENERAL ENG THROTTLE LEVER POSITION:1', 'Percent', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_THROTTLE_WRITE, 'GENERAL ENG THROTTLE LEVER POSITION:2', 'Percent', SimConnectDataType.FLOAT64);

    // Uçak İçi Kaptan & Yardımcı Pilot Karakter Ağırlığı Tanımı
    this.handle.clearDataDefinition(DEF_CREW_PAYLOAD);
    this.handle.addToDataDefinition(DEF_CREW_PAYLOAD, 'PAYLOAD STATION WEIGHT:1', 'Pounds', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_CREW_PAYLOAD, 'PAYLOAD STATION WEIGHT:2', 'Pounds', SimConnectDataType.FLOAT64);

    // Walkaround (Shift+C) Dış Karakter Pozisyon Yazma Tanımı
    this.handle.clearDataDefinition(DEF_AVATAR_POS_WRITE);
    this.handle.addToDataDefinition(DEF_AVATAR_POS_WRITE, 'PLANE LATITUDE', 'Degrees', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_AVATAR_POS_WRITE, 'PLANE LONGITUDE', 'Degrees', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_AVATAR_POS_WRITE, 'PLANE ALTITUDE', 'Feet', SimConnectDataType.FLOAT64);
    this.handle.addToDataDefinition(DEF_AVATAR_POS_WRITE, 'PLANE HEADING DEGREES TRUE', 'Degrees', SimConnectDataType.FLOAT64);

    this.handle.on('simObjectData', (recv) => {
      if (recv.requestID === REQ_LIVE_READ) {
        this.processLiveSimData(recv.data);
      }
    });

    this.handle.requestDataOnSimObject(
      REQ_LIVE_READ,
      DEF_LIVE_READ,
      SimConnectConstants.OBJECT_ID_USER,
      SimConnectPeriod.VISUAL_FRAME,
      0,
      0,
      3, // ~20 Hz yüksek akıcılık, düşük CPU
      0
    );

    // Uçak değiştiğinde InputEvents listesini yenile
    this.handle.subscribeToSystemEvent(901, 'AircraftLoaded');
    this.handle.on('eventFilename', () => {
      this.refreshAircraftDiscovery();
    });

    this.refreshAircraftDiscovery();
    this.setControlFreeze(!this.hasControl);
  }

  refreshAircraftDiscovery() {
    if (!this.handle || !this.connected) return;
    const { SimObjectType } = simconnectLib;
    try {
      this.inputEventsByName.clear();
      this.inputEventsByHash.clear();
      this.handle.enumerateInputEvents(REQ_ENUM_INPUT_EVENTS);
    } catch {
      // ignore on older sim versions
    }
    try {
      this.cameraDefinitions = [];
      this.handle.enumerateCameraDefinitions();
    } catch {
      // ignore
    }
    try {
      this.handle.enumerateSimObjectsAndLiveries(REQ_ENUM_SIMOBJECTS, SimObjectType.ALL);
    } catch {
      // ignore
    }
  }

  processLiveSimData(buf) {
    try {
      const lat = buf.readFloat64();
      const lon = buf.readFloat64();
      const altFeet = buf.readFloat64();
      const pitchDeg = buf.readFloat64();
      const bankDeg = buf.readFloat64();
      const headingDeg = buf.readFloat64();
      const iasKnots = buf.readFloat64();
      const vsFpm = Math.round(buf.readFloat64());
      const groundSpeedKnots = buf.readFloat64();
      const onGround = buf.readInt32() === 1;

      const thr1Pct = buf.readFloat64(); // -25 .. 100
      const thr2Pct = buf.readFloat64();
      const elevTrim = buf.readFloat64();
      const flapsIndex = buf.readInt32();
      const spoilers = buf.readFloat64();
      const gearDown = buf.readInt32() === 1;
      const parkingBrake = buf.readInt32() === 1;

      const monitoredVars = {
        'A:AUTOPILOT MASTER': buf.readInt32() === 1,
        'A:AUTOPILOT FLIGHT DIRECTOR ACTIVE:1': buf.readInt32() === 1,
        'A:AUTOPILOT THROTTLE ARM': buf.readInt32() === 1,
        'A:AUTOPILOT HEADING LOCK': buf.readInt32() === 1,
        'A:AUTOPILOT HEADING LOCK DIR:1': Math.round(buf.readFloat64()),
        'A:AUTOPILOT ALTITUDE LOCK': buf.readInt32() === 1,
        'A:AUTOPILOT ALTITUDE LOCK VAR:1': Math.round(buf.readFloat64()),
        'A:AUTOPILOT AIRSPEED HOLD': buf.readInt32() === 1,
        'A:AUTOPILOT AIRSPEED HOLD VAR:1': Math.round(buf.readFloat64()),
        'A:AUTOPILOT VERTICAL HOLD': buf.readInt32() === 1,
        'A:AUTOPILOT VERTICAL HOLD VAR:1': Math.round(buf.readFloat64()),
        'A:AUTOPILOT NAV1 LOCK': buf.readInt32() === 1,
        'A:AUTOPILOT APPROACH HOLD': buf.readInt32() === 1,
        'A:ELECTRICAL MASTER BATTERY:1': buf.readInt32() === 1,
        'A:ELECTRICAL MASTER BATTERY:2': buf.readInt32() === 1,
        'A:EXTERNAL POWER ON:1': buf.readInt32() === 1,
        'A:FUELSYSTEM VALVE SWITCH:1': buf.readInt32() === 1,
        'A:FUELSYSTEM VALVE SWITCH:2': buf.readInt32() === 1,
        'A:PITOT HEAT SWITCH:1': buf.readInt32() === 1,
        'A:LIGHT BEACON': buf.readInt32() === 1,
        'A:LIGHT STROBE': buf.readInt32() === 1,
        'A:LIGHT NAV': buf.readInt32() === 1,
        'A:LIGHT TAXI': buf.readInt32() === 1,
        'A:LIGHT LANDING': buf.readInt32() === 1,
        'A:LIGHT WING': buf.readInt32() === 1,
      };

      const com1Act = buf.readFloat64().toFixed(3);
      const com1Stby = buf.readFloat64().toFixed(3);
      const com2Act = buf.readFloat64().toFixed(3);
      const com2Stby = buf.readFloat64().toFixed(3);
      const xpndrBcd = buf.readInt32();
      const cameraState = buf.readInt32();

      // Telemetri yayını
      this.emit('telemetry', {
        lat,
        lon,
        altFeet,
        headingDeg,
        pitchDeg,
        bankDeg,
        iasKnots,
        vsFpm,
        groundSpeedKnots,
        onGround,
      });

      // Gaz kolu hareketi algılama (Hem Kaptan hem Yardımcı Pilot ittiğinde senkron!)
      const thr1 = Number((thr1Pct / 100).toFixed(3));
      const thr2 = Number((thr2Pct / 100).toFixed(3));
      const thrChanged =
        (this.lastState.throttle1 === null || Math.abs(thr1 - this.lastState.throttle1) > 0.012) ||
        (this.lastState.throttle2 === null || Math.abs(thr2 - this.lastState.throttle2) > 0.012) ||
        flapsIndex !== this.lastState.flapsIndex ||
        gearDown !== this.lastState.gearDown ||
        parkingBrake !== this.lastState.parkingBrake;

      if (thrChanged) {
        const wasInitial = this.lastState.throttle1 === null;
        this.lastState.throttle1 = thr1;
        this.lastState.throttle2 = thr2;
        this.lastState.flapsIndex = flapsIndex;
        this.lastState.spoilers = spoilers;
        this.lastState.gearDown = gearDown;
        this.lastState.parkingBrake = parkingBrake;

        if (!wasInitial && !this.isRecentlyWrittenRemotely('THROTTLE', 550)) {
          this.emit('throttle-change', {
            throttle1: thr1,
            throttle2: thr2,
            elevatorTrim: elevTrim,
            flapsIndex,
            spoilers,
            gearDown,
            parkingBrake,
          });
        }
      }

      // SimVar değişikliklerini kontrol et (Autopilot, Işıklar, Elektrik)
      for (const [varName, val] of Object.entries(monitoredVars)) {
        const prev = this.lastState.vars[varName];
        if (prev === undefined) {
          this.lastState.vars[varName] = val;
          continue;
        }
        if (prev !== val) {
          this.lastState.vars[varName] = val;
          if (!this.isRecentlyWrittenRemotely(varName, 500)) {
            this.emit('simvar-change', { varName, value: val });
          }
        }
      }

      // Telsiz & Transponder değişiklikleri
      const xpndrCode = bcdToXpndrString(xpndrBcd);
      const rPrev = this.lastState.radios;
      if (
        com1Act !== rPrev.com1ActiveMhz ||
        com1Stby !== rPrev.com1StandbyMhz ||
        com2Act !== rPrev.com2ActiveMhz ||
        com2Stby !== rPrev.com2StandbyMhz ||
        xpndrCode !== rPrev.xpndrCode
      ) {
        this.lastState.radios = {
          com1ActiveMhz: com1Act,
          com1StandbyMhz: com1Stby,
          com2ActiveMhz: com2Act,
          com2StandbyMhz: com2Stby,
          xpndrCode,
        };
        if (!this.isRecentlyWrittenRemotely('RADIOS', 600)) {
          this.emit('radios-change', this.lastState.radios);
        }
      }

      // MSFS 2024 Shift+C Walkaround (Avatar) kamera durumu (2 = Kokpit, >= 28 veya 30+ = MSFS2024 Avatar/Walkaround)
      const isWalkaround = cameraState >= 28;
      if (isWalkaround !== this.lastState.isWalkaround) {
        this.lastState.isWalkaround = isWalkaround;
        this.emit('walkaround-change', {
          isWalkaround,
          lat,
          lon,
          altFeet,
          headingDeg,
        });
      }
    } catch {
      // buffer read mismatch ignored safely
    }
  }

  /**
   * Uzak pilottan gelen Gaz / Flap / İniş Takımı / Park Freni hareketini simülatöre uygular.
   */
  applyRemoteThrottle(payload) {
    if (!this.handle || !this.connected) return;
    this.markRemoteWrite('THROTTLE');

    const { RawBuffer, SimConnectConstants } = simconnectLib;
    const t1Pct = Math.max(-25, Math.min(100, Number(payload.throttle1 || 0) * 100));
    const t2Pct = Math.max(-25, Math.min(100, Number(payload.throttle2 || 0) * 100));
    this.lastState.throttle1 = Number((t1Pct / 100).toFixed(3));
    this.lastState.throttle2 = Number((t2Pct / 100).toFixed(3));

    try {
      const buf = new RawBuffer(16);
      buf.writeFloat64(t1Pct);
      buf.writeFloat64(t2Pct);
      this.handle.setDataOnSimObject(DEF_THROTTLE_WRITE, SimConnectConstants.OBJECT_ID_USER, {
        buffer: buf,
        arrayCount: 0,
        tagged: false,
      });
    } catch {
      // ignore
    }

    // Ek olarak Axis Event ve varsa InputEvent tetikle (Airbus/Boeing fiziksel kol animasyonu için!)
    const axis1 = Math.round((t1Pct / 100) * 32767 - 16383);
    const axis2 = Math.round((t2Pct / 100) * 32767 - 16383);
    this.sendSimEvent('THROTTLE1_AXIS_SET_EX1', axis1);
    this.sendSimEvent('THROTTLE2_AXIS_SET_EX1', axis2);

    for (const [ieName, hash] of this.inputEventsByName.entries()) {
      if (/throttle_1|lever_throttle_1/i.test(ieName)) {
        this.markRemoteWrite(`IE:${ieName}`);
        try {
          this.handle.setInputEvent(hash, Math.max(0, t1Pct));
        } catch {}
      } else if (/throttle_2|lever_throttle_2/i.test(ieName)) {
        this.markRemoteWrite(`IE:${ieName}`);
        try {
          this.handle.setInputEvent(hash, Math.max(0, t2Pct));
        } catch {}
      }
    }

    if (payload.flapsIndex !== undefined && payload.flapsIndex !== this.lastState.flapsIndex) {
      this.lastState.flapsIndex = payload.flapsIndex;
      const evMap = ['FLAPS_UP', 'FLAPS_1', 'FLAPS_2', 'FLAPS_3', 'FLAPS_DOWN'];
      this.sendSimEvent(evMap[Math.max(0, Math.min(4, payload.flapsIndex))] || 'FLAPS_UP', 0);
    }

    if (payload.gearDown !== undefined && payload.gearDown !== this.lastState.gearDown) {
      this.lastState.gearDown = payload.gearDown;
      this.sendSimEvent(payload.gearDown ? 'GEAR_DOWN' : 'GEAR_UP', 0);
    }

    if (payload.parkingBrake !== undefined && payload.parkingBrake !== this.lastState.parkingBrake) {
      this.lastState.parkingBrake = payload.parkingBrake;
      this.sendSimEvent('PARKING_BRAKE_SET', payload.parkingBrake ? 1 : 0);
    }
  }

  /**
   * Uzak pilottan gelen InputEvent (kokpitteki herhangi bir tuş) basımını simülatöre uygular.
   */
  applyRemoteInputEvent(name, value) {
    if (!this.handle || !this.connected) return;
    this.markRemoteWrite(`IE:${name}`);
    const hash = this.inputEventsByName.get(name);
    if (hash !== undefined) {
      try {
        this.handle.setInputEvent(hash, value);
      } catch {
        // ignore
      }
    }
  }

  /**
   * SimVar / Autopilot / Işık / Elektrik olayını simülatöre uygular.
   */
  applyRemoteSimVar(varName, value) {
    if (!this.handle || !this.connected) return;
    this.markRemoteWrite(varName);
    this.lastState.vars[varName] = value;

    const numVal = typeof value === 'boolean' ? (value ? 1 : 0) : Number(value);

    const eventTable = {
      'A:AUTOPILOT MASTER': () => this.sendSimEvent('AP_MASTER', 0),
      'A:AUTOPILOT FLIGHT DIRECTOR ACTIVE:1': () => this.sendSimEvent('TOGGLE_FLIGHT_DIRECTOR', 0),
      'A:AUTOPILOT THROTTLE ARM': () => this.sendSimEvent('AUTO_THROTTLE_ARM', 0),
      'A:AUTOPILOT HEADING LOCK': () => this.sendSimEvent('AP_PANEL_HEADING_HOLD', 0),
      'A:AUTOPILOT HEADING LOCK DIR:1': () => this.sendSimEvent('HEADING_BUG_SET', numVal),
      'A:AUTOPILOT ALTITUDE LOCK': () => this.sendSimEvent('AP_PANEL_ALTITUDE_HOLD', 0),
      'A:AUTOPILOT ALTITUDE LOCK VAR:1': () => this.sendSimEvent('AP_ALT_VAR_SET_ENGLISH', numVal),
      'A:AUTOPILOT AIRSPEED HOLD': () => this.sendSimEvent('AP_PANEL_SPEED_HOLD', 0),
      'A:AUTOPILOT AIRSPEED HOLD VAR:1': () => this.sendSimEvent('AP_SPD_VAR_SET', numVal),
      'A:AUTOPILOT VERTICAL HOLD': () => this.sendSimEvent('AP_PANEL_VS_HOLD', 0),
      'A:AUTOPILOT VERTICAL HOLD VAR:1': () => this.sendSimEvent('AP_VS_VAR_SET_ENGLISH', numVal),
      'A:AUTOPILOT NAV1 LOCK': () => this.sendSimEvent('AP_LOC_HOLD', 0),
      'A:AUTOPILOT APPROACH HOLD': () => this.sendSimEvent('AP_APR_HOLD', 0),
      'A:ELECTRICAL MASTER BATTERY:1': () => this.sendSimEvent('TOGGLE_MASTER_BATTERY', 1),
      'A:ELECTRICAL MASTER BATTERY:2': () => this.sendSimEvent('TOGGLE_MASTER_BATTERY', 2),
      'A:EXTERNAL POWER ON:1': () => this.sendSimEvent('TOGGLE_EXTERNAL_POWER', 1),
      'A:APU SWITCH': () => this.sendSimEvent('APU_STARTER', numVal),
      'A:FUELSYSTEM VALVE SWITCH:1': () => this.sendSimEvent('FUELSYSTEM_VALVE_TOGGLE', 1),
      'A:FUELSYSTEM VALVE SWITCH:2': () => this.sendSimEvent('FUELSYSTEM_VALVE_TOGGLE', 2),
      'A:PITOT HEAT SWITCH:1': () => this.sendSimEvent('PITOT_HEAT_SET', numVal),
      'A:CABIN SEATBELTS ALERT SWITCH': () => this.sendSimEvent('CABIN_SEATBELTS_ALERT_SWITCH_TOGGLE', 0),
      'A:LIGHT BEACON': () => this.sendSimEvent('BEACON_LIGHTS_SET', numVal),
      'A:LIGHT STROBE': () => this.sendSimEvent('STROBES_SET', numVal),
      'A:LIGHT NAV': () => this.sendSimEvent('NAV_LIGHTS_SET', numVal),
      'A:LIGHT TAXI': () => this.sendSimEvent('TAXI_LIGHTS_SET', numVal),
      'A:LIGHT LANDING': () => this.sendSimEvent('LANDING_LIGHTS_SET', numVal),
      'A:LIGHT WING': () => this.sendSimEvent('WING_LIGHTS_SET', numVal),
    };

    const handler = eventTable[varName];
    if (handler) handler();
  }

  /**
   * Telsiz (COM1/COM2) ve Transponder/Squawk değerlerini simülatöre yazar.
   */
  applyRemoteRadios(radios) {
    if (!this.handle || !this.connected) return;
    this.markRemoteWrite('RADIOS');
    this.sendSimEvent('COM_RADIO_SET_HZ', mhzToHz(radios.com1ActiveMhz));
    this.sendSimEvent('COM_STBY_RADIO_SET_HZ', mhzToHz(radios.com1StandbyMhz));
    this.sendSimEvent('COM2_RADIO_SET_HZ', mhzToHz(radios.com2ActiveMhz));
    this.sendSimEvent('COM2_STBY_RADIO_SET_HZ', mhzToHz(radios.com2StandbyMhz));
    this.sendSimEvent('XPNDR_SET', xpndrStringToBcd(radios.xpndrCode));
  }

  /**
   * MCDU Tuş Basımını MSFS içindeki MCDU paneline (InputEvent + WASM H-Event) iletir.
   */
  triggerMcduKey(keyName) {
    if (!this.handle || !this.connected || !keyName) return;

    // 1) InputEvents üzerinden (iniBuilds / Fenix / MSFS 2024 uçakları)
    const upper = keyName.toUpperCase();
    for (const [ieName, hash] of this.inputEventsByName.entries()) {
      if (
        (ieName.toUpperCase().includes('MCDU') || ieName.toUpperCase().includes('CDU')) &&
        ieName.toUpperCase().endsWith(`_${upper}`)
      ) {
        this.markRemoteWrite(`IE:${ieName}`);
        try {
          this.handle.setInputEvent(hash, 1);
        } catch {}
      }
    }

    // 2) WASM RPN üzerinden H-Event (FBW / Asobo A320neo: (>H:A320_Neo_CDU_1_BTN_...))
    try {
      const rpn = `(>H:A320_Neo_CDU_1_BTN_${upper})`;
      const pkt = Buffer.alloc(128, 0);
      pkt.writeInt32LE(0, 0); // OP_EXEC_RPN = 0
      pkt.writeUInt32LE(1, 4);
      pkt.write(rpn, 8, 119, 'utf8');
      this.handle.setClientData(CDA_COFLY_CMD, CDA_COFLY_CMD, 0, 1, 128, pkt);
    } catch {
      // ignore
    }
  }

  /**
   * Kaptan Pilot -> Sol Koltuk, Yardımcı Pilot -> Sağ Koltuk otomatik kamera yerleşimi!
   */
  applySeatCamera(seat) {
    this.mySeat = seat;
    if (!this.handle || !this.connected) return;

    if (seat === 'CAPTAIN_LEFT') {
      const capDef = this.cameraDefinitions.find((n) => /^pilot$/i.test(n) || /closepilot/i.test(n));
      if (capDef) {
        try {
          this.handle.cameraSetUsingCameraDefinition(capDef);
          return;
        } catch {}
      }
      this.sendSimEvent('EYEPOINT_RESET', 0);
    } else if (seat === 'FIRST_OFFICER_RIGHT') {
      const foDef = this.cameraDefinitions.find((n) => /copilot|right\s*seat|first\s*officer/i.test(n));
      if (foDef) {
        try {
          this.handle.cameraSetUsingCameraDefinition(foDef);
          return;
        } catch {}
      }
      // Kamera tanımı yoksa standart kokpit sağ koltuğuna (+54 cm sağa) kaydır
      this.sendSimEvent('EYEPOINT_RESET', 0);
      try {
        this.handle.cameraSetRelative6DOF(0.54, 0, 0, 0, 0, 0);
      } catch {}
      for (let i = 0; i < 14; i++) {
        setTimeout(() => this.sendSimEvent('EYEPOINT_RIGHT', 0), i * 25);
      }
    }
  }

  /**
   * Uçak İçinde Birbirinin Karakterini Görme:
   * Her iki koltuğa pilot ağırlığı yazar ve Pilot/CoPilot Avatar görünürlük bayraklarını açar.
   */
  applyCockpitCrewVisibility(twoCrewPresent) {
    if (!this.handle || !this.connected) return;
    const { RawBuffer, SimConnectConstants } = simconnectLib;
    try {
      const buf = new RawBuffer(16);
      buf.writeFloat64(180.0); // Kaptan koltuğu (lbs)
      buf.writeFloat64(twoCrewPresent ? 180.0 : 0.0); // Yardımcı pilot koltuğu (lbs)
      this.handle.setDataOnSimObject(DEF_CREW_PAYLOAD, SimConnectConstants.OBJECT_ID_USER, {
        buffer: buf,
        arrayCount: 0,
        tagged: false,
      });
    } catch {}

    // Uçakta Pilot / CoPilot / Avatar görünürlük InputEvent'i varsa aktif et
    for (const [ieName, hash] of this.inputEventsByName.entries()) {
      if (/copilot.*vis|pilot.*avatar|crew.*vis/i.test(ieName)) {
        try {
          this.handle.setInputEvent(hash, twoCrewPresent ? 1 : 0);
        } catch {}
      }
    }
  }

  /**
   * Shift+C ile uçak dışına çıkıldığında (Walkaround) arkadaşının karakterini dünyada gösterir ve hareket ettirir!
   */
  updateRemoteWalkaroundAvatar(avatar) {
    if (!this.handle || !this.connected) return;

    if (!avatar.isWalkaround) {
      if (this.remoteAvatarObjectId) {
        try {
          this.handle.aIRemoveObject(this.remoteAvatarObjectId, 998);
        } catch {}
        this.remoteAvatarObjectId = null;
      }
      this.pendingAvatarPose = null;
      return;
    }

    this.pendingAvatarPose = avatar;

    if (!this.remoteAvatarObjectId && !this.spawningAvatar) {
      this.spawningAvatar = true;
      const { InitPosition, Airspeed } = simconnectLib;
      const initPos = new InitPosition();
      initPos.latitude = avatar.lat;
      initPos.longitude = avatar.lon;
      initPos.altitude = avatar.altFeet;
      initPos.pitch = 0;
      initPos.bank = 0;
      initPos.heading = avatar.headingDeg;
      initPos.onGround = true;
      initPos.airspeed = Airspeed.Keep;

      const modelTitle = this.availableAvatarTitle || 'Marshaller';
      try {
        this.handle.aICreateSimulatedObject(modelTitle, initPos, REQ_SPAWN_WALKAROUND);
      } catch {
        this.spawningAvatar = false;
      }
      return;
    }

    if (this.remoteAvatarObjectId) {
      this.moveSpawnedAvatar(avatar);
    }
  }

  moveSpawnedAvatar(pose) {
    if (!this.handle || !this.remoteAvatarObjectId) return;
    const { RawBuffer } = simconnectLib;
    try {
      const buf = new RawBuffer(32);
      buf.writeFloat64(pose.lat);
      buf.writeFloat64(pose.lon);
      buf.writeFloat64(pose.altFeet);
      buf.writeFloat64(pose.headingDeg);
      this.handle.setDataOnSimObject(DEF_AVATAR_POS_WRITE, this.remoteAvatarObjectId, {
        buffer: buf,
        arrayCount: 0,
        tagged: false,
      });
    } catch {}
  }

  /**
   * Uçuş kontrolü diğer pilottayken uçağın fiziğini dondurur ve 6-DOF konumunu senkronize eder.
   */
  setControlFreeze(shouldFreeze) {
    this.hasControl = !shouldFreeze;
    this.isFrozen = shouldFreeze;
    if (!this.handle || !this.connected) return;
    const flag = shouldFreeze ? 1 : 0;
    this.sendSimEvent('FREEZE_LATITUDE_LONGITUDE_SET', flag);
    this.sendSimEvent('FREEZE_ALTITUDE_SET', flag);
    this.sendSimEvent('FREEZE_ATTITUDE_SET', flag);
  }

  applyRemoteAircraftPosition(tel) {
    if (!this.handle || !this.connected || this.hasControl) return;
    if (!this.isFrozen) {
      this.setControlFreeze(true);
    }
    const { RawBuffer, SimConnectConstants } = simconnectLib;
    try {
      const buf = new RawBuffer(48);
      buf.writeFloat64(tel.lat);
      buf.writeFloat64(tel.lon);
      buf.writeFloat64(tel.altFeet);
      buf.writeFloat64(tel.pitchDeg);
      buf.writeFloat64(tel.bankDeg);
      buf.writeFloat64(tel.headingDeg);
      this.handle.setDataOnSimObject(DEF_POS_WRITE, SimConnectConstants.OBJECT_ID_USER, {
        buffer: buf,
        arrayCount: 0,
        tagged: false,
      });
    } catch {}
  }
}

module.exports = {
  CoflySimConnectBridge,
};
