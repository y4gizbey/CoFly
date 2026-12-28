export type Seat = 'left' | 'right' | 'jump';
export type CrewRole = 'captain' | 'firstOfficer' | 'observer';
export type SimPhase = 'offline' | 'menu' | 'loading' | 'ready' | 'unsupported';

export interface AircraftIdentity { profileId: string | null; title: string; version: string }
export interface Presence { sim: SimPhase; aircraft: AircraftIdentity | null; paused: boolean; seat: Seat; outside: boolean }

export interface CrewMember extends Presence {
  id: string;
  index: number;
  name: string;
  role: CrewRole;
  online: boolean;
  rttMs: number | null;
}

export interface ControlTransfer { from: string; to: string; kind: 'offer' | 'request'; expiresInMs: number }

export interface SessionState {
  epoch: number;
  /** Uçuş kontrolü kimde (pilot flying). */
  flying: string;
  crew: CrewMember[];
  transfer: ControlTransfer | null;
}

/** Diğer pilotla paylaşılan uçuş planı. SimBrief hesap bilgisi bilinçli olarak bu yapıda yer almaz. */
export interface FlightPlan {
  origin: string; destination: string; alternate: string | null;
  originRunway: string | null; destinationRunway: string | null;
  airline: string | null; flightNumber: string | null; callsign: string | null;
  aircraftIcao: string | null; registration: string | null;
  route: string; sid: string | null; star: string | null;
  waypoints: { ident: string; airway: string | null; lat: number; lon: number; altitudeFt: number | null }[];
  cruiseAltitudeFt: number | null; costIndex: number | null; distanceNm: number | null; enrouteSeconds: number | null;
  weightUnit: 'kg' | 'lb';
  blockFuel: number | null; takeoffFuel: number | null; landingFuel: number | null;
  zeroFuelWeight: number | null; takeoffWeight: number | null; payload: number | null; passengers: number | null;
  generatedAt: string | null; airac: string | null; ofpText: string | null;
}

export type TransferAction = 'request' | 'offer' | 'accept' | 'decline' | 'cancel';
export type ControlValue = [id: string, value: number, rev: number];

export interface Snapshot { epoch: number; values: ControlValue[]; journalId: string; journal: string[]; journalComplete: boolean }

export type PeerMessage =
  | { t: 'hello'; name: string; app: string; catalog: string; token: string | null; presence: Presence }
  | { t: 'presence'; presence: Presence }
  | { t: 'set'; id: string; v: number; n: number }
  | { t: 'press'; id: string }
  | { t: 'axis'; id: string; v: number; n: number }
  | { t: 'derived'; epoch: number; values: [string, number][] }
  | { t: 'transfer'; action: TransferAction; to: string | null }
  | { t: 'resync' }
  | { t: 'plan'; plan: FlightPlan }
  | { t: 'signal'; kind: 'offer' | 'answer' | 'candidate'; sdp: string; mid: string }
  | { t: 'bye' };

export type HostMessage =
  | { t: 'welcome'; you: string; token: string; app: string; state: SessionState }
  | { t: 'refused'; reason: 'full' | 'catalog' }
  | { t: 'state'; state: SessionState }
  | { t: 'set'; id: string; v: number; rev: number; by: string; n: number }
  | { t: 'press'; id: string; by: string }
  | { t: 'axis'; id: string; v: number; by: string; n: number }
  | { t: 'derived'; epoch: number; values: [string, number][] }
  | { t: 'snapshot'; snapshot: Snapshot }
  | { t: 'plan'; plan: FlightPlan }
  | { t: 'signal'; kind: 'offer' | 'answer' | 'candidate'; sdp: string; mid: string }
  | { t: 'ended' };
