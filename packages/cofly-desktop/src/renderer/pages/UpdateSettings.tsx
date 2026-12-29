import { Fragment } from 'react';
import { useApp } from '../context.js';
import { Button } from '../ui.js';

const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(0);

export function UpdateSettings(): JSX.Element {
  const { state, t, run } = useApp();
  const { update, version } = state;
  const inSession = state.engine.status !== 'idle';
  const { phase } = update;
  const canCheck = ['idle', 'current', 'failed', 'checking'].includes(phase);
  const headline = {
    idle: t('update.idle'), checking: t('update.checking'), current: t('update.current'), available: t('update.available', { v: update.version ?? '' }),
    downloading: t('update.downloading', { v: update.version ?? '' }), verifying: t('update.verifying'), ready: t('update.ready', { v: update.version ?? '' }),
    installing: t('update.installing'), failed: t('update.failed'),
  }[phase];
  return (
    <>
      <p role="status"><strong>{headline}</strong> <span className="muted">{t('update.mine', { v: version })}</span></p>
      {update.error && <p className="hint error" role="alert">{t.error(update.error)}</p>}
      {update.installed && phase !== 'available' && <p className="ok">{t('update.installed', { v: update.installed })}</p>}
      {update.version && !update.compatible && <p className="hint warn">{t('update.incompatible')}</p>}
      {phase === 'downloading' && (
        <div className="row"><progress value={update.received} max={update.size} aria-label={headline} /><span className="muted mono">{t('update.progress', { done: mb(update.received), total: mb(update.size) })}</span></div>
      )}
      {phase === 'ready' && <p className="hint">{t(inSession ? 'update.inSession' : 'update.readyHint')} {update.signed === false && t('update.unsigned')}</p>}
      <div className="row">
        {canCheck && <Button busy={phase === 'checking'} onClick={() => void run(window.cofly.checkUpdate())}>{t('update.check')}</Button>}
        {phase === 'available' && <Button tone="primary" onClick={() => void run(window.cofly.downloadUpdate())}>{t('update.download', { n: mb(update.size) })}</Button>}
        {phase === 'downloading' && <Button onClick={() => void run(window.cofly.cancelUpdate())}>{t('control.cancel')}</Button>}
        {(phase === 'ready' || phase === 'installing') && <Button tone="primary" busy={phase === 'installing'} disabled={inSession} onClick={() => void run(window.cofly.installUpdate())}>{t('update.install')}</Button>}
        {update.page && <Button tone="quiet" onClick={() => window.open(update.page!)}>{t('update.page')}</Button>}
      </div>
      {update.version && update.notes && <><h3>{t('update.notes', { v: update.version })}</h3><Notes text={update.notes} /></>}
      <p className="hint">{t('update.policy')}</p>
    </>
  );
}

/** Sürüm notlarındaki başlık ve maddeleri gösterir; bağlantı ve HTML çalıştırılmaz, yalnızca metin olarak yazılır. */
function Notes({ text }: { text: string }): JSX.Element {
  const plain = (line: string): string => line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim();
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return (
    <div className="notes" tabIndex={0}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {/^#{1,6}\s/.test(line) ? <h4>{plain(line.replace(/^#+/, ''))}</h4> : /^\s*[-*]\s/.test(line) ? <p className="bullet">{plain(line.replace(/^\s*[-*]\s/, ''))}</p> : <p>{plain(line)}</p>}
        </Fragment>
      ))}
    </div>
  );
}
