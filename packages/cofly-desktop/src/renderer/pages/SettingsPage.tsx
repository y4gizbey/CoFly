import { useEffect, useId, useState } from 'react';
import { Heart } from 'lucide-react';
import { SPONSOR_URL, type CatalogInfo, type SettingsPatch, type VoiceEffect } from '../../shared/api.js';
import { useApp } from '../context.js';
import { useMicTest } from '../micTest.js';
import { Button, LevelBar, Section, Select, Switch, TextField, keyName } from '../ui.js';
import { UpdateSettings } from './UpdateSettings.js';

const SECTIONS = ['general', 'connection', 'audio', 'shortcuts', 'performance', 'simulator', 'aircraft', 'update', 'about'] as const;
const DEVELOPERS = ['Yağız Efe Ağcahan', 'Rahmi Çınar Sarı', 'Emir Kaya'];
export type SectionId = (typeof SECTIONS)[number];

export function SettingsPage({ section }: { section?: SectionId }): JSX.Element {
  const { t, state } = useApp();
  const [open, setOpen] = useState<SectionId>(section ?? 'general');
  return (
    <div className="page settings">
      <h1>{t('nav.settings')}</h1>
      <div className="settings-body">
        <nav aria-label={t('nav.settings')}>
          {SECTIONS.map((s) => <button key={s} type="button" aria-current={open === s ? 'true' : undefined} onClick={() => setOpen(s)}>{t(`set.${s}`)}</button>)}
          <span className="muted">{t('set.version', { v: state.version })}</span>
        </nav>
        <Section title={t(`set.${open}`)}><Body open={open} /></Section>
      </div>
    </div>
  );
}

function Body({ open }: { open: SectionId }): JSX.Element {
  const { state, t, save, run } = useApp();
  const s = state.settings;
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const commit = (field: string, patch: SettingsPatch): void => void save(patch).then((error) => setErrors((e) => ({ ...e, [field]: error })));
  switch (open) {
    case 'general': return (
      <>
        <TextField label={t('set.name')} hint={t('set.nameHint')} value={s.pilotName} maxLength={24} onCommit={(pilotName) => commit('name', { pilotName })} />
        <Select label={t('set.language')} value={s.language} options={[['system', t('set.langSystem')], ['en', 'English'], ['tr', 'Türkçe']]} onChange={(language) => commit('language', { language })} />
        <Switch label={t('set.autoSeat')} hint={t('set.autoSeatHint')} checked={s.autoSeat} onChange={(autoSeat) => commit('seat', { autoSeat })} />
        <Switch label={t('set.shareAtc')} hint={t('set.shareAtcHint')} checked={s.shareAtc} onChange={(shareAtc) => commit('atc', { shareAtc })} />
        <TextField label={t('set.marker')} hint={t('set.markerHint')} value={s.avatarModel} maxLength={128} onCommit={(avatarModel) => commit('marker', { avatarModel })} />
      </>
    );
    case 'connection': return (
      <>
        <Switch label={t('set.internet')} hint={t('set.internetHint')} checked={s.internet} onChange={(internet) => commit('internet', { internet })} />
        <TextField mono label={t('set.relay')} hint={t('set.relayHint')} value={s.relayUrl} error={errors.relay} placeholder="wss://" onCommit={(relayUrl) => commit('relay', { relayUrl })} />
        <Switch label={t('set.p2p')} hint={t('set.p2pHint')} checked={s.p2p} onChange={(p2p) => commit('p2p', { p2p })} />
      </>
    );
    case 'audio': return <AudioSettings commit={commit} />;
    case 'shortcuts': return (
      <>
        <KeyCapture value={s.audio.pttKey} onChange={(pttKey) => commit('key', { audio: { pttKey } })} />
        <TextField mono label={t('set.pttSim')} hint={t('set.pttSimHint')} value={s.audio.pttSim} error={errors.sim} maxLength={64} onCommit={(pttSim) => commit('sim', { audio: { pttSim } })} />
      </>
    );
    case 'performance': return <Select label={t('set.uiRate')} hint={t('set.uiRateHint')} value={s.uiRate} options={[[2, t('set.rate', { n: 2 })], [4, t('set.rate', { n: 4 })], [10, t('set.rate', { n: 10 })]]} onChange={(uiRate) => commit('rate', { uiRate })} />;
    case 'simulator': return (
      <>
        {state.sims.length === 0 && <p className="hint warn">{t('set.simNone')}</p>}
        <ul className="installs">
          {state.sims.map((sim) => <li key={sim.packages}><strong>{t(`set.edition.${sim.edition}`)}</strong><span className="mono path">{sim.packages}</span><span data-signal={sim.exists ? 'good' : 'warn'}>{t(sim.exists ? 'set.simOk' : 'set.simMissing')}</span></li>)}
        </ul>
        <Button onClick={() => void run(window.cofly.pickSimFolder())}>{t('set.pick')}</Button>
        <p className="hint">{t('set.simNote')}</p>
      </>
    );
    case 'aircraft': return <AircraftProfiles />;
    case 'update': return <UpdateSettings />;
    case 'about': return (
      <>
        <p><strong>CoFly</strong> <span className="muted">{t('set.version', { v: state.version })}</span></p>
        <h3>{t('about.developers')}</h3>
        <ul className="developers">{DEVELOPERS.map((name) => <li key={name}>{name}</li>)}</ul>
        <h3>{t('about.support')}</h3>
        <p className="hint">{t('about.supportHint')}</p>
        <Button className="support" onClick={() => window.open(SPONSOR_URL)}><Heart size={16} aria-hidden />Support CoFly</Button>
        <p className="hint">{t('about.notice')}</p>
      </>
    );
  }
}

function AudioSettings({ commit }: { commit(field: string, patch: SettingsPatch): void }): JSX.Element {
  const { state, t, voice } = useApp();
  const { audio } = state.settings;
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const read = (): void => void navigator.mediaDevices.enumerateDevices().then(setDevices);
    read();
    navigator.mediaDevices.addEventListener('devicechange', read);
    return () => navigator.mediaDevices.removeEventListener('devicechange', read);
  }, []);
  const choices = (kind: MediaDeviceKind): [string, string][] => [['default', t('set.default')],
    ...devices.filter((d) => d.kind === kind && !['default', 'communications', ''].includes(d.deviceId)).map((d): [string, string] => [d.deviceId, d.label || d.deviceId.slice(0, 12)])];
  return (
    <>
      {voice.denied && <p className="hint error">{t('set.micDenied')}</p>}
      <Select label={t('set.input')} value={audio.input} options={choices('audioinput')} onChange={(input) => commit('input', { audio: { input } })} />
      <Select label={t('set.output')} value={audio.output} options={choices('audiooutput')} onChange={(output) => commit('output', { audio: { output } })} />
      <Select label={t('set.voiceMode')} value={audio.mode} options={[['ptt', t('set.ptt')], ['open', t('set.open')]]} onChange={(mode) => commit('mode', { audio: { mode } })} />
      <Switch label={t('set.noise')} checked={audio.noiseSuppression} onChange={(noiseSuppression) => commit('noise', { audio: { noiseSuppression } })} />
      <Switch label={t('set.echo')} checked={audio.echoCancellation} onChange={(echoCancellation) => commit('echo', { audio: { echoCancellation } })} />
      <Switch label={t('set.gain')} checked={audio.autoGain} onChange={(autoGain) => commit('gain', { audio: { autoGain } })} />
      <VoiceCharacter commit={commit} />
    </>
  );
}

const EFFECTS: VoiceEffect[] = ['normal', 'intercom', 'radio'];
function VoiceCharacter({ commit }: { commit(field: string, patch: SettingsPatch): void }): JSX.Element {
  const { state, t } = useApp();
  const { audio } = state.settings;
  const mic = useMicTest(audio);
  const id = useId();
  const [level, setLevel] = useState(audio.effectLevel);
  useEffect(() => setLevel(audio.effectLevel), [audio.effectLevel]);
  const saveLevel = (): void => { if (level !== audio.effectLevel) commit('effectLevel', { audio: { effectLevel: level } }); };
  return (
    <>
      <h3>{t('fx.title')}</h3>
      <Select label={t('fx.mode')} hint={t(`fx.${audio.effect}Hint`)} value={audio.effect} options={EFFECTS.map((e): [VoiceEffect, string] => [e, t(`fx.${e}`)])} onChange={(effect) => commit('effect', { audio: { effect } })} />
      {audio.effect !== 'normal' && (
        <>
          <div className="field">
            <label htmlFor={id}>{t('fx.level')}</label>
            <div className="range"><input id={id} type="range" min={10} max={100} step={5} value={level} onChange={(e) => setLevel(Number(e.target.value))} onPointerUp={saveLevel} onKeyUp={saveLevel} onBlur={saveLevel} /><output className="mono" htmlFor={id}>%{level}</output></div>
          </div>
          <Switch label={t('fx.tones')} hint={t('fx.tonesHint')} checked={audio.pttTones} onChange={(pttTones) => commit('tones', { audio: { pttTones } })} />
        </>
      )}
      <div className="field">
        <span className="label">{t('fx.test')}</span>
        <div className="row">
          {mic.phase === 'idle' ? <Button onClick={mic.record}>{t('fx.record')}</Button> : <Button onClick={mic.stop}>{t('fx.stop')}</Button>}
          <Button disabled={!mic.recorded || mic.phase !== 'idle'} onClick={mic.play}>{t('fx.replay')}</Button>
        </div>
        {mic.phase === 'recording' && <LevelBar level={mic.level} label={t('voice.level')} />}
        <p className={mic.denied ? 'hint error' : 'hint'} role="status">{t(mic.denied ? 'set.micDenied' : mic.phase === 'recording' ? 'fx.recording' : mic.phase === 'playing' ? 'fx.playing' : 'fx.testHint')}</p>
      </div>
      <p className="hint">{t('fx.local')}</p>
    </>
  );
}

function KeyCapture({ value, onChange }: { value: string; onChange(code: string): void }): JSX.Element {
  const { t } = useApp();
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const capture = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      setListening(false);
      if (e.code && !['Escape', 'Tab', 'Enter'].includes(e.code)) onChange(e.code);
    };
    addEventListener('keydown', capture, true);
    return () => removeEventListener('keydown', capture, true);
  }, [listening, onChange]);
  return (
    <div className="field"><span className="label">{t('set.pttKey')}</span>
      <div className="row"><kbd>{listening ? t('set.pressKey') : keyName(value)}</kbd><Button aria-pressed={listening} onClick={() => setListening(!listening)}>{t(listening ? 'control.cancel' : 'set.change')}</Button></div>
    </div>
  );
}

function AircraftProfiles(): JSX.Element {
  const { state, t } = useApp();
  const [catalog, setCatalog] = useState<CatalogInfo | null>(null);
  const phase = state.engine.presence.sim;
  useEffect(() => void window.cofly.getCatalog().then(setCatalog), [phase]);
  if (!catalog) return <><p><strong>iniBuilds A320neo V2</strong> <span className="muted">{t('set.supported')}</span></p><p className="hint">{t('diag.noAircraft')}</p></>;
  return (
    <>
      <p><strong>{catalog.aircraft}</strong> <span className="muted">{t('set.controlsCount', { n: catalog.controls.length })}</span></p>
      <h3>{t('diag.unsupported')}</h3>
      <ul className="limits">{catalog.unsupported.map((u) => <li key={u.label.en}><strong>{u.label[t.lang]}</strong><span className="muted">{u.reason[t.lang]}</span></li>)}</ul>
    </>
  );
}
