import {
  PEER_PREFIX, RELAY_MAX_FRAME, RELAY_VERSION, parseRelayReply, type FrameChannel, type RelayReply, type RelayRequest,
} from '@cofly/protocol';
import { WebSocket } from 'ws';
import { wsChannel } from './wsChannel.js';

const CONNECT_TIMEOUT_MS = 7000;
export class RelayError extends Error {
  constructor(readonly code: Extract<RelayReply, { t: 'error' }>['code'] | 'unreachable' | 'noPath') { super(`relay: ${code}`); }
}

function dial(url: string, request: RelayRequest, expected: 'hosted' | 'joined'): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { maxPayload: RELAY_MAX_FRAME + PEER_PREFIX, perMessageDeflate: false, handshakeTimeout: CONNECT_TIMEOUT_MS });
    const finish = (error?: RelayError): void => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.on('error', () => {});
      if (error) {
        socket.terminate();
        reject(error);
      } else resolve(socket);
    };
    const timer = setTimeout(() => finish(new RelayError('unreachable')), CONNECT_TIMEOUT_MS);
    socket.on('open', () => socket.send(JSON.stringify(request)));
    socket.on('error', () => finish(new RelayError('unreachable')));
    socket.on('close', () => finish(new RelayError('unreachable')));
    socket.on('message', (data, isBinary) => {
      if (isBinary) return;
      const reply = parseRelayReply(data.toString());
      if (reply?.t === expected) finish();
      else if (reply?.t === 'error') finish(new RelayError(reply.code));
    });
  });
}

export async function joinViaRelay(url: string, locator: string): Promise<FrameChannel> {
  return wsChannel(await dial(url, { t: 'join', v: RELAY_VERSION, locator }, 'joined'), 'relay');
}

/** Host'un relay bağlantısı; tek soket üzerinden birden çok eşi ayrı kanallara böler. */
export class RelayHost {
  private readonly peers = new Map<number, FrameChannel & { shut(reason: string): void }>();
  private constructor(private readonly socket: WebSocket, onPeer: (channel: FrameChannel) => void, onLost: () => void) {
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        const bytes = data as Buffer;
        if (bytes.length > PEER_PREFIX) this.peers.get(bytes.readUInt32BE(0))?.onFrame?.(bytes.subarray(PEER_PREFIX));
        return;
      }
      const reply = parseRelayReply(data.toString());
      if (reply?.t === 'peer') onPeer(this.createPeer(reply.peer));
      else if (reply?.t === 'gone') this.peers.get(reply.peer)?.shut('disconnected');
    });
    socket.on('close', () => {
      for (const peer of [...this.peers.values()]) peer.shut('disconnected');
      onLost();
    });
  }

  static async open(url: string, locator: string, resume: string, onPeer: (c: FrameChannel) => void, onLost: () => void): Promise<RelayHost> {
    return new RelayHost(await dial(url, { t: 'host', v: RELAY_VERSION, locator, resume }, 'hosted'), onPeer, onLost);
  }

  private createPeer(id: number): FrameChannel {
    const { socket, peers } = this;
    const prefix = Buffer.alloc(PEER_PREFIX);
    prefix.writeUInt32BE(id, 0);
    let open = true;
    const channel = {
      kind: 'relay' as const,
      get open(): boolean { return open && socket.readyState === socket.OPEN; },
      onFrame: null as FrameChannel['onFrame'],
      onClose: null as FrameChannel['onClose'],
      send(frame: Uint8Array, reliable: boolean): boolean {
        if (!channel.open || (!reliable && socket.bufferedAmount > 256 * 1024)) return false;
        socket.send(Buffer.concat([prefix, frame]), { binary: true });
        return true;
      },
      shut(reason: string): void {
        if (!open) return;
        open = false;
        peers.delete(id);
        channel.onClose?.(reason);
      },
      close(): void {
        if (channel.open) socket.send(JSON.stringify({ t: 'drop', peer: id } satisfies RelayRequest));
        channel.shut('closed');
      },
    };
    peers.set(id, channel);
    return channel;
  }
  close(): void { this.socket.close(); }
}
