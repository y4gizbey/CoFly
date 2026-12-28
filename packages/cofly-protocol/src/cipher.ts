import { createCipheriv, createDecipheriv } from 'node:crypto';
import type { SessionKeys } from './handshake.js';

export const SEALED = 0xd0;
const HEADER = 9;
const TAG = 16;
const WINDOW = 1024n;

const nonceFor = (counter: bigint): Buffer => {
  const nonce = Buffer.alloc(12);
  nonce.writeBigUInt64BE(counter, 4);
  return nonce;
};

/** AES-256-GCM; sayaç hem nonce hem tekrar koruması. Sırasız teslim için kayan pencere tutulur. */
export class FrameCipher {
  private sendCounter = 0n;
  private highest = -1n;
  private readonly seen = new Set<bigint>();
  constructor(private readonly keys: SessionKeys) {}

  seal(plain: Uint8Array): Buffer {
    const counter = this.sendCounter++;
    const header = Buffer.alloc(HEADER);
    header[0] = SEALED;
    header.writeBigUInt64BE(counter, 1);
    const cipher = createCipheriv('aes-256-gcm', this.keys.send, nonceFor(counter));
    cipher.setAAD(header);
    return Buffer.concat([header, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  }

  /** Bozuk, sahte veya tekrar edilen çerçevede null döner. */
  unseal(frame: Uint8Array): Buffer | null {
    if (frame.length < HEADER + TAG || frame[0] !== SEALED) return null;
    const buf = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength);
    const counter = buf.readBigUInt64BE(1);
    if (counter + WINDOW <= this.highest || this.seen.has(counter)) return null;
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.keys.receive, nonceFor(counter));
      decipher.setAAD(buf.subarray(0, HEADER));
      decipher.setAuthTag(buf.subarray(buf.length - TAG));
      const plain = Buffer.concat([decipher.update(buf.subarray(HEADER, buf.length - TAG)), decipher.final()]);
      this.remember(counter);
      return plain;
    } catch {
      return null;
    }
  }

  private remember(counter: bigint): void {
    this.seen.add(counter);
    if (counter > this.highest) this.highest = counter;
    if (this.seen.size > Number(WINDOW) * 2) {
      for (const value of this.seen) if (value + WINDOW <= this.highest) this.seen.delete(value);
    }
  }
}
