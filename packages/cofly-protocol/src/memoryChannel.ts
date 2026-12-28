import type { FrameChannel } from './channel.js';

export interface MemoryNetwork { delayMs?: number; jitterMs?: number; loss?: number; duplicate?: number; random?: () => number }

/** Testler ve yerel çift örnek için, kayıp ve gecikme benzetimi yapabilen bellek içi kanal çifti. */
export function memoryChannelPair(network: MemoryNetwork = {}): [FrameChannel, FrameChannel] {
  const random = network.random ?? Math.random;
  const make = (): FrameChannel & { peer: FrameChannel | null } => {
    const self = {
      kind: 'memory' as const, open: true, peer: null as FrameChannel | null,
      onFrame: null as FrameChannel['onFrame'], onClose: null as FrameChannel['onClose'],
      send(frame: Uint8Array): boolean {
        if (!self.open) return false;
        const copies = random() < (network.loss ?? 0) ? 0 : random() < (network.duplicate ?? 0) ? 2 : 1;
        for (let i = 0; i < copies; i++) {
          setTimeout(() => { if (self.peer?.open) self.peer.onFrame?.(frame); }, (network.delayMs ?? 0) + random() * (network.jitterMs ?? 0));
        }
        return true;
      },
      close(reason = 'closed'): void {
        if (!self.open) return;
        self.open = false;
        self.onClose?.(reason);
        self.peer?.close(reason);
      },
    };
    return self;
  };
  const a = make();
  const b = make();
  a.peer = b;
  b.peer = a;
  return [a, b];
}
