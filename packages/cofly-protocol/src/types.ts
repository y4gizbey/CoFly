export const COFLY_PROTOCOL_VERSION = 'COFLY/1.0' as const;

export type CrewRole = 'PILOT' | 'COPILOT' | 'OBSERVER';

export type SeatPosition = 'CAPTAIN_LEFT' | 'FIRST_OFFICER_RIGHT' | 'OBSERVER_JUMPSEAT';

export type TransportKind = 'P2P_DIRECT' | 'RELAY_WS' | 'CONNECTING' | 'DISCONNECTED';

export type EnvironmentMode = 'LOCAL_TEST' | 'PRODUCTION';

export type SimVarLayer = 'A' | 'L' | 'B' | 'H' | 'K' | 'INPUT_EVENT';

export type SimValue = number | boolean | string;

export interface CockpitEvent {
  eventId: string;
  originId: string;
  seq: number;
  timestampMs: number;
  layer: SimVarLayer;
  varName: string;
  value: SimValue;
  unit?: string;
}

export interface FlightControlsState {
  elevator: number;     // -1.0 .. 1.0
  aileron: number;      // -1.0 .. 1.0
  rudder: number;       // -1.0 .. 1.0
  elevatorTrim: number; // -1.0 .. 1.0
  throttle1: number;    // -0.25 (REV) .. 1.0 (TOGA)
  throttle2: number;    // -0.25 (REV) .. 1.0 (TOGA)
  flapsIndex: number;   // 0 .. 4
  spoilers: number;     // 0.0 .. 1.0
  gearDown?: boolean;
  parkingBrake?: boolean;
}

export interface AircraftTelemetry {
  lat: number;
  lon: number;
  altFeet: number;
  headingDeg: number;
  pitchDeg: number;
  bankDeg: number;
  iasKnots: number;
  vsFpm: number;
  groundSpeedKnots: number;
  onGround: boolean;
}

export interface SimBriefPlan {
  pilotInput: string;
  callsign: string;
  flightNumber: string;
  aircraftIcao: string;
  originIcao: string;
  originName: string;
  originRunway: string;
  destIcao: string;
  destName: string;
  destRunway: string;
  altIcao: string;
  route: string;
  cruiseAltitudeFt: number;
  costIndex: number;
  blockFuelKg: number;
  zfwKg: number;
  paxCount: number;
  originMetar: string;
  destMetar: string;
  waypoints: { ident: string; altitudeFt: number; speedKt: number }[];
  fetchedBy: string;
  timestampMs: number;
}

export type McduPage = 'INIT' | 'F-PLN' | 'PERF' | 'RAD_NAV' | 'FUEL_PRED' | 'PROG';

export interface McduState {
  activePage: McduPage;
  scratchpad: string;
  fromTo: string;
  fltNbr: string;
  altIcao: string;
  costIndex: string;
  crzFl: string;
  zfw: string;
  blockFuel: string;
  v1: string;
  vr: string;
  v2: string;
  flapsThs: string;
  flexTemp: string;
  waypoints: { ident: string; cstrAlt: string; cstrSpd: string }[];
  lastKey?: string;
  updatedBy?: string;
  timestampMs: number;
}

export interface RadioState {
  com1ActiveMhz: string;   // örn. "122.800"
  com1StandbyMhz: string;  // örn. "118.100"
  com2ActiveMhz: string;   // örn. "121.500"
  com2StandbyMhz: string;  // örn. "119.750"
  com1Tx: boolean;
  com2Tx: boolean;
  com1Rx: boolean;
  com2Rx: boolean;
  xpndrCode: string;       // örn. "2000"
  xpndrMode: 'STBY' | 'ALT' | 'TARA';
  pttActiveCallsign: string | null;
}

export interface AvatarPresence {
  clientId: string;
  callsign: string;
  role: CrewRole;
  seat: SeatPosition;
  isWalkaround: boolean;   // Shift + C uçak dışı yürüyüş modu
  cockpitAvatarVisible: boolean;
  lat: number;
  lon: number;
  altFeet: number;
  headingDeg: number;
  timestampMs: number;
}

export interface PeerInfo {
  clientId: string;
  callsign: string;
  role: CrewRole;
  seat?: SeatPosition;
  hasControl: boolean;
  isWalkaround?: boolean;
  pingMs: number;
  transport: TransportKind;
  joinedAtMs: number;
}

export interface StateSnapshot {
  roomCode: string;
  snapshotVersion: number;
  timestampMs: number;
  aircraftId: string;
  activeControlClientId: string;
  variables: Record<string, { layer: SimVarLayer; value: SimValue; unit?: string; originId: string; timestampMs: number }>;
  controls: FlightControlsState;
  telemetry: AircraftTelemetry;
  simbrief?: SimBriefPlan | null;
  mcdu?: McduState;
  radios?: RadioState;
  avatars?: Record<string, AvatarPresence>;
}

export type HandoverPhase = 'IDLE' | 'REQUESTED' | 'INTERPOLATING' | 'COMPLETED';

export interface HandoverPayload {
  handoverId: string;
  fromClientId: string;
  toClientId: string;
  durationMs: number;
  startControls: FlightControlsState;
  timestampMs: number;
}

export interface NetworkMetrics {
  pingMs: number;
  jitterMs: number;
  packetLossPct: number;
  transport: TransportKind;
  txCount: number;
  rxCount: number;
  echoSuppressedCount: number;
}

export interface AircraftProfileVar {
  id: string;
  label: string;
  category: 'AUTOPILOT' | 'ELECTRICAL' | 'LIGHTS' | 'ENGINES' | 'CONTROLS' | 'RADIOS' | 'FUEL';
  layer: SimVarLayer;
  varName: string;
  writeEvent?: string;
  inputEventName?: string;
  unit?: string;
  valueType: 'bool' | 'number';
  min?: number;
  max?: number;
  step?: number;
  interpolateOnHandover?: boolean;
}

export interface AircraftProfile {
  schemaVersion: '1.0';
  aircraftId: string;
  displayName: string;
  simulatorTargets: ('MSFS2020' | 'MSFS2024')[];
  variables: AircraftProfileVar[];
}

export type CoflyWireMessage =
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'CREATE_ROOM';
      clientId: string;
      callsign: string;
      aircraftId: string;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'JOIN_ROOM';
      roomCode: string;
      clientId: string;
      callsign: string;
      preferredRole?: CrewRole;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'ROOM_JOINED';
      roomCode: string;
      clientId: string;
      peers: PeerInfo[];
      snapshot: StateSnapshot | null;
      transport: TransportKind;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'PEER_LIST';
      roomCode: string;
      peers: PeerInfo[];
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'COCKPIT_EVENT';
      roomCode: string;
      event: CockpitEvent;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'FLIGHT_CONTROLS';
      roomCode: string;
      originId: string;
      seq: number;
      timestampMs: number;
      controls: FlightControlsState;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'THROTTLE_SYNC';
      roomCode: string;
      originId: string;
      seq: number;
      timestampMs: number;
      throttle1: number;
      throttle2: number;
      flapsIndex?: number;
      spoilers?: number;
      gearDown?: boolean;
      parkingBrake?: boolean;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'TELEMETRY';
      roomCode: string;
      originId: string;
      timestampMs: number;
      telemetry: AircraftTelemetry;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'SIMBRIEF_SYNC';
      roomCode: string;
      originId: string;
      plan: SimBriefPlan;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'MCDU_UPDATE';
      roomCode: string;
      originId: string;
      mcdu: McduState;
      keyEvent?: string;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'RADIO_UPDATE';
      roomCode: string;
      originId: string;
      radios: RadioState;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'AVATAR_UPDATE';
      roomCode: string;
      avatar: AvatarPresence;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'STATE_SNAPSHOT';
      roomCode: string;
      snapshot: StateSnapshot;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'REQUEST_SNAPSHOT';
      roomCode: string;
      requesterId: string;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'HANDOVER_START';
      roomCode: string;
      handover: HandoverPayload;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'HANDOVER_COMPLETE';
      roomCode: string;
      handoverId: string;
      newControlClientId: string;
      timestampMs: number;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'ROLE_CHANGE';
      roomCode: string;
      targetClientId: string;
      newRole: CrewRole;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'P2P_SIGNAL';
      roomCode: string;
      fromClientId: string;
      toClientId: string;
      signalType: 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE';
      payload: unknown;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'PING';
      clientId: string;
      seq: number;
      sentAtMs: number;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'PONG';
      clientId: string;
      seq: number;
      sentAtMs: number;
      serverTimeMs: number;
    }
  | {
      protocol: typeof COFLY_PROTOCOL_VERSION;
      type: 'ERROR';
      code: string;
      message: string;
    };

export function seatForRole(role: CrewRole): SeatPosition {
  if (role === 'PILOT') return 'CAPTAIN_LEFT';
  if (role === 'COPILOT') return 'FIRST_OFFICER_RIGHT';
  return 'OBSERVER_JUMPSEAT';
}

export function createDefaultControls(): FlightControlsState {
  return {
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
  };
}

export function createDefaultTelemetry(): AircraftTelemetry {
  return {
    lat: 41.2753, // LTFM Istanbul Havalimani
    lon: 28.7519,
    altFeet: 325,
    headingDeg: 355,
    pitchDeg: 0,
    bankDeg: 0,
    iasKnots: 0,
    vsFpm: 0,
    groundSpeedKnots: 0,
    onGround: true,
  };
}

export function createDefaultMcdu(): McduState {
  return {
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
      { ident: 'ESB', cstrAlt: '5000FT', cstrSpd: '220KT' },
      { ident: 'LTAC', cstrAlt: '3125FT', cstrSpd: '140KT' },
    ],
    timestampMs: Date.now(),
  };
}

export function createDefaultRadios(): RadioState {
  return {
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
  };
}
