import { CLEARANCE_FIELDS } from './messages.js';
import type { FlightPlan, HostMessage, PeerMessage, Presence, SessionState, Snapshot } from './messages.js';

type Check = (v: unknown) => boolean;
type Shape = Record<string, Check>;

const str = (max: number): Check => (v) => typeof v === 'string' && v.length <= max;
const num: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const uint: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0;
const bool: Check = (v) => typeof v === 'boolean';
const oneOf = (...allowed: string[]): Check => (v) => typeof v === 'string' && allowed.includes(v);
const nullable = (c: Check): Check => (v) => v === null || c(v);
const list = (item: Check, max: number): Check => (v) => Array.isArray(v) && v.length <= max && v.every(item);
const tuple = (...items: Check[]): Check => (v) => Array.isArray(v) && v.length === items.length && items.every((c, i) => c(v[i]));
const shape = (s: Shape): Check => (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(s).every(([k, c]) => c((v as Record<string, unknown>)[k]));

const controlId = str(64);
const signal: Shape = { kind: oneOf('offer', 'answer', 'candidate'), sdp: str(20000), mid: str(64) };
const presenceShape: Shape = {
  sim: oneOf('offline', 'menu', 'loading', 'ready', 'unsupported'),
  aircraft: nullable(shape({ profileId: nullable(str(64)), title: str(256), version: str(64) })),
  paused: bool, seat: oneOf('left', 'right', 'jump'), outside: bool,
  atc: nullable(shape({ ifr: bool, taxi: bool, takeoff: bool, landing: bool, runwayHeading: nullable(num) })),
};
const text = nullable(str(64));
const qty = nullable(num);
export const isFlightPlan = shape({
  origin: str(8), destination: str(8), alternate: text, originRunway: text, destinationRunway: text, airline: text,
  flightNumber: text, callsign: text, aircraftIcao: text, registration: text, route: str(4000), sid: text, star: text,
  waypoints: list(shape({ ident: str(16), airway: text, lat: num, lon: num, altitudeFt: qty }), 600),
  cruiseAltitudeFt: qty, costIndex: qty, distanceNm: qty, enrouteSeconds: qty, weightUnit: oneOf('kg', 'lb'),
  blockFuel: qty, takeoffFuel: qty, landingFuel: qty, zeroFuelWeight: qty, takeoffWeight: qty, payload: qty, passengers: qty,
  generatedAt: text, airac: text, ofpText: nullable(str(400000)),
}) as (v: unknown) => v is FlightPlan;
const note = str(200);
const clearance = shape({ by: str(32), fields: shape(Object.fromEntries(CLEARANCE_FIELDS.map((f) => [f, note]))) });
const sharedPlan = shape({ id: str(64), by: str(32), plan: isFlightPlan as Check });

const stateShape = shape({
  epoch: uint, flying: str(32),
  crew: list(shape({ ...presenceShape, id: str(32), index: uint, name: str(32), role: oneOf('captain', 'firstOfficer', 'observer'),
    online: bool, rttMs: qty }), 8),
  transfer: nullable(shape({ from: str(32), to: str(32), kind: oneOf('offer', 'request'), expiresInMs: num })),
}) as (v: unknown) => v is SessionState;
const snapshotShape = shape({
  epoch: uint, values: list(tuple(controlId, num, uint), 2000), journalId: str(32), journal: list(controlId, 5000), journalComplete: bool,
}) as (v: unknown) => v is Snapshot;
const derived: Shape = { epoch: uint, values: list(tuple(controlId, num), 1000) };

const PEER: Record<PeerMessage['t'], Shape> = {
  hello: { name: str(32), app: str(32), catalog: str(64), token: nullable(str(64)), planId: nullable(str(64)), presence: shape(presenceShape) as (v: unknown) => v is Presence },
  presence: { presence: shape(presenceShape) },
  set: { id: controlId, v: num, n: uint },
  press: { id: controlId },
  axis: { id: controlId, v: num, n: uint },
  derived,
  transfer: { action: oneOf('request', 'offer', 'accept', 'decline', 'cancel'), to: nullable(str(32)) },
  resync: {},
  plan: { shared: sharedPlan },
  clearance: { field: oneOf(...CLEARANCE_FIELDS), value: note },
  signal,
  bye: {},
};
const HOST: Record<HostMessage['t'], Shape> = {
  welcome: { you: str(32), token: str(64), app: str(32), planId: nullable(str(64)), state: stateShape },
  refused: { reason: oneOf('full', 'catalog'), app: str(32) },
  state: { state: stateShape },
  set: { id: controlId, v: num, rev: uint, by: str(32), n: uint },
  press: { id: controlId, by: str(32) },
  axis: { id: controlId, v: num, by: str(32), n: uint },
  derived,
  snapshot: { snapshot: snapshotShape },
  plan: { shared: sharedPlan },
  clearance: { clearance },
  signal,
  ended: {},
};

function parse<T>(table: Record<string, Shape>, raw: Uint8Array): T | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8'));
  } catch {
    return null;
  }
  const type = (value as { t?: unknown } | null)?.t;
  if (typeof type !== 'string' || !Object.hasOwn(table, type)) return null;
  return shape(table[type])(value) ? (value as T) : null;
}

export const parsePeerMessage = (raw: Uint8Array): PeerMessage | null => parse(PEER, raw);
export const parseHostMessage = (raw: Uint8Array): HostMessage | null => parse(HOST, raw);
