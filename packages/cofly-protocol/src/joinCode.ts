import { randomInt } from 'node:crypto';

// Sesli okunurken karışan 0/O, 1/I/L karakterleri alfabede yok.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const LOCATOR_LENGTH = 4;
export const SECRET_LENGTH = 7;

const pick = (length: number): string =>
  Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export interface JoinCode {
  /** Relay'in ve LAN keşfinin gördüğü oda adresi. */
  locator: string;
  /** Hiçbir zaman ağa gönderilmeyen doğrulama parçası. */
  secret: string;
}

export const createLocator = (): string => pick(LOCATOR_LENGTH);
export const createJoinCode = (): JoinCode => ({ locator: createLocator(), secret: pick(SECRET_LENGTH) });

export const formatJoinCode = ({ locator, secret }: JoinCode): string =>
  `${locator}-${secret.slice(0, 3)}-${secret.slice(3)}`;

export const isLocator = (value: unknown): value is string =>
  typeof value === 'string' && value.length === LOCATOR_LENGTH && [...value].every((c) => ALPHABET.includes(c));

export function parseJoinCode(input: string): JoinCode | null {
  const clean = input.toUpperCase().replace(/[\s-]/g, '');
  if (clean.length !== LOCATOR_LENGTH + SECRET_LENGTH) return null;
  if (![...clean].every((c) => ALPHABET.includes(c))) return null;
  return { locator: clean.slice(0, LOCATOR_LENGTH), secret: clean.slice(LOCATOR_LENGTH) };
}
