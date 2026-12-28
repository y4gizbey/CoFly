/** Relay, LAN ve P2P taşıyıcılarının ortak yüzü. Teslim veya sıra garantisi varsayılmaz. */
export interface FrameChannel {
  readonly kind: 'relay' | 'lan' | 'p2p' | 'memory';
  readonly open: boolean;
  /** reliable=false olan çerçeveler tıkanıklıkta düşürülebilir. */
  send(frame: Uint8Array, reliable: boolean): boolean;
  onFrame: ((frame: Uint8Array) => void) | null;
  onClose: ((reason: string) => void) | null;
  close(reason?: string): void;
}
