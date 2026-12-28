import type { Pose } from '@cofly/protocol';
import { PoseFollower, anchorToGround } from './poseFollower.js';
import type { SimPort } from './port.js';

/** Uçağı kimin sürdüğüne göre yerel fiziği serbest bırakır veya gelen pozu uygular. */
export class FlightLoop {
  private readonly follower = new PoseFollower();
  private following = false;
  private flying = true;
  private epoch = 0;
  private seq = 0;
  private lastWritten: Pose | null = null;

  constructor(private readonly port: SimPort, private readonly now: () => number) {}

  get status(): { following: boolean; stale: boolean; delayMs: number } {
    return { following: this.following, stale: !this.flying && this.follower.isStale(this.now()), delayMs: this.follower.delayMs };
  }

  setAuthority(flying: boolean, epoch: number): void {
    if (flying === this.flying && epoch === this.epoch) return;
    this.epoch = epoch;
    this.flying = flying;
    if (flying) {
      this.release();
      this.follower.reset();
    }
  }

  /** Yalnızca uçuran taraf için gönderilecek poz üretir. */
  outgoing(pose: Omit<Pose, 'epoch' | 'seq'>): Pose | null {
    return this.flying ? { ...pose, epoch: this.epoch, seq: ++this.seq } : null;
  }

  incoming(pose: Pose): void {
    if (!this.flying && pose.epoch === this.epoch) this.follower.push(pose, this.now());
  }

  frame(canWrite: boolean): void {
    if (this.flying) return;
    const now = this.now();
    if (!canWrite || this.follower.isStale(now)) {
      this.release();
      return;
    }
    const pose = this.follower.sample(now);
    if (!pose) return;
    if (!this.following) {
      this.following = true;
      this.port.setFollowing(true, null);
    }
    this.lastWritten = anchorToGround(pose, this.port.groundAltitudeFt());
    this.port.writePose(this.lastWritten);
  }

  /** Bağlantı koparsa uçak son hızıyla fiziğe geri verilir; havada donmuş kalmaz. */
  release(): void {
    if (!this.following) return;
    this.following = false;
    this.port.setFollowing(false, this.lastWritten);
    this.lastWritten = null;
  }

  stop(): void {
    this.release();
    this.follower.reset();
    this.flying = true;
    this.epoch = 0;
  }
}
