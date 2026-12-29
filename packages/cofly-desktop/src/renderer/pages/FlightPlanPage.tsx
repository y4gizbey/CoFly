import { useState } from 'react';
import { AtcPanel } from '../AtcPanel.js';
import { useApp } from '../context.js';
import { Button, Datum, Section, TextField } from '../ui.js';

export function FlightPlanPage(): JSX.Element {
  const { state, t, run, save } = useApp();
  const { plan, planBy, session } = state.engine;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'waypoints' | 'ofp'>('waypoints');
  const importPlan = async (): Promise<void> => {
    setBusy(true);
    await run(window.cofly.importSimBrief());
    setBusy(false);
  };
  const weight = (v: number | null): string => (v === null ? '–' : `${Math.round(v).toLocaleString(t.lang)} ${plan?.weightUnit}`);
  return (
    <div className="page">
      <h1>{t('plan.title')}</h1>
      <div className="import-bar">
        <TextField label={t('plan.id')} hint={t('plan.idPrivate')} value={state.settings.simbriefId} error={error} maxLength={64} onCommit={(simbriefId) => void save({ simbriefId }).then(setError)} />
        <Button tone={plan ? 'plain' : 'primary'} busy={busy} disabled={!state.settings.simbriefId} onClick={() => void importPlan()}>{t(busy ? 'plan.importing' : plan ? 'plan.reimport' : 'plan.import')}</Button>
      </div>
      {plan && planBy && session && <p className="muted" role="status">{t('plan.by', { name: planBy })}</p>}
      {!plan ? (
        <div className="empty"><h2>{t('plan.empty')}</h2><p>{t('plan.emptyHint')}</p></div>
      ) : (
        <>
          <div className="route-strip">
            <div><strong>{plan.origin}</strong><span>{plan.originRunway && t('plan.runway', { rwy: plan.originRunway })}</span></div>
            <RouteLine points={plan.waypoints} />
            <div><strong>{plan.destination}</strong><span>{plan.destinationRunway && t('plan.runway', { rwy: plan.destinationRunway })}</span></div>
          </div>
          <dl className="data-grid">
            <Datum label={t('plan.flight')} value={`${plan.airline ?? ''}${plan.flightNumber ?? ''}` || '–'} />
            <Datum label={t('plan.callsign')} value={plan.callsign} />
            <Datum label={t('plan.aircraft')} value={[plan.aircraftIcao, plan.registration].filter(Boolean).join(' ') || '–'} />
            <Datum label={t('plan.alternate')} value={plan.alternate} />
            <Datum label={t('plan.sid')} value={plan.sid} />
            <Datum label={t('plan.star')} value={plan.star} />
            <Datum label={t('plan.cruise')} value={plan.cruiseAltitudeFt && `FL${Math.round(plan.cruiseAltitudeFt / 100)}`} />
            <Datum label={t('plan.ci')} value={plan.costIndex} />
            <Datum label={t('plan.distance')} value={plan.distanceNm && `${plan.distanceNm} NM`} />
            <Datum label={t('plan.ete')} value={plan.enrouteSeconds && t('app.minutes', { h: Math.floor(plan.enrouteSeconds / 3600), m: Math.round((plan.enrouteSeconds % 3600) / 60) })} />
            <Datum label={t('plan.block')} value={weight(plan.blockFuel)} />
            <Datum label={t('plan.landing')} value={weight(plan.landingFuel)} />
            <Datum label={t('plan.zfw')} value={weight(plan.zeroFuelWeight)} />
            <Datum label={t('plan.tow')} value={weight(plan.takeoffWeight)} />
            <Datum label={t('plan.payload')} value={weight(plan.payload)} />
            <Datum label={t('plan.airac')} value={plan.airac} />
          </dl>
          <div className="split">
            <Section title={t('plan.route')}><p className="mono route-text">{plan.route || '–'}</p></Section>
            <McduPanel />
          </div>
          <div className="tabs" role="tablist">
            {(['waypoints', 'ofp'] as const).map((v) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}>{t(`plan.${v}`)}</button>)}
          </div>
          {view === 'waypoints' ? (
            <div className="table-wrap" tabIndex={0}>
              <table>
                <thead><tr><th>{t('plan.wpt')}</th><th>{t('plan.airway')}</th><th className="num">{t('plan.altitude')}</th></tr></thead>
                <tbody>{plan.waypoints.map((w, i) => <tr key={i}><td className="mono">{w.ident}</td><td className="mono muted">{w.airway ?? '–'}</td><td className="mono num">{w.altitudeFt?.toLocaleString(t.lang) ?? '–'}</td></tr>)}</tbody>
              </table>
            </div>
          ) : plan.ofpText ? <pre className="ofp" tabIndex={0}>{plan.ofpText}</pre> : <p className="muted">{t('plan.noOfp')}</p>}
        </>
      )}
      <AtcPanel />
    </div>
  );
}

function McduPanel(): JSX.Element {
  const { state, t, run } = useApp();
  const { mcdu } = state;
  const typing = mcdu.status === 'typing';
  return (
    <Section title={t('mcdu.title')}>
      <p>{t('mcdu.explain')}</p>
      <p className="hint">{t('mcdu.limits')}</p>
      <div className="row" aria-live="polite">
        {typing ? <Button onClick={() => void run(window.cofly.cancelMcdu())}>{t('mcdu.stop')}</Button> : <Button tone="primary" onClick={() => void run(window.cofly.typeIntoMcdu())}>{t('mcdu.type')}</Button>}
        {typing && <><progress value={mcdu.done} max={mcdu.total} /><span className="muted">{t('mcdu.typing', { done: mcdu.done, total: mcdu.total })}</span></>}
        {mcdu.status === 'done' && <span className="ok">{t('mcdu.done')}</span>}
        {mcdu.status === 'failed' && <span className="hint error">{t.error(mcdu.code)}</span>}
      </div>
    </Section>
  );
}

/** Rotanın gerçek koordinatlarından çizilen küçük izi. */
function RouteLine({ points }: { points: { lat: number; lon: number }[] }): JSX.Element {
  if (points.length < 2) return <span className="route-line" />;
  const scale = Math.cos((points[0].lat * Math.PI) / 180);
  const first = points[0];
  // 180. meridyeni geçen rotalar kısa yoldan çizilir.
  const xy = points.map((p) => [((((p.lon - first.lon + 540) % 360) + 360) % 360 - 180) * scale, -(p.lat - first.lat)]);
  const [ex, ey] = xy[xy.length - 1];
  const angle = Math.atan2(ey, ex);
  const turned = xy.map(([x, y]) => [x * Math.cos(-angle) - y * Math.sin(-angle), x * Math.sin(-angle) + y * Math.cos(-angle)]);
  const length = Math.hypot(ex, ey) || 1;
  const place = ([x, y]: number[]): string => `${((x / length) * 560 + 20).toFixed(1)},${Math.max(4, Math.min(56, 30 + (y / length) * 560)).toFixed(1)}`;
  return (
    <svg className="route-line" viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={turned.map(place).join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
