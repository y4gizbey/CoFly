import {
  COFLY_PROTOCOL_VERSION,
  ControlHandoverInterpolator,
  EchoLoopGuard,
  createDefaultControls,
  createDefaultMcdu,
  createDefaultRadios,
  createDefaultTelemetry,
  seatForRole,
  type AircraftTelemetry,
  type AvatarPresence,
  type CockpitEvent,
  type CoflyWireMessage,
  type CrewRole,
  type FlightControlsState,
  type McduPage,
  type McduState,
  type NetworkMetrics,
  type PeerInfo,
  type RadioState,
  type SeatPosition,
  type SimBriefPlan,
  type SimValue,
  type SimVarLayer,
  type StateSnapshot,
} from '@cofly/protocol';
import { MockSimAdapter } from '@cofly/simbridge';

export type LogLevel = 'INFO' | 'SYNC' | 'HANDOVER' | 'WARN' | 'ERROR';

export interface LogEntry {
  id: string;
  time: string;
  level: LogLevel;
  message: string;
}

export interface CommunityInstallInfo {
  detectedCount: number;
  installed: { sim: string; communityPath: string; installedPath: string }[];
  errors: { sim: string; communityPath: string; error: string }[];
}

interface CoflyNativeApi {
  getHostInfo: () => Promise<{
    lanIp: string;
    relayPort: number;
    relayUrl: string;
    communityStatus: CommunityInstallInfo;
    simConnected: boolean;
    simName: string;
    inputEventsCount: number;
  }>;
  installCommunityAuto: () => Promise<CommunityInstallInfo>;
  installCommunityPick: () => Promise<{ canceled: boolean; status: CommunityInstallInfo }>;
  openCommunityFolder: (folderPath: string) => Promise<void>;
  fetchSimBrief: (pilotInput: string) => Promise<SimBriefPlan>;
  applyThrottle: (payload: Partial<FlightControlsState>) => void;
  applySimVar: (varName: string, value: SimValue) => void;
  applyInputEvent: (name: string, value: number | string) => void;
  applyRadios: (radios: RadioState) => void;
  triggerMcduKey: (keyName: string) => void;
  applySeat: (seat: SeatPosition) => void;
  setCrewVisibility: (twoCrew: boolean) => void;
  updateRemoteAvatar: (avatar: AvatarPresence) => void;
  setFreeze: (shouldFreeze: boolean) => void;
  applyPosition: (telemetry: AircraftTelemetry) => void;
  onSimStatus: (cb: (st: { connected: boolean; simName: string; inputEventsCount?: number }) => void) => () => void;
  onSimTelemetry: (cb: (tel: AircraftTelemetry) => void) => () => void;
  onSimThrottle: (cb: (thr: Partial<FlightControlsState>) => void) => () => void;
  onSimVar: (cb: (sv: { varName: string; value: SimValue }) => void) => () => void;
  onSimInputEvent: (cb: (ie: { name: string; value: number | string }) => void) => () => void;
  onSimRadios: (cb: (rad: Partial<RadioState>) => void) => () => void;
  onSimWalkaround: (cb: (wa: { isWalkaround: boolean; lat: number; lon: number; altFeet: number; headingDeg: number }) => void) => () => void;
}

declare global {
  interface Window {
    coflyNative?: CoflyNativeApi;
  }
}

export interface CoflySessionState {
  clientId: string;
  callsign: string;
  aircraftId: string;
  roomCode: string | null;
  connected: boolean;
  reconnecting: boolean;
  peers: PeerInfo[];
  myRole: CrewRole;
  mySeat: SeatPosition;
  hasControl: boolean;
  isWalkaround: boolean;
  handoverProgress: number | null;
  metrics: NetworkMetrics;
  variables: Record<string, SimValue>;
  controls: FlightControlsState;
  telemetry: AircraftTelemetry;
  simbrief: SimBriefPlan | null;
  mcdu: McduState;
  radios: RadioState;
  avatars: Record<string, AvatarPresence>;
  simConnected: boolean;
  simName: string;
  inputEventsCount: number;
  hostLanIp: string;
  communityStatus: CommunityInstallInfo;
  voiceEnabled: boolean;
  pttPressed: boolean;
  logs: LogEntry[];
}

function makeClientId(): string {
  return `cf-${Math.random().toString(36).slice(2, 10)}`;
}

function formatTime(d: Date = new Date()): string {
  return d.toTimeString().slice(0, 8);
}

function playRadioClickTone(high = true): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = high ? 1480 : 980;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.045);
    setTimeout(() => void ctx.close(), 120);
  } catch {
    // ignore audio errors
  }
}

export class CoflyClientEngine {
  private ws: WebSocket | null = null;
  private relayUrl = 'ws://localhost:8787';
  private pendingAction: { kind: 'CREATE'; aircraftId: string } | { kind: 'JOIN'; roomCode: string } | null = null;
  private manualDisconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private handoverTimer: ReturnType<typeof setInterval> | null = null;

  private eventSeq = 0;
  private pingSeq = 0;
  private sentPings = new Map<number, number>();
  private totalPingsSent = 0;
  private totalPongsReceived = 0;
  private lastPingMs = 0;

  private readonly echoGuard: EchoLoopGuard;
  private readonly interpolator = new ControlHandoverInterpolator();
  private readonly mockSim = new MockSimAdapter();
  private readonly subscribers = new Set<(state: CoflySessionState) => void>();

  // Hibrit P2P DataChannel + Sesli Telsiz / İnterkom (WebRTC)
  private rtcPeer: RTCPeerConnection | null = null;
  private rtcChannel: RTCDataChannel | null = null;
  private localAudioStream: MediaStream | null = null;
  private remoteAudioEl: HTMLAudioElement | null = null;

  private state: CoflySessionState;

  constructor(initialCallsign: string = 'TC-CFL') {
    const clientId = makeClientId();
    this.echoGuard = new EchoLoopGuard(clientId, { suppressionWindowMs: 380 });

    this.state = {
      clientId,
      callsign: initialCallsign,
      aircraftId: 'msfs-a320neo',
      roomCode: null,
      connected: false,
      reconnecting: false,
      peers: [],
      myRole: 'PILOT',
      mySeat: 'CAPTAIN_LEFT',
      hasControl: true,
      isWalkaround: false,
      handoverProgress: null,
      metrics: {
        pingMs: 0,
        jitterMs: 0,
        packetLossPct: 0,
        transport: 'DISCONNECTED',
        txCount: 0,
        rxCount: 0,
        echoSuppressedCount: 0,
      },
      variables: {},
      controls: createDefaultControls(),
      telemetry: createDefaultTelemetry(),
      simbrief: null,
      mcdu: createDefaultMcdu(),
      radios: createDefaultRadios(),
      avatars: {},
      simConnected: false,
      simName: '',
      inputEventsCount: 0,
      hostLanIp: '127.0.0.1',
      communityStatus: { detectedCount: 0, installed: [], errors: [] },
      voiceEnabled: false,
      pttPressed: false,
      logs: [],
    };

    void this.initSimAndNative();
  }

  private async initSimAndNative(): Promise<void> {
    await this.mockSim.connect();
    this.state.variables = this.mockSim.getAllVars();

    this.mockSim.onVarChange((change) => {
      if (this.state.simConnected) return; // Gerçek MSFS bağlıysa Mock geri bildirimini yoksay
      this.broadcastCockpitChange(change.layer, change.varName, change.value, change.unit);
    });

    const native = window.coflyNative;
    if (native) {
      try {
        const info = await native.getHostInfo();
        this.state.hostLanIp = info.lanIp;
        this.state.communityStatus = info.communityStatus;
        this.state.simConnected = info.simConnected;
        this.state.simName = info.simName;
        this.state.inputEventsCount = info.inputEventsCount;

        if (info.communityStatus.installed.length > 0) {
          this.addLog(
            'INFO',
            `MSFS Community modülü otomatik kuruldu: ${info.communityStatus.installed.map((i) => i.communityPath).join(' | ')}`
          );
        } else {
          this.addLog('WARN', 'MSFS Community klasörü standart konumda bulunamadı; üst bardan klasörü seçebilirsiniz.');
        }
      } catch {
        // ignore
      }

      // Gerçek MSFS 2020/2024 olaylarını bağla!
      native.onSimStatus((st) => {
        this.state.simConnected = st.connected;
        this.state.simName = st.simName || '';
        if (st.inputEventsCount !== undefined) {
          this.state.inputEventsCount = st.inputEventsCount;
        }
        this.addLog(
          st.connected ? 'INFO' : 'WARN',
          st.connected
            ? `MSFS SimConnect bağlandı (${st.simName}) — ${this.state.inputEventsCount} kokpit tuşu aktif!`
            : 'MSFS SimConnect bekleniyor (simülatör açıldığında otomatik bağlanır).'
        );
        if (st.connected) {
          native.applySeat(this.state.mySeat);
          native.setCrewVisibility(this.state.peers.length >= 2);
          native.setFreeze(this.state.connected && !this.state.hasControl);
        }
        this.emit();
      });

      native.onSimTelemetry((tel) => {
        if (!this.state.connected || this.state.hasControl) {
          this.state.telemetry = tel;
          if (this.state.isWalkaround) {
            this.broadcastMyAvatar();
          }
        }
      });

      // MSFS içinden fiziksel gaz kolu / flap / gear / park freni hareketi geldiğinde!
      native.onSimThrottle((thr) => {
        this.state.controls = { ...this.state.controls, ...thr };
        if (this.state.connected && this.state.roomCode && this.state.myRole !== 'OBSERVER') {
          this.sendWire({
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'THROTTLE_SYNC',
            roomCode: this.state.roomCode,
            originId: this.state.clientId,
            seq: ++this.eventSeq,
            timestampMs: Date.now(),
            throttle1: this.state.controls.throttle1,
            throttle2: this.state.controls.throttle2,
            flapsIndex: this.state.controls.flapsIndex,
            spoilers: this.state.controls.spoilers,
            gearDown: this.state.controls.gearDown,
            parkingBrake: this.state.controls.parkingBrake,
          });
        }
        this.emit();
      });

      // MSFS içinden Autopilot / Işık / Elektrik SimVar değişimi geldiğinde!
      native.onSimVar((sv) => {
        this.broadcastCockpitChange('A', sv.varName, sv.value);
      });

      // MSFS içinden HERHANGİ BİR KOKPİT TUŞU (InputEvent: Overhead, MCDU, Pedestal vb.) basıldığında!
      native.onSimInputEvent((ie) => {
        this.broadcastCockpitChange('INPUT_EVENT', `IE:${ie.name}`, ie.value);
      });

      // MSFS içinden COM1 / COM2 / Transponder değiştiğinde!
      native.onSimRadios((rad) => {
        this.state.radios = { ...this.state.radios, ...rad };
        if (this.state.connected && this.state.roomCode && this.state.myRole !== 'OBSERVER') {
          this.sendWire({
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'RADIO_UPDATE',
            roomCode: this.state.roomCode,
            originId: this.state.clientId,
            radios: this.state.radios,
          });
        }
        this.emit();
      });

      // MSFS 2024 Shift + C ile uçak dışına (Walkaround) çıkıldığında!
      native.onSimWalkaround((wa) => {
        this.state.isWalkaround = wa.isWalkaround;
        this.state.telemetry = {
          ...this.state.telemetry,
          lat: wa.lat,
          lon: wa.lon,
          altFeet: wa.altFeet,
          headingDeg: wa.headingDeg,
        };
        this.addLog(
          'INFO',
          wa.isWalkaround
            ? 'Shift+C: Uçak dışı yürüyüş (Walkaround) moduna geçildi — karakteriniz diğer pilotta görünüyor.'
            : 'Kokpite geri dönüldü — koltuk pozisyonu aktif.'
        );
        this.broadcastMyAvatar();
        this.emit();
      });
    } else {
      this.addLog('INFO', 'CoFly Tarayıcı / Yerel Test Modu hazır.');
    }

    this.emit();
  }

  private broadcastCockpitChange(layer: SimVarLayer, varName: string, value: SimValue, unit?: string): void {
    const allowed = this.echoGuard.shouldBroadcastLocalChange(varName, value);
    this.state.metrics.echoSuppressedCount = this.echoGuard.getSuppressedCount();
    if (!allowed) {
      this.emit();
      return;
    }

    this.state.variables = { ...this.state.variables, [varName]: value };
    if (this.state.connected && this.state.roomCode && this.state.myRole !== 'OBSERVER') {
      const event: CockpitEvent = {
        eventId: `${this.state.clientId}-${++this.eventSeq}`,
        originId: this.state.clientId,
        seq: this.eventSeq,
        timestampMs: Date.now(),
        layer,
        varName,
        value,
        unit,
      };
      this.sendWire({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'COCKPIT_EVENT',
        roomCode: this.state.roomCode,
        event,
      });
    }
    this.emit();
  }

  public subscribe(cb: (state: CoflySessionState) => void): () => void {
    this.subscribers.add(cb);
    cb(this.getSnapshotState());
    return () => this.subscribers.delete(cb);
  }

  public getSnapshotState(): CoflySessionState {
    return {
      ...this.state,
      peers: [...this.state.peers],
      metrics: { ...this.state.metrics },
      variables: { ...this.state.variables },
      controls: { ...this.state.controls },
      telemetry: { ...this.state.telemetry },
      mcdu: { ...this.state.mcdu, waypoints: [...this.state.mcdu.waypoints] },
      radios: { ...this.state.radios },
      avatars: { ...this.state.avatars },
      logs: [...this.state.logs],
    };
  }

  // ==========================================================================
  // Community Klasörü Otomatik & Manuel Kurulum
  // ==========================================================================
  public async pickAndInstallCommunity(): Promise<void> {
    if (!window.coflyNative) return;
    const res = await window.coflyNative.installCommunityPick();
    if (!res.canceled) {
      this.state.communityStatus = res.status;
      this.addLog(
        'INFO',
        `MSFS Community modülü kuruldu: ${res.status.installed[0]?.installedPath ?? ''}`
      );
      this.emit();
    }
  }

  public async openInstalledCommunity(): Promise<void> {
    const first = this.state.communityStatus.installed[0]?.communityPath;
    if (first && window.coflyNative) {
      await window.coflyNative.openCommunityFolder(first);
    }
  }

  // ==========================================================================
  // Oda & Bağlantı Yönetimi
  // ==========================================================================
  public createRoom(relayUrl: string, callsign: string, aircraftId: string): void {
    this.relayUrl = relayUrl;
    this.state.callsign = callsign.trim() || 'TC-CFL';
    this.state.aircraftId = aircraftId;
    this.pendingAction = { kind: 'CREATE', aircraftId };
    this.manualDisconnect = false;
    this.openSocket();
  }

  public joinRoom(relayUrl: string, callsign: string, roomCode: string): void {
    this.relayUrl = relayUrl;
    this.state.callsign = callsign.trim() || 'TC-FO2';
    this.pendingAction = { kind: 'JOIN', roomCode: roomCode.trim().toUpperCase() };
    this.manualDisconnect = false;
    this.openSocket();
  }

  public disconnect(): void {
    this.manualDisconnect = true;
    this.pendingAction = null;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.cleanupTimers();
    this.closeP2P();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    window.coflyNative?.setFreeze(false);
    this.state.connected = false;
    this.state.reconnecting = false;
    this.state.roomCode = null;
    this.state.peers = [];
    this.state.avatars = {};
    this.state.metrics.transport = 'DISCONNECTED';
    this.addLog('INFO', 'Oturum sonlandırıldı.');
    this.emit();
  }

  // ==========================================================================
  // Kokpit Tuşları, Çift Yönlü Gaz Kolu ve Koltuk Yönetimi
  // ==========================================================================
  public setLocalCockpitVar(layer: SimVarLayer, varName: string, value: SimValue, unit?: string): void {
    if (this.state.connected && this.state.myRole === 'OBSERVER') {
      this.addLog('WARN', 'Observer rolünde kokpit düğmeleri değiştirilemez.');
      this.emit();
      return;
    }

    if (window.coflyNative && this.state.simConnected) {
      window.coflyNative.applySimVar(varName, value);
      this.broadcastCockpitChange(layer, varName, value, unit);
    } else {
      this.mockSim.writeVar(layer, varName, value, unit);
    }
  }

  /**
   * Gaz Kolları, Flap, İniş Takımı ve Park Freni:
   * Kaptan VEYA Yardımcı Pilot gazı ileri/geri ittiğinde ikisinde de anında hareket eder!
   */
  public setSharedThrottleAndLevers(patch: Partial<FlightControlsState>): void {
    if (this.state.connected && this.state.myRole === 'OBSERVER') return;

    const updated: FlightControlsState = { ...this.state.controls, ...patch };
    this.state.controls = updated;
    this.mockSim.writeControls(updated);
    window.coflyNative?.applyThrottle(patch);

    if (this.state.connected && this.state.roomCode) {
      this.sendWire({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'THROTTLE_SYNC',
        roomCode: this.state.roomCode,
        originId: this.state.clientId,
        seq: ++this.eventSeq,
        timestampMs: Date.now(),
        throttle1: updated.throttle1,
        throttle2: updated.throttle2,
        flapsIndex: updated.flapsIndex,
        spoilers: updated.spoilers,
        gearDown: updated.gearDown,
        parkingBrake: updated.parkingBrake,
      });
    }
    this.emit();
  }

  public setLocalControls(partial: Partial<FlightControlsState>): void {
    if (this.state.connected && !this.state.hasControl) return;
    const updated = { ...this.state.controls, ...partial };
    this.state.controls = updated;
    this.mockSim.writeControls(updated);

    if (this.state.connected && this.state.roomCode && this.state.hasControl) {
      this.sendWire({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'FLIGHT_CONTROLS',
        roomCode: this.state.roomCode,
        originId: this.state.clientId,
        seq: ++this.eventSeq,
        timestampMs: Date.now(),
        controls: updated,
      });
    }
    this.emit();
  }

  public setMyRole(newRole: CrewRole): void {
    this.state.myRole = newRole;
    this.state.mySeat = seatForRole(newRole);
    window.coflyNative?.applySeat(this.state.mySeat);

    if (this.state.connected && this.state.roomCode) {
      this.sendWire({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'ROLE_CHANGE',
        roomCode: this.state.roomCode,
        targetClientId: this.state.clientId,
        newRole,
      });
      this.broadcastMyAvatar();
    }
    this.addLog(
      'INFO',
      `Rol & Koltuk güncellendi: ${
        newRole === 'PILOT'
          ? 'Kaptan Pilot (Sol Koltuk)'
          : newRole === 'COPILOT'
            ? 'Yardımcı Pilot (Sağ Koltuk)'
            : 'Observer'
      }`
    );
    this.emit();
  }

  public alignMySeatNow(): void {
    window.coflyNative?.applySeat(this.state.mySeat);
    this.addLog(
      'INFO',
      `Kokpit kamerası hizalandı: ${
        this.state.mySeat === 'CAPTAIN_LEFT' ? 'Kaptan (Sol Koltuk)' : 'Yardımcı Pilot (Sağ Koltuk)'
      }`
    );
    this.emit();
  }

  // ==========================================================================
  // Shift + C Walkaround & Karakter Senkronizasyonu
  // ==========================================================================
  public toggleWalkaroundManual(): void {
    this.state.isWalkaround = !this.state.isWalkaround;
    this.addLog(
      'INFO',
      this.state.isWalkaround
        ? 'Walkaround (Shift+C Dış Yürüyüş) aktif edildi — karakter konumunuz paylaşılıyor.'
        : 'Kokpit koltuğuna dönüldü.'
    );
    this.broadcastMyAvatar();
    this.emit();
  }

  public stepWalkaroundPosition(dLatMeters: number, dLonMeters: number, newHeadingDeg?: number): void {
    const latOffset = dLatMeters / 111_320;
    const lonOffset = dLonMeters / (111_320 * Math.cos((this.state.telemetry.lat * Math.PI) / 180));
    this.state.telemetry = {
      ...this.state.telemetry,
      lat: this.state.telemetry.lat + latOffset,
      lon: this.state.telemetry.lon + lonOffset,
      ...(newHeadingDeg !== undefined ? { headingDeg: (newHeadingDeg + 360) % 360 } : {}),
    };
    this.broadcastMyAvatar();
    this.emit();
  }

  private broadcastMyAvatar(): void {
    if (!this.state.connected || !this.state.roomCode) return;
    const avatar: AvatarPresence = {
      clientId: this.state.clientId,
      callsign: this.state.callsign,
      role: this.state.myRole,
      seat: this.state.mySeat,
      isWalkaround: this.state.isWalkaround,
      cockpitAvatarVisible: true,
      lat: this.state.telemetry.lat,
      lon: this.state.telemetry.lon,
      altFeet: this.state.telemetry.altFeet,
      headingDeg: this.state.telemetry.headingDeg,
      timestampMs: Date.now(),
    };
    this.state.avatars = { ...this.state.avatars, [this.state.clientId]: avatar };
    this.sendWire({
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'AVATAR_UPDATE',
      roomCode: this.state.roomCode,
      avatar,
    });
  }

  // ==========================================================================
  // SimBrief & MCDU Tam Entegrasyonu
  // ==========================================================================
  public async fetchAndSyncSimBrief(pilotInput: string): Promise<void> {
    const clean = pilotInput.trim();
    if (!clean) {
      this.addLog('WARN', 'Lütfen SimBrief Kullanıcı Adı veya Pilot ID girin.');
      this.emit();
      return;
    }

    this.addLog('INFO', `SimBrief OFP çekiliyor (${clean})...`);
    this.emit();

    try {
      let plan: SimBriefPlan;
      if (window.coflyNative) {
        plan = await window.coflyNative.fetchSimBrief(clean);
      } else {
        const isNum = /^\d+$/.test(clean);
        const qp = isNum ? `userid=${encodeURIComponent(clean)}` : `username=${encodeURIComponent(clean)}`;
        const resp = await fetch(`https://www.simbrief.com/api/xml.fetcher.php?${qp}&json=1`);
        const data = await resp.json();
        if (!resp.ok) throw new Error(data?.fetch?.status || 'SimBrief planı bulunamadı.');
        plan = {
          pilotInput: clean,
          callsign: String(data?.atc?.callsign || 'COFLY1'),
          flightNumber: String(`${data?.general?.icao_airline || ''}${data?.general?.flight_number || ''}` || 'CF001'),
          aircraftIcao: String(data?.aircraft?.icaocode || 'A320'),
          originIcao: String(data?.origin?.icao_code || 'LTFM'),
          originName: String(data?.origin?.name || ''),
          originRunway: String(data?.origin?.plan_rwy || ''),
          destIcao: String(data?.destination?.icao_code || 'LTAC'),
          destName: String(data?.destination?.name || ''),
          destRunway: String(data?.destination?.plan_rwy || ''),
          altIcao: String(data?.alternate?.icao_code || data?.alternate?.[0]?.icao_code || 'LTBJ'),
          route: String(data?.general?.route || 'DCT'),
          cruiseAltitudeFt: Number(data?.general?.initial_altitude || 34000),
          costIndex: Number(data?.general?.costindex || 25),
          blockFuelKg: Math.round(Number(data?.fuel?.plan_ramp || 6500)),
          zfwKg: Math.round(Number(data?.weights?.est_zfw || 58000)),
          paxCount: Number(data?.weights?.pax_count || 150),
          originMetar: String(data?.origin?.metar || ''),
          destMetar: String(data?.destination?.metar || ''),
          waypoints: (Array.isArray(data?.navlog?.fix) ? data.navlog.fix : []).slice(0, 16).map((f: Record<string, unknown>) => ({
            ident: String(f.ident || 'WPT'),
            altitudeFt: Number(f.altitude_feet || 0),
            speedKt: Number(f.ind_airspeed || 250),
          })),
          fetchedBy: this.state.callsign,
          timestampMs: Date.now(),
        };
      }

      this.state.simbrief = plan;

      // MCDU INIT ve F-PLN sayfalarını SimBrief verisiyle otomatik doldur!
      const updatedMcdu: McduState = {
        ...this.state.mcdu,
        fromTo: `${plan.originIcao}/${plan.destIcao}`,
        fltNbr: plan.callsign || plan.flightNumber,
        altIcao: plan.altIcao,
        costIndex: String(plan.costIndex),
        crzFl: `FL${Math.round(plan.cruiseAltitudeFt / 100)}`,
        zfw: (plan.zfwKg / 1000).toFixed(1),
        blockFuel: (plan.blockFuelKg / 1000).toFixed(1),
        waypoints:
          plan.waypoints.length > 0
            ? plan.waypoints.map((w) => ({
                ident: w.ident,
                cstrAlt: w.altitudeFt >= 10000 ? `FL${Math.round(w.altitudeFt / 100)}` : `${w.altitudeFt}FT`,
                cstrSpd: `${w.speedKt}KT`,
              }))
            : this.state.mcdu.waypoints,
        scratchpad: 'AOC ACT F-PLN UPLINK',
        updatedBy: this.state.callsign,
        timestampMs: Date.now(),
      };
      this.state.mcdu = updatedMcdu;

      if (this.state.connected && this.state.roomCode) {
        this.sendWire({
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'SIMBRIEF_SYNC',
          roomCode: this.state.roomCode,
          originId: this.state.clientId,
          plan,
        });
        this.sendWire({
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'MCDU_UPDATE',
          roomCode: this.state.roomCode,
          originId: this.state.clientId,
          mcdu: updatedMcdu,
        });
      }

      this.addLog(
        'SYNC',
        `SimBrief OFP yüklendi & MCDU'ya aktarıldı: ${plan.originIcao} → ${plan.destIcao} (${plan.aircraftIcao}, CI ${plan.costIndex}, FL${Math.round(plan.cruiseAltitudeFt / 100)})`
      );
      this.emit();
    } catch (err) {
      this.addLog('ERROR', `SimBrief hatası: ${(err as Error).message}`);
      this.emit();
    }
  }

  public pressMcduKey(key: string): void {
    if (this.state.connected && this.state.myRole === 'OBSERVER') return;

    const next: McduState = {
      ...this.state.mcdu,
      waypoints: [...this.state.mcdu.waypoints],
      lastKey: key,
      updatedBy: this.state.callsign,
      timestampMs: Date.now(),
    };

    const pageKeys: Record<string, McduPage> = {
      INIT: 'INIT',
      FPLN: 'F-PLN',
      PERF: 'PERF',
      RAD: 'RAD_NAV',
      FUEL: 'FUEL_PRED',
      PROG: 'PROG',
    };

    if (pageKeys[key]) {
      next.activePage = pageKeys[key];
    } else if (key === 'CLR') {
      next.scratchpad = next.scratchpad ? next.scratchpad.slice(0, -1) : 'CLR';
    } else if (key === 'CLR_ALL') {
      next.scratchpad = '';
    } else if (key === 'SIMBRIEF_REQ') {
      if (this.state.simbrief) {
        next.scratchpad = 'INIT DATA UPLINKED';
      } else {
        next.scratchpad = 'ENTER SIMBRIEF ID ABOVE';
      }
    } else if (key.startsWith('LSK_')) {
      const sp = next.scratchpad.trim();
      if (sp && sp !== 'CLR') {
        if (next.activePage === 'INIT') {
          if (key === 'LSK_R1') next.fromTo = sp;
          if (key === 'LSK_R2') next.altIcao = sp;
          if (key === 'LSK_L3') next.fltNbr = sp;
          if (key === 'LSK_L5') next.costIndex = sp;
          if (key === 'LSK_L6') next.crzFl = sp.startsWith('FL') ? sp : `FL${sp}`;
        } else if (next.activePage === 'PERF') {
          if (key === 'LSK_L1') next.v1 = sp;
          if (key === 'LSK_L2') next.vr = sp;
          if (key === 'LSK_L3') next.v2 = sp;
          if (key === 'LSK_R3') next.flapsThs = sp;
          if (key === 'LSK_R4') next.flexTemp = sp;
        } else if (next.activePage === 'FUEL_PRED') {
          if (key === 'LSK_R1') next.zfw = sp;
          if (key === 'LSK_R2') next.blockFuel = sp;
        } else if (next.activePage === 'F-PLN' && key === 'LSK_L6') {
          next.waypoints.push({ ident: sp, cstrAlt: next.crzFl, cstrSpd: '250KT' });
        }
        next.scratchpad = '';
      }
    } else if (key.length === 1) {
      if (next.scratchpad === 'CLR' || next.scratchpad.includes('UPLINK')) {
        next.scratchpad = '';
      }
      if (next.scratchpad.length < 22) {
        next.scratchpad += key;
      }
    }

    this.state.mcdu = next;
    window.coflyNative?.triggerMcduKey(key);

    if (this.state.connected && this.state.roomCode) {
      this.sendWire({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'MCDU_UPDATE',
        roomCode: this.state.roomCode,
        originId: this.state.clientId,
        mcdu: next,
        keyEvent: key,
      });
    }
    this.emit();
  }

  // ==========================================================================
  // Telsiz (COM1 / COM2 / Squawk) & Sesli Kokpit İnterkom / PTT
  // ==========================================================================
  public updateRadios(patch: Partial<RadioState>): void {
    if (this.state.connected && this.state.myRole === 'OBSERVER') return;
    const updated: RadioState = { ...this.state.radios, ...patch };
    this.state.radios = updated;
    window.coflyNative?.applyRadios(updated);

    if (this.state.connected && this.state.roomCode) {
      this.sendWire({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'RADIO_UPDATE',
        roomCode: this.state.roomCode,
        originId: this.state.clientId,
        radios: updated,
      });
    }
    this.emit();
  }

  public swapRadio(which: 1 | 2): void {
    if (which === 1) {
      this.updateRadios({
        com1ActiveMhz: this.state.radios.com1StandbyMhz,
        com1StandbyMhz: this.state.radios.com1ActiveMhz,
      });
    } else {
      this.updateRadios({
        com2ActiveMhz: this.state.radios.com2StandbyMhz,
        com2StandbyMhz: this.state.radios.com2ActiveMhz,
      });
    }
  }

  public async toggleVoiceIntercom(): Promise<void> {
    if (this.state.voiceEnabled) {
      this.stopVoiceStream();
      this.state.voiceEnabled = false;
      this.addLog('INFO', 'Kokpit sesli telsiz/interkom mikrofonu kapatıldı.');
      this.emit();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      this.localAudioStream = stream;
      // Başlangıçta PTT basılı değilken sessizde beklet, PTT basılınca veya HotMic'te aç
      for (const track of stream.getAudioTracks()) {
        track.enabled = true;
      }
      this.state.voiceEnabled = true;
      this.addLog('INFO', 'Sesli Telsiz / Kokpit İnterkom aktif edildi! (Arkadaşınızla canlı konuşabilirsiniz)');

      // P2P bağlantısını ses kanalıyla yenile
      this.closeP2P();
      this.tryStartP2P(this.state.peers);
      this.emit();
    } catch {
      this.addLog('ERROR', 'Mikrofon erişimi alınamadı. Windows mikrofon izinlerini kontrol edin.');
      this.emit();
    }
  }

  public setPttPressed(pressed: boolean): void {
    if (this.state.pttPressed === pressed) return;
    this.state.pttPressed = pressed;
    playRadioClickTone(pressed);

    if (this.localAudioStream) {
      for (const track of this.localAudioStream.getAudioTracks()) {
        track.enabled = pressed || this.state.voiceEnabled;
      }
    }

    this.updateRadios({
      pttActiveCallsign: pressed ? this.state.callsign : null,
    });
  }

  private stopVoiceStream(): void {
    if (this.localAudioStream) {
      for (const t of this.localAudioStream.getTracks()) t.stop();
      this.localAudioStream = null;
    }
  }

  // ==========================================================================
  // Kontrol Devri (Control Handover)
  // ==========================================================================
  public initiateHandover(targetClientId: string): void {
    if (!this.state.connected || !this.state.roomCode) return;
    const handoverId = `ho-${Date.now()}`;
    this.sendWire({
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'HANDOVER_START',
      roomCode: this.state.roomCode,
      handover: {
        handoverId,
        fromClientId: this.state.clientId,
        toClientId: targetClientId,
        durationMs: 600,
        startControls: { ...this.state.controls },
        timestampMs: Date.now(),
      },
    });
    this.addLog('HANDOVER', `Pürüzsüz kontrol devri başlatıldı (600ms interpolasyon) -> ${targetClientId}`);
    this.emit();
  }

  public requestSnapshot(): void {
    if (!this.state.connected || !this.state.roomCode) return;
    this.sendWire({
      protocol: COFLY_PROTOCOL_VERSION,
      type: 'REQUEST_SNAPSHOT',
      roomCode: this.state.roomCode,
      requesterId: this.state.clientId,
    });
    this.addLog('SYNC', 'Tam kokpit durumu (State Snapshot) talep edildi.');
    this.emit();
  }

  // ==========================================================================
  // Ağ & WebRTC P2P Motoru
  // ==========================================================================
  private openSocket(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.state.metrics.transport = 'CONNECTING';
    this.addLog('INFO', `CoFly Relay sunucusuna bağlanılıyor: ${this.relayUrl}`);
    this.emit();

    const ws = new WebSocket(this.relayUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.state.connected = true;
      this.state.reconnecting = false;
      this.state.metrics.transport = 'RELAY_WS';

      if (this.state.roomCode) {
        this.sendViaRelay({
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'JOIN_ROOM',
          roomCode: this.state.roomCode,
          clientId: this.state.clientId,
          callsign: this.state.callsign,
          preferredRole: this.state.myRole,
        });
      } else if (this.pendingAction?.kind === 'CREATE') {
        this.sendViaRelay({
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'CREATE_ROOM',
          clientId: this.state.clientId,
          callsign: this.state.callsign,
          aircraftId: this.pendingAction.aircraftId,
        });
      } else if (this.pendingAction?.kind === 'JOIN') {
        this.sendViaRelay({
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'JOIN_ROOM',
          roomCode: this.pendingAction.roomCode,
          clientId: this.state.clientId,
          callsign: this.state.callsign,
          preferredRole: 'COPILOT',
        });
      }

      this.startTimers();
      this.emit();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as CoflyWireMessage;
        this.handleWireMessage(msg);
      } catch {
        this.addLog('ERROR', 'Bozuk ağ paketi alındı.');
      }
    };

    ws.onclose = () => {
      this.cleanupTimers();
      this.closeP2P();
      this.state.connected = false;
      this.state.metrics.transport = 'DISCONNECTED';

      if (!this.manualDisconnect && (this.state.roomCode || this.pendingAction)) {
        this.scheduleReconnect();
      }
      this.emit();
    };

    ws.onerror = () => {
      this.addLog('ERROR', 'CoFly Relay bağlantısında ağ hatası oluştu.');
      this.emit();
    };
  }

  private scheduleReconnect(): void {
    this.state.reconnecting = true;
    const delayMs = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempt++));
    this.addLog('WARN', `Bağlantı koptu. ${(delayMs / 1000).toFixed(1)} sn içinde yeniden bağlanılacak...`);
    this.emit();

    this.reconnectTimer = setTimeout(() => {
      if (!this.manualDisconnect) {
        this.openSocket();
      }
    }, delayMs);
  }

  private handleWireMessage(msg: CoflyWireMessage): void {
    this.state.metrics.rxCount++;

    switch (msg.type) {
      case 'ROOM_JOINED': {
        this.state.roomCode = msg.roomCode;
        this.state.peers = msg.peers;
        this.syncSelfFromPeers(msg.peers);
        if (msg.snapshot) {
          this.applySnapshot(msg.snapshot);
        }
        const seatText =
          this.state.mySeat === 'CAPTAIN_LEFT'
            ? 'Kaptan Koltuğu (Sol)'
            : this.state.mySeat === 'FIRST_OFFICER_RIGHT'
              ? 'Yardımcı Pilot Koltuğu (Sağ)'
              : 'Observer';
        this.addLog('INFO', `Odaya bağlanıldı: ${msg.roomCode} — Otomatik Koltuk: ${seatText}`);
        this.broadcastMyAvatar();
        this.tryStartP2P(msg.peers);
        this.emit();
        return;
      }

      case 'PEER_LIST': {
        this.state.peers = msg.peers;
        this.syncSelfFromPeers(msg.peers);
        window.coflyNative?.setCrewVisibility(msg.peers.length >= 2);
        this.tryStartP2P(msg.peers);
        this.emit();
        return;
      }

      case 'COCKPIT_EVENT': {
        const accepted = this.echoGuard.shouldAcceptRemoteEvent(msg.event);
        this.state.metrics.echoSuppressedCount = this.echoGuard.getSuppressedCount();
        if (!accepted) return;

        this.state.variables = {
          ...this.state.variables,
          [msg.event.varName]: msg.event.value,
        };

        if (msg.event.layer === 'INPUT_EVENT' && msg.event.varName.startsWith('IE:')) {
          const ieName = msg.event.varName.slice(3);
          const ieVal = typeof msg.event.value === 'boolean' ? (msg.event.value ? 1 : 0) : msg.event.value;
          window.coflyNative?.applyInputEvent(ieName, ieVal);
        } else if (window.coflyNative && this.state.simConnected) {
          window.coflyNative.applySimVar(msg.event.varName, msg.event.value);
        } else {
          this.mockSim.writeVar(msg.event.layer, msg.event.varName, msg.event.value, msg.event.unit);
        }

        this.addLog('SYNC', `Kokpit Tuşu: ${msg.event.varName} → ${String(msg.event.value)}`);
        this.emit();
        return;
      }

      case 'THROTTLE_SYNC': {
        if (msg.originId === this.state.clientId) return;
        const patch: Partial<FlightControlsState> = {
          throttle1: msg.throttle1,
          throttle2: msg.throttle2,
          ...(msg.flapsIndex !== undefined ? { flapsIndex: msg.flapsIndex } : {}),
          ...(msg.spoilers !== undefined ? { spoilers: msg.spoilers } : {}),
          ...(msg.gearDown !== undefined ? { gearDown: msg.gearDown } : {}),
          ...(msg.parkingBrake !== undefined ? { parkingBrake: msg.parkingBrake } : {}),
        };
        this.state.controls = { ...this.state.controls, ...patch };
        this.mockSim.writeControls(this.state.controls);
        window.coflyNative?.applyThrottle(patch);
        this.emit();
        return;
      }

      case 'FLIGHT_CONTROLS': {
        if (msg.originId === this.state.clientId) return;
        if (this.interpolator.isActive()) {
          this.interpolator.updateTarget(msg.controls);
        } else if (!this.state.hasControl) {
          this.state.controls = { ...msg.controls };
          this.mockSim.writeControls(msg.controls);
          window.coflyNative?.applyThrottle(msg.controls);
        }
        this.emit();
        return;
      }

      case 'TELEMETRY': {
        if (msg.originId === this.state.clientId) return;
        if (!this.state.hasControl) {
          this.state.telemetry = { ...msg.telemetry };
          window.coflyNative?.applyPosition(msg.telemetry);
          this.emit();
        }
        return;
      }

      case 'SIMBRIEF_SYNC': {
        this.state.simbrief = msg.plan;
        this.addLog(
          'SYNC',
          `SimBrief uçuş planı alındı: ${msg.plan.originIcao} → ${msg.plan.destIcao} (${msg.plan.callsign})`
        );
        this.emit();
        return;
      }

      case 'MCDU_UPDATE': {
        this.state.mcdu = msg.mcdu;
        if (msg.keyEvent) {
          window.coflyNative?.triggerMcduKey(msg.keyEvent);
        }
        this.addLog('SYNC', `MCDU senkronize edildi (${msg.mcdu.activePage} — ${msg.mcdu.updatedBy ?? 'Crew'})`);
        this.emit();
        return;
      }

      case 'RADIO_UPDATE': {
        const prevPtt = this.state.radios.pttActiveCallsign;
        this.state.radios = msg.radios;
        window.coflyNative?.applyRadios(msg.radios);
        if (msg.radios.pttActiveCallsign && msg.radios.pttActiveCallsign !== prevPtt) {
          playRadioClickTone(true);
        } else if (!msg.radios.pttActiveCallsign && prevPtt) {
          playRadioClickTone(false);
        }
        this.emit();
        return;
      }

      case 'AVATAR_UPDATE': {
        this.state.avatars = {
          ...this.state.avatars,
          [msg.avatar.clientId]: msg.avatar,
        };
        if (msg.avatar.clientId !== this.state.clientId) {
          window.coflyNative?.updateRemoteAvatar(msg.avatar);
        }
        this.emit();
        return;
      }

      case 'STATE_SNAPSHOT': {
        this.applySnapshot(msg.snapshot);
        this.addLog('SYNC', `Tam State Snapshot uygulandı (v${msg.snapshot.snapshotVersion}).`);
        this.emit();
        return;
      }

      case 'HANDOVER_START': {
        const isTarget = msg.handover.toClientId === this.state.clientId;
        this.state.hasControl = isTarget;
        this.mockSim.setFreeze(!isTarget);
        window.coflyNative?.setFreeze(!isTarget);

        this.interpolator.start(
          msg.handover.handoverId,
          msg.handover.startControls,
          this.state.controls,
          msg.handover.durationMs
        );
        this.runHandoverLoop(msg.handover.handoverId);
        this.addLog(
          'HANDOVER',
          isTarget
            ? 'Kontrol size devrediliyor (yumuşak geçiş aktif)...'
            : 'Kontrol diğer pilota devrediliyor (yumuşak geçiş aktif)...'
        );
        this.emit();
        return;
      }

      case 'P2P_SIGNAL': {
        void this.handleP2PSignal(msg);
        return;
      }

      case 'PONG': {
        const sentAt = this.sentPings.get(msg.seq);
        if (sentAt !== undefined) {
          this.sentPings.delete(msg.seq);
          this.totalPongsReceived++;
          const rtt = Math.max(1, Date.now() - sentAt);
          this.state.metrics.jitterMs = Math.round(Math.abs(rtt - this.lastPingMs));
          this.lastPingMs = rtt;
          this.state.metrics.pingMs = rtt;
          const lost = Math.max(0, this.totalPingsSent - this.totalPongsReceived - this.sentPings.size);
          this.state.metrics.packetLossPct =
            this.totalPingsSent > 0 ? Number(((lost / this.totalPingsSent) * 100).toFixed(1)) : 0;
          this.emit();
        }
        return;
      }

      case 'ERROR': {
        this.addLog('ERROR', `[${msg.code}] ${msg.message}`);
        this.emit();
        return;
      }
    }
  }

  private runHandoverLoop(handoverId: string): void {
    if (this.handoverTimer) clearInterval(this.handoverTimer);
    this.handoverTimer = setInterval(() => {
      const sample = this.interpolator.sample();
      if (!sample) {
        if (this.handoverTimer) clearInterval(this.handoverTimer);
        this.handoverTimer = null;
        this.state.handoverProgress = null;
        this.emit();
        return;
      }

      this.state.controls = sample.controls;
      this.mockSim.writeControls(sample.controls);
      window.coflyNative?.applyThrottle(sample.controls);
      this.state.handoverProgress = Math.round(sample.progress * 100);

      if (sample.done) {
        if (this.handoverTimer) clearInterval(this.handoverTimer);
        this.handoverTimer = null;
        this.state.handoverProgress = null;
        this.addLog('HANDOVER', `Kontrol devri pürüzsüz tamamlandı (${handoverId}).`);
      }
      this.emit();
    }, 20);
  }

  private tryStartP2P(peers: PeerInfo[]): void {
    if (typeof RTCPeerConnection === 'undefined') return;
    if (this.rtcPeer || peers.length < 2) return;

    const other = peers.find((p) => p.clientId !== this.state.clientId);
    if (!other) return;

    if (this.state.clientId < other.clientId || this.localAudioStream) {
      void this.initiateP2POffer(other.clientId);
    }
  }

  private bindRemoteAudio(pc: RTCPeerConnection): void {
    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (!stream) return;
      if (!this.remoteAudioEl) {
        this.remoteAudioEl = new Audio();
        this.remoteAudioEl.autoplay = true;
      }
      this.remoteAudioEl.srcObject = stream;
      void this.remoteAudioEl.play().catch(() => {});
      this.addLog('INFO', 'Kokpit sesli telsiz ses akışı bağlandı!');
      this.emit();
    };
  }

  private async initiateP2POffer(targetClientId: string): Promise<void> {
    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      this.rtcPeer = pc;
      this.bindRemoteAudio(pc);

      if (this.localAudioStream) {
        for (const track of this.localAudioStream.getTracks()) {
          pc.addTrack(track, this.localAudioStream);
        }
      }

      const channel = pc.createDataChannel('cofly-sync', { ordered: false, maxRetransmits: 0 });
      this.attachDataChannel(channel);

      pc.onicecandidate = (ev) => {
        if (ev.candidate && this.state.roomCode) {
          this.sendViaRelay({
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'P2P_SIGNAL',
            roomCode: this.state.roomCode,
            fromClientId: this.state.clientId,
            toClientId: targetClientId,
            signalType: 'ICE_CANDIDATE',
            payload: ev.candidate.toJSON(),
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      if (this.state.roomCode) {
        this.sendViaRelay({
          protocol: COFLY_PROTOCOL_VERSION,
          type: 'P2P_SIGNAL',
          roomCode: this.state.roomCode,
          fromClientId: this.state.clientId,
          toClientId: targetClientId,
          signalType: 'OFFER',
          payload: offer,
        });
      }
    } catch {
      this.closeP2P();
    }
  }

  private async handleP2PSignal(
    msg: Extract<CoflyWireMessage, { type: 'P2P_SIGNAL' }>
  ): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      if (msg.signalType === 'OFFER') {
        this.closeP2P();
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        this.rtcPeer = pc;
        this.bindRemoteAudio(pc);

        if (this.localAudioStream) {
          for (const track of this.localAudioStream.getTracks()) {
            pc.addTrack(track, this.localAudioStream);
          }
        }

        pc.ondatachannel = (ev) => this.attachDataChannel(ev.channel);
        pc.onicecandidate = (ev) => {
          if (ev.candidate && this.state.roomCode) {
            this.sendViaRelay({
              protocol: COFLY_PROTOCOL_VERSION,
              type: 'P2P_SIGNAL',
              roomCode: this.state.roomCode,
              fromClientId: this.state.clientId,
              toClientId: msg.fromClientId,
              signalType: 'ICE_CANDIDATE',
              payload: ev.candidate.toJSON(),
            });
          }
        };

        await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        if (this.state.roomCode) {
          this.sendViaRelay({
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'P2P_SIGNAL',
            roomCode: this.state.roomCode,
            fromClientId: this.state.clientId,
            toClientId: msg.fromClientId,
            signalType: 'ANSWER',
            payload: answer,
          });
        }
      } else if (msg.signalType === 'ANSWER' && this.rtcPeer) {
        await this.rtcPeer.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
      } else if (msg.signalType === 'ICE_CANDIDATE' && this.rtcPeer) {
        await this.rtcPeer.addIceCandidate(msg.payload as RTCIceCandidateInit);
      }
    } catch {
      this.closeP2P();
    }
  }

  private attachDataChannel(channel: RTCDataChannel): void {
    this.rtcChannel = channel;
    channel.onopen = () => {
      this.state.metrics.transport = 'P2P_DIRECT';
      this.addLog('INFO', 'Hibrit P2P doğrudan bağlantı (WebRTC DataChannel) aktif edildi!');
      this.emit();
    };
    channel.onclose = () => {
      if (this.state.connected) {
        this.state.metrics.transport = 'RELAY_WS';
        this.emit();
      }
    };
    channel.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as CoflyWireMessage;
        this.handleWireMessage(msg);
      } catch {
        // ignore
      }
    };
  }

  private closeP2P(): void {
    if (this.rtcChannel) {
      this.rtcChannel.close();
      this.rtcChannel = null;
    }
    if (this.rtcPeer) {
      this.rtcPeer.close();
      this.rtcPeer = null;
    }
  }

  private applySnapshot(snapshot: StateSnapshot): void {
    this.state.aircraftId = snapshot.aircraftId;
    this.state.controls = { ...snapshot.controls };
    this.state.telemetry = { ...snapshot.telemetry };
    if (snapshot.simbrief !== undefined) this.state.simbrief = snapshot.simbrief;
    if (snapshot.mcdu) this.state.mcdu = { ...snapshot.mcdu };
    if (snapshot.radios) {
      this.state.radios = { ...snapshot.radios };
      window.coflyNative?.applyRadios(snapshot.radios);
    }
    if (snapshot.avatars) {
      this.state.avatars = { ...snapshot.avatars };
      for (const av of Object.values(snapshot.avatars)) {
        if (av.clientId !== this.state.clientId) {
          window.coflyNative?.updateRemoteAvatar(av);
        }
      }
    }

    this.mockSim.writeControls(snapshot.controls);
    window.coflyNative?.applyThrottle(snapshot.controls);

    const nextVars: Record<string, SimValue> = { ...this.state.variables };
    for (const [varName, entry] of Object.entries(snapshot.variables)) {
      nextVars[varName] = entry.value;
      this.echoGuard.shouldAcceptRemoteEvent({
        eventId: `snap-${varName}`,
        originId: entry.originId === this.state.clientId ? 'snapshot-host' : entry.originId,
        seq: Number.MAX_SAFE_INTEGER - 1,
        timestampMs: entry.timestampMs,
        layer: entry.layer,
        varName,
        value: entry.value,
        unit: entry.unit,
      });
      if (entry.layer === 'INPUT_EVENT' && varName.startsWith('IE:')) {
        const ieVal = typeof entry.value === 'boolean' ? (entry.value ? 1 : 0) : entry.value;
        window.coflyNative?.applyInputEvent(varName.slice(3), ieVal);
      } else if (window.coflyNative && this.state.simConnected) {
        window.coflyNative.applySimVar(varName, entry.value);
      } else {
        this.mockSim.writeVar(entry.layer, varName, entry.value, entry.unit);
      }
    }
    this.state.variables = nextVars;
  }

  private syncSelfFromPeers(peers: PeerInfo[]): void {
    const me = peers.find((p) => p.clientId === this.state.clientId);
    if (me) {
      const prevSeat = this.state.mySeat;
      this.state.myRole = me.role;
      this.state.mySeat = me.seat ?? seatForRole(me.role);
      this.state.hasControl = me.hasControl;
      this.mockSim.setFreeze(!me.hasControl);
      window.coflyNative?.setFreeze(!me.hasControl);
      if (prevSeat !== this.state.mySeat) {
        window.coflyNative?.applySeat(this.state.mySeat);
      }
    }
    window.coflyNative?.setCrewVisibility(peers.length >= 2);
  }

  private startTimers(): void {
    this.cleanupTimers();

    this.pingTimer = setInterval(() => {
      const seq = ++this.pingSeq;
      const now = Date.now();
      this.sentPings.set(seq, now);
      this.totalPingsSent++;
      this.sendViaRelay({
        protocol: COFLY_PROTOCOL_VERSION,
        type: 'PING',
        clientId: this.state.clientId,
        seq,
        sentAtMs: now,
      });
    }, 2000);

    this.telemetryTimer = setInterval(() => {
      if (!this.state.simConnected) {
        const tel = this.mockSim.readTelemetry();
        if (this.state.hasControl) this.state.telemetry = tel;
      }

      if (this.state.connected && this.state.roomCode) {
        if (this.state.hasControl) {
          this.sendWire({
            protocol: COFLY_PROTOCOL_VERSION,
            type: 'TELEMETRY',
            roomCode: this.state.roomCode,
            originId: this.state.clientId,
            timestampMs: Date.now(),
            telemetry: this.state.telemetry,
          });
        }
        if (this.state.isWalkaround) {
          this.broadcastMyAvatar();
        }
      }
      this.emit();
    }, 150);
  }

  private cleanupTimers(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    if (this.handoverTimer) clearInterval(this.handoverTimer);
    this.pingTimer = null;
    this.telemetryTimer = null;
    this.handoverTimer = null;
  }

  private sendWire(message: CoflyWireMessage): void {
    this.state.metrics.txCount++;
    const encoded = JSON.stringify(message);

    if (
      this.rtcChannel &&
      this.rtcChannel.readyState === 'open' &&
      (message.type === 'FLIGHT_CONTROLS' ||
        message.type === 'TELEMETRY' ||
        message.type === 'AVATAR_UPDATE')
    ) {
      this.rtcChannel.send(encoded);
      return;
    }

    this.sendViaRelay(message);
  }

  private sendViaRelay(message: CoflyWireMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private addLog(level: LogLevel, message: string): void {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: formatTime(),
      level,
      message,
    };
    this.state.logs = [entry, ...this.state.logs].slice(0, 140);
  }

  private emit(): void {
    const snap = this.getSnapshotState();
    for (const cb of this.subscribers) {
      cb(snap);
    }
  }
}
