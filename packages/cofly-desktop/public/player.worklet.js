// Gelen ses parçalarını küçük bir tamponla düzgün akışa çevirir.
const START = 48000 * 0.06;
const LIMIT = 48000 * 0.3;

class Player extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.offset = 0;
    this.queued = 0;
    this.playing = false;
    this.port.onmessage = ({ data }) => {
      this.chunks.push(data);
      this.queued += data.length;
      // Biriken gecikme büyürse eski ses atılır; konuşmada güncellik bütünlükten önemlidir.
      while (this.queued > LIMIT && this.chunks.length > 1) {
        this.queued -= this.chunks.shift().length - this.offset;
        this.offset = 0;
      }
    };
  }
  process(_, [[out]]) {
    if (!this.playing && this.queued < START) return true;
    this.playing = true;
    for (let i = 0; i < out.length; i++) {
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
    return true;
  }
}
registerProcessor('cofly-player', Player);
