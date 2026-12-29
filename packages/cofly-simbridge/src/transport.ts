import type { AvatarPose, Pose } from '@cofly/protocol';
import type { ThrottleCalibration } from './throttleCalibration.js';

export type RawMotion = Omit<Pose, 'epoch' | 'seq'>;
export interface RawFrame { motion: RawMotion; groundFt: number; cameraState: number; avatar: boolean }
export interface SimIdentity { title: string; model: string; version: string }

export interface TransportEvents {
  link(connected: boolean): void;
  /** Uçak değiştiğinde veya yeniden yüklendiğinde. */
  /** fresh: uçak bu bağlantı açıkken yüklendi. */
  loaded(identity: SimIdentity, fresh: boolean): void;
  frame(frame: RawFrame): void;
  value(index: number, value: number): void;
  input(name: string, value: number): void;
  /** observe ile izlenen bir simülatör olayı; pilot, donanım veya başka bir eklenti göndermiş olabilir. */
  simEvent(name: string, data: number): void;
  paused(paused: boolean): void;
  avatar(pose: AvatarPose): void;
  pushToTalk(down: boolean): void;
  problem(code: string, detail: Record<string, string | number>): void;
}
export interface WatchedVar { name: string; unit: string; epsilon: number }

/** Simülatörle ham konuşma katmanı. Gerçek SimConnect ve testlerdeki sahte uçak aynı yüzü uygular. */
export interface SimTransport {
  events: Partial<TransportEvents>;
  start(): void;
  stop(): void;
  watch(vars: WatchedVar[]): void;
  observe(events: string[]): void;
  setVar(name: string, unit: string, value: number): void;
  sendEvent(name: string, value: number, index?: number): void;
  setInput(name: string, value: number): void;
  setFrozen(frozen: boolean): void;
  /** Takip sürerken uçağın kendi A/THR'sinin gaz yazmasını durduran değişkeni 0'da tutar; null bırakır. */
  muteAutothrust(name: string | null): void;
  writeMotion(pose: Pose): void;
  setPilotCamera(option: number): void;
  setAvatarObject(key: number, title: string, pose: AvatarPose | null): void;
  bindPushToTalk(input: string | null): void;
  /** Uçağın bu bilgisayardaki gaz ekseni aralıkları. */
  throttleCalibration(): ThrottleCalibration;
}
