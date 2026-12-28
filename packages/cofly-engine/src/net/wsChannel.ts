import type { FrameChannel } from '@cofly/protocol';
import type { WebSocket } from 'ws';

const BACKLOG_LIMIT = 256 * 1024;

/** Tek eşe bağlı WebSocket. Tıkanan hatta hızlı veri bekletilmez, düşürülür. */
export function wsChannel(socket: WebSocket, kind: 'relay' | 'lan'): FrameChannel {
  const channel: FrameChannel = {
    kind,
    get open() { return socket.readyState === socket.OPEN; },
    onFrame: null,
    onClose: null,
    send(frame, reliable) {
      if (socket.readyState !== socket.OPEN || (!reliable && socket.bufferedAmount > BACKLOG_LIMIT)) return false;
      socket.send(frame, { binary: true });
      return true;
    },
    close() { socket.close(); },
  };
  socket.on('message', (data, isBinary) => { if (isBinary) channel.onFrame?.(data as Buffer); });
  socket.on('close', () => {
    const notify = channel.onClose;
    channel.onClose = null;
    notify?.('disconnected');
  });
  socket.on('error', () => socket.terminate());
  return channel;
}
