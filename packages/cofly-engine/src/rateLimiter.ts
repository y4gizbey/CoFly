/** Jeton kovası; kısa patlamalara izin verir, sürekli taşkını keser. */
export class RateLimiter {
  private tokens: number;
  private last: number;
  constructor(private readonly now: () => number, private readonly perSecond = 120, private readonly burst = 400) {
    this.tokens = burst;
    this.last = now();
  }
  allow(cost = 1): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.perSecond);
    this.last = t;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}
