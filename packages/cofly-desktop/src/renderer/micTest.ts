import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from '../shared/api.js';
import { RATE, createPlayer, loudness, micConstraints, routeTo } from './voice.js';

const SECONDS = 4;
export interface MicTest {
  phase: 'idle' | 'recording' | 'playing';
  recorded: boolean;
  denied: boolean;
  level: { current: number };
  record(): void;
  play(): void;
  stop(): void;
}

/** Kısa bir kayıt alıp seçili ses karakteriyle geri çalar. Kayıt bellekte kalır, diske yazılmaz ve gönderilmez. */
export function useMicTest(audio: Settings['audio']): MicTest {
  const [phase, setPhase] = useState<MicTest['phase']>('idle');
  const [recorded, setRecorded] = useState(false);
  const [denied, setDenied] = useState(false);
  const level = useRef(0);
  const clip = useRef<Float32Array[]>([]);
  const stopCurrent = useRef<() => void>(() => {});
  const settings = useRef(audio);
  settings.current = audio;

  const stop = useCallback(() => {
    stopCurrent.current();
    stopCurrent.current = () => {};
    level.current = 0;
    setPhase('idle');
  }, []);

  const play = useCallback(() => {
    stop();
    if (clip.current.length === 0) return;
    const context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    let closed = false;
    stopCurrent.current = () => {
      closed = true;
      void context.close();
    };
    setPhase('playing');
    routeTo(context, settings.current.output);
    void context.audioWorklet.addModule('./player.worklet.js').then(() => {
      if (closed) return;
      const player = createPlayer(context, settings.current);
      player.port.postMessage({ keep: true });
      player.port.onmessage = () => setTimeout(() => { if (!closed) stop(); }, 250);
      player.connect(context.destination);
      for (const part of clip.current) player.port.postMessage(part);
    }, () => { if (!closed) stop(); });
  }, [stop]);

  const record = useCallback(() => {
    stop();
    setPhase('recording');
    let stopped = false;
    let stream: MediaStream | null = null;
    let reader: ReadableStreamDefaultReader<AudioData> | null = null;
    stopCurrent.current = () => {
      stopped = true;
      void reader?.cancel().catch(() => {});
      stream?.getTracks().forEach((t) => t.stop());
    };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia(micConstraints(settings.current));
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        setDenied(false);
        reader = new MediaStreamTrackProcessor({ track: stream.getAudioTracks()[0] }).readable.getReader();
        const parts: Float32Array[] = [];
        for (let length = 0; length < SECONDS * RATE;) {
          const { done, value } = await reader.read();
          if (done || stopped) return value?.close();
          const samples = new Float32Array(value.numberOfFrames);
          value.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
          level.current = loudness(value);
          value.close();
          parts.push(samples);
          length += samples.length;
        }
        clip.current = parts;
        setRecorded(true);
        play();
      } catch {
        if (stopped) return;
        setDenied(true);
        stop();
      }
    })();
  }, [play, stop]);

  useEffect(() => () => stopCurrent.current(), []);
  return { phase, recorded, denied, level, record, play, stop };
}
