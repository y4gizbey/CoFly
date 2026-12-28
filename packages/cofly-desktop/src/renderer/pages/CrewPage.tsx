import { Mic, MicOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Seat } from '@cofly/protocol';
import { FlightControl } from '../FlightControl.js';
import { useApp } from '../context.js';
import { Button, Section, keyName } from '../ui.js';

const SEATS: { seat: Seat; key: 'crew.seatLeft' | 'crew.seatRight' | 'crew.seatJump' }[] = [
  { seat: 'left', key: 'crew.seatLeft' }, { seat: 'right', key: 'crew.seatRight' }, { seat: 'jump', key: 'crew.seatJump' },
];

export function CrewPage(): JSX.Element {
  const { state, t, run, me } = useApp();
  const { session, presence } = state.engine;
  const crew = session?.crew ?? [];
  const mySeat = me?.seat ?? presence.seat;
  return (
    <div className="page">
      <h1>{t('crew.title')}</h1>
      {!session && <p className="lead">{t('crew.noSession')}</p>}
      <Section title={t('crew.seats')}>
        <div className="flightdeck">
          <svg viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true"><path d="M8 118 Q40 20 180 10 H420 Q560 20 592 118" /><path d="M96 62 Q150 38 300 36 Q450 38 504 62" /></svg>
          {SEATS.map(({ seat, key }) => {
            const occupants = crew.filter((m) => m.seat === seat && m.online);
            const mine = mySeat === seat;
            return (
              <div key={seat} className={`seat seat-${seat}`} data-mine={mine}>
                <h3>{t(key)}</h3>
                {occupants.length === 0 && <p className="muted">{mine ? t('crew.you') : t('crew.seatEmpty')}</p>}
                {occupants.map((m) => (
                  <div key={m.id} className="occupant">
                    <strong>{m.name}</strong><span className="muted">{t(`role.${m.role}`)}</span>
                    {session?.flying === m.id && <span className="flying">{t('crew.flying')}</span>}
                    {m.outside && <span className="muted">{t('crew.outside')}</span>}
                  </div>
                ))}
                {!mine && <Button disabled={presence.sim !== 'ready'} onClick={() => void run(window.cofly.setSeat(seat))}>{t('crew.sit')}</Button>}
              </div>
            );
          })}
        </div>
        <p className="hint">{t('crew.seatHint')}</p>
      </Section>
      <div className="split">
        <Section title={t('control.title')}><FlightControl /><p className="hint">{t('control.explain')}</p></Section>
        <Intercom />
      </div>
    </div>
  );
}

function Intercom(): JSX.Element {
  const { state, t, voice, others } = useApp();
  const { audio } = state.settings;
  if (!voice.active) return <Section title={t('voice.title')}><p className="muted">{t('voice.idle')}</p></Section>;
  const ptt = audio.mode === 'ptt';
  const status = voice.denied ? t('set.micDenied') : voice.muted ? t('voice.muted') : voice.transmitting ? t(ptt ? 'voice.talking' : 'voice.open')
    : t('voice.pttHint', { key: keyName(audio.pttKey), sim: audio.pttSim ? t('voice.pttSim', { key: audio.pttSim }) : '' });
  return (
    <Section title={t('voice.title')}>
      <div className="row">
        {ptt && (
          <Button tone={voice.transmitting ? 'primary' : 'plain'} disabled={voice.muted || voice.denied} aria-pressed={voice.transmitting}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); voice.setTalking(true); }} onPointerUp={() => voice.setTalking(false)} onPointerCancel={() => voice.setTalking(false)}
            onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) voice.setTalking(true); }} onKeyUp={() => voice.setTalking(false)} onBlur={() => voice.setTalking(false)}>{t('voice.talk')}</Button>
        )}
        <Button aria-pressed={voice.muted} onClick={() => voice.setMuted(!voice.muted)}>{voice.muted ? <MicOff size={18} /> : <Mic size={18} />}{t(voice.muted ? 'voice.unmute' : 'voice.mute')}</Button>
      </div>
      <LevelMeter />
      <p className={voice.denied ? 'hint error' : 'hint'} role="status">{status}</p>
      {others.map((m) => (
        <div key={m.id} className="volume">
          <label htmlFor={`vol-${m.index}`}>{m.name}</label>
          <input id={`vol-${m.index}`} type="range" min={0} max={2} step={0.05} value={voice.volumeOf(m.index)} aria-label={t('voice.volume', { name: m.name })} onChange={(e) => voice.setVolume(m.index, Number(e.target.value))} />
          <output className="mono">%{Math.round(voice.volumeOf(m.index) * 100)}</output>
        </div>
      ))}
    </Section>
  );
}

/** Seviye saniyede birçok kez değiştiği için React durumuna değil doğrudan öğeye yazılır. */
function LevelMeter(): JSX.Element {
  const { t, voice } = useApp();
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const timer = setInterval(() => { if (bar.current && !document.hidden) bar.current.style.transform = `scaleX(${voice.level.current.toFixed(2)})`; }, 100);
    return () => clearInterval(timer);
  }, [voice.level]);
  return <div className="meter" role="img" aria-label={t('voice.level')}><span ref={bar} /></div>;
}
