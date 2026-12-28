import type { FrameChannel } from './channel.js';
import { ClientHandshake, HandshakeError, HostHandshake, type HandshakeStep } from './handshake.js';
import { SecureLink } from './link.js';

const HANDSHAKE_TIMEOUT_MS = 8000;

function drive(channel: FrameChannel, consume: (frame: Uint8Array) => HandshakeStep, first?: Uint8Array): Promise<SecureLink> {
  return new Promise((resolve, reject) => {
    const fail = (err: Error): void => {
      clearTimeout(timer);
      channel.onFrame = null;
      channel.onClose = null;
      // Ret çerçevesinin karşıya ulaşması için kapanış bir tur geciktirilir.
      setTimeout(() => channel.close('handshake'), 50);
      reject(err);
    };
    const timer = setTimeout(() => fail(new Error('timeout')), HANDSHAKE_TIMEOUT_MS);
    channel.onClose = (reason) => fail(new Error(reason));
    channel.onFrame = (frame) => {
      const step = consume(frame);
      if (step.reply) channel.send(step.reply, true);
      if (step.error) return fail(step.error);
      if (step.keys) {
        clearTimeout(timer);
        resolve(new SecureLink(step.keys, channel));
      }
    };
    if (first) channel.send(first, true);
  });
}

export function acceptLink(channel: FrameChannel, authKey: Buffer): Promise<SecureLink> {
  const handshake = new HostHandshake(authKey);
  return drive(channel, (f) => handshake.consume(f));
}
export function openLink(channel: FrameChannel, authKey: Buffer): Promise<SecureLink> {
  const handshake = new ClientHandshake(authKey);
  return drive(channel, (f) => handshake.consume(f), handshake.hello);
}
export { HandshakeError };
