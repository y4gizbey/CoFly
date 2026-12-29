import type { ControlKind } from '@cofly/engine';

export type Datum =
  /** also: ikisinden biri 1 ise durum 1'dir. equals: değişken bu değerdeyken 1, değilken 0 okunur. */
  | { from: 'var'; name: string; unit: string; also?: string; equals?: number }
  | { from: 'input'; name: string }
  /** Yalnızca simülatör olayıyla duyulan basış. */
  | { from: 'event'; name: string }
  /** Gaz kolu. Uçak kolun yerini hiçbir değişkende vermez, okunan değer motorun aldığı komuttur; kol simülatör olaylarından izlenir. mode ve climb, kol henüz oynatılmamışken bulunduğu kademeyi verir. */
  | { from: 'lever'; engine: number; mode: string; climb: string };

export type Write =
  | { to: 'var'; name: string; unit: string }
  /** Uçağın kendi kokpit eventi (B-event). scale/offset, okunan değeri yazma ölçeğine çevirir. */
  /** nonZero: uçak 0'ı yok sayar; sıfır yerine en küçük adım yazılır. */
  | { to: 'input'; name: string; scale?: number; offset?: number; nonZero?: boolean }
  | { to: 'event'; name: string; encode?: 'plain' | 'bcd16' | 'kohlsman' | 'hertz' | 'position16k' | 'axis16k'; index?: number; /** Değer 0 iken gönderilecek olay. */ zero?: string }
  /** Değeri 1 yapılan, uçağın kendisinin sıfırladığı komut değişkeni. */
  | { to: 'pulse'; name: string }
  /** Hedef farklıysa düğmeye bir kez basar. */
  | { to: 'toggle'; name: string }
  | { to: 'toggleEvent'; name: string };

/**
 * verified: gerçek uçakta yazıldı; değer yerine oturdu veya uçak komutu işleyip değişkeni sıfırladı. readable: gerçek uçakta yalnızca okundu.
 * documented: SDK'da veya topluluk kaynağında var, gerçek uçakta denenmedi. failed: denendi, uçak uygulamadı.
 */
export type Evidence = 'verified' | 'readable' | 'documented' | 'failed';

export interface ControlDef {
  id: string;
  group: string;
  label: { en: string; tr: string };
  kind: ControlKind;
  epsilon: number;
  read: Datum;
  write: Write;
  /** Basışı ikinci bir yoldan bildiren kokpit eventi. */
  pressInput?: string;
  /** Koşul sağlanmıyorsa değer pilotun seçimi değildir; ne gönderilir ne yazılır. */
  gate?: { name: string; equals: number };
  /** Aynı değişken iki birim taşıyorsa bu kontrole ait aralık. Birim değişirken koşul ve değer ayrı anlarda gelebilir. */
  valid?: [min: number, max: number];
  /** Yerdeyken kilitli duran konum. Uçak yüklenirken geçici olarak görülen başka değerler pilotun seçimi sayılmaz. */
  lockedOnGround?: number;
  /** Aynı şeritteki tuşlar uçağa tek tek, basılış sırasıyla verilir; şeride bağlı durumlar tuşlar bitince karşılaştırılır. */
  lane?: string;
  evidence: Evidence;
  note?: string;
}

export interface UnsupportedControl { group: string; label: { en: string; tr: string }; reason: { en: string; tr: string } }

export interface AircraftProfile {
  id: string;
  name: string;
  matches(title: string, model: string): boolean;
  controls: ControlDef[];
  unsupported: UnsupportedControl[];
  /**
   * Uçağın A/THR'si etkinken her karede 1 yazdığı değişken. İzleyen uçakta 0'da tutulunca A/THR kopmaz, ışığı ve FMA yazısı kalır,
   * yalnızca motorlara komut vermez. Bırakılınca kaldığı yerden sürer.
   */
  autothrust?: { active: string; control: string };
}

type Extra = Partial<Pick<ControlDef, 'epsilon' | 'gate' | 'valid' | 'lockedOnGround' | 'note' | 'evidence' | 'pressInput' | 'lane'>>;
const lvar = (name: string): Datum & { from: 'var' } => ({ from: 'var', name: `L:${name}`, unit: 'number' });

/** Profil dosyalarını okunur tutan kısa kurucular. */
export const build = {
  /** Kokpit eventiyle yazılan, L-var ile okunan seçici. */
  selector: (id: string, group: string, en: string, tr: string, input: string, variable: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'state', epsilon: 0.01, read: lvar(variable), write: { to: 'input', name: input }, evidence: 'verified', ...x }),
  /** Hem okunması hem yazılması kokpit eventiyle yapılan seçici. */
  inputState: (id: string, group: string, en: string, tr: string, input: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'state', epsilon: 0.01, read: { from: 'input', name: input }, write: { to: 'input', name: input }, evidence: 'verified', ...x }),
  /** Doğrudan L-var ile okunup yazılan düğme. */
  button: (id: string, group: string, en: string, tr: string, variable: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'state', epsilon: 0.01, read: lvar(variable), write: { to: 'var', name: `L:${variable}`, unit: 'number' }, evidence: 'verified', ...x }),
  /** L-var ile okunan, uçağın dinlediği olayla veya düğmeyle yazılan durum. */
  eventState: (id: string, group: string, en: string, tr: string, variable: string, write: Write, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'state', epsilon: 0.01, read: lvar(variable), write, evidence: 'verified', ...x }),
  press: (id: string, group: string, en: string, tr: string, variable: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'press', epsilon: 0.5, read: lvar(variable), write: { to: 'pulse', name: `L:${variable}` }, evidence: 'verified', ...x }),
  key: (id: string, group: string, en: string, tr: string, variable: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'key', epsilon: 0.5, read: lvar(variable), write: { to: 'pulse', name: `L:${variable}` }, evidence: 'verified', ...x }),
  /** Uçuran taraftan izlenen, fark kalırsa düğmesine basılarak düzeltilen sonuç. */
  derived: (id: string, group: string, en: string, tr: string, variable: string, button: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'derived', epsilon: 0.5, read: lvar(variable), write: { to: 'toggle', name: `L:${button}` }, evidence: 'documented', ...x }),
  /** Pilotun gönderdiği simülatör olayını karşı uçakta aynen tekrarlayan basış. */
  eventPress: (id: string, group: string, en: string, tr: string, event: string, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind: 'press', epsilon: 0.5, read: { from: 'event', name: event }, write: { to: 'event', name: event }, evidence: 'verified', ...x }),
  simvar: (id: string, group: string, en: string, tr: string, kind: ControlKind, name: string, unit: string, write: Write | null, x: Extra = {}): ControlDef => ({
    id, group, label: { en, tr }, kind, epsilon: 0.01, read: { from: 'var', name, unit }, write: write ?? { to: 'var', name, unit }, evidence: 'documented', ...x }),
};
