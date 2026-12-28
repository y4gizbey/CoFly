import { randomBytes } from 'node:crypto';

/** new: uçak CoFly bağlıyken yüklendi. unknown: CoFly'dan önce yüklüydü. resumed: menüden aynı uçağa dönüldü. */
export type AircraftLoad = 'new' | 'unknown' | 'resumed';
export const KEY_LIMIT = 4000;

/**
 * Bu bilgisayardaki uçağın yüklendiğinden beri aldığı MCDU tuşları. Oturumdan uzun yaşar: oturum açılmadan
 * girilen plan da paylaşılabilsin, kopup dönen pilota aynı tuşlar ikinci kez basılmasın diye.
 */
export class KeyHistory {
  id = '';
  complete = false;
  keys: string[] = [];
  /** Alınmış ama uçağa henüz basılamamış tuşlar. */
  private carry: string[] = [];
  private source: { id: string; applied: number; pending: string[] } | null = null;

  constructor() { this.loaded('unknown'); }

  loaded(load: AircraftLoad): void {
    if (load === 'resumed') return;
    this.id = randomBytes(8).toString('hex');
    this.keys = [];
    this.carry = [];
    this.source = null;
    this.complete = load === 'new';
  }

  add(id: string): void {
    if (this.keys.length < KEY_LIMIT) this.keys.push(id);
    else this.complete = false;
  }

  // ---- Katılan taraf ----

  /** Kendi kokpitinde basıldı; host sıraya alana kadar bekleyen sayılır. */
  sent(id: string): void {
    this.add(id);
    this.source?.pending.push(id);
  }
  received(id: string, own: boolean): void {
    if (!this.source) return;
    this.source.applied++;
    if (own) this.source.pending.shift();
    else this.add(id);
  }
  /** Bağlantı veya uçak hazır değilken kuyrukta kalan tuşlar sonraki eşitlemede basılır. */
  postpone(ids: string[]): void { this.carry.push(...ids); }

  /** Host geçmişinden bu uçakta eksik kalan tuşları döndürür. */
  resume(id: string, journal: string[], hostComplete: boolean): string[] {
    let missing: string[];
    if (this.source?.id === id) {
      const { applied, pending } = this.source;
      missing = journal.slice(applied).filter((key) => {
        if (pending[0] !== key) return true;
        pending.shift();
        return false;
      });
      // Host'a ulaşmadan kaybolan tuşlar iki FMS'i ayırmıştır.
      if (pending.length > 0) this.complete = false;
    } else {
      if (this.keys.length > 0) this.complete = false;
      missing = journal;
    }
    for (const key of missing) this.add(key);
    const presses = [...this.carry, ...missing];
    this.carry = [];
    this.source = { id, applied: journal.length, pending: [] };
    this.complete &&= hostComplete;
    return presses;
  }
}
