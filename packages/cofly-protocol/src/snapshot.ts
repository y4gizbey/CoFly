import {
  createDefaultControls,
  createDefaultMcdu,
  createDefaultRadios,
  createDefaultTelemetry,
  type AircraftTelemetry,
  type AvatarPresence,
  type CockpitEvent,
  type FlightControlsState,
  type McduState,
  type RadioState,
  type SimBriefPlan,
  type SimValue,
  type SimVarLayer,
  type StateSnapshot,
} from './types.js';

export class CockpitStateStore {
  private roomCode: string;
  private aircraftId: string;
  private activeControlClientId: string;
  private snapshotVersion = 0;
  private controls: FlightControlsState = createDefaultControls();
  private telemetry: AircraftTelemetry = createDefaultTelemetry();
  private simbrief: SimBriefPlan | null = null;
  private mcdu: McduState = createDefaultMcdu();
  private radios: RadioState = createDefaultRadios();
  private avatars: Record<string, AvatarPresence> = {};
  private readonly variables = new Map<
    string,
    { layer: SimVarLayer; value: SimValue; unit?: string; originId: string; timestampMs: number }
  >();

  constructor(roomCode: string, aircraftId: string, activeControlClientId: string) {
    this.roomCode = roomCode;
    this.aircraftId = aircraftId;
    this.activeControlClientId = activeControlClientId;
  }

  public applyEvent(event: CockpitEvent): void {
    this.variables.set(event.varName, {
      layer: event.layer,
      value: event.value,
      unit: event.unit,
      originId: event.originId,
      timestampMs: event.timestampMs,
    });
    this.snapshotVersion++;
  }

  public setControls(controls: FlightControlsState): void {
    this.controls = { ...controls };
  }

  public applyThrottleSync(patch: Partial<FlightControlsState>): void {
    this.controls = { ...this.controls, ...patch };
    this.snapshotVersion++;
  }

  public setTelemetry(telemetry: AircraftTelemetry): void {
    this.telemetry = { ...telemetry };
  }

  public setSimBrief(plan: SimBriefPlan): void {
    this.simbrief = plan;
    this.snapshotVersion++;
  }

  public setMcdu(mcdu: McduState): void {
    this.mcdu = { ...mcdu };
    this.snapshotVersion++;
  }

  public setRadios(radios: RadioState): void {
    this.radios = { ...radios };
    this.snapshotVersion++;
  }

  public upsertAvatar(avatar: AvatarPresence): void {
    this.avatars[avatar.clientId] = { ...avatar };
  }

  public removeAvatar(clientId: string): void {
    delete this.avatars[clientId];
  }

  public setActiveControlClient(clientId: string): void {
    this.activeControlClientId = clientId;
    this.snapshotVersion++;
  }

  public getControls(): FlightControlsState {
    return { ...this.controls };
  }

  public getTelemetry(): AircraftTelemetry {
    return { ...this.telemetry };
  }

  public createSnapshot(nowMs: number = Date.now()): StateSnapshot {
    const varsObj: StateSnapshot['variables'] = {};
    for (const [k, v] of this.variables.entries()) {
      varsObj[k] = { ...v };
    }
    return {
      roomCode: this.roomCode,
      snapshotVersion: this.snapshotVersion,
      timestampMs: nowMs,
      aircraftId: this.aircraftId,
      activeControlClientId: this.activeControlClientId,
      variables: varsObj,
      controls: { ...this.controls },
      telemetry: { ...this.telemetry },
      simbrief: this.simbrief ? { ...this.simbrief } : null,
      mcdu: { ...this.mcdu, waypoints: [...this.mcdu.waypoints] },
      radios: { ...this.radios },
      avatars: { ...this.avatars },
    };
  }

  public applySnapshot(snapshot: StateSnapshot): void {
    this.roomCode = snapshot.roomCode;
    this.aircraftId = snapshot.aircraftId;
    this.activeControlClientId = snapshot.activeControlClientId;
    this.snapshotVersion = snapshot.snapshotVersion;
    this.controls = { ...snapshot.controls };
    this.telemetry = { ...snapshot.telemetry };
    if (snapshot.simbrief !== undefined) this.simbrief = snapshot.simbrief;
    if (snapshot.mcdu) this.mcdu = { ...snapshot.mcdu };
    if (snapshot.radios) this.radios = { ...snapshot.radios };
    if (snapshot.avatars) this.avatars = { ...snapshot.avatars };
    this.variables.clear();
    for (const [k, v] of Object.entries(snapshot.variables)) {
      this.variables.set(k, { ...v });
    }
  }
}
