import type { LogEntry, LogLevel } from './types.js';

const LIMIT = 300;

/** Tanılama ekranının olay kaydı. Dosyaya sürekli yazılmaz; bellek sınırı sabittir. */
export class EventLog {
  private readonly items: LogEntry[] = [];
  private nextId = 1;
  constructor(private readonly changed: () => void) {}

  add(level: LogLevel, code: string, detail: Record<string, string | number> = {}): void {
    const last = this.items.at(-1);
    // Arka arkaya aynı hata listeyi doldurmasın diye sayaca dönüştürülür.
    if (last && last.code === code && JSON.stringify(last.detail) === JSON.stringify(detail)) {
      last.count++;
      last.at = Date.now();
    } else {
      this.items.push({ id: this.nextId++, at: Date.now(), level, code, detail, count: 1 });
      if (this.items.length > LIMIT) this.items.shift();
    }
    this.changed();
  }
  list(): LogEntry[] { return this.items.map((e) => ({ ...e })); }
}
