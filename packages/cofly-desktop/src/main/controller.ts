import { CoFlyEngine, EngineError, type EngineOptions } from '@cofly/engine';
import { MockTransport, SimAdapter, SimConnectTransport } from '@cofly/simbridge';
import { CLEARANCE_FIELDS, type ClearanceField, type Seat, type TransferAction } from '@cofly/protocol';
import type { AppState, CatalogInfo, McduImport, Result, Settings } from '../shared/api.js';
import { initPageFields, keySequence, typeKeys } from './mcduTyping.js';
import type { SettingsStore } from './settings.js';
import { SimBriefError, fetchFlightPlan } from './simbrief.js';
import { findSimInstalls } from './simPaths.js';
import type { Updater } from './updater.js';

const ok: Result = { ok: true, value: null };
const fail = (code: string): { ok: false; code: string } => ({ ok: false, code });

/** Arayüz isteklerini motor, simülatör ve SimBrief işlemlerine bağlar. Electron'a bağımlı değildir. */
export class Controller {
  readonly engine: CoFlyEngine;
  readonly sim: SimAdapter;
  private mcdu: McduImport = { status: 'idle' };
  private typing: AbortController | null = null;
  private sims: AppState['sims'];
  private seated: string | null = null;
  onChange: () => void = () => {};
  onPushToTalk: (down: boolean) => void = () => {};

  constructor(private readonly store: SettingsStore, private readonly info: { version: string; systemLanguage: 'en' | 'tr'; mock: boolean }, private readonly updater: Updater) {
    this.sim = new SimAdapter(info.mock ? new MockTransport() : new SimConnectTransport());
    const s = store.current;
    this.engine = new CoFlyEngine({ port: this.sim, appVersion: info.version, ...networkOf(s) });
    this.engine.onChange = () => {
      this.followSeat();
      this.onChange();
    };
    this.sim.external = {
      problem: (code, detail) => this.engine.log.add('warning', code, detail),
      pushToTalk: (down) => this.onPushToTalk(down),
    };
    this.sims = findSimInstalls(process.env, s.simPath);
    this.applySettings();
    this.sim.start();
  }

  private applySettings(): void {
    const s = this.store.current;
    this.engine.configure(networkOf(s));
    this.sim.avatarModel = s.avatarModel;
    this.sim.shareAtc = s.shareAtc;
    this.sim.bindPushToTalk(s.audio.mode === 'ptt' && s.audio.pttSim ? s.audio.pttSim : null);
  }

  /** Oturuma girişte koltuk bir kez role göre ayarlanır; sonrasında pilotun seçimine dokunulmaz. */
  private followSeat(): void {
    const { state } = this.engine;
    const me = state.session?.crew.find((m) => m.id === state.self);
    if (state.status === 'idle') this.seated = null;
    if (!me || state.presence.sim !== 'ready' || this.seated === me.id) return;
    this.seated = me.id;
    if (this.store.current.autoSeat) this.sim.setSeat(me.role === 'captain' ? 'left' : me.role === 'firstOfficer' ? 'right' : 'jump', true);
  }

  get state(): AppState {
    return { ...this.info, engine: this.engine.state, settings: this.store.current, sims: this.sims, mcdu: this.mcdu, update: this.updater.state };
  }

  async createSession(): Promise<Result<string>> {
    if (this.updater.state.phase === 'installing') return fail('update.closing');
    try { return { ok: true, value: await this.engine.createSession(this.store.current.pilotName) }; } catch (e) { return fail(codeOf(e)); }
  }
  async joinSession(code: unknown): Promise<Result> {
    if (typeof code !== 'string' || code.length > 64) return fail('join.badCode');
    if (this.updater.state.phase === 'installing') return fail('update.closing');
    try {
      await this.engine.joinSession(code, this.store.current.pilotName);
      return ok;
    } catch (e) {
      const code = codeOf(e);
      // Sürüm farkında çözüm güncellemedir; kullanıcı ayrıca aramak zorunda kalmasın.
      if (code.startsWith('join.version')) void this.updater.check(true);
      return fail(code);
    }
  }
  leaveSession(): Result {
    this.typing?.abort();
    this.engine.leave();
    return ok;
  }
  transfer(action: unknown, to: unknown): Result {
    if (!['request', 'offer', 'accept', 'decline', 'cancel'].includes(action as string) || (to !== null && typeof to !== 'string')) return fail('request.invalid');
    this.engine.transfer(action as TransferAction, to as string | null);
    return ok;
  }
  resync(): Result {
    this.engine.resync();
    return ok;
  }
  setClearance(field: unknown, value: unknown): Result {
    if (!CLEARANCE_FIELDS.includes(field as ClearanceField) || typeof value !== 'string' || value.length > 200) return fail('request.invalid');
    if (!this.engine.state.session) return fail('atc.noSession');
    this.engine.setClearance(field as ClearanceField, value, this.store.current.pilotName);
    return ok;
  }

  checkUpdate(): Result {
    void this.updater.check();
    return ok;
  }
  downloadUpdate(): Result {
    void this.updater.download();
    return ok;
  }
  cancelUpdate(): Result {
    this.updater.cancel();
    return ok;
  }
  /** Oturum açıkken kurulum başlatılmaz: uygulamanın kapanması diğer pilotu uçuşun ortasında bırakır. */
  async installUpdate(): Promise<Result> {
    if (this.engine.state.status !== 'idle') return fail('update.inSession');
    await this.updater.install();
    return ok;
  }

  setSeat(seat: unknown): Result {
    if (!['left', 'right', 'jump'].includes(seat as string)) return fail('request.invalid');
    this.sim.setSeat(seat as Seat, true);
    return ok;
  }

  async importSimBrief(): Promise<Result<AppState['engine']['plan'] & object>> {
    try {
      const plan = await fetchFlightPlan(this.store.current.simbriefId);
      const isNew = this.engine.sharePlan(plan, this.store.current.pilotName);
      this.engine.log.add('info', isNew ? 'simbrief.imported' : 'simbrief.unchanged', { origin: plan.origin, destination: plan.destination });
      return { ok: true, value: plan };
    } catch (e) {
      const code = e instanceof SimBriefError ? e.code : 'simbrief.invalid';
      this.engine.log.add('warning', code);
      return fail(code);
    }
  }

  typeIntoMcdu(): Result {
    const { plan, presence, session, self } = this.engine.state;
    if (!plan) return fail('mcdu.noPlan');
    if (presence.sim !== 'ready') return fail('mcdu.simNotReady');
    if (this.typing) return fail('mcdu.busy');
    const unit = session?.crew.find((m) => m.id === self)?.role === 'firstOfficer' ? 2 : 1;
    const keys = keySequence(initPageFields(plan));
    if (keys.some((k) => !this.sim.controls.has(`mcdu${unit}.${k}`))) return fail('mcdu.unsupported');
    const abort = new AbortController();
    this.typing = abort;
    this.setMcdu({ status: 'typing', done: 0, total: keys.length });
    void typeKeys(keys, (k) => this.sim.press(`mcdu${unit}.${k}`), (done) => this.setMcdu({ status: 'typing', done, total: keys.length }), abort.signal).then((complete) => {
      this.typing = null;
      this.setMcdu(complete ? { status: 'done' } : { status: 'failed', code: 'mcdu.cancelled' });
      this.engine.log.add(complete ? 'info' : 'warning', complete ? 'mcdu.typed' : 'mcdu.cancelled');
    });
    return ok;
  }
  cancelMcdu(): Result {
    this.typing?.abort();
    return ok;
  }
  private setMcdu(mcdu: McduImport): void {
    this.mcdu = mcdu;
    this.onChange();
  }

  updateSettings(patch: unknown): Result {
    const rejected = this.store.update(patch);
    this.sims = findSimInstalls(process.env, this.store.current.simPath);
    this.applySettings();
    this.onChange();
    return rejected.length ? fail(rejected.includes('relayUrl') ? 'settings.relayUrl' : rejected.includes('simbriefId') ? 'settings.simbriefId' : 'settings.invalid') : ok;
  }

  get catalog(): CatalogInfo | null {
    const profile = this.sim.activeProfile;
    return profile && {
      aircraft: profile.name, unsupported: profile.unsupported,
      controls: profile.controls.map((c) => ({ id: c.id, group: c.group, label: c.label, kind: c.kind, evidence: c.evidence, value: this.sim.read(c.id) ?? null })),
    };
  }

  /** Paylaşılabilecek tanılama raporu; hesap bilgisi, katılma kodu ve dosya yolu içermez. */
  get report(): string {
    const { engine, settings, version } = this.state;
    const { joinCode: _code, plan, session, ...rest } = engine;
    return JSON.stringify({
      version, createdAt: new Date().toISOString(), engine: { ...rest, hasPlan: plan !== null, crew: session?.crew.map((m) => ({ ...m, name: m.role })) ?? [] },
      settings: { internet: settings.internet, relayConfigured: settings.relayUrl !== '', p2p: settings.p2p, audioMode: settings.audio.mode, uiRate: settings.uiRate },
      events: this.engine.events().map(({ detail: { name: _name, ...detail }, ...event }) => ({ ...event, detail })), catalog: this.catalog,
    }, null, 2);
  }

  dispose(): void {
    this.typing?.abort();
    this.updater.dispose();
    this.engine.dispose();
    this.sim.stop();
  }
}

const networkOf = (s: Settings): Pick<EngineOptions, 'relayUrl' | 'p2p' | 'internet'> => ({ relayUrl: s.relayUrl || null, p2p: s.p2p, internet: s.internet ? {} : null });
const codeOf = (e: unknown): string => (e instanceof EngineError ? e.code : 'internal');
