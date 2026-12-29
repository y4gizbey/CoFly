import type { AtcStatus, ClearanceField, CrewMember } from '@cofly/protocol';
import { useApp } from './context.js';
import { Section, TextField } from './ui.js';

const FIELDS: { field: ClearanceField; mono: boolean; max: number }[] = [
  { field: 'atis', mono: true, max: 40 }, { field: 'runway', mono: true, max: 12 }, { field: 'squawk', mono: true, max: 4 }, { field: 'altitude', mono: true, max: 20 },
  { field: 'frequency', mono: true, max: 20 }, { field: 'route', mono: true, max: 200 }, { field: 'remarks', mono: false, max: 200 },
];
const STEPS = ['ifr', 'taxi', 'takeoff', 'landing'] as const;

/** Her pilotun kendi simülatöründeki ATC durumu ve iki pilotun ortak izin notları. */
export function AtcPanel(): JSX.Element {
  const { state, t, run, me } = useApp();
  const { session, clearance } = state.engine;
  if (!session) return <Section title={t('atc.title')}><p className="muted">{t('atc.idle')}</p></Section>;
  const pilots = session.crew.filter((m) => m.role !== 'observer' && m.online);
  const known = pilots.filter((m) => m.atc !== null);
  const differ = STEPS.some((s) => new Set(known.map((m) => m.atc![s])).size > 1) || new Set(known.map((m) => runwayOf(m.atc!))).size > 1;
  return (
    <Section title={t('atc.title')} aside={clearance && <span className="muted">{t('atc.by', { name: clearance.by })}</span>}>
      {differ && <p className="hint warn" role="status">{t('atc.differ')}</p>}
      <div className="table-wrap atc-status">
        <table>
          <thead><tr><th>{t('atc.pilot')}</th>{STEPS.map((s) => <th key={s}>{t(`atc.${s}`)}</th>)}<th>{t('atc.assigned')}</th></tr></thead>
          <tbody>{pilots.map((m) => <PilotRow key={m.id} member={m} />)}</tbody>
        </table>
      </div>
      <p className="hint">{t('atc.limits')}</p>
      <h3>{t('atc.notes')}</h3>
      <div className="clearance">
        {FIELDS.map(({ field, mono, max }) => (
          <TextField key={field} label={t(`atc.f.${field}`)} value={clearance?.fields[field] ?? ''} mono={mono} maxLength={max} disabled={me?.role === 'observer'}
            data-field={field} onCommit={(value) => void run(window.cofly.setClearance(field, value))} />
        ))}
      </div>
    </Section>
  );
}

function PilotRow({ member }: { member: CrewMember }): JSX.Element {
  const { t } = useApp();
  const { atc } = member;
  return (
    <tr>
      <td>{member.name}</td>
      {STEPS.map((s) => <td key={s} data-signal={atc?.[s] ? 'good' : undefined}>{atc ? t(atc[s] ? 'atc.yes' : 'atc.no') : '–'}</td>)}
      <td className="mono">{(atc && runwayOf(atc)) ?? '–'}</td>
    </tr>
  );
}
/** Simülatör pistin numarasını değil gerçek yönünü verir; sol/sağ ayrımı bilinmediği için derece gösterilir. */
const runwayOf = (atc: AtcStatus): string | null => (atc.runwayHeading === null ? null : `${String(Math.round(atc.runwayHeading) % 360).padStart(3, '0')}°`);
