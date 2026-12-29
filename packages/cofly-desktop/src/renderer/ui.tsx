import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

type Tone = 'primary' | 'plain' | 'quiet' | 'danger';
export function Button({ tone = 'plain', busy = false, children, ...rest }: { tone?: Tone; busy?: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>): JSX.Element {
  return <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy} className={`btn btn-${tone} ${rest.className ?? ''}`}>{children}</button>;
}

export type Signal = 'good' | 'warn' | 'bad' | 'idle';
export function StatusLine({ label, value, signal }: { label: string; value: string; signal: Signal }): JSX.Element {
  return <div className="status-line"><dt>{label}</dt><dd data-signal={signal}>{value}</dd></div>;
}
export function Datum({ label, value, signal }: { label: string; value: ReactNode; signal?: Signal }): JSX.Element {
  return <div className="datum"><dt>{label}</dt><dd data-signal={signal}>{value ?? '–'}</dd></div>;
}

export function Section({ title, aside, children, className = '' }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }): JSX.Element {
  const id = useId();
  return <section aria-labelledby={id} className={`section ${className}`}><header className="section-head"><h2 id={id}>{title}</h2>{aside}</header>{children}</section>;
}

/** Yazarken değil, alandan çıkınca veya Enter ile kaydedilen metin alanı. */
export function TextField({ label, hint, value, error, onCommit, mono, ...rest }: {
  label: string; hint?: string; value: string; error?: string | null; mono?: boolean; onCommit(value: string): void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>): JSX.Element {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (): void => { if (draft !== value) onCommit(draft.trim()); };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input {...rest} id={id} className={mono ? 'mono' : undefined} value={draft} spellCheck={false} autoComplete="off" aria-invalid={Boolean(error)} aria-describedby={hint || error ? `${id}-h` : undefined}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
      {(error || hint) && <p id={`${id}-h`} className={error ? 'hint error' : 'hint'}>{error || hint}</p>}
    </div>
  );
}
export function Select<T extends string | number>({ label, hint, value, options, onChange }: { label: string; hint?: string; value: T; options: [T, string][]; onChange(value: T): void }): JSX.Element {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} aria-describedby={hint ? `${id}-h` : undefined} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      {hint && <p id={`${id}-h`} className="hint">{hint}</p>}
    </div>
  );
}
export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange(checked: boolean): void }): JSX.Element {
  const id = useId();
  return (
    <div className="field switch">
      <div><label htmlFor={id}>{label}</label>{hint && <p id={`${id}-h`} className="hint">{hint}</p>}</div>
      <input id={id} type="checkbox" role="switch" checked={checked} aria-describedby={hint ? `${id}-h` : undefined} onChange={(e) => onChange(e.target.checked)} />
    </div>
  );
}
/** Seviye saniyede birçok kez değiştiği için React durumuna değil doğrudan öğeye yazılır. */
export function LevelBar({ level, label }: { level: { current: number }; label: string }): JSX.Element {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const timer = setInterval(() => { if (bar.current && !document.hidden) bar.current.style.transform = `scaleX(${level.current.toFixed(2)})`; }, 100);
    return () => clearInterval(timer);
  }, [level]);
  return <div className="meter" role="img" aria-label={label}><span ref={bar} /></div>;
}
export const keyName = (code: string): string => code.replace(/^Key|^Digit/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
