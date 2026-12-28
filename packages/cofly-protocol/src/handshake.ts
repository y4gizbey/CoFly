import {
  createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, scrypt, timingSafeEqual,
  type KeyObject,
} from 'node:crypto';
import type { JoinCode } from './joinCode.js';
import { PROTOCOL_MAJOR, PROTOCOL_MINOR } from './version.js';

const HELLO = 0xc0;
const HELLO_REPLY = 0xc1;
const CLIENT_PROOF = 0xc2;
const HOST_PROOF = 0xc3;
const REFUSED = 0xce;
const HELLO_SIZE = 3 + 32 + 16;
const PROOF_SIZE = 1 + 32;
// Ham X25519 anahtarını Node'un beklediği SPKI biçimine taşıyan sabit önek.
const SPKI_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');

export type RefusalReason = 'version' | 'code';
export class HandshakeError extends Error {
  constructor(readonly reason: RefusalReason | 'malformed', readonly remoteVersion?: string) {
    super(`handshake: ${reason}`);
  }
}
export interface SessionKeys { send: Buffer; receive: Buffer }

/** Kod kısa olduğu için pahalı bir türetme kullanılır; host sonucu oturum boyunca saklar. */
export function deriveAuthKey(code: JoinCode): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(code.secret, `cofly-v2:${code.locator}`, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 << 20 },
      (err, key) => (err ? reject(err) : resolve(key)));
  });
}

function makeHello(type: number): { frame: Buffer; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const raw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  return { frame: Buffer.concat([Buffer.from([type, PROTOCOL_MAJOR, PROTOCOL_MINOR]), raw, randomBytes(16)]), privateKey };
}

function agree(privateKey: KeyObject, hello: Uint8Array): Buffer {
  const der = Buffer.concat([SPKI_PREFIX, hello.subarray(3, 35)]);
  return diffieHellman({ privateKey, publicKey: createPublicKey({ key: der, type: 'spki', format: 'der' }) });
}

const proof = (authKey: Buffer, label: string, transcript: Buffer, shared: Buffer): Buffer =>
  createHmac('sha256', authKey).update(label).update(transcript).update(shared).digest();

function sessionKeys(authKey: Buffer, transcript: Buffer, shared: Buffer, role: 'host' | 'client'): SessionKeys {
  const salt = createHmac('sha256', authKey).update(transcript).digest();
  const okm = Buffer.from(hkdfSync('sha256', shared, salt, 'cofly-v2 session', 64));
  const clientToHost = okm.subarray(0, 32);
  const hostToClient = okm.subarray(32);
  return role === 'host' ? { send: hostToClient, receive: clientToHost } : { send: clientToHost, receive: hostToClient };
}

/** Durum makinesi: consume() yanıt çerçevesini ve varsa tamamlanan oturum anahtarlarını döndürür. */
export interface HandshakeStep { reply?: Uint8Array; keys?: SessionKeys; error?: HandshakeError }

export class HostHandshake {
  private transcript: Buffer | null = null;
  private shared: Buffer | null = null;
  constructor(private readonly authKey: Buffer) {}

  consume(frame: Uint8Array): HandshakeStep {
    if (!this.transcript) {
      if (frame[0] !== HELLO || frame.length < 3) return { error: new HandshakeError('malformed') };
      if (frame[1] !== PROTOCOL_MAJOR) {
        return {
          reply: Uint8Array.from([REFUSED, 0, PROTOCOL_MAJOR, PROTOCOL_MINOR]),
          error: new HandshakeError('version', `${frame[1]}.${frame[2]}`),
        };
      }
      if (frame.length !== HELLO_SIZE) return { error: new HandshakeError('malformed') };
      const own = makeHello(HELLO_REPLY);
      try {
        this.shared = agree(own.privateKey, frame);
      } catch {
        return { error: new HandshakeError('malformed') };
      }
      this.transcript = Buffer.concat([frame, own.frame]);
      return { reply: own.frame };
    }
    const expected = proof(this.authKey, 'client', this.transcript, this.shared!);
    if (frame[0] !== CLIENT_PROOF || frame.length !== PROOF_SIZE || !timingSafeEqual(expected, frame.subarray(1))) {
      return { reply: Uint8Array.from([REFUSED, 1, PROTOCOL_MAJOR, PROTOCOL_MINOR]), error: new HandshakeError('code') };
    }
    return {
      reply: Buffer.concat([Buffer.from([HOST_PROOF]), proof(this.authKey, 'host', this.transcript, this.shared!)]),
      keys: sessionKeys(this.authKey, this.transcript, this.shared!, 'host'),
    };
  }
}

export class ClientHandshake {
  private readonly own = makeHello(HELLO);
  private transcript: Buffer | null = null;
  private shared: Buffer | null = null;
  readonly hello: Uint8Array = this.own.frame;
  constructor(private readonly authKey: Buffer) {}

  consume(frame: Uint8Array): HandshakeStep {
    if (frame[0] === REFUSED && frame.length === 4) {
      return { error: new HandshakeError(frame[1] === 0 ? 'version' : 'code', `${frame[2]}.${frame[3]}`) };
    }
    if (!this.transcript) {
      if (frame[0] !== HELLO_REPLY || frame.length !== HELLO_SIZE) return { error: new HandshakeError('malformed') };
      try {
        this.shared = agree(this.own.privateKey, frame);
      } catch {
        return { error: new HandshakeError('malformed') };
      }
      this.transcript = Buffer.concat([this.own.frame, frame]);
      return { reply: Buffer.concat([Buffer.from([CLIENT_PROOF]), proof(this.authKey, 'client', this.transcript, this.shared)]) };
    }
    const expected = proof(this.authKey, 'host', this.transcript, this.shared!);
    if (frame[0] !== HOST_PROOF || frame.length !== PROOF_SIZE || !timingSafeEqual(expected, frame.subarray(1))) {
      return { error: new HandshakeError('code') };
    }
    return { keys: sessionKeys(this.authKey, this.transcript, this.shared!, 'client') };
  }
}
