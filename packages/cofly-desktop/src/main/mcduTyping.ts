import type { FlightPlan } from '@cofly/protocol';

export interface McduField { value: string; lineKey: string }
/** Alanların yeri iniBuilds A320neo V2'nin INIT A sayfasında gerçek uçakta doğrulandı. */
export function initPageFields(plan: FlightPlan): McduField[] {
  const flight = `${plan.airline ?? ''}${plan.flightNumber ?? ''}`.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const fields: McduField[] = [{ value: `${plan.origin}/${plan.destination}`, lineKey: 'LSK1R' }];
  if (flight) fields.push({ value: flight, lineKey: 'LSK3L' });
  if (plan.costIndex !== null && plan.costIndex >= 0 && plan.costIndex <= 999) fields.push({ value: String(Math.round(plan.costIndex)), lineKey: 'LSK5L' });
  if (plan.cruiseAltitudeFt !== null && plan.cruiseAltitudeFt >= 1000 && plan.cruiseAltitudeFt <= 39_800) {
    fields.push({ value: String(Math.round(plan.cruiseAltitudeFt / 100)), lineKey: 'LSK6L' });
  }
  return fields;
}
export function keySequence(fields: McduField[]): string[] {
  return ['INIT', ...fields.flatMap((f) => [...[...f.value].map((c) => (c === '/' ? 'SLASH' : c)), f.lineKey])];
}

const KEY_MS = 170;
const PAGE_MS = 1200;
const LINE_MS = 700;

/** Tuşlara pilot basmış gibi basar; eşitleme motoru bunları diğer kokpitlere kendiliğinden taşır. */
export async function typeKeys(keys: string[], press: (key: string) => void, progress: (done: number) => void, signal: AbortSignal): Promise<boolean> {
  for (let i = 0; i < keys.length; i++) {
    if (signal.aborted) return false;
    press(keys[i]);
    progress(i + 1);
    await new Promise((r) => setTimeout(r, keys[i] === 'INIT' ? PAGE_MS : keys[i].startsWith('LSK') ? LINE_MS : KEY_MS));
  }
  return !signal.aborted;
}
