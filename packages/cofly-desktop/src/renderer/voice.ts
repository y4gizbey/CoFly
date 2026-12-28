import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '../shared/api.js';

const RATE = 48_000;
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

/** Mikrofonu Opus ile kodlayıp ana sürece verir, gelen sesleri üye başına ayrı düzeyde çalar. */
export function useVoice(audio: Settings['audio'], active: boolean): Voice {
  const [muted, setMuted] = useState(false);
  const [denied, setDenied] = useState(false);
  const [held, setHeld] = useState(false);
  const [volumes, setVolumes] = useState<Record<number, number>>(readVolumes);
  const level = useRef(0);
  const gains = useRef(new Map<number, GainNode>());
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
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: audio.input === 'default' ? undefined : { ideal: audio.input }, channelCount: 1, sampleRate: RATE,
            noiseSuppression: audio.noiseSuppression, echoCancellation: audio.echoCancellation, autoGainControl: audio.autoGain,
          },
        });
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
    const ready = context.audioWorklet.addModule('./player.worklet.js');
    if (audio.output !== 'default') void (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(audio.output).catch(() => {});
    const open = (index: number): { decoder: AudioDecoder; last: number } => {
      const player = new AudioWorkletNode(context, 'cofly-player', { numberOfInputs: 0, outputChannelCount: [1] });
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
    let closed = false;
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
      void context.close();
    };
  }, [active, audio.output]);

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

function loudness(data: AudioData): number {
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
