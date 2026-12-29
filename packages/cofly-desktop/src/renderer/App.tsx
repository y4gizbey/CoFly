import { Gauge, LayoutDashboard, Map as MapIcon, Settings as SettingsIcon, Users, X } from 'lucide-react';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppState, Result, SettingsPatch } from '../shared/api.js';
import { TransferPrompt } from './FlightControl.js';
import { AppContext, type AppContextValue } from './context.js';
import { createTranslator } from './i18n.js';
import { CrewPage } from './pages/CrewPage.js';
import { Dashboard } from './pages/Dashboard.js';
import { DiagnosticsPage } from './pages/DiagnosticsPage.js';
import { FlightPlanPage } from './pages/FlightPlanPage.js';
import { SettingsPage, type SectionId } from './pages/SettingsPage.js';
import { Button } from './ui.js';
import { useVoice } from './voice.js';

const PAGES = [
  { id: 'dashboard', icon: LayoutDashboard, view: Dashboard }, { id: 'plan', icon: MapIcon, view: FlightPlanPage }, { id: 'crew', icon: Users, view: CrewPage },
  { id: 'diagnostics', icon: Gauge, view: DiagnosticsPage }, { id: 'settings', icon: SettingsIcon, view: SettingsPage },
] as const;

export function App({ initial }: { initial: AppState }): JSX.Element {
  const [state, setState] = useState(initial);
  const [page, setPage] = useState<(typeof PAGES)[number]['id']>('dashboard');
  const [notice, setNotice] = useState<string | null>(null);
  const [section, setSection] = useState<SectionId | undefined>();
  const [hiddenUpdate, setHiddenUpdate] = useState<string | null>(null);
  const main = useRef<HTMLElement>(null);
  useEffect(() => window.cofly.onState(setState), []);
  const t = useMemo(() => createTranslator(state.settings.language, state.systemLanguage), [state.settings.language, state.systemLanguage]);
  useEffect(() => { document.documentElement.lang = t.lang; }, [t]);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [page]);

  const { session, self, lastError } = state.engine;
  const me = session?.crew.find((m) => m.id === self) ?? null;
  const others = useMemo(() => session?.crew.filter((m) => m.id !== self) ?? [], [session, self]);
  const voice = useVoice(state.settings.audio, others.some((m) => m.online));

  const run = useCallback(async <T,>(action: Promise<Result<T>>): Promise<T | undefined> => {
    setNotice(null);
    const result = await action;
    if (result.ok) return result.value;
    if (result.code !== 'cancelled') setNotice(result.code);
    return undefined;
  }, []);
  const save = useCallback(async (patch: SettingsPatch): Promise<string | null> => {
    const result = await window.cofly.updateSettings(patch);
    return result.ok ? null : t.error(result.code);
  }, [t]);
  const error = notice ?? lastError?.code ?? null;
  const dismiss = (): void => {
    setNotice(null);
    void window.cofly.clearError();
  };
  const context: AppContextValue = { state, t, voice, me, others, run, save };
  const View = PAGES.find((p) => p.id === page)!.view;
  const openPage = (id: typeof page, target?: SectionId): void => {
    setSection(target);
    setPage(id);
  };
  // Uçuş sırasında araya girmesin: bildirim yalnızca oturum yokken görünür.
  const { update } = state;
  const updateKey = update.error === 'update.notInstalled' ? 'error' : update.phase === 'available' || update.phase === 'ready' ? update.version : null;
  const showUpdate = updateKey !== null && updateKey !== hiddenUpdate && state.engine.status === 'idle' && !(page === 'settings' && section === 'update');
  return (
    <AppContext.Provider value={context}>
      <header className="topbar">
        <div className="brand"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M3 14a11 11 0 0 1 22 0" /><path d="M2 18h9l3 4 3-4h9" /></svg>CoFly{state.mock && <span className="mock">{t('app.mock')}</span>}</div>
        <nav aria-label={t('nav.label')}>
          {PAGES.map(({ id, icon: Icon }) => <button key={id} type="button" aria-current={page === id ? 'page' : undefined} onClick={() => openPage(id)}><Icon size={18} aria-hidden="true" /><span>{t(`nav.${id}`)}</span></button>)}
        </nav>
      </header>
      <main ref={main} data-page={page}>
        <TransferPrompt />
        {error && <div className="notice" role="alert"><p>{t.error(error, notice ? undefined : lastError?.detail)}</p><button type="button" aria-label={t('app.dismiss')} onClick={dismiss}><X size={18} /></button></div>}
        {showUpdate && (
          <div className="notice notice-update" role="status">
            <p>{updateKey === 'error' ? t.error('update.notInstalled') : t('update.available', { v: update.version ?? '' })}</p>
            <div className="row"><Button onClick={() => openPage('settings', 'update')}>{t('update.show')}</Button><button type="button" aria-label={t('app.dismiss')} onClick={() => setHiddenUpdate(updateKey)}><X size={18} /></button></div>
          </div>
        )}
        <PageBoundary key={`${page}${section ?? ''}`} text={t.error('internal')}><View section={section} /></PageBoundary>
      </main>
    </AppContext.Provider>
  );
}

/** Bir sayfadaki hata menüyü ve intercom'u götürmesin; başka sayfaya geçince sıfırlanır. */
class PageBoundary extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  render(): ReactNode { return this.state.failed ? <div className="page"><p role="alert">{this.props.text}</p></div> : this.props.children; }
}
