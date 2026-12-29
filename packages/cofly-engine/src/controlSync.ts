import type { ControlValue, Presence } from '@cofly/protocol';
import type { ControlMeta, SimPort } from './port.js';

const CONVERGE_MS = 600;
const MAX_ATTEMPTS = 3;
const PRESS_ECHO_MS = 350;
const PRESS_GAP_MS = 150;
const KEY_GAP_MS = 130;
/** Son tuştan sonra MCDU sayfasının oturması için beklenen süre. */
const LANE_SETTLE_MS = 900;
const AXIS_SEND_MS = 40;
const AXIS_SETTLE_MS = 200;
const AXIS_GIVE_UP_MS = 2500;
const DERIVED_SETTLE_MS = 900;
const DERIVED_RETRY_MS = 1800;
const DERIVED_FLUSH_MS = 100;

export interface ControlUplink {
  set(id: string, value: number, n: number): void;
  press(id: string): void;
  /** Oturumla eşitlenmediği anda basılan MCDU tuşu. */
  missedKey(id: string): void;
  /** false: o an karşı pilot oynatıyor, değer sıraya alınmadı. Katılan taraf sonucu host'un yanıtından öğrenir. */
  axis(id: string, value: number, n: number, settled: boolean): boolean;
  derived(values: [string, number][]): void;
}
interface PendingWrite { target: number; attempts: number; deadline: number }
interface AxisOut { value: number; sentAt: number; movedAt: number }
interface Derived { value: number; differsSince: number | null; lastTry: number; attempts: number }

/**
 * Yerel kokpit ile oturum arasındaki eşitleme. Yankı, zaman penceresiyle değil beklenen değerle
 * ayıklanır: kokpitte okunan değer oturumda bilinen değere eşitse yeni bir bilgi yoktur.
 */
export class ControlSync {
  private readonly known = new Map<string, number>();
  private readonly revisions = new Map<string, number>();
  private readonly writes = new Map<string, PendingWrite>();
  private readonly unconfirmed = new Map<string, number>();
  private readonly pressEcho = new Map<string, number>();
  private readonly pressQueue: string[] = [];
  /** Tuşları süren şeritler: until dolunca, son tuşu basan taraf hangisiyse onun durumu geçerli olur. */
  private readonly lanes = new Map<string, { until: number; led: boolean }>();
  private readonly axisOut = new Map<string, AxisOut>();
  /** Katılanın gönderdiği, host sırasındaki yeri henüz bilinmeyen son kol değeri. */
  private readonly axisSent = new Map<string, number>();
  private readonly axisIn = new Map<string, { target: number; holdUntil: number; since: number }>();
  private readonly axisSeen = new Map<string, number>();
  private readonly derivedIn = new Map<string, Derived>();
  private readonly derivedOut = new Map<string, number>();
  private counter = 0;
  private nextPressAt = 0;
  private lastPressAt = -Infinity;
  private lastFlush = 0;
  private flying = false;
  /** Yazılan değeri kabul etmeyen kontroller; tanılama ekranında gösterilir. */
  readonly diverged = new Map<string, { wanted: number; actual: number }>();
  active = false;

  constructor(
    private readonly port: SimPort,
    private readonly self: () => string,
    private readonly up: ControlUplink,
    private readonly now: () => number,
    /** Komutların sırasını bu taraf mı belirliyor (host). */
    private readonly orders: boolean,
    private readonly presenceOf: (member: string) => Presence | undefined = () => undefined,
  ) {}

  /** Yerel kokpitin o anki durumunu oturumun başlangıç durumu olarak alır. */
  adoptLocal(): void {
    const waiting = [...this.pressQueue];
    this.reset();
    this.pressQueue.push(...waiting);
    for (const meta of this.port.controls.values()) {
      const value = this.port.read(meta.id);
      if (value !== undefined && meta.kind !== 'press' && meta.kind !== 'key') this.known.set(meta.id, value);
    }
    this.active = true;
  }

  reset(): void {
    for (const map of [this.known, this.revisions, this.writes, this.unconfirmed, this.axisOut, this.axisSent, this.axisIn,
      this.axisSeen, this.derivedIn, this.derivedOut, this.diverged, this.lanes]) map.clear();
    this.pressQueue.length = 0;
    this.active = false;
  }

  setFlying(flying: boolean): void {
    if (this.flying === flying) return;
    this.flying = flying;
    this.derivedIn.clear();
    if (!flying) return;
    for (const meta of this.port.controls.values()) {
      const value = meta.kind === 'derived' ? this.port.read(meta.id) : undefined;
      if (value !== undefined) this.derivedOut.set(meta.id, value);
    }
  }

  values(revisionOf: (id: string) => number): ControlValue[] {
    const out: ControlValue[] = [];
    for (const meta of this.port.controls.values()) {
      if (meta.kind === 'press' || meta.kind === 'key') continue;
      const value = meta.kind === 'derived' && !this.flying ? this.derivedIn.get(meta.id)?.value ?? this.port.read(meta.id) : this.known.get(meta.id) ?? this.port.read(meta.id);
      if (value !== undefined) out.push([meta.id, value, revisionOf(meta.id)]);
    }
    return out;
  }

  // ---- Yerel kokpitten gelenler ----

  localChange(id: string, value: number): void {
    const meta = this.port.controls.get(id);
    if (!meta || !this.active) return;
    if (meta.kind === 'state') this.localState(meta, value);
    else if (meta.kind === 'axis') this.localAxis(meta, value);
    else if (meta.kind === 'derived') {
      this.known.set(id, value);
      if (this.flying) this.derivedOut.set(id, value);
    }
  }

  private localState(meta: ControlMeta, value: number): void {
    // Tuşlar aktarılırken geçilen ara sayfalar pilotun seçimi değildir.
    if (meta.lane && this.lanes.has(meta.lane)) return;
    const pending = this.writes.get(meta.id);
    if (pending) {
      if (near(value, pending.target, meta)) this.writes.delete(meta.id);
      return;
    }
    if (near(value, this.known.get(meta.id), meta)) return;
    this.known.set(meta.id, value);
    this.diverged.delete(meta.id);
    const n = ++this.counter;
    this.unconfirmed.set(meta.id, n);
    this.up.set(meta.id, value, n);
  }

  private localAxis(meta: ControlMeta, value: number): void {
    const incoming = this.axisIn.get(meta.id);
    if (incoming && this.now() < incoming.holdUntil) return;
    if (near(value, this.known.get(meta.id), meta)) return;
    this.known.set(meta.id, value);
    const out = this.axisOut.get(meta.id) ?? { value, sentAt: -Infinity, movedAt: 0 };
    out.value = value;
    out.movedAt = this.now();
    this.axisOut.set(meta.id, out);
    if (this.now() - out.sentAt >= AXIS_SEND_MS) this.sendAxis(meta.id, out, false);
  }

  private sendAxis(id: string, out: AxisOut, settled: boolean): boolean {
    out.sentAt = this.now();
    const n = ++this.counter;
    if (!this.orders) this.axisSent.set(id, n);
    return this.up.axis(id, out.value, n, settled);
  }

  localPress(id: string): void {
    const meta = this.port.controls.get(id);
    if (!meta || (meta.kind !== 'press' && meta.kind !== 'key')) return;
    if (meta.kind === 'press' && this.now() < (this.pressEcho.get(id) ?? -Infinity)) return;
    if (!this.active) {
      if (meta.kind === 'key') this.up.missedKey(id);
      return;
    }
    this.lastPressAt = this.now();
    const lane = meta.lane ? this.lanes.get(meta.lane) : undefined;
    if (lane) Object.assign(lane, { until: this.now() + LANE_SETTLE_MS, led: true });
    this.up.press(id);
  }

  // ---- Oturumdan gelenler ----

  remoteSet(id: string, value: number, rev: number, by: string, n: number): void {
    const meta = this.port.controls.get(id);
    if (!meta || meta.kind !== 'state' || !this.active) return;
    if (rev <= (this.revisions.get(id) ?? 0)) return;
    this.revisions.set(id, rev);
    const waiting = this.unconfirmed.get(id);
    if (by === this.self()) {
      if (waiting === n) this.unconfirmed.delete(id);
      return;
    }
    // Henüz onaylanmamış yerel değişiklik host sırasında bundan sonra geleceği için kazanır.
    if (waiting === undefined) this.apply(meta, value);
  }

  private apply(meta: ControlMeta, value: number): void {
    this.known.set(meta.id, value);
    this.diverged.delete(meta.id);
    if (meta.lane && this.lanes.has(meta.lane)) return;
    if (near(this.port.read(meta.id), value, meta)) {
      this.writes.delete(meta.id);
      return;
    }
    this.writes.set(meta.id, { target: value, attempts: 1, deadline: this.now() + CONVERGE_MS });
    this.port.write(meta.id, value);
  }

  remotePress(id: string, by: string): void {
    const kind = this.port.controls.get(id)?.kind;
    if (!this.active || by === this.self() || (kind !== 'press' && kind !== 'key')) return;
    if (kind === 'press' && !this.port.mayPress(id, this.presenceOf(by))) return;
    this.enqueue(id);
  }

  private enqueue(id: string): void {
    this.pressQueue.push(id);
    const lane = this.port.controls.get(id)?.lane;
    if (lane) this.lanes.set(lane, { until: this.now() + LANE_SETTLE_MS, led: false });
  }

  remoteAxis(id: string, value: number, by: string, n: number): void {
    const meta = this.port.controls.get(id);
    if (!meta || meta.kind !== 'axis' || !this.active) return;
    if (by === this.self()) {
      // Kendi son değerimiz host sırasında en sona geldi. Arada karşının daha eski değeri uygulandıysa geri alınır.
      if (this.axisSent.get(id) === n && !near(value, this.known.get(id), meta)) this.steer(id, value);
      return;
    }
    const key = `${by}/${id}`;
    // Aynı n iki kez gelebilir: hızlı hattan gelen örnek ve güvenilir hattan gelen son değer.
    if (n < (this.axisSeen.get(key) ?? 0)) return;
    this.axisSeen.set(key, n);
    // Katılan, bekleyen kendi hareketini silmez; hangisinin sonra geldiğine host karar verir.
    if (this.orders) this.axisOut.delete(id);
    // Zaten uygulanmış değerin tekrarı, pilotun hemen ardından yaptığı hareketi bastırmamalı.
    if (near(value, this.known.get(id), meta) && near(value, this.port.read(id), meta)) return;
    this.steer(id, value);
  }

  private steer(id: string, value: number): void {
    this.known.set(id, value);
    this.diverged.delete(id);
    this.axisIn.set(id, { target: value, holdUntil: this.now() + AXIS_SETTLE_MS * 2, since: this.now() });
  }

  remoteDerived(values: [string, number][]): void {
    if (!this.active || this.flying) return;
    for (const [id, value] of values) {
      if (this.port.controls.get(id)?.kind !== 'derived') continue;
      this.derivedIn.set(id, { value, differsSince: null, lastTry: -Infinity, attempts: 0 });
      this.diverged.delete(id);
    }
  }

  applySnapshot(values: ControlValue[], journal: string[]): void {
    this.reset();
    this.active = true;
    for (const key of journal) this.enqueue(key);
    const byId = new Map(values.map((v) => [v[0], v]));
    // Katalog sırası kullanılır: elektrik, hidrolik gibi kaynaklar onlara bağlı düğmelerden önce gelir.
    for (const meta of this.port.controls.values()) {
      const entry = byId.get(meta.id);
      if (!entry) continue;
      this.revisions.set(meta.id, entry[2]);
      if (meta.kind === 'state') this.apply(meta, entry[1]);
      else if (meta.kind === 'axis') {
        this.known.set(meta.id, entry[1]);
        this.axisIn.set(meta.id, { target: entry[1], holdUntil: this.now() + AXIS_SETTLE_MS * 2, since: this.now() });
      } else if (meta.kind === 'derived') this.remoteDerived([[meta.id, entry[1]]]);
    }
  }

  /** Basılmayı bekleyen MCDU tuşlarını kuyruktan alır. */
  takeWaitingKeys(): string[] {
    const keys = this.pressQueue.filter((id) => this.port.controls.get(id)?.kind === 'key');
    this.pressQueue.length = 0;
    return keys;
  }

  get replaying(): number { return this.pressQueue.length; }

  tick(): void {
    if (!this.active) return;
    const now = this.now();
    this.tickPresses(now);
    this.tickLanes(now);
    this.tickWrites(now);
    this.tickAxes(now);
    if (this.flying) this.flushDerived(now);
    else this.reconcileDerived(now);
  }

  private tickPresses(now: number): void {
    if (this.pressQueue.length === 0 || now < this.nextPressAt) return;
    const id = this.pressQueue.shift()!;
    this.nextPressAt = now + (this.port.controls.get(id)?.kind === 'key' ? KEY_GAP_MS : PRESS_GAP_MS / 3);
    this.pressEcho.set(id, now + PRESS_ECHO_MS);
    this.lastPressAt = now;
    this.port.press(id);
  }

  /** Şerit durulunca sayfalar karşılaştırılır; iki uçağın MCDU'su farklı sayfada kalırsa sonraki tuşlar yanlış alana yazılırdı. */
  private tickLanes(now: number): void {
    if (this.lanes.size === 0) return;
    for (const id of this.pressQueue) {
      const lane = this.lanes.get(this.port.controls.get(id)?.lane ?? '');
      if (lane) lane.until = now + LANE_SETTLE_MS;
    }
    for (const [id, lane] of this.lanes) {
      if (this.port.isBusy(id)) lane.until = now + LANE_SETTLE_MS;
      if (now < lane.until) continue;
      this.lanes.delete(id);
      for (const meta of this.port.controls.values()) {
        if (meta.lane !== id || meta.kind !== 'state') continue;
        const value = lane.led ? this.port.read(meta.id) : this.known.get(meta.id);
        if (value === undefined) continue;
        if (lane.led) this.localState(meta, value);
        else this.apply(meta, value);
      }
    }
  }

  private tickWrites(now: number): void {
    for (const [id, pending] of this.writes) {
      const meta = this.port.controls.get(id)!;
      const actual = this.port.read(id);
      if (near(actual, pending.target, meta)) {
        this.writes.delete(id);
      } else if (now >= pending.deadline) {
        if (pending.attempts < MAX_ATTEMPTS) {
          pending.attempts++;
          pending.deadline = now + CONVERGE_MS;
          this.port.write(id, pending.target);
        } else {
          // Uçak değeri kabul etmiyor. Gerçek değer bilinen değer yapılır ki karşı tarafa geri yazılmasın.
          this.writes.delete(id);
          if (actual !== undefined) this.known.set(id, actual);
          this.diverged.set(id, { wanted: pending.target, actual: actual ?? Number.NaN });
        }
      }
    }
  }

  private tickAxes(now: number): void {
    for (const [id, out] of this.axisOut) {
      if (now - out.movedAt >= AXIS_SETTLE_MS) {
        if (this.sendAxis(id, out, true)) this.axisOut.delete(id);
      } else if (out.sentAt < out.movedAt && now - out.sentAt >= AXIS_SEND_MS) this.sendAxis(id, out, false);
    }
    for (const [id, incoming] of this.axisIn) {
      const meta = this.port.controls.get(id)!;
      const actual = this.port.read(id);
      if (actual === undefined) {
        // Yerel kol henüz oynatılmadığı için yeri bilinmiyor; ilk hedef doğrudan yazılır.
        this.port.write(id, incoming.target);
        if (now >= incoming.holdUntil) this.axisIn.delete(id);
        continue;
      }
      const gap = incoming.target - actual;
      if (now - incoming.since > AXIS_GIVE_UP_MS && Math.abs(gap) > meta.epsilon) {
        this.axisIn.delete(id);
        this.known.set(id, actual);
        this.diverged.set(id, { wanted: incoming.target, actual });
        continue;
      }
      if (Math.abs(gap) <= meta.epsilon) {
        if (now >= incoming.holdUntil) this.axisIn.delete(id);
        continue;
      }
      // Küçük adımlar doğrudan, büyük farklar yumuşatılarak yazılır; kol sıçramadan hedefe gider.
      this.port.write(id, Math.abs(gap) <= meta.epsilon * 4 ? incoming.target : actual + gap * 0.45);
      incoming.holdUntil = Math.max(incoming.holdUntil, now + 100);
    }
  }

  private flushDerived(now: number): void {
    if (this.derivedOut.size === 0 || now - this.lastFlush < DERIVED_FLUSH_MS) return;
    this.lastFlush = now;
    this.up.derived([...this.derivedOut]);
    this.derivedOut.clear();
  }

  private reconcileDerived(now: number): void {
    // Az önce basılan düğmenin etkisi oturmadan yapılan düzeltme aynı düğmeye ikinci kez basmak olur.
    if (now - this.lastPressAt < DERIVED_SETTLE_MS || this.pressQueue.length > 0) return;
    let toPress: [string, Derived] | null = null;
    for (const [id, d] of this.derivedIn) {
      const meta = this.port.controls.get(id)!;
      const actual = this.port.read(id);
      if (actual === undefined || near(actual, d.value, meta)) {
        d.differsSince = null;
        d.attempts = 0;
        this.diverged.delete(id);
        continue;
      }
      d.differsSince ??= now;
      if (now - d.differsSince < DERIVED_SETTLE_MS || now - d.lastTry < DERIVED_RETRY_MS) continue;
      if (d.attempts >= MAX_ATTEMPTS) {
        this.diverged.set(id, { wanted: d.value, actual });
        continue;
      }
      if (meta.byButton) {
        // Bir otopiloti devreye almak diğerini kendiliğinden ayırabilir. Aynı anda tek düğmeye, önce devreye alınacak olana basılır.
        if (!toPress || (d.value >= 0.5 && toPress[1].value < 0.5)) toPress = [id, d];
      } else this.correct(id, d, now);
    }
    if (!toPress) return;
    this.lastPressAt = now;
    this.correct(toPress[0], toPress[1], now);
  }

  private correct(id: string, d: Derived, now: number): void {
    d.attempts++;
    d.lastTry = now;
    this.port.write(id, d.value);
  }
}

const near = (a: number | undefined, b: number | undefined, meta: ControlMeta): boolean =>
  a !== undefined && b !== undefined && Math.abs(a - b) <= meta.epsilon;
