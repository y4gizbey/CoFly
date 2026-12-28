import type { CockpitEvent, SimValue } from './types.js';

interface RemoteWriteRecord {
  value: SimValue;
  appliedAtMs: number;
  originId: string;
  seq: number;
}

export interface EchoGuardOptions {
  /** Uzak yazmadan sonra echo bastırma penceresi (ms). Varsayılan: 350ms */
  suppressionWindowMs?: number;
  /** Sayısal karşılaştırma toleransı. Varsayılan: 1e-4 */
  numericEpsilon?: number;
}

/**
 * CoFly Echo Loop Koruma Motoru
 *
 * İki yönlü kokpit senkronizasyonunda düğmeye basıldığında iki istemcinin
 * aynı olayı sonsuz döngüde birbirine geri yollamasını (echo loop) engeller.
 *
 * - Her olayda originId ve monotonik sıra numarası (seq) kontrolü yapar.
 * - Uzak taraftan simülatöre yazılan değerleri kısa bir bastırma penceresiyle takip eder.
 * - Yerel kullanıcı aynı değişkeni farklı bir değere değiştirirse (tolerans dışı),
 *   değişikliği yutmadan anında iletir.
 */
export class EchoLoopGuard {
  private readonly localClientId: string;
  private readonly suppressionWindowMs: number;
  private readonly numericEpsilon: number;
  private readonly recentRemoteWrites = new Map<string, RemoteWriteRecord>();
  private readonly lastSeenSeqByOrigin = new Map<string, number>();
  private suppressedCount = 0;

  constructor(localClientId: string, options: EchoGuardOptions = {}) {
    this.localClientId = localClientId;
    this.suppressionWindowMs = options.suppressionWindowMs ?? 350;
    this.numericEpsilon = options.numericEpsilon ?? 1e-4;
  }

  /**
   * Uzaktan gelen bir olayı kabul edip etmeyeceğine karar verir.
   * Kendi ürettiğimiz veya sırası geçmiş (stale) paketleri reddeder.
   */
  public shouldAcceptRemoteEvent(event: CockpitEvent, nowMs: number = Date.now()): boolean {
    if (event.originId === this.localClientId) {
      this.suppressedCount++;
      return false;
    }

    const lastSeq = this.lastSeenSeqByOrigin.get(event.originId) ?? -1;
    if (event.seq <= lastSeq) {
      this.suppressedCount++;
      return false;
    }

    this.lastSeenSeqByOrigin.set(event.originId, event.seq);
    this.recentRemoteWrites.set(event.varName, {
      value: event.value,
      appliedAtMs: nowMs,
      originId: event.originId,
      seq: event.seq,
    });

    return true;
  }

  /**
   * Simülatörden okunan yerel bir değişikliğin ağa yayınlanıp yayınlanmayacağını belirler.
   * Eğer bu değişiklik az önce uzak istemciden uyguladığımız değerin geri yansımasıysa (echo),
   * false döner ve döngüyü kırar.
   */
  public shouldBroadcastLocalChange(
    varName: string,
    newValue: SimValue,
    nowMs: number = Date.now()
  ): boolean {
    const record = this.recentRemoteWrites.get(varName);
    if (!record) {
      return true;
    }

    const elapsed = nowMs - record.appliedAtMs;
    if (elapsed > this.suppressionWindowMs) {
      this.recentRemoteWrites.delete(varName);
      return true;
    }

    if (this.valuesEqual(record.value, newValue)) {
      this.suppressedCount++;
      return false;
    }

    // Kullanıcı aktif olarak farklı bir değere çevirdi: bastırma kaydını temizle ve yayınla.
    this.recentRemoteWrites.delete(varName);
    return true;
  }

  public getSuppressedCount(): number {
    return this.suppressedCount;
  }

  public reset(): void {
    this.recentRemoteWrites.clear();
    this.lastSeenSeqByOrigin.clear();
    this.suppressedCount = 0;
  }

  private valuesEqual(a: SimValue, b: SimValue): boolean {
    if (typeof a === 'number' && typeof b === 'number') {
      return Math.abs(a - b) <= this.numericEpsilon;
    }
    return a === b;
  }
}
