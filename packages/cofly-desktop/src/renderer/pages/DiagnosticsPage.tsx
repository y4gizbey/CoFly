import { useEffect, useMemo, useState } from 'react';
import type { LogEntry } from '@cofly/engine';
import type { CatalogInfo, PerformanceInfo } from '../../shared/api.js';
import { useApp } from '../context.js';
import { Button, Datum, Section } from '../ui.js';

const PAGE = 60;

export function DiagnosticsPage(): JSX.Element {
  const { state, t, run } = useApp();
  const { sync, quality, session } = state.engine;
  const [perf, setPerf] = useState<PerformanceInfo | null>(null);
  const [events, setEvents] = useState<LogEntry[]>([]);
  const [catalog, setCatalog] = useState<CatalogInfo | null>(null);
  const [exported, setExported] = useState(false);
  useEffect(() => {
    // Yalnızca bu sayfa açıkken ve pencere görünürken ölçülür.
    const read = async (): Promise<void> => {
      if (document.hidden) return;
      const [p, e, c] = await Promise.all([window.cofly.getPerformance(), window.cofly.getEvents(), window.cofly.getCatalog()]);
      setPerf(p);
      setEvents(e);
      setCatalog(c);
    };
    void read();
    const timer = setInterval(() => void read(), 2000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('nav.diagnostics')}</h1>
        <div className="row">
          {exported && <span className="ok" role="status">{t('diag.exported')}</span>}
          <Button disabled={!session} onClick={() => void run(window.cofly.resync())}>{t('diag.resync')}</Button>
          <Button onClick={() => void run(window.cofly.exportDiagnostics()).then((path) => setExported(Boolean(path)))}>{t('diag.export')}</Button>
        </div>
      </div>
      <div className="triple">
        <Section title={t('diag.link')}>
          {quality.length === 0 && <p className="muted">{t('link.none')}</p>}
          {quality.map((q) => (
            <dl key={q.member} className="data-grid compact">
              <Datum label={t('link.ping')} value={q.rttMs === null ? '–' : `${q.rttMs} ms`} signal={q.rttMs !== null && q.rttMs > 200 ? 'warn' : undefined} />
              <Datum label={t('link.jitter')} value={`${q.jitterMs} ms`} signal={q.jitterMs > 40 ? 'warn' : undefined} />
              <Datum label={t('link.loss')} value={`%${q.lossPercent}`} signal={q.lossPercent > 3 ? 'warn' : undefined} />
              <Datum label={t('link.path')} value={q.path ? t(`link.${q.path}`) : '–'} />
              <Datum label={t('link.retransmits')} value={q.retransmits} />
              <Datum label={t('link.rejected')} value={q.rejected} signal={q.rejected ? 'warn' : undefined} />
            </dl>
          ))}
        </Section>
        <Section title={t('diag.sync')}>
          <dl className="data-grid compact">
            <Datum label={t('diag.following')} value={sync.poseStale ? t('diag.stale') : t(sync.following ? 'diag.followYes' : 'diag.followNo')} signal={sync.poseStale ? 'bad' : undefined} />
            <Datum label={t('diag.delay')} value={sync.following ? `${Math.round(sync.poseDelayMs)} ms` : '–'} />
            <Datum label={t('diag.journal')} value={t(sync.journalComplete ? 'diag.journalOk' : 'diag.journalBad')} signal={sync.journalComplete ? undefined : 'warn'} />
          </dl>
        </Section>
        <Section title={t('diag.perf')}>
          <dl className="data-grid compact">
            <Datum label={t('diag.cpu')} value={perf ? `%${perf.cpuPercent.toFixed(1)}` : '–'} />
            <Datum label={t('diag.memory')} value={perf ? `${Math.round(perf.memoryMb)} MB` : '–'} />
            <Datum label={t('diag.uptime')} value={perf ? t('app.minutes', { h: Math.floor(perf.uptimeSeconds / 3600), m: Math.floor((perf.uptimeSeconds % 3600) / 60) }) : '–'} />
          </dl>
        </Section>
      </div>
      <Controls catalog={catalog} />
      <Section title={t('diag.events')}>
        {events.length === 0 ? <p className="muted">{t('diag.noEvents')}</p> : (
          <ol className="events">
            {[...events].reverse().slice(0, 100).map((e) => (
              <li key={e.id} data-level={e.level}><time className="mono">{new Date(e.at).toLocaleTimeString(t.lang)}</time><span>{t.event(e.code, e.detail)}{e.count > 1 && ` ×${e.count}`}</span></li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}

function Controls({ catalog }: { catalog: CatalogInfo | null }): JSX.Element {
  const { state, t } = useApp();
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const diverged = useMemo(() => new Map(state.engine.sync.diverged.map((d) => [d.id, d])), [state.engine.sync.diverged]);
  if (!catalog) return <Section title={t('diag.controls')}><p className="muted">{t('diag.noAircraft')}</p></Section>;
  const words = query.toLocaleLowerCase(t.lang).trim();
  const rows = catalog.controls.filter((c) => (!only || diverged.has(c.id)) && (!words || `${c.label[t.lang]} ${c.id}`.toLocaleLowerCase(t.lang).includes(words)));
  return (
    <Section title={t('diag.controls')} aside={<span className="muted">{t('diag.count', { n: rows.length })}</span>}>
      <div className="filters">
        <input type="search" aria-label={t('diag.search')} placeholder={t('diag.search')} value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} />
        <div className="segmented" role="group">
          <button type="button" aria-pressed={!only} onClick={() => setOnly(false)}>{t('diag.all')}</button>
          <button type="button" aria-pressed={only} onClick={() => setOnly(true)}>{t('diag.problems')}</button>
        </div>
      </div>
      {rows.length === 0 ? <p className="muted">{t(only && !words ? 'diag.allMatch' : 'diag.noMatch')}</p> : (
        <div className="table-wrap" tabIndex={0} onScroll={(e) => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight > el.scrollHeight - 200) setLimit((n) => Math.min(n + PAGE, rows.length + PAGE)); }}>
          <table>
            <thead><tr><th>{t('diag.control')}</th><th className="num">{t('diag.value')}</th><th>{t('diag.evidence')}</th></tr></thead>
            <tbody>
              {rows.slice(0, limit).map((c) => (
                <tr key={c.id}>
                  <td>{c.label[t.lang]}</td>
                  <td className="mono num">{c.value === null ? '–' : Number(c.value.toFixed(3))}{diverged.has(c.id) && <em> {t('diag.wanted', { v: Number(diverged.get(c.id)!.wanted.toFixed(3)) })}</em>}</td>
                  <td data-evidence={c.evidence}>{t(`evidence.${c.evidence}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
