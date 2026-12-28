/** Gaz kolunun yerini bildiren simülatör olayları. AXIS_THROTTLE*_SET ailesini uçak dinlemez. */
export const leverEvents = (engine: number): string[] => [`THROTTLE${engine}`, 'THROTTLE'].flatMap((prefix) =>
  ['AXIS_SET_EX1', 'SET', 'CUT', 'FULL', 'INCR', 'DECR', 'INCR_SMALL', 'DECR_SMALL'].map((suffix) => `${prefix}_${suffix}`));

/** Kol yüzdesi: 0 tam ters itki, 16,67 rölanti, 100 TOGA. Eksen olayı bu aralığı -16384..16384 olarak taşır. */
export const leverToAxis = (percent: number): number => Math.round(Math.min(100, Math.max(0, percent)) * 327.68 - 16384);
const IDLE = 100 / 6;
/** Gerçek uçakta ölçülen adımlar; ortak olay, tek motor olayının altıda biri kadar ilerletir. */
const STEP: Record<string, number> = { THROTTLEn_INCR: 2.5, THROTTLEn_INCR_SMALL: 1.25, THROTTLE_INCR: 2.5 / 6, THROTTLE_INCR_SMALL: 1.25 / 6 };

/** Olaydan sonra kolun yeni yeri. Önceki yer bilinmiyorsa göreli adımlar değer üretmez. */
export function leverAfter(event: string, data: number, before: number | undefined): number | undefined {
  if (/_SET(_EX1)?$/.test(event)) return Math.min(100, Math.max(0, (data + 16384) / 327.68));
  if (event.endsWith('_CUT')) return IDLE;
  if (event.endsWith('_FULL')) return 100;
  if (before === undefined) return undefined;
  const up = event.replace(/THROTTLE\d/, 'THROTTLEn').replace('DECR', 'INCR');
  const next = before + (event.includes('DECR') ? -1 : 1) * (STEP[up] ?? 0);
  // Göreli adımlar kolu ters itkiye geçirmez.
  return Math.min(100, Math.max(Math.min(before, IDLE), next));
}
