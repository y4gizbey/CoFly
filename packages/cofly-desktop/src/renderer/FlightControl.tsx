import { useApp } from './context.js';
import { Button } from './ui.js';

/** Uçuş kontrolünün kimde olduğunu gösterir ve devrini yönetir. */
export function FlightControl(): JSX.Element {
  const { state, t, me, others } = useApp();
  const session = state.engine.session;
  if (!session || !me) return <p className="muted">{t('control.none')}</p>;
  const flying = session.crew.find((m) => m.id === session.flying);
  const mine = session.flying === me.id;
  const pending = session.transfer;
  const target = others.find((m) => m.online && m.role !== 'observer');
  const transfer = window.cofly.transfer;
  return (
    <div className="flight-control">
      <p className="control-holder" data-mine={mine}>{mine ? t('control.you') : t('control.other', { name: flying?.name ?? '?' })}</p>
      {pending?.from === me.id ? (
        <div className="row"><span className="muted">{t('control.waiting', { name: session.crew.find((m) => m.id === pending.to)?.name ?? '?' })}</span><Button onClick={() => void transfer('cancel', null)}>{t('control.cancel')}</Button></div>
      ) : mine ? (
        target ? <Button disabled={Boolean(pending)} onClick={() => void transfer('offer', target.id)}>{t('control.offerTo', { name: target.name })}</Button> : <p className="muted">{t('control.alone')}</p>
      ) : me.role !== 'observer' && <Button tone="primary" disabled={Boolean(pending)} onClick={() => void transfer('request', null)}>{t('control.request')}</Button>}
    </div>
  );
}

/** Karşı pilotun isteği her sayfada görünür; uçuş sırasında kaçırılmamalı. */
export function TransferPrompt(): JSX.Element | null {
  const { state, t, me } = useApp();
  const pending = state.engine.session?.transfer;
  if (!pending || !me || pending.to !== me.id) return null;
  const name = state.engine.session?.crew.find((m) => m.id === pending.from)?.name ?? '?';
  return (
    <div className="prompt" role="alertdialog" aria-label={t('control.title')}>
      <strong>{t(pending.kind === 'request' ? 'control.askRequest' : 'control.askOffer', { name })}</strong>
      <div className="row">
        <Button tone="primary" onClick={() => void window.cofly.transfer('accept', null)}>{t('control.accept')}</Button>
        <Button onClick={() => void window.cofly.transfer('decline', null)}>{t('control.decline')}</Button>
      </div>
    </div>
  );
}
