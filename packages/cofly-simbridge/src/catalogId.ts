import { createHash } from 'node:crypto';
import { PROFILES } from './profiles.js';

/** İki tarafın aynı kontrol listesini kullandığını doğrular; farklı sürümler birbirinin kimliklerini anlamayabilir. */
export const CATALOG_ID = createHash('sha256')
  .update(PROFILES.map((p) => `${p.id}:${p.controls.map((c) => `${c.id}/${c.kind}`).join()}`).join(';')).digest('hex').slice(0, 16);
