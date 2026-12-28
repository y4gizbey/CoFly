import { isFlightPlan, type FlightPlan } from '@cofly/protocol';

const ENDPOINT = 'https://www.simbrief.com/api/xml.fetcher.php';
const MAX_BYTES = 12 * 1024 * 1024;
export class SimBriefError extends Error {
  constructor(readonly code: 'simbrief.noId' | 'simbrief.unknownUser' | 'simbrief.noPlan' | 'simbrief.unreachable' | 'simbrief.invalid') { super(code); }
}

export async function fetchFlightPlan(id: string, request: typeof fetch = fetch): Promise<FlightPlan> {
  const clean = id.trim();
  if (!clean) throw new SimBriefError('simbrief.noId');
  const url = new URL(ENDPOINT);
  url.searchParams.set(/^\d+$/.test(clean) ? 'userid' : 'username', clean);
  url.searchParams.set('json', '1');
  let body: string;
  try {
    const response = await request(url, { signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'CoFly/1.0' } });
    body = await response.text();
  } catch {
    throw new SimBriefError('simbrief.unreachable');
  }
  if (body.length > MAX_BYTES) throw new SimBriefError('simbrief.invalid');
  let data: unknown;
  try { data = JSON.parse(body); } catch { throw new SimBriefError('simbrief.unreachable'); }
  return parseOfp(data);
}

type Node = Record<string, unknown>;
const node = (v: unknown): Node => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Node) : {});
const items = (v: unknown): Node[] => (Array.isArray(v) ? v.map(node) : Object.keys(node(v)).length ? [node(v)] : []);
/** SimBrief boş alanları {} olarak döndürür; bunlar metin sayılmaz. */
const text = (v: unknown, max = 64): string | null => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s ? s.slice(0, max) : null;
};
const number = (v: unknown): number | null => {
  const s = text(v);
  const n = s === null ? Number.NaN : Number(s);
  return Number.isFinite(n) ? n : null;
};

export function parseOfp(raw: unknown): FlightPlan {
  const ofp = node(raw);
  const status = text(node(ofp.fetch).status, 200) ?? '';
  if (!/^success/i.test(status)) {
    if (/unknown userid|unknown username|invalid user/i.test(status)) throw new SimBriefError('simbrief.unknownUser');
    throw new SimBriefError(/no flight ?plan/i.test(status) ? 'simbrief.noPlan' : 'simbrief.invalid');
  }
  const general = node(ofp.general);
  const origin = node(ofp.origin);
  const destination = node(ofp.destination);
  const aircraft = node(ofp.aircraft);
  const fuel = node(ofp.fuel);
  const weights = node(ofp.weights);
  const params = node(ofp.params);
  const generated = number(params.time_generated);
  const waypoints = items(node(ofp.navlog).fix).slice(0, 600).flatMap((fix) => {
    const ident = text(fix.ident, 16);
    const lat = number(fix.pos_lat);
    const lon = number(fix.pos_long);
    return ident && lat !== null && lon !== null ? [{ ident, airway: text(fix.via_airway), lat, lon, altitudeFt: number(fix.altitude_feet) }] : [];
  });
  const plan: FlightPlan = {
    origin: text(origin.icao_code, 8) ?? '', destination: text(destination.icao_code, 8) ?? '',
    alternate: text(items(ofp.alternate)[0]?.icao_code, 8), originRunway: text(origin.plan_rwy), destinationRunway: text(destination.plan_rwy),
    airline: text(general.icao_airline), flightNumber: text(general.flight_number), callsign: text(node(ofp.atc).callsign),
    aircraftIcao: text(aircraft.icaocode) ?? text(aircraft.icao_code), registration: text(aircraft.reg),
    route: text(general.route, 4000) ?? '', sid: text(general.sid_ident), star: text(general.star_ident), waypoints,
    cruiseAltitudeFt: number(general.initial_altitude), costIndex: number(general.costindex), distanceNm: number(general.route_distance),
    enrouteSeconds: number(node(ofp.times).est_time_enroute), weightUnit: /lb/i.test(text(params.units) ?? '') ? 'lb' : 'kg',
    blockFuel: number(fuel.plan_ramp), takeoffFuel: number(fuel.plan_takeoff), landingFuel: number(fuel.plan_landing),
    zeroFuelWeight: number(weights.est_zfw), takeoffWeight: number(weights.est_tow), payload: number(weights.payload),
    passengers: number(weights.pax_count) ?? number(general.passengers),
    generatedAt: generated === null ? null : new Date(generated * 1000).toISOString(), airac: text(params.airac),
    ofpText: ofpToText(node(ofp.text).plan_html),
  };
  if (!/^[A-Z0-9]{3,4}$/.test(plan.origin) || !/^[A-Z0-9]{3,4}$/.test(plan.destination) || !isFlightPlan(plan)) throw new SimBriefError('simbrief.invalid');
  return plan;
}

/** OFP HTML olarak gelir. Arayüzde yabancı HTML çalıştırmamak için yalnızca düz metni alınır. */
function ofpToText(html: unknown): string | null {
  if (typeof html !== 'string') return null;
  const plain = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(div|p|tr|h\d)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
  return plain ? plain.slice(0, 400_000) : null;
}
