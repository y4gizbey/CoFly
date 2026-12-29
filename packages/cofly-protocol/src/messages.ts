export type Seat = 'left' | 'right' | 'jump';
export type CrewRole = 'captain' | 'firstOfficer' | 'observer';
export type SimPhase = 'offline' | 'menu' | 'loading' | 'ready' | 'unsupported';

export interface AircraftIdentity { profileId: string | null; title: string; version: string }
/** Pilotun simülatöründeki yerleşik ATC'nin bildirdiği durum. Mesaj metinleri simülatör tarafından verilmez. */
export interface AtcStatus { ifr: boolean; taxi: boolean; takeoff: boolean; landing: boolean; runwayHeading: number | null }
export interface Presence { sim: SimPhase; aircraft: AircraftIdentity | null; paused: boolean; seat: Seat; outside: boolean; atc: AtcStatus | null }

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

/** Oturumun ortak planı. id içerikten türetilir; aynı plan ikinci kez gönderilmez. */
export interface SharedPlan { id: string; by: string; plan: FlightPlan }

/** Mürettebatın ortak izin notu; simülatör ATC'sinden bağımsızdır, VATSIM ve benzeri ağlarda da kullanılır. */
export const CLEARANCE_FIELDS = ['atis', 'runway', 'squawk', 'altitude', 'frequency', 'route', 'remarks'] as const;
export type ClearanceField = (typeof CLEARANCE_FIELDS)[number];
export interface Clearance { by: string; fields: Record<ClearanceField, string> }

export type TransferAction = 'request' | 'offer' | 'accept' | 'decline' | 'cancel';
export type ControlValue = [id: string, value: number, rev: number];

export interface Snapshot { epoch: number; values: ControlValue[]; journalId: string; journal: string[]; journalComplete: boolean }

export type PeerMessage =
  | { t: 'hello'; name: string; app: string; catalog: string; token: string | null; planId: string | null; presence: Presence }
  | { t: 'presence'; presence: Presence }
  | { t: 'set'; id: string; v: number; n: number }
  | { t: 'press'; id: string }
  | { t: 'axis'; id: string; v: number; n: number }
  | { t: 'derived'; epoch: number; values: [string, number][] }
  | { t: 'transfer'; action: TransferAction; to: string | null }
  | { t: 'resync' }
  | { t: 'plan'; shared: SharedPlan }
  | { t: 'clearance'; field: ClearanceField; value: string }
  | { t: 'signal'; kind: 'offer' | 'answer' | 'candidate'; sdp: string; mid: string }
  | { t: 'bye' };

export type HostMessage =
  | { t: 'welcome'; you: string; token: string; app: string; planId: string | null; state: SessionState }
  /** app: sürümler farklıysa hangi tarafın güncellemesi gerektiğini gösterir. */
  | { t: 'refused'; reason: 'full' | 'catalog'; app: string }
  | { t: 'state'; state: SessionState }
  | { t: 'set'; id: string; v: number; rev: number; by: string; n: number }
  | { t: 'press'; id: string; by: string }
  | { t: 'axis'; id: string; v: number; by: string; n: number }
  | { t: 'derived'; epoch: number; values: [string, number][] }
  | { t: 'snapshot'; snapshot: Snapshot }
  | { t: 'plan'; shared: SharedPlan }
  | { t: 'clearance'; clearance: Clearance }
  | { t: 'signal'; kind: 'offer' | 'answer' | 'candidate'; sdp: string; mid: string }
  | { t: 'ended' };
