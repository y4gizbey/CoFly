import type { Clearance, CrewMember, FlightPlan, LinkQuality, Presence, SessionState } from '@cofly/protocol';

export type LogLevel = 'info' | 'warning' | 'error';
export interface LogEntry { id: number; at: number; level: LogLevel; code: string; detail: Record<string, string | number>; count: number }
export type SessionStatus = 'idle' | 'opening' | 'hosting' | 'joining' | 'connected' | 'reconnecting';
export interface SyncStatus {
  following: boolean;
  poseStale: boolean;
  poseDelayMs: number;
  /** Uygulanmayı bekleyen kayıtlı tuşlar (geç katılan pilotta MCDU kurulumu). */
  replaying: number;
  journalComplete: boolean;
  diverged: { id: string; wanted: number; actual: number }[];
}
export interface EngineState {
  status: SessionStatus;
  self: string | null;
  joinCode: string | null;
  relayOnline: boolean;
  /** Kodla bulunma hattı: kapalı, bağlanıyor veya diğer pilot katılabilir. */
  internet: 'off' | 'connecting' | 'ready';
  session: SessionState | null;
  presence: Presence;
  quality: (LinkQuality & { member: string })[];
  sync: SyncStatus;
  plan: FlightPlan | null;
  /** Planı oturuma getiren pilot. */
  planBy: string | null;
  clearance: Clearance | null;
  lastError: { code: string; detail: Record<string, string | number> } | null;
}
export type { CrewMember };
