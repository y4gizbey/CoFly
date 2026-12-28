import {
  createDefaultControls,
  createDefaultTelemetry,
  type AircraftTelemetry,
  type FlightControlsState,
  type SimValue,
  type SimVarLayer,
} from '@cofly/protocol';

export interface SimVarChange {
  layer: SimVarLayer;
  varName: string;
  value: SimValue;
  unit?: string;
}

export interface ISimAdapter {
  readonly mode: 'MOCK_LOCAL' | 'MSFS_SIMCONNECT';
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  setFreeze(frozen: boolean): void;
  writeVar(layer: SimVarLayer, varName: string, value: SimValue, unit?: string): void;
  writeControls(controls: FlightControlsState): void;
  readControls(): FlightControlsState;
  readTelemetry(): AircraftTelemetry;
  onVarChange(cb: (change: SimVarChange) => void): () => void;
}

/**
 * CoFly Yerel Test Simülatörü (Mock MSFS 2020/2024 Motoru)
 *
 * MSFS açmadan iki CoFly istemcisini yerelde (localhost) uçtan uca test etmek için
 * kokpit anahtarlarını, gaz/trim eksenlerini ve temel uçuş fiziğini simüle eder.
 */
export class MockSimAdapter implements ISimAdapter {
  public readonly mode = 'MOCK_LOCAL' as const;
  private connected = false;
  private frozen = false;
  private controls: FlightControlsState = createDefaultControls();
  private telemetry: AircraftTelemetry = createDefaultTelemetry();
  private readonly vars = new Map<string, SimValue>();
  private readonly listeners = new Set<(change: SimVarChange) => void>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  public async connect(): Promise<void> {
    this.connected = true;
    // Varsayılan başlangıç kokpit durumu
    this.vars.set('A:ELECTRICAL MASTER BATTERY:1', true);
    this.vars.set('A:GENERAL ENG MASTER ALTERNATOR:1', true);
    this.vars.set('A:AUTOPILOT MASTER', false);
    this.vars.set('A:AUTOPILOT HEADING LOCK', false);
    this.vars.set('A:AUTOPILOT HEADING LOCK DIR:1', 270);
    this.vars.set('A:AUTOPILOT ALTITUDE LOCK', false);
    this.vars.set('A:AUTOPILOT ALTITUDE LOCK VAR:1', 3500);
    this.vars.set('A:LIGHT LANDING', true);
    this.vars.set('A:LIGHT TAXI', false);
    this.vars.set('A:LIGHT STROBE', true);
    this.vars.set('A:LIGHT NAV', true);
    this.vars.set('A:PITOT HEAT SWITCH:1', false);

    if (!this.tickTimer) {
      this.tickTimer = setInterval(() => this.stepPhysics(0.1), 100);
    }
  }

  public async disconnect(): Promise<void> {
    this.connected = false;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public setFreeze(frozen: boolean): void {
    this.frozen = frozen;
  }

  public writeVar(layer: SimVarLayer, varName: string, value: SimValue, unit?: string): void {
    this.vars.set(varName, value);
    // Simülatördeki gerçek davranışa benzer şekilde kısa gecikmeyle okuma geri bildirimi üretir
    // (EchoLoopGuard'ın yerelde canlı test edilmesini sağlar!)
    setTimeout(() => {
      for (const cb of this.listeners) {
        cb({ layer, varName, value, unit });
      }
    }, 25);
  }

  public getVar(varName: string): SimValue | undefined {
    return this.vars.get(varName);
  }

  public getAllVars(): Record<string, SimValue> {
    return Object.fromEntries(this.vars.entries());
  }

  public writeControls(controls: FlightControlsState): void {
    this.controls = { ...controls };
  }

  public readControls(): FlightControlsState {
    return { ...this.controls };
  }

  public readTelemetry(): AircraftTelemetry {
    return { ...this.telemetry };
  }

  public onVarChange(cb: (change: SimVarChange) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private stepPhysics(dt: number): void {
    if (!this.connected || this.frozen) return;

    const avgThrottle = (this.controls.throttle1 + this.controls.throttle2) / 2;
    const targetIas = 65 + avgThrottle * 115 - this.controls.flapsIndex * 8;
    this.telemetry.iasKnots += (targetIas - this.telemetry.iasKnots) * 0.15;
    this.telemetry.groundSpeedKnots = Math.max(0, this.telemetry.iasKnots + 3);

    const targetPitch = (this.controls.elevator * 12) + (this.controls.elevatorTrim * 8);
    this.telemetry.pitchDeg += (targetPitch - this.telemetry.pitchDeg) * 0.2;

    const targetBank = this.controls.aileron * 25;
    this.telemetry.bankDeg += (targetBank - this.telemetry.bankDeg) * 0.2;

    const apMaster = Boolean(this.vars.get('A:AUTOPILOT MASTER'));
    const hdgHold = Boolean(this.vars.get('A:AUTOPILOT HEADING LOCK'));
    const hdgBug = Number(this.vars.get('A:AUTOPILOT HEADING LOCK DIR:1') ?? 270);

    if (apMaster && hdgHold) {
      let diff = ((hdgBug - this.telemetry.headingDeg + 540) % 360) - 180;
      this.telemetry.headingDeg = (this.telemetry.headingDeg + Math.max(-3, Math.min(3, diff * 0.15)) + 360) % 360;
    } else {
      this.telemetry.headingDeg = (this.telemetry.headingDeg + this.telemetry.bankDeg * 0.08 * dt * 10 + 360) % 360;
    }

    this.telemetry.vsFpm = Math.round(this.telemetry.pitchDeg * 220);
    this.telemetry.altFeet = Math.max(0, this.telemetry.altFeet + (this.telemetry.vsFpm / 60) * dt);
  }
}

export * from './profiles.js';
