import type { FlightControlsState, HandoverPhase } from './types.js';

export interface HandoverTransition {
  handoverId: string;
  from: FlightControlsState;
  target: FlightControlsState;
  startedAtMs: number;
  durationMs: number;
}

function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
}

function lerp(start: number, end: number, alpha: number): number {
  if (alpha <= 0) return start;
  if (alpha >= 1) return end;
  return start + (end - start) * alpha;
}

/**
 * CoFly Pürüzsüz Kontrol Devri (Control Handover) İnterpolasyon Motoru
 *
 * Kontrol Pilot'tan Co-Pilot'a geçerken trim, gaz, elevator, aileron ve rudder
 * eksenlerinin aniden sıçrayıp uçağı bozmasını önler.
 */
export class ControlHandoverInterpolator {
  private activeTransition: HandoverTransition | null = null;
  private phase: HandoverPhase = 'IDLE';

  public start(
    handoverId: string,
    from: FlightControlsState,
    target: FlightControlsState,
    durationMs: number = 600,
    nowMs: number = Date.now()
  ): void {
    this.activeTransition = {
      handoverId,
      from: { ...from },
      target: { ...target },
      startedAtMs: nowMs,
      durationMs: Math.max(50, durationMs),
    };
    this.phase = 'INTERPOLATING';
  }

  /**
   * Devir sırasında yeni pilotun fiziksel joystick/gaz kolu pozisyonunu canlı günceller.
   */
  public updateTarget(target: FlightControlsState): void {
    if (this.activeTransition) {
      this.activeTransition.target = { ...target };
    }
  }

  /**
   * Mevcut zaman damgasına göre yumuşatılmış kontrol değerlerini hesaplar.
   */
  public sample(nowMs: number = Date.now()): {
    controls: FlightControlsState;
    progress: number;
    done: boolean;
  } | null {
    if (!this.activeTransition) {
      return null;
    }

    const elapsed = nowMs - this.activeTransition.startedAtMs;
    const rawProgress = Math.max(0, Math.min(1, elapsed / this.activeTransition.durationMs));
    const alpha = easeInOutCubic(rawProgress);

    const { from, target } = this.activeTransition;
    const controls: FlightControlsState = {
      elevator: lerp(from.elevator, target.elevator, alpha),
      aileron: lerp(from.aileron, target.aileron, alpha),
      rudder: lerp(from.rudder, target.rudder, alpha),
      elevatorTrim: lerp(from.elevatorTrim, target.elevatorTrim, alpha),
      throttle1: lerp(from.throttle1, target.throttle1, alpha),
      throttle2: lerp(from.throttle2, target.throttle2, alpha),
      flapsIndex: rawProgress >= 0.5 ? target.flapsIndex : from.flapsIndex,
      spoilers: lerp(from.spoilers, target.spoilers, alpha),
    };

    const done = rawProgress >= 1;
    if (done) {
      this.phase = 'COMPLETED';
      this.activeTransition = null;
    }

    return { controls, progress: rawProgress, done };
  }

  public getPhase(): HandoverPhase {
    return this.phase;
  }

  public isActive(): boolean {
    return this.activeTransition !== null;
  }

  public cancel(): void {
    this.activeTransition = null;
    this.phase = 'IDLE';
  }
}
