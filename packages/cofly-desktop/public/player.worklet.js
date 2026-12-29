// Gelen ses parçalarını küçük bir tamponla düzgün akışa çevirir ve istenirse kulaklık veya telsiz sesine dönüştürür.
// Ses işleme çalma düğümünün içinde yapılır: ek tampon ve gecikme oluşmaz, konuşmanın başı ve sonu kesin bilinir.
const START = 48000 * 0.06;
const LIMIT = 48000 * 0.3;
// Ağdaki kısa boşluklar konuşmanın bittiği sanılmasın.
const END_AFTER = 48000 * 0.18;
const TAIL = 48000 * 0.09;
const FADE = 48000 * 0.02;

const PROFILES = {
  // Kulaklık: geniş ama sınırlı bant, hafif sıkıştırma, çok düşük hat sesi.
  intercom: { low: 180, high: 5200, ratio: 2.2, drive: 1.1, hiss: 0.0009, squelch: 0 },
  // Havacılık telsizi: 300-3000 Hz bandı, güçlü sıkıştırma, taşıyıcı hışırtısı ve kapanış cızırtısı.
  radio: { low: 320, high: 2900, ratio: 5, drive: 2.2, hiss: 0.0052, squelch: 0.05 },
};
const TARGET = 0.14;
const GATE = 0.004;

/** İkinci dereceden süzgeç (RBJ); iki tanesi art arda 24 dB/oktav verir. */
class Biquad {
  constructor(type, frequency, q) {
    const w = (2 * Math.PI * frequency) / sampleRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const edge = type === 'low' ? (1 - cos) / 2 : (1 + cos) / 2;
    const a0 = 1 + alpha;
    this.b0 = edge / a0;
    this.b1 = (type === 'low' ? 1 - cos : -(1 + cos)) / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }
  run(x) {
    const y = this.b0 * (x + this.x2) + this.b1 * this.x1 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = Math.abs(y) < 1e-15 ? 0 : y;
    return this.y1;
  }
}
const band = (low, high) => [new Biquad('high', low, 0.54), new Biquad('high', low, 1.31), new Biquad('low', high, 0.54), new Biquad('low', high, 1.31)];
const mix = (from, to, amount) => from + (to - from) * amount;
const coefficient = (seconds) => 1 - Math.exp(-1 / (sampleRate * seconds));

class Shaper {
  constructor(mode, level) {
    const p = PROFILES[mode];
    // Kesim frekansları logaritmik kaydırılır; yoğunluk azaldıkça ses doğal haline yaklaşır.
    this.voice = band(60 * (p.low / 60) ** level, 14000 * (p.high / 14000) ** level);
    this.noise = band(p.low, p.high);
    this.ratio = mix(1, p.ratio, level);
    this.drive = mix(1, p.drive, level);
    this.hiss = p.hiss * level;
    this.squelch = p.squelch * level;
    this.power = TARGET ** 2;
    this.peak = 0;
    this.open = 0;
    this.hold = 0;
  }
  colored() {
    let s = Math.random() * 2 - 1;
    for (const f of this.noise) s = f.run(s);
    return s;
  }
  /** Konuşma düzeyini eşitler, bandı daraltır, tepeleri sıkıştırır; sessizlikte hışırtıyı yavaşça kapatır. */
  run(x) {
    const loud = Math.abs(x);
    this.peak += (loud - this.peak) * (loud > this.peak ? ATTACK : RELEASE);
    if (this.peak > GATE) {
      this.power += (x * x - this.power) * SLOW;
      this.hold = HOLD;
    } else if (this.hold > 0) this.hold--;
    this.open += ((this.hold > 0 ? 1 : 0) - this.open) * SMOOTH;
    const normal = Math.min(4, Math.max(0.35, TARGET / Math.sqrt(this.power + 1e-9)));
    const over = (this.peak * normal) / TARGET;
    const gain = normal * (over > 1 ? over ** (1 / this.ratio - 1) : 1);
    let s = x * gain;
    for (const f of this.voice) s = f.run(s);
    s = Math.tanh(s * this.drive) / Math.tanh(this.drive) * mix(1, 0.9, Math.min(1, this.drive - 1));
    return s + this.colored() * this.hiss * 8 * this.open;
  }
}
const ATTACK = coefficient(0.002);
const RELEASE = coefficient(0.08);
const SLOW = coefficient(0.6);
const SMOOTH = coefficient(0.03);
const HOLD = Math.round(sampleRate * 0.5);

/** Bas-konuş tuşunun kısa mekanik tıkırtısı. */
function click(open) {
  const out = new Float32Array(Math.round(sampleRate * 0.022));
  const tone = open ? 1900 : 1300;
  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    out[i] = 0.11 * Math.exp(-t * 260) * (Math.sin(2 * Math.PI * tone * t) + (Math.random() * 2 - 1) * 0.6);
  }
  return out;
}

class Player extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.offset = 0;
    this.queued = 0;
    this.playing = false;
    this.keep = false;
    this.shaper = null;
    this.tones = false;
    this.live = false;
    this.dry = 0;
    this.tail = 0;
    this.cue = null;
    this.cueAt = 0;
    this.port.onmessage = ({ data }) => {
      if (!(data instanceof Float32Array)) return this.control(data);
      this.chunks.push(data);
      this.queued += data.length;
      // Biriken gecikme büyürse eski ses atılır; konuşmada güncellik bütünlükten önemlidir.
      while (!this.keep && this.queued > LIMIT && this.chunks.length > 1) {
        this.queued -= this.chunks.shift().length - this.offset;
        this.offset = 0;
      }
    };
  }
  control(data) {
    if (data.effect) {
      this.shaper = PROFILES[data.effect.mode] ? new Shaper(data.effect.mode, Math.min(1, Math.max(0, data.effect.level))) : null;
      this.tones = data.effect.tones;
    }
    // Önizlemede kaydın tamamı bir kerede verilir; gecikme sınırı onu kesmemeli.
    if (data.keep) this.keep = true;
    if (data.click) this.play(data.click === 'open');
  }
  play(open) {
    this.cue = click(open);
    this.cueAt = 0;
  }
  process(_, [[out]]) {
    if (!this.playing && this.queued >= START) this.playing = true;
    let i = 0;
    if (this.playing) {
      if (!this.live) {
        this.live = true;
        if (this.tones) this.play(true);
      }
      this.dry = 0;
      for (; i < out.length; i++) {
        const head = this.chunks[0];
        if (!head) {
          this.playing = false;
          break;
        }
        out[i] = head[this.offset++];
        this.queued--;
        if (this.offset >= head.length) {
          this.chunks.shift();
          this.offset = 0;
        }
      }
    }
    if (this.live && !this.playing) {
      this.dry += out.length - i;
      if (this.dry >= END_AFTER) {
        this.live = false;
        this.tail = this.shaper ? TAIL : 0;
        if (this.tones) this.play(false);
        this.port.postMessage('end');
      }
    }
    if (this.shaper && (this.live || this.tail > 0)) this.shape(out);
    for (let n = 0; this.cue && n < out.length; n++) {
      out[n] += this.cue[this.cueAt++];
      if (this.cueAt >= this.cue.length) this.cue = null;
    }
    return true;
  }
  shape(out) {
    for (let n = 0; n < out.length; n++) {
      if (this.live) out[n] = this.shaper.run(out[n]);
      else if (this.tail > 0) {
        out[n] = this.shaper.colored() * this.shaper.squelch * Math.min(1, this.tail / FADE);
        this.tail--;
      }
    }
  }
}
registerProcessor('cofly-player', Player);
