// Driver contracts. A driver speaks one GATT protocol (FTMS, HRS, CPS...) on
// top of a GattSession and pushes normalized samples into the SensorHub via
// its DriverContext. Drivers are re-attached with a fresh session after every
// reconnect, so attach() must be idempotent and (re)subscribe everything.
import type { ShiftDirection, SpinDownStatus, SpinDownTargets, ZwiftButton } from '../ble/codecs'
import type { GattSession, Uuid } from '../ble/transport'
import type { Metric } from '../sensors/types'
import type { CommandResult, DeviceRole, DriverKind, TrainerCaps, TrainerCommand } from './types'

export interface CaptureEntry {
  tMono: number
  sourceId: string
  dir: 'rx' | 'tx'
  service: Uuid
  characteristic: Uuid
  hex: string
}

export interface DriverContext {
  /** e.g. "trainer:ftms" — the SensorHub source id for this driver. */
  readonly sourceId: string
  now(): number
  emit(metric: Metric, value: number, tMono?: number): void
  emitRr(rrMs: number[], tMono?: number): void
  capture(entry: Omit<CaptureEntry, 'tMono' | 'sourceId'>): void
  warn(message: string): void
}

export interface Driver {
  readonly kind: DriverKind
  readonly role: DeviceRole
  attach(session: GattSession, ctx: DriverContext): Promise<void>
  /** Stop timers/subscriptions. The session may already be gone. */
  detach(): void
}

export interface TrainerDriver extends Driver {
  readonly caps: TrainerCaps
  send(cmd: TrainerCommand): Promise<CommandResult>
  /** Another client (Zwift, Wahoo app, head unit) took control of the trainer. */
  onControlLost(listener: () => void): () => void
}

/** What's known of a trainer's tilt control: 'none' without one, 'refused' when it only turns tilts down. */
export interface ClimbTiltState {
  status: 'closed' | 'opening' | 'ready' | 'none' | 'refused'
  /** How far it goes, %. */
  limits: { min: number; max: number } | null
  /** The CLIMB's own lock (it holds still); null when it hasn't said. */
  locked: boolean | null
}

/** Tilts the KICKR CLIMB paired with a KICKR, apart from the resistance. Silent until `open`. */
export interface ClimbTilt {
  /** A new object each time something changes. */
  readonly state: ClimbTiltState
  open(): Promise<void>
  /** To this tilt, %, held to its limits. */
  setTilt(pct: number): Promise<CommandResult>
}

export const hasClimbTilt = (d: TrainerDriver): d is TrainerDriver & { climbTilt: ClimbTilt | null } => 'climbTilt' in d

/** What a trainer said to Spin Down Control (Start): ok with the speed window to reach, or why not. */
export interface SpinDownStart {
  result: CommandResult
  targets: SpinDownTargets | null
}

/**
 * What a trainer says that bears on a spin down: its Spin Down Status
 * (requested, stop pedalling, success or error), or that it reset or another
 * app took control, either of which ends one.
 */
export type SpinDownUpdate = SpinDownStatus | 'reset' | 'controlLost'

/** A trainer driver that can run a spin-down calibration (FTMS). */
export interface SpinDownCapable {
  startSpinDown(): Promise<SpinDownStart>
  /** Ends a spin down the trainer has not finished, so it takes targets again. */
  stopSpinDown(): Promise<CommandResult>
  onSpinDownStatus(listener: (update: SpinDownUpdate) => void): () => void
}

/** True for a connected trainer whose driver and features both support spin down. */
export const canSpinDown = (d: TrainerDriver | null): d is TrainerDriver & SpinDownCapable => d !== null && d.caps.spinDown && 'startSpinDown' in d

export interface FanDriver extends Driver {
  setSpeed(pct: number): Promise<CommandResult>
}

/** A button going down on a handlebar shifter (Zwift Click). */
export interface ShifterPress {
  button: ZwiftButton
  /** What it asks: up (harder), down (easier), or null for a button that doesn't shift. */
  direction: ShiftDirection | null
  t: number
}

export interface ShifterDriver extends Driver {
  onPress(listener: (p: ShifterPress) => void): () => void
  /** Each button coming back up, where the device says so (a button held down: the mission's chord, core/missions). */
  onRelease?(listener: (p: ShifterPress) => void): () => void
}

export const isShifterDriver = (d: Driver): d is ShifterDriver => 'onPress' in d

export const isTrainerDriver = (d: Driver): d is TrainerDriver => 'send' in d && 'caps' in d
export const isFanDriver = (d: Driver): d is FanDriver => 'setSpeed' in d

/** Chooses and constructs the right driver(s) for a freshly connected device. */
export type DriverFactory = (session: GattSession, role: DeviceRole) => Promise<Driver[]>

export const sourceIdFor = (role: DeviceRole, kind: DriverKind): string => `${role}:${kind}`
