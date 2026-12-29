import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

// Çalma düğümünün kendisi sınanır; tarayıcıya ait yalnızca üç ad dışarıdan verilir.
const RATE = 48_000;
interface Player { port: { onmessage(event: { data: unknown }): void; sent: unknown[] }; process(input: unknown, output: Float32Array[][]): boolean }
const source = readFileSync(join(import.meta.dirname, '../../public/player.worklet.js'), 'utf8');
// Uygulamadaki gibi tek kez yüklenir; her testte yeniden yüklemek V8'in eniyilemesini bozar ve süreyi on katına çıkarır.
let PlayerNode!: new () => Player;
class AudioWorkletProcessor { port = { sent: [] as unknown[], postMessage(m: unknown) { this.sent.push(m); }, onmessage: () => {} }; }
new Function('AudioWorkletProcessor', 'sampleRate', 'registerProcessor', source)(AudioWorkletProcessor, RATE, (_: string, c: new () => Player) => { PlayerNode = c; });
function create(effect?: { mode: string; level: number; tones: boolean }): Player {
  const player = new PlayerNode();
  player.port.onmessage({ data: { keep: true, ...(effect && { effect }) } });
  return player;
}
function render(player: Player, seconds: number): Float32Array {
  const out = new Float32Array(Math.ceil((seconds * RATE) / 128) * 128);
  for (let i = 0; i < out.length; i += 128) player.process([], [[out.subarray(i, i + 128)]]);
  return out;
}
const tone = (hz: number, amplitude: number, seconds = 1): Float32Array => Float32Array.from({ length: RATE * seconds }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / RATE));
const rms = (data: Float32Array): number => Math.sqrt(data.reduce((sum, s) => sum + s * s, 0) / data.length);
const db = (value: number): number => 20 * Math.log10(value + 1e-12);
const steady = (mode: string, hz: number, amplitude: number, level = 1): number => {
  const player = create({ mode, level, tones: false });
  player.port.onmessage({ data: tone(hz, amplitude) });
  return rms(render(player, 1).subarray(RATE / 2, RATE * 0.95));
};

test('normal modda ses hiç değişmez', () => {
  const player = create({ mode: 'normal', level: 1, tones: false });
  const input = tone(440, 0.3, 0.5);
  player.port.onmessage({ data: input });
  assert.deepEqual(render(player, 0.5).subarray(0, input.length), input);
});

test('telsiz dar banttır, kulaklık daha geniştir', () => {
  assert.ok(db(steady('radio', 100, 0.2)) < db(steady('radio', 1000, 0.2)) - 25, 'telsizde 100 Hz süzülmeli');
  assert.ok(db(steady('radio', 7000, 0.2)) < db(steady('radio', 1000, 0.2)) - 25, 'telsizde 7 kHz süzülmeli');
  assert.ok(db(steady('intercom', 4000, 0.2)) > db(steady('radio', 4000, 0.2)) + 6, 'kulaklık 4 kHz bölgesini korumalı');
  assert.ok(db(steady('radio', 7000, 0.2, 0.1)) > db(steady('radio', 7000, 0.2)) + 20, 'düşük yoğunluk doğal sese yaklaşmalı');
});

test('kısık ve yüksek konuşma birbirine yaklaşır, çıkış taşmaz', () => {
  for (const mode of ['intercom', 'radio']) {
    const spread = db(steady(mode, 1000, 0.5)) - db(steady(mode, 1000, 0.05));
    assert.ok(spread < 8, `${mode}: 20 dB fark ${spread.toFixed(1)} dB kaldı`);
    const player = create({ mode, level: 1, tones: true });
    player.port.onmessage({ data: tone(1000, 1) });
    assert.ok(render(player, 1.4).every((s) => Math.abs(s) <= 1.15 && Number.isFinite(s)));
  }
});

test('konuşma hışırtının çok üstünde kalır ve bitince tam sessizlik olur', () => {
  const player = create({ mode: 'radio', level: 1, tones: true });
  player.port.onmessage({ data: tone(1000, 0.2, 0.6) });
  player.port.onmessage({ data: new Float32Array(RATE * 0.2) });
  const out = render(player, 2);
  const speech = db(rms(out.subarray(RATE * 0.3, RATE * 0.6)));
  const hiss = db(rms(out.subarray(RATE * 0.68, RATE * 0.78)));
  assert.ok(hiss > -70, `hışırtı duyulabilir olmalı: ${hiss.toFixed(1)}`);
  assert.ok(speech - hiss > 22, `konuşma/hışırtı farkı ${(speech - hiss).toFixed(1)} dB`);
  assert.ok(db(rms(out.subarray(RATE * 1.0, RATE * 1.05))) > -60, 'kapanış sesi duyulmalı');
  assert.equal(rms(out.subarray(RATE * 1.3)), 0);
  assert.deepEqual(player.port.sent, ['end']);
});

test('kısa ağ boşluğu konuşmanın bittiği sayılmaz', () => {
  const player = create({ mode: 'radio', level: 1, tones: true });
  player.port.onmessage({ data: tone(1000, 0.2, 0.2) });
  render(player, 0.3);
  player.port.onmessage({ data: tone(1000, 0.2, 0.2) });
  render(player, 0.2);
  assert.deepEqual(player.port.sent, []);
});

test('işleme ses süresinin küçük bir bölümünü kullanır', () => {
  const player = create({ mode: 'radio', level: 1, tones: false });
  player.port.onmessage({ data: tone(500, 0.2, 10) });
  // Bilgisayardaki başka işler tek ölçümü şişirebilir; işlemenin kendi maliyeti en hızlı saniyede görülür.
  const costs = Array.from({ length: 10 }, () => {
    const start = performance.now();
    render(player, 1);
    return performance.now() - start;
  });
  assert.ok(Math.min(...costs) < 150, `gerçek zamanın %15’inden az sürmeli: ${costs.map((c) => c.toFixed(0)).join(', ')} ms`);
});
