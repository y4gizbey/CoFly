import { createHash } from 'node:crypto';
import type { FlightPlan, SharedPlan } from './messages.js';

/** Alan sırası kaynağa göre değişebildiği için kimlik, sıralı anahtarlarla üretilir. */
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, canonical(v)]));
};
export const planIdOf = (plan: FlightPlan): string => createHash('sha256').update(JSON.stringify(canonical(plan))).digest('hex').slice(0, 24);
export const sharePlan = (plan: FlightPlan, by: string): SharedPlan => ({ id: planIdOf(plan), by, plan });
