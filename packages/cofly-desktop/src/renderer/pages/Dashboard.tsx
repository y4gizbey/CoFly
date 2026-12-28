import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { AircraftScene } from '../AircraftScene.js';
import { FlightControl } from '../FlightControl.js';
import { useApp } from '../context.js';
import { Button, Datum, StatusLine, type Signal } from '../ui.js';

export function Dashboard(): JSX.Element {
  const { state, t } = useApp();
  const { engine, settings } = state;
  const { presence, plan, sync } = engine;
  const live = engine.session !== null;
  const simSignal: Signal = presence.sim === 'ready' ? 'good' : presence.sim === 'offline' ? 'idle' : 'warn';
  const [syncText, syncSignal]: [string, Signal] = !live ? [t('status.syncIdle'), 'idle']
    : sync.replaying > 0 ? [t('status.syncReplay', { n: sync.replaying }), 'warn']
      : sync.diverged.length > 0 ? [t('status.syncDiverged', { n: sync.diverged.length }), 'warn'] : [t('status.syncOk'), 'good'];
  const remote = engine.quality[0]?.path;
  const [netText, netSignal]: [string, Signal] = !settings.internet && !settings.relayUrl ? [t('status.netOff'), 'idle']
    : remote === 'p2p' || remote === 'relay' ? [t('status.connected'), 'good']
      : engine.status === 'hosting' ? (engine.internet === 'ready' || engine.relayOnline ? [t('status.netReady'), 'good'] : [t('status.netConnecting'), 'warn'])
        : [t('status.netIdle'), 'idle'];
  return (
    <div className="dashboard">
      <AircraftScene lit={presence.sim === 'ready'} />
      <div className="headline">
        {plan ? (
          <h1 className="route-title"><span>{plan.origin}</span><span>{plan.destination}</span></h1>
        ) : <h1>{t(`phase.${presence.sim}`)}</h1>}
        <p>{plan ? [plan.callsign, plan.cruiseAltitudeFt && `FL${Math.round(plan.cruiseAltitudeFt / 100)}`, plan.distanceNm && `${plan.distanceNm} NM`].filter(Boolean).join('   ') : live && presence.sim === 'ready' ? t(engine.joinCode ? 'session.liveHint' : 'session.joinedHint') : t(`phase.${presence.sim}.hint`)}</p>
      </div>
      <div className="ops">
        <section aria-label={t('status.simulator')}>
          <h2>{t('status.simulator')}</h2>
          <dl>
            <StatusLine label="MSFS 2024" value={presence.paused ? t('status.paused') : t(presence.sim === 'offline' ? 'status.notConnected' : 'status.connected')} signal={presence.sim === 'offline' ? 'idle' : 'good'} />
            <StatusLine label={t('status.aircraft')} value={presence.aircraft?.title || t('status.none')} signal={simSignal} />
            <StatusLine label={t('status.sync')} value={syncText} signal={syncSignal} />
            <StatusLine label={t('status.net')} value={netText} signal={netSignal} />
          </dl>
        </section>
        <section aria-label={t('session.title')}><h2>{t('session.title')}</h2><SessionPanel /></section>
        <section aria-label={t('control.title')}>
          <h2>{t('control.title')}</h2>
          <FlightControl />
          <LinkSummary />
        </section>
      </div>
    </div>
  );
}

function LinkSummary(): JSX.Element | null {
  const { state, t } = useApp();
  const q = state.engine.quality[0];
  if (!q) return null;
  return (
    <dl className="link-summary">
      <Datum label={t('link.ping')} value={q.rttMs === null ? '–' : `${q.rttMs} ms`} />
      <Datum label={t('link.loss')} value={`%${q.lossPercent}`} />
      <Datum label={t('link.path')} value={q.path ? t(`link.${q.path}`) : '–'} />
    </dl>
  );
}

function SessionPanel(): JSX.Element {
  const { state, t, me, run } = useApp();
  const { status, joinCode, session } = state.engine;
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  if (status === 'idle' || status === 'opening' || (status === 'joining' && !session)) {
    const joining = status === 'joining';
    return (
      <div className="session-start">
        <Button tone="primary" busy={status === 'opening'} disabled={joining} onClick={() => void run(window.cofly.createSession())}>{t(status === 'opening' ? 'session.opening' : 'session.create')}</Button>
        <form onSubmit={(e) => { e.preventDefault(); void run(window.cofly.joinSession(code)); }}>
          <label htmlFor="join-code">{t('session.code')}</label>
          <div className="join-row">
            <input id="join-code" className="mono" value={code} placeholder="ABCD-EFG-HJKL" maxLength={16} autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            <Button type="submit" busy={joining} disabled={code.trim().length < 4 || status === 'opening'}>{t(joining ? 'session.joining' : 'session.join')}</Button>
          </div>
        </form>
        {!state.settings.internet && !state.settings.relayUrl && <p className="hint">{t('session.lanOnly')}</p>}
      </div>
    );
  }
  const copy = async (): Promise<void> => {
    if (!joinCode) return;
    await run(window.cofly.copyText(joinCode));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="session-live">
      {joinCode && (
        <div className="code-row">
          <output className="mono" aria-label={t('session.code')}>{joinCode}</output>
          <Button tone="quiet" aria-label={t(copied ? 'session.copied' : 'session.copy')} title={t(copied ? 'session.copied' : 'session.copy')} onClick={() => void copy()}>{copied ? <Check size={18} /> : <Copy size={18} />}</Button>
        </div>
      )}
      {status === 'reconnecting' && <p className="hint warn" role="status">{t('session.reconnecting')}</p>}
      <ul className="crew-list">
        {session?.crew.map((m) => (
          <li key={m.id}><span>{m.name}{m.id === me?.id && <i> {t('crew.you')}</i>}</span><span className="muted">{m.online ? t(`role.${m.role}`) : t('crew.offline')}</span></li>
        ))}
        {session?.crew.length === 1 && <li className="muted">{t('session.waiting')}</li>}
      </ul>
      <Button tone="danger" onClick={() => void run(window.cofly.leaveSession())}>{t(joinCode ? 'session.end' : 'session.leave')}</Button>
    </div>
  );
}
