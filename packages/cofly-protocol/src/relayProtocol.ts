import { isLocator } from './joinCode.js';

/**
 * Relay ile konuşulan düz metin denetim mesajları. İkili çerçeveler uçtan uca şifrelidir;
 * host yönünde başlarına 4 baytlık eş numarası eklenir.
 */
export const RELAY_VERSION = 1;
export const PEER_PREFIX = 4;
export const RELAY_MAX_FRAME = 256 * 1024;

export type RelayRequest =
  | { t: 'host'; v: number; locator: string; resume: string }
  | { t: 'join'; v: number; locator: string }
  | { t: 'drop'; peer: number };
export type RelayReply =
  | { t: 'hosted' }
  | { t: 'joined' }
  | { t: 'peer'; peer: number }
  | { t: 'gone'; peer: number }
  | { t: 'error'; code: 'taken' | 'notFound' | 'full' | 'busy' | 'version' | 'protocol' | 'hostLeft' };

const record = (raw: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export function parseRelayRequest(raw: string): RelayRequest | null {
  const m = record(raw);
  if (!m) return null;
  if (m.t === 'drop' && Number.isSafeInteger(m.peer)) return { t: 'drop', peer: m.peer as number };
  if (!Number.isSafeInteger(m.v) || !isLocator(m.locator)) return null;
  if (m.t === 'join') return { t: 'join', v: m.v as number, locator: m.locator };
  if (m.t === 'host' && typeof m.resume === 'string' && /^[0-9a-f]{32}$/.test(m.resume)) {
    return { t: 'host', v: m.v as number, locator: m.locator, resume: m.resume };
  }
  return null;
}

const CODES = ['taken', 'notFound', 'full', 'busy', 'version', 'protocol', 'hostLeft'];
export function parseRelayReply(raw: string): RelayReply | null {
  const m = record(raw);
  if (!m) return null;
  if (m.t === 'hosted' || m.t === 'joined') return { t: m.t };
  if ((m.t === 'peer' || m.t === 'gone') && Number.isSafeInteger(m.peer)) return { t: m.t, peer: m.peer as number };
  if (m.t === 'error' && CODES.includes(m.code as string)) return m as RelayReply;
  return null;
}
