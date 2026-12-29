import type { AvatarPose, Pose, Presence } from '@cofly/protocol';
import type { AircraftLoad } from './keyHistory.js';

/**
 * state: iki pilotun da değiştirebildiği konum. press: anlık basış. key: sırası ve geçmişi önemli tuş (MCDU).
 * axis: sürekli hareket eden kol. derived: uçağın kendi ürettiği, uçuşu yönetenden alınan sonuç.
 */
export type ControlKind = 'state' | 'press' | 'key' | 'axis' | 'derived';
export interface ControlMeta {
  id: string;
  kind: ControlKind;
  epsilon: number;
  /** derived için: düzeltme, bir değeri yazarak değil düğmeye basarak yapılır. */
  byButton?: boolean;
  /** Aynı şeritteki tuşlar basıldıkça değişen durum (MCDU sayfası); tuşlar bitmeden karşılaştırılmaz. */
  lane?: string;
}

export interface SimPortEvents {
  change(id: string, value: number): void;
  press(id: string): void;
  pose(pose: Omit<Pose, 'epoch' | 'seq'>): void;
  /** Her görsel karede; takip eden uçağın konumu burada yazılır. */
  frame(): void;
  presence(presence: Presence): void;
  avatar(pose: AvatarPose): void;
  aircraftLoaded(load: AircraftLoad): void;
}

/** Motorun simülatörden beklediği her şey. SimConnect'e veya belirli bir uçağa dair bilgi içermez. */
export interface SimPort {
  readonly catalogId: string;
  readonly controls: ReadonlyMap<string, ControlMeta>;
  readonly presence: Presence;
  events: Partial<SimPortEvents>;
  read(id: string): number | undefined;
  write(id: string, value: number): void;
  press(id: string): void;
  /** Karşı pilotun basışı bu uçakta aynı sonucu doğurur mu; farklı ATC durumundaki pencerede aynı tuş başka bir istektir. */
  mayPress(id: string, from: Presence | undefined): boolean;
  /** Şeritteki tuşlar uçağa hâlâ basılıyor mu. */
  isBusy(lane: string): boolean;
  setFollowing(on: boolean, release: Pose | null): void;
  writePose(pose: Pose): void;
  groundAltitudeFt(): number | null;
  setRemoteAvatar(member: number, pose: AvatarPose | null): void;
}
