import type { CoFlyApi } from '../shared/api.js';

declare global {
  interface Window { cofly: CoFlyApi }
  /** Chromium'da var, TypeScript DOM tiplerinde henüz yok. */
  class MediaStreamTrackProcessor {
    constructor(init: { track: MediaStreamTrack });
    readonly readable: ReadableStream<AudioData>;
  }
}
