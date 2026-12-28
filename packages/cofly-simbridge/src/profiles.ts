import type { AircraftProfile } from './profile.js';
import { a320neoV2 } from './a320neoV2.js';

/** Yeni uçak eklemek için profil dosyasını buraya kaydetmek yeterlidir; motor uçağa dair bilgi taşımaz. */
export const PROFILES: readonly AircraftProfile[] = [a320neoV2];

export const findProfile = (title: string, model: string): AircraftProfile | null =>
  PROFILES.find((p) => p.matches(title, model)) ?? null;
