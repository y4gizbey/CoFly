import type { EngineState, LogEntry } from '@cofly/engine';
import type { FlightPlan, Seat, TransferAction } from '@cofly/protocol';

export const SPONSOR_URL = 'https://github.com/sponsors/Sefflex';

export type Language = 'system' | 'en' | 'tr';
export interface Settings {
  language: Language;
  pilotName: string;
  /** Hesap ve sunucu ayarı gerektirmeden, yalnızca katılma koduyla internet üzerinden bağlanma. */
  internet: boolean;
  relayUrl: string;
  p2p: boolean;
  simbriefId: string;
  autoSeat: boolean;
  avatarModel: string;
  simPath: string;
  uiRate: 2 | 4 | 10;
  audio: {
    input: string; output: string; mode: 'ptt' | 'open'; pttKey: string; pttSim: string;
    noiseSuppression: boolean; echoCancellation: boolean; autoGain: boolean;
  };
}
export interface SettingsPatch extends Partial<Omit<Settings, 'audio'>> { audio?: Partial<Settings['audio']> }

export interface SimInstall { edition: 'store' | 'steam' | 'custom'; packages: string; community: string; exists: boolean }
export type McduImport =
  | { status: 'idle' }
  | { status: 'typing'; done: number; total: number }
  | { status: 'done' }
  | { status: 'failed'; code: string };

export interface AppState {
  version: string;
  systemLanguage: 'en' | 'tr';
  engine: EngineState;
  settings: Settings;
  sims: SimInstall[];
  mcdu: McduImport;
  mock: boolean;
}
export interface ControlInfo {
  id: string; group: string; label: { en: string; tr: string }; kind: string;
  evidence: 'verified' | 'readable' | 'documented' | 'failed'; value: number | null;
}
export interface CatalogInfo {
  aircraft: string;
  controls: ControlInfo[];
  unsupported: { group: string; label: { en: string; tr: string }; reason: { en: string; tr: string } }[];
}
export interface PerformanceInfo { cpuPercent: number; memoryMb: number; uptimeSeconds: number }

export type Result<T = null> = { ok: true; value: T } | { ok: false; code: string };

export interface CoFlyApi {
  getState(): Promise<AppState>;
  onState(listener: (state: AppState) => void): () => void;
  createSession(): Promise<Result<string>>;
  joinSession(code: string): Promise<Result>;
  leaveSession(): Promise<Result>;
  transfer(action: TransferAction, to: string | null): Promise<Result>;
  resync(): Promise<Result>;
  setSeat(seat: Seat): Promise<Result>;
  importSimBrief(): Promise<Result<FlightPlan>>;
  typeIntoMcdu(): Promise<Result>;
  cancelMcdu(): Promise<Result>;
  updateSettings(patch: SettingsPatch): Promise<Result>;
  pickSimFolder(): Promise<Result<string | null>>;
  getEvents(): Promise<LogEntry[]>;
  getCatalog(): Promise<CatalogInfo | null>;
  getPerformance(): Promise<PerformanceInfo>;
  exportDiagnostics(): Promise<Result<string | null>>;
  copyText(text: string): Promise<Result>;
  clearError(): Promise<Result>;
  sendVoice(frame: Uint8Array): void;
  onVoice(listener: (from: number, frame: Uint8Array) => void): () => void;
  onPushToTalk(listener: (down: boolean) => void): () => void;
}
