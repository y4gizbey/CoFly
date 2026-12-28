import { createContext, useContext } from 'react';
import type { CrewMember } from '@cofly/protocol';
import type { AppState, Result, SettingsPatch } from '../shared/api.js';
import type { Translator } from './i18n.js';
import type { Voice } from './voice.js';

export interface AppContextValue {
  state: AppState;
  t: Translator;
  voice: Voice;
  me: CrewMember | null;
  others: CrewMember[];
  /** İşlemi yürütür, hata olursa üst bantta gösterir. */
  run<T>(action: Promise<Result<T>>): Promise<T | undefined>;
  save(patch: SettingsPatch): Promise<string | null>;
}
export const AppContext = createContext<AppContextValue | null>(null);
export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppContext yok');
  return value;
}
