import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '../shared/api.js';

export const RATE = 48_000;
const VOLUME_KEY = 'cofly.volumes';

export interface Voice {
  active: boolean;
  transmitting: boolean;
  muted: boolean;
  denied: boolean;
  /** 0-1 arası anlık seviye; yeniden çizim tetiklememesi için ref olarak verilir. */
  level: { current: number };
  setMuted(muted: boolean): void;
  setTalking(talking: boolean): void;
  volumeOf(index: number): number;
  setVolume(index: number, volume: number): void;
}

type EffectSettings = Pick<Settings['audio'], 'effect' | 'effectLevel' | 'pttTones'>;
/** Çalma düğümüne ses karakterini bildirir; düğüm yeniden kurulmaz, konuşma kesilmez. */
const describeEffect = (a: EffectSettings): object => ({ effect: { mode: a.effect, level: a.effectLevel / 100, tones: a.effect !== 'normal' && a.pttTones } });
export const createPlayer = (context: AudioContext, effect: EffectSettings): AudioWorkletNode => {
  const player = new AudioWorkletNode(context, 'cofly-player', { numberOfInputs: 0, outputChannelCount: [1] });
  player.port.postMessage(describeEffect(effect));
  return player;
};
export const routeTo = (context: AudioContext, output: string): void => {
  if (output !== 'default') void (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(output).catch(() => {});
};
export const micConstraints = (a: Settings['audio']): MediaStreamConstraints => ({
  audio: {
    deviceId: a.input === 'default' ? undefined : { ideal: a.input }, channelCount: 1, sampleRate: RATE,
    noiseSuppression: a.noiseSuppression, echoCancellation: a.echoCancellation, autoGainControl: a.autoGain,
  },
});

/** Mikrofonu Opus ile kodlayıp ana sürece verir, gelen sesleri üye başına ayrı düzeyde çalar. */
export function useVoice(audio: Settings['audio'], active: boolean): Voice {
  const [muted, setMuted] = useState(false);
  const [denied, setDenied] = useState(false);
  const [held, setHeld] = useState(false);
  const [volumes, setVolumes] = useState<Record<number, number>>(readVolumes);
  const level = useRef(0);
  const gains = useRef(new Map<number, GainNode>());
  const players = useRef(new Set<AudioWorkletNode>());
  const sidetone = useRef<AudioWorkletNode | null>(null);
  const effect = useRef<EffectSettings>(audio);
  effect.current = audio;
  const volumesRef = useRef(volumes);
  volumesRef.current = volumes;
  const sending = active && !muted && !denied && (audio.mode === 'open' || held);
  const sendingRef = useRef(sending);
  sendingRef.current = sending;

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement;
      if (e.code === audio.pttKey && !e.repeat && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) setHeld(true);
    };
    const up = (e: KeyboardEvent): void => { if (e.code === audio.pttKey) setHeld(false); };
    const release = (): void => setHeld(false);
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', release);
    const off = window.cofly.onPushToTalk(setHeld);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', release);
      off();
    };
  }, [audio.pttKey]);

  // ---- Mikrofon ----
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let reader: ReadableStreamDefaultReader<AudioData> | null = null;
    let sequence = 0;
    const encoder = new AudioEncoder({
      output: (chunk) => {
        const frame = new Uint8Array(chunk.byteLength + 1);
        frame[0] = sequence++ & 255;
        chunk.copyTo(frame.subarray(1));
        window.cofly.sendVoice(frame);
      },
      error: () => { stopped = true; },
    });
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia(micConstraints(audio));
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        setDenied(false);
        reader = new MediaStreamTrackProcessor({ track: stream.getAudioTracks()[0] }).readable.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done || stopped) return value?.close();
          if (encoder.state === 'unconfigured') {
            encoder.configure({ codec: 'opus', sampleRate: value.sampleRate, numberOfChannels: 1, bitrate: 28_000, opus: { application: 'voip', frameDuration: 20_000 } } as AudioEncoderConfig);
          }
          level.current = loudness(value);
          if (sendingRef.current) encoder.encode(value);
          value.close();
        }
      } catch {
        if (!stopped) setDenied(true);
      }
    })();
    return () => {
      stopped = true;
      level.current = 0;
      void reader?.cancel().catch(() => {});
      stream?.getTracks().forEach((t) => t.stop());
      if (encoder.state !== 'closed') encoder.close();
    };
  }, [active, audio.input, audio.noiseSuppression, audio.echoCancellation, audio.autoGain]);

  // ---- Hoparlör ----
  useEffect(() => {
    if (!active) return;
    const context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    const members = new Map<number, { decoder: AudioDecoder; last: number }>();
    const nodes = gains.current;
    const playing = players.current;
    let closed = false;
    const ready = context.audioWorklet.addModule('./player.worklet.js');
    routeTo(context, audio.output);
    // Kendi bas-konuş tıkırtısı ayrı bir düğümden çalınır; diğer pilotun sesine karışmaz.
    void ready.then(() => {
      if (closed) return;
      sidetone.current = createPlayer(context, { ...effect.current, effect: 'normal' });
      sidetone.current.connect(context.destination);
    }, () => {});
    const open = (index: number): { decoder: AudioDecoder; last: number } => {
      const player = createPlayer(context, effect.current);
      playing.add(player);
      const gain = context.createGain();
      gain.gain.value = volumesRef.current[index] ?? 1;
      player.connect(gain).connect(context.destination);
      nodes.set(index, gain);
      const decoder = new AudioDecoder({
        output: (data) => {
          const samples = new Float32Array(data.numberOfFrames);
          data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
          data.close();
          player.port.postMessage(samples, [samples.buffer]);
        },
        error: () => { members.delete(index); },
      });
      decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
      const member = { decoder, last: -1 };
      members.set(index, member);
      return member;
    };
    const off = window.cofly.onVoice((from, frame) => void ready.then(() => {
      if (closed || frame.length < 2) return;
      const member = members.get(from) ?? open(from);
      // Sırası geçmiş paket çalınırsa ses bozulur.
      if (member.last >= 0 && ((frame[0] - member.last) & 255) > 128) return;
      member.last = frame[0];
      if (member.decoder.state === 'configured') member.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: 0, data: frame.slice(1) }));
    }, () => {}));
    return () => {
      closed = true;
      off();
      for (const { decoder } of members.values()) if (decoder.state !== 'closed') decoder.close();
      nodes.clear();
      playing.clear();
      sidetone.current = null;
      void context.close();
    };
  }, [active, audio.output]);

  useEffect(() => {
    for (const player of players.current) player.port.postMessage(describeEffect({ effect: audio.effect, effectLevel: audio.effectLevel, pttTones: audio.pttTones }));
  }, [audio.effect, audio.effectLevel, audio.pttTones]);
  const spoke = useRef(false);
  useEffect(() => {
    if (sending !== spoke.current && audio.mode === 'ptt' && audio.pttTones && audio.effect !== 'normal') sidetone.current?.port.postMessage({ click: sending ? 'open' : 'close' });
    spoke.current = sending;
  }, [sending, audio.mode, audio.pttTones, audio.effect]);

  const setVolume = useCallback((index: number, volume: number) => {
    const gain = gains.current.get(index);
    if (gain) gain.gain.value = volume;
    setVolumes((v) => {
      const next = { ...v, [index]: volume };
      localStorage.setItem(VOLUME_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return { active, transmitting: sending, muted, denied, level, setMuted, setTalking: setHeld, volumeOf: (i) => volumes[i] ?? 1, setVolume };
}

export function loudness(data: AudioData): number {
  const samples = new Float32Array(data.numberOfFrames);
  data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
  let sum = 0;
  for (const s of samples) sum += s * s;
  const db = 10 * Math.log10(sum / samples.length + 1e-9);
  return Math.min(1, Math.max(0, (db + 60) / 55));
}
function readVolumes(): Record<number, number> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? '{}');
    return typeof saved === 'object' && saved !== null ? Object.fromEntries(Object.entries(saved).filter(([, v]) => typeof v === 'number' && v >= 0 && v <= 2)) : {};
  } catch {
    return {};
  }
}
