// Trainer control as a desired-state reconciler.
//
// The rest of the app says what it *wants* (ERG 250 W, SIM 4 %, level 30 %,
// hold HR 140). `decide()` is a pure function that turns wants + live inputs
// into at most one wire command per tick, applying:
//   * intensity scaling and offsets (ERG)
//   * soft start after start/resume/spiral recovery (ERG)
//   * low-cadence "spiral of death" release (ERG)
//   * ERG release while paused, and once more when control ends (idle)
//   * slope scaling U/D/limit (SIM; feel only, speed uses true grade)
//   * HR-ERG PI loop
//   * deadbands and a minimum command interval (trainers choke on floods)
// `TrainerController` wraps it with a bound driver and handles send results.
import type { CommandResult, Range, TrainerCommand } from '../devices/types'
import { GEARED_GRADE_LIMIT, gearedGrade, gearRatio, NEUTRAL_GEAR } from './gears'

export type Desired =
  | { mode: 'idle' }
  | { mode: 'erg'; watts: number }
  | { mode: 'resistance'; pct: number }
  | { mode: 'sim'; gradePct: number }
  | { mode: 'hr'; targetBpm: number }

/**
 * A short change laid over what the ride wants (a Hogbucks dare from a friend watching, core/hogbucks/dares.ts): one
 * overlay in one place, so every kind of ride (a workout, a route, a journey's Road, a free ride's own mode) gets it the
 * same way through the one control protocol, and what the ride wants is untouched underneath, back the moment it ends.
 * ERG and HR-ERG: watts × ergScale, never under ergFloorW (the ERG target as the rider is asked to hold it, intensity
 * applied). Slope: grade + gradeAdd, never under gradeFloor. Level: pct × levelScale + levelAdd. `ergAs` (a boar chase)
 * hands ERG and HR-ERG to another mode for the overlay's length: to Slope, eased in from the grade that asks what ERG
 * was asking at the rider's speed (`fromGradePct`, which the controller stamps as it's laid), never a step.
 *
 * It ends by itself at `until` (the controller's clock, ms): whatever happens to whoever laid it (a tick that throws, a
 * stopped timer, a missed call), the rider is never left on a dare's resistance past its end. Everything that reads it
 * asks `activeOverlay` first.
 */
export interface TrainerOverlay {
  /** When it ends by itself, the controller's clock (ControllerInputs.now), ms. */
  until: number
  /** When it was laid, the same clock: a grade or Level eases in from there over OVERLAY_RAMP_MS. */
  since?: number
  ergScale: number
  ergFloorW: number
  gradeAdd: number
  gradeFloor: number
  levelScale: number
  levelAdd: number
  ergAs?: Exclude<Desired, { mode: 'idle' | 'erg' | 'hr' }> | null
  /**
   * Handing ERG to Slope: the grade it starts from (the controller's, stamped as it's laid): the grade that asks the
   * watts ERG was asking at the rider's speed, by the trainer's own physics, or the grade an earlier hand-off is on now.
   * The overlay's grade eases from here to its own over OVERLAY_RAMP_MS, never more than OVERLAY_GRADE_JUMP above it.
   */
  fromGradePct?: number
  /** When a hand-off to Slope first reached the trainer (the controller's clock): its grade eases in from there. */
  handedAt?: number
}

/** An overlay as laid, before the controller gives it its start and end (`TrainerController.setOverlay` stamps them). */
export type OverlayShape = Omit<TrainerOverlay, 'until' | 'since' | 'fromGradePct' | 'handedAt'>

/** A dare's grade or Level eases in over this long, never a step at once (ERG's own trainer ramps a target change). */
export const OVERLAY_RAMP_MS = 2_000
/** A dare never steepens the grade the ride is on by more than this, % (a wall at descent speed included). */
export const OVERLAY_GRADE_JUMP = 10

/** The overlay if it's still on at `now` (the controller's clock), or null once its time is up. */
export function activeOverlay(o: TrainerOverlay | null | undefined, now: number): TrainerOverlay | null {
  return o && now < o.until ? o : null
}

/** An overlay that lightens the load (a tailwind): it eases back out at its end, never a step back up to what the ride wants. */
export function overlayLightens(o: TrainerOverlay | OverlayShape): boolean {
  return o.ergScale < 1 || o.gradeAdd < 0 || o.levelScale < 1 || o.levelAdd < 0
}

/** How much of a lightening overlay is left at `now`, 1 down to 0 over its last OVERLAY_RAMP_MS; 1 for one that adds load. */
const easedOut = (o: TrainerOverlay, now: number): number => (overlayLightens(o) ? Math.max(0, Math.min(1, (o.until - now) / OVERLAY_RAMP_MS)) : 1)

/** What an overlay still on at `now` makes of the ERG target the rider is asked to hold, W (a tailwind's eased back out). */
export function overlaidWatts(watts: number, overlay: TrainerOverlay | null, now: number): number {
  const o = activeOverlay(overlay, now)
  if (!o) return watts
  const target = Math.max(o.ergFloorW, watts * o.ergScale)
  return watts + (target - watts) * easedOut(o, now)
}

/** How far an overlay has eased in at `now`, 0 to 1 (and, for a tailwind, back out over its last OVERLAY_RAMP_MS). */
const easedIn = (o: TrainerOverlay, now: number): number =>
  Math.min(o.since === undefined ? 1 : Math.max(0, Math.min(1, (now - o.since) / OVERLAY_RAMP_MS)), easedOut(o, now))

/** What an overlay makes of a grade the ride wants, %: never more than OVERLAY_GRADE_JUMP steeper, eased in. */
function overlaidGrade(gradePct: number, o: TrainerOverlay, now: number): number {
  const target = Math.min(gradePct + OVERLAY_GRADE_JUMP, Math.max(o.gradeFloor, gradePct + o.gradeAdd))
  return gradePct + (target - gradePct) * easedIn(o, now)
}

/**
 * What a hand-off to Slope asks at `now`, %: eased in from where it started, never more than OVERLAY_GRADE_JUMP above it.
 * With no start stamped, from level (or the target, if that's easier): never a step to the target.
 */
function handedGrade(o: TrainerOverlay, target: number, now: number): number {
  const from = o.fromGradePct ?? Math.min(target, 0)
  const to = Math.min(target, from + OVERLAY_GRADE_JUMP)
  // from the first command it sent (so that one asks what ERG did), over OVERLAY_RAMP_MS
  const start = o.handedAt ?? now
  return from + (to - from) * Math.max(0, Math.min(1, (now - start) / OVERLAY_RAMP_MS))
}

/**
 * The ride grade (before slope scaling) at which the trainer's sim physics asks `watts` at `speedMps`: the grade a hand-off
 * from ERG to Slope starts from, so its first command asks no more than ERG did. Null without a speed to work it from.
 */
export function gradeForWatts(watts: number, speedMps: number | null | undefined, settings: Pick<ControllerSettings, 'sim' | 'slope'>): number | null {
  if (speedMps === null || speedMps === undefined || !Number.isFinite(speedMps) || speedMps < 1 || !Number.isFinite(watts)) return null
  const m = settings.sim.massKg ?? SIM_MASS_KG
  const air = speedMps + settings.sim.windMps
  // P = v (m g (crr + sin θ) + cw (v + w)²), small-angle
  const sin = (Math.max(0, watts) / speedMps - settings.sim.cwKgPerM * air * Math.abs(air)) / (m * 9.80665) - settings.sim.crr
  const physical = Math.tan(Math.asin(Math.max(-0.3, Math.min(0.3, sin)))) * 100
  // the trainer gets the grade through the rider's slope scaling (scaleGrade): undo it
  const s = settings.slope
  const pct = physical >= 0 ? s.uphillPct : s.downhillPct
  const ride = pct > 0 ? (physical * 100) / pct : 0
  return Math.max(-s.limitPct * 2, Math.min(s.limitPct * 2, ride))
}

/** What the trainer's sim physics takes the rider and bike to weigh when nothing better is known, kg. */
export const SIM_MASS_KG = 83.5

/** How long a virtual gear's speed is averaged over, s. */
const GEAR_SPEED_S = 4
/** A shift eases in over this long, ms (Zwift's take about a second), however many gears were clicked. */
export const GEAR_SHIFT_MS = 1000
/** While a shift eases in, the trainer hears it this often, ms (no more than a mode change's rate). */
const GEAR_SHIFT_COMMAND_MS = 250

/** What an overlay makes of a Level the ride wants, % of range, eased in. */
function overlaidLevel(pct: number, o: TrainerOverlay, now: number): number {
  const target = Math.max(0, Math.min(100, pct * o.levelScale + o.levelAdd))
  return pct + (target - pct) * easedIn(o, now)
}

export interface SlopeScaling {
  /** % of uphill grade sent to the trainer (100 = real). */
  uphillPct: number
  /** % of downhill grade sent (50 = half as steep). */
  downhillPct: number
  /** Absolute cap in % grade, both directions. */
  limitPct: number
}

export interface ControllerSettings {
  /** ERG multiplier in % (100 = as written). */
  intensityPct: number
  /** Added to ERG targets after scaling, W. */
  ergOffsetW: number
  /** PowerMatch: the trainer command is multiplied by this so power pedals read the target (1 = off). */
  powerMatchFactor: number
  ergSoftStartS: number
  spiralGuard: {
    enabled: boolean
    lowCadenceRpm: number
    lowForS: number
    recoverCadenceRpm: number
    recoverForS: number
    /** Resistance used while released, % of range. */
    releasePct: number
  }
  /** Resistance used while paused (ERG released), % of range. */
  pausedResistancePct: number
  slope: SlopeScaling
  /** Rolling resistance and wind parameters sent with SIM grade. */
  /** The sim physics sent to the trainer (and, `massKg`, the weight a hand-off from ERG works its starting grade from). */
  sim: { crr: number; cwKgPerM: number; windMps: number; massKg?: number }
  hrErg: { kp: number; ki: number; minW: number; maxW: number; updateS: number }
  /** The virtual gear for Slope (core/control/gears.ts): NEUTRAL_GEAR feels like the bike's own gear. */
  gear: number
  minCommandIntervalMs: number
  ergDeadbandW: number
  simDeadbandPct: number
  resistanceDeadbandPct: number
}

export const DEFAULT_CONTROLLER_SETTINGS: ControllerSettings = {
  intensityPct: 100,
  ergOffsetW: 0,
  powerMatchFactor: 1,
  ergSoftStartS: 10,
  // Armed only once the rider is pedalling (at least recoverCadenceRpm), so a standing start or a slow
  // spin-up never trips it; 45 rpm is a real collapse, and 55 rpm is enough to take the load back.
  spiralGuard: { enabled: true, lowCadenceRpm: 45, lowForS: 4, recoverCadenceRpm: 55, recoverForS: 3, releasePct: 10 },
  pausedResistancePct: 5,
  slope: { uphillPct: 100, downhillPct: 50, limitPct: 20 },
  sim: { crr: 0.0033, cwKgPerM: 0.51, windMps: 0 },
  hrErg: { kp: 1.5, ki: 0.05, minW: 60, maxW: 400, updateS: 5 },
  gear: NEUTRAL_GEAR,
  minCommandIntervalMs: 1000,
  ergDeadbandW: 2,
  simDeadbandPct: 0.1,
  resistanceDeadbandPct: 1,
}

export interface ControllerInputs {
  now: number
  cadence: number | null
  power: number | null
  hr: number | null
  /** Ride is paused (user or auto-pause): release ERG. */
  paused: boolean
  /** The rider's (the trainer's) speed, m/s, or null unknown: where a hand-off from ERG to Slope starts its grade. */
  speedMps?: number | null
  /** The speed a virtual gear's air term is worked from, m/s: smoothed over a few seconds so the grade doesn't wobble. */
  gearSpeedMps?: number | null
}

export type Guard = 'none' | 'soft-start' | 'spiral' | 'paused'

export interface ControllerState {
  desired: Desired
  /** A dare's change over what the ride wants, or null (TrainerOverlay). */
  overlay: TrainerOverlay | null
  /** Last command the trainer acknowledged, or null when unknown (fresh bind / reconnect). */
  applied: TrainerCommand | null
  lastSentAt: number | null
  /** After a failed send nothing goes out before this time (another app holding control is retried slowly). */
  retryAt: number | null
  softStart: { fromW: number; startedAt: number } | null
  /** `armed` once the rider has pedalled at recoverCadenceRpm since ERG began or the ride resumed. */
  spiral: { lowSince: number | null; active: boolean; recoverSince: number | null; armed: boolean }
  hrErg: { watts: number | null; integral: number; lastUpdate: number | null }
  guard: Guard
  /** What the trainer is being asked to do right now after guards (for the HUD). */
  effective: TrainerCommand
  /** Set whenever something (mode change, resume) should trigger a soft start. */
  wantsSoftStart: boolean
}

export function initialControllerState(): ControllerState {
  return {
    desired: { mode: 'idle' },
    overlay: null,
    applied: null,
    lastSentAt: null,
    retryAt: null,
    softStart: null,
    spiral: { lowSince: null, active: false, recoverSince: null, armed: false },
    hrErg: { watts: null, integral: 0, lastUpdate: null },
    guard: 'none',
    effective: { kind: 'idle' },
    wantsSoftStart: false,
  }
}

/** Uphill: min(g × U, limit). Downhill: max(g × D, −limit). */
export function scaleGrade(gradePct: number, s: SlopeScaling): number {
  const scaled = gradePct >= 0 ? (gradePct * s.uphillPct) / 100 : (gradePct * s.downhillPct) / 100
  return Math.max(-s.limitPct, Math.min(s.limitPct, scaled))
}

/** The ERG target the rider is asked to hold: intensity and offset applied, guards ignored. */
export function scaledErgTarget(watts: number, settings: Pick<ControllerSettings, 'intensityPct' | 'ergOffsetW'>): number {
  return Math.round((watts * settings.intensityPct) / 100 + settings.ergOffsetW)
}

export function clampToRange(value: number, range: Range | undefined): number {
  if (!range) return value
  let v = Math.max(range.min, Math.min(range.max, value))
  if (range.step > 0) v = range.min + Math.round((v - range.min) / range.step) * range.step
  return v
}

export interface DecideContext {
  settings: ControllerSettings
  powerRange?: Range
}

/**
 * Pure: given the current state and inputs, returns the next state and at most
 * one command to send now. Callers must report the send result through
 * `acknowledge()` so `applied` tracks what the trainer actually has.
 */
export function decide(
  prev: ControllerState,
  input: ControllerInputs,
  ctx: DecideContext,
): { state: ControllerState; command: TrainerCommand | null } {
  const { settings } = ctx
  const s: ControllerState = {
    ...prev,
    spiral: { ...prev.spiral },
    hrErg: { ...prev.hrErg },
  }
  // a dare's overlay whose time is up comes off here, whether or not anyone takes it off (handing ERG back to ERG soft-starts)
  if (s.overlay && input.now >= s.overlay.until) {
    if (s.overlay.ergAs && (s.desired.mode === 'erg' || s.desired.mode === 'hr')) s.wantsSoftStart = true
    s.overlay = null
  }

  // a hand-off from ERG to Slope eases in from the first command it sends: from the grade stamped as it was laid (the
  // one that asks what ERG was asking), or from level (or its own grade, if that's easier) when there was none to stamp
  // (laid before the ride was in ERG or HR-ERG), so the ramp and the OVERLAY_GRADE_JUMP cap always hold
  const on = input.paused ? null : activeOverlay(s.overlay, input.now)
  if (on?.ergAs && on.handedAt === undefined && (s.desired.mode === 'erg' || s.desired.mode === 'hr'))
    s.overlay = { ...on, handedAt: input.now, ...(on.ergAs.mode === 'sim' && on.fromGradePct === undefined ? { fromGradePct: Math.min(on.ergAs.gradePct, 0) } : {}) }
  const effective = computeEffective(s, input, ctx)
  s.effective = effective

  if (!shouldSend(s, effective, input.now, settings)) return { state: s, command: null }
  return { state: s, command: effective }
}

/** Records that `decide()`'s command was actually sent at `now`. */
export function markSent(prev: ControllerState, now: number): ControllerState {
  return { ...prev, lastSentAt: now }
}

/** Retry delays after a failed send, from when it was sent. */
export const RETRY_MS: Record<Exclude<CommandResult, 'ok'>, number> = {
  'not-permitted': 5000,
  unsupported: 10_000,
  rejected: 1000,
  timeout: 1000,
  disconnected: 1000,
}

/** Records the outcome of sending `cmd`. */
export function acknowledge(prev: ControllerState, cmd: TrainerCommand, result: CommandResult): ControllerState {
  if (result === 'ok') return { ...prev, applied: cmd, retryAt: null }
  // Anything else: we no longer know what the trainer holds; resend after a pause.
  return { ...prev, applied: null, retryAt: (prev.lastSentAt ?? 0) + RETRY_MS[result] }
}

/** Sets a new desired state; mode changes into ERG arm the soft start. Going idle (a ride over) drops any dare's overlay. */
export function setDesired(prev: ControllerState, desired: Desired): ControllerState {
  const enteringErg = (desired.mode === 'erg' || desired.mode === 'hr') && prev.desired.mode !== desired.mode
  const next: ControllerState = { ...prev, desired, ...(desired.mode === 'idle' ? { overlay: null } : {}) }
  if (enteringErg) next.wantsSoftStart = true
  if (desired.mode !== 'hr') next.hrErg = { watts: null, integral: 0, lastUpdate: null }
  if (desired.mode !== 'erg' && desired.mode !== 'hr') {
    next.softStart = null
    next.spiral = { lowSince: null, active: false, recoverSince: null, armed: false }
  }
  return next
}

/**
 * Lays an overlay over what the ride wants, or with null takes it off. Handing ERG to another mode and back arms the
 * soft start, as any way into ERG does.
 */
export function setOverlay(prev: ControllerState, overlay: TrainerOverlay | null): ControllerState {
  const ergish = prev.desired.mode === 'erg' || prev.desired.mode === 'hr'
  const wasAs = !!prev.overlay?.ergAs
  const nowAs = !!overlay?.ergAs
  const next: ControllerState = { ...prev, overlay }
  if (ergish && wasAs && !nowAs) next.wantsSoftStart = true
  return next
}

/** What the trainer is asked for once an overlay still on at `now` is laid over what the ride wants (a dare's ERG, grade or Level). */
export function overlaid(d: Desired, overlay: TrainerOverlay | null, now: number): Desired {
  const o = activeOverlay(overlay, now)
  if (!o) return d
  if ((d.mode === 'erg' || d.mode === 'hr') && o.ergAs) return o.ergAs.mode === 'sim' ? { mode: 'sim', gradePct: handedGrade(o, o.ergAs.gradePct, now) } : o.ergAs
  if (d.mode === 'sim') return { mode: 'sim', gradePct: overlaidGrade(d.gradePct, o, now) }
  if (d.mode === 'resistance') return { mode: 'resistance', pct: overlaidLevel(d.pct, o, now) }
  return d
}

/**
 * A new trainer was bound (or reconnected): its state is unknown, so reapply.
 * No soft start: a reconnect should be invisible to the rider, and the
 * trainer's own ERG ramp covers a trainer that rebooted.
 */
export function markUnknown(prev: ControllerState): ControllerState {
  return { ...prev, applied: null, lastSentAt: null, retryAt: null }
}

function computeEffective(s: ControllerState, input: ControllerInputs, ctx: DecideContext): TrainerCommand {
  const { settings } = ctx
  // a dare's overlay (ERG's watts are laid over below, once intensity is applied); never while paused, which lets go first
  const o = input.paused ? null : activeOverlay(s.overlay, input.now)
  const d = overlaid(s.desired, o, input.now)

  if (d.mode === 'idle') {
    s.guard = 'none'
    // A trainer keeps the last command it was sent, so ending a workout on a
    // 300 W interval would leave 300 W on. Let go once, to the paused load;
    // after that nothing goes out, so another app can take over.
    const a = s.applied
    return a && a.kind !== 'idle' ? { kind: 'resistance', pct: settings.pausedResistancePct } : { kind: 'idle' }
  }

  if (d.mode === 'resistance') {
    s.guard = input.paused ? 'paused' : 'none'
    // a virtual gear scales the ride's own Level as a real one scales the load at the pedals; a dare's change, or a
    // hand-off to Level, goes on top as it is
    const own = s.desired.mode === 'resistance' ? s.desired.pct : null
    const ratio = gearRatio(settings.gear ?? NEUTRAL_GEAR)
    const pct = own === null || ratio === 1 ? d.pct : round(own * ratio + (d.pct - own), 1)
    return { kind: 'resistance', pct: clamp(pct, 0, 100) }
  }

  if (d.mode === 'sim') {
    s.guard = 'none'
    const felt = scaleGrade(d.gradePct, settings.slope)
    // a virtual gear works on the ride's own grade only: a dare's extra (held to OVERLAY_GRADE_JUMP and eased in) goes
    // on top as it is, so a gear never steepens a dare past its cap; a hand-off from ERG isn't geared at all
    const own = s.desired.mode === 'sim' ? scaleGrade(s.desired.gradePct, settings.slope) : null
    const ratio = gearRatio(settings.gear ?? NEUTRAL_GEAR)
    // the rider's Grade limit (and GEARED_GRADE_LIMIT) holds over the lot, the dare's extra included
    const limit = Math.min(settings.slope.limitPct, GEARED_GRADE_LIMIT)
    const geared =
      own === null || ratio === 1
        ? felt
        : clamp(gearedGrade(own, ratio, settings.sim, input.gearSpeedMps ?? input.speedMps, SIM_MASS_KG) + (felt - own), -limit, limit)
    return {
      kind: 'sim',
      gradePct: round(geared, 2),
      windMps: settings.sim.windMps,
      crr: settings.sim.crr,
      cwKgPerM: settings.sim.cwKgPerM,
    }
  }

  // ---- ERG and HR-ERG ----
  if (input.paused) {
    s.guard = 'paused'
    s.wantsSoftStart = true
    s.softStart = null
    // starting again from a stop is not a spiral: re-arm once they're pedalling
    s.spiral = { lowSince: null, active: false, recoverSince: null, armed: false }
    return { kind: 'resistance', pct: settings.pausedResistancePct }
  }

  let targetW: number
  if (d.mode === 'hr') {
    // never past HR-ERG's own most
    targetW = Math.min(settings.hrErg.maxW, overlaidWatts(hrErgStep(s, d.targetBpm, input, settings), o, input.now))
  } else {
    // PowerMatch scales only what the trainer is asked for; the rider's target stays as written (a dare's laid over it).
    targetW = overlaidWatts(scaledErgTarget(d.watts, settings), o, input.now) * settings.powerMatchFactor
  }
  targetW = clampToRange(Math.round(targetW), ctx.powerRange)

  // Spiral-of-death guard: cadence has collapsed under a high ERG load.
  if (settings.spiralGuard.enabled && input.cadence !== null) {
    const g = settings.spiralGuard
    if (!s.spiral.active) {
      if (!s.spiral.armed) {
        if (input.cadence >= g.recoverCadenceRpm) s.spiral.armed = true
      } else if (input.cadence < g.lowCadenceRpm) {
        s.spiral.lowSince ??= input.now
        if (input.now - s.spiral.lowSince >= g.lowForS * 1000) {
          s.spiral = { lowSince: null, active: true, recoverSince: null, armed: true }
        }
      } else {
        s.spiral.lowSince = null
      }
    } else if (input.cadence >= g.recoverCadenceRpm) {
      s.spiral.recoverSince ??= input.now
      if (input.now - s.spiral.recoverSince >= g.recoverForS * 1000) {
        s.spiral = { lowSince: null, active: false, recoverSince: null, armed: true }
        s.wantsSoftStart = true
      }
    } else {
      s.spiral.recoverSince = null
    }
    if (s.spiral.active) {
      s.guard = 'spiral'
      return { kind: 'resistance', pct: g.releasePct }
    }
  }

  // Soft start: ramp linearly from the rider's current power to target.
  if (s.wantsSoftStart) {
    s.wantsSoftStart = false
    const fromW = Math.max(0, Math.min(targetW, input.power ?? targetW * 0.5))
    s.softStart = settings.ergSoftStartS > 0 && fromW < targetW - 10 ? { fromW, startedAt: input.now } : null
  }
  // It ends once the ramp is within the deadband of the target, not only when its time is up: a last
  // step of target − 1 W would be too close for the target itself to go out, and the trainer would
  // hold 1 W under it for as long as the target stayed the same.
  if (s.softStart) {
    const frac = (input.now - s.softStart.startedAt) / (settings.ergSoftStartS * 1000)
    const w = Math.round(s.softStart.fromW + (targetW - s.softStart.fromW) * frac)
    if (frac < 1 && targetW - w >= settings.ergDeadbandW) {
      s.guard = 'soft-start'
      return { kind: 'erg', watts: w }
    }
    s.softStart = null
  }

  s.guard = 'none'
  return { kind: 'erg', watts: targetW }
}

function hrErgStep(s: ControllerState, targetBpm: number, input: ControllerInputs, settings: ControllerSettings): number {
  const k = settings.hrErg
  const current = s.hrErg.watts
  if (current === null) {
    const start = clamp(input.power ?? (k.minW + k.maxW) / 3, k.minW, k.maxW)
    s.hrErg = { watts: start, integral: 0, lastUpdate: input.now }
    return start
  }
  // Stopped, or released by the spiral guard: the heart rate falls whatever the
  // target is, so hold it rather than wind it up to maxW for the restart.
  const pedalling = !s.spiral.active && (input.power ?? 0) > 0 && (input.cadence === null || input.cadence >= settings.spiralGuard.lowCadenceRpm)
  if (!pedalling) {
    s.hrErg = { ...s.hrErg, lastUpdate: input.now }
    return current
  }
  if (input.hr !== null && s.hrErg.lastUpdate !== null && input.now - s.hrErg.lastUpdate >= k.updateS * 1000) {
    const err = targetBpm - input.hr
    const integral = clamp(s.hrErg.integral + err * k.updateS, -600, 600)
    const watts = clamp(current + k.kp * err + k.ki * integral * 0.1, k.minW, k.maxW)
    s.hrErg = { watts, integral, lastUpdate: input.now }
    return watts
  }
  return current
}

function shouldSend(s: ControllerState, cmd: TrainerCommand, now: number, settings: ControllerSettings): boolean {
  if (cmd.kind === 'idle') return false
  if (s.retryAt !== null && now < s.retryAt) return false
  const a = s.applied
  const sinceLast = s.lastSentAt === null ? Infinity : now - s.lastSentAt
  const modeChanged = !a || a.kind !== cmd.kind
  // Mode changes go out quickly (but never more than 4/s); tweaks honour the interval.
  const minGap = modeChanged ? Math.min(250, settings.minCommandIntervalMs) : settings.minCommandIntervalMs
  if (sinceLast < minGap) return false
  if (modeChanged) return true
  switch (cmd.kind) {
    case 'erg':
      return Math.abs(cmd.watts - (a as { watts: number }).watts) >= settings.ergDeadbandW
    case 'resistance':
      return Math.abs(cmd.pct - (a as { pct: number }).pct) >= settings.resistanceDeadbandPct
    case 'sim': {
      const prev = a as Extract<TrainerCommand, { kind: 'sim' }>
      return (
        Math.abs(cmd.gradePct - prev.gradePct) >= settings.simDeadbandPct ||
        cmd.windMps !== prev.windMps ||
        cmd.crr !== prev.crr ||
        cmd.cwKgPerM !== prev.cwKgPerM
      )
    }
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp

// ---------------------------------------------------------------------------

export interface TrainerSink {
  send(cmd: TrainerCommand): Promise<CommandResult>
  readonly powerRange?: Range
  /** The trainer takes Slope (SIM) commands; false for an ERG-only one, which a hand-off from ERG to Slope can't reach. */
  readonly takesSim?: boolean
}

export type ControllerEvent =
  | { type: 'sent'; command: TrainerCommand; result: CommandResult }
  | { type: 'guard'; guard: Guard }
  | { type: 'control-lost' }

/**
 * Stateful wrapper: owns the state, binds to the current trainer sink and
 * performs sends. Call `tick()` from the ride engine (e.g. every 250 ms).
 */
export class TrainerController {
  private state = initialControllerState()
  private sink: TrainerSink | null = null
  private inFlight = false
  private readonly listeners = new Set<(e: ControllerEvent) => void>()
  /** The clock as of the last tick, for stamping an overlay's end. */
  private lastNow = 0
  /** The rider's speed and power as of the last tick, for where a hand-off from ERG to Slope starts. */
  private lastSpeed: number | null = null
  private lastPower: number | null = null
  /** The speed for a virtual gear's air term: an average over about GEAR_SPEED_S. */
  private gearSpeed: number | null = null
  private gearSpeedAt: number | null = null
  /** The gear as eased so far (fractional mid-shift), and when. */
  private gearNow: number | null = null
  private gearAt: number | null = null
  private gearTarget: number | null = null
  private gearRate = 1 / 1000

  constructor(private settings: ControllerSettings = DEFAULT_CONTROLLER_SETTINGS) {}

  get snapshot(): Readonly<ControllerState> {
    return this.state
  }
  get currentSettings(): Readonly<ControllerSettings> {
    return this.settings
  }

  on(listener: (e: ControllerEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  bind(sink: TrainerSink | null): void {
    this.sink = sink
    this.state = markUnknown(this.state)
  }

  setDesired(desired: Desired): void {
    this.state = setDesired(this.state, desired)
  }

  /** Whether the trainer bound now takes Slope commands (true when it doesn't say). */
  get takesSim(): boolean {
    return this.sink?.takesSim !== false
  }

  /**
   * A dare's change over what the ride wants for `forMs` from now, or with null taken off; what the ride wants stays as
   * it was underneath. It ends by itself after `forMs` (by this controller's clock) even if nobody takes it off.
   */
  setOverlay(overlay: OverlayShape | null, forMs = 0): void {
    if (!overlay || forMs <= 0) {
      // a tailwind taken off eases back out over OVERLAY_RAMP_MS (its end brought forward), never a step back up; one
      // that added load comes off at once
      const on = activeOverlay(this.state.overlay, this.lastNow)
      if (on && overlayLightens(on)) {
        this.state = setOverlay(this.state, { ...on, until: Math.min(on.until, this.lastNow + OVERLAY_RAMP_MS) })
        return
      }
    }
    this.state = setOverlay(this.state, overlay && forMs > 0 ? { ...overlay, since: this.lastNow, until: this.lastNow + forMs, ...this.handOff(overlay) } : null)
  }

  /**
   * Where a hand-off from ERG to Slope starts its grade: carried on from one already under way (the Hogfather's second
   * leg), else the grade that asks what ERG is asking now (the command sent, or the power read) at the rider's speed, else
   * level or the overlay's own grade, whichever is easier. Nothing for any other overlay.
   */
  private handOff(o: OverlayShape): { fromGradePct?: number } {
    const as = o.ergAs
    const ergish = this.state.desired.mode === 'erg' || this.state.desired.mode === 'hr'
    if (!as || as.mode !== 'sim' || !ergish) return {}
    const on = activeOverlay(this.state.overlay, this.lastNow)
    if (on?.ergAs?.mode === 'sim') return { fromGradePct: handedGrade(on, on.ergAs.gradePct, this.lastNow) }
    const eff = this.state.effective
    const watts = eff?.kind === 'erg' ? eff.watts / (this.settings.powerMatchFactor || 1) : this.lastPower
    const from = watts === null ? null : gradeForWatts(watts, this.lastSpeed, this.settings)
    return { fromGradePct: Math.min(as.gradePct, from ?? 0) }
  }

  updateSettings(patch: Partial<ControllerSettings>): void {
    this.settings = { ...this.settings, ...patch }
  }

  /** Nudge ERG intensity by ±pct (e.g. +1 / −5). Clamped 50–200 %. */
  adjustIntensity(deltaPct: number): number {
    const next = clamp(this.settings.intensityPct + deltaPct, 50, 200)
    this.settings = { ...this.settings, intensityPct: next }
    return next
  }

  tick(input: ControllerInputs): void {
    this.smoothSpeed(input)
    const gear = this.easeGear(input.now)
    // while a shift eases in the trainer hears it every GEAR_SHIFT_COMMAND_MS, so it's a ramp, not one late step
    const interval = this.shifting ? Math.min(this.settings.minCommandIntervalMs, GEAR_SHIFT_COMMAND_MS) : this.settings.minCommandIntervalMs
    input = { ...input, gearSpeedMps: this.gearSpeed }
    this.lastNow = input.now
    this.lastSpeed = input.speedMps ?? null
    this.lastPower = input.power
    const prevGuard = this.state.guard
    const { state, command } = decide(this.state, input, { settings: { ...this.settings, gear, minCommandIntervalMs: interval }, powerRange: this.sink?.powerRange })
    this.state = state
    if (state.guard !== prevGuard) this.emit({ type: 'guard', guard: state.guard })
    if (!command || !this.sink || this.inFlight) return
    const sink = this.sink
    this.state = markSent(this.state, input.now)
    this.inFlight = true
    void sink
      .send(command)
      .catch((): CommandResult => 'disconnected')
      .then((result) => {
        this.inFlight = false
        if (this.sink !== sink) return
        this.state = acknowledge(this.state, command, result)
        this.emit({ type: 'sent', command, result })
        if (result === 'not-permitted') this.emit({ type: 'control-lost' })
      })
  }

  /**
   * The gear the trainer gets now: a shift eases in over GEAR_SHIFT_MS, as a real shift takes a moment (and the knees
   * get no step). Several clicks ease in together over the same time, from wherever the last shift had got to.
   */
  private easeGear(now: number): number {
    const target = this.settings.gear
    const dt = this.gearAt === null ? 0 : Math.max(0, now - this.gearAt)
    this.gearAt = now
    if (this.gearNow === null) this.gearNow = target
    // the rate is set when the rider shifts: however many gears are clicked, they ease in over GEAR_SHIFT_MS together
    if (target !== this.gearTarget) {
      this.gearTarget = target
      this.gearRate = Math.max(1, Math.abs(target - this.gearNow)) / GEAR_SHIFT_MS
    }
    const step = dt * this.gearRate
    this.gearNow = Math.abs(target - this.gearNow) <= step ? target : this.gearNow + Math.sign(target - this.gearNow) * step
    return this.gearNow
  }

  /** Mid-shift, a gear is on its way. */
  private get shifting(): boolean {
    return this.gearNow !== null && this.gearNow !== this.settings.gear
  }

  private smoothSpeed(input: ControllerInputs): void {
    const v = input.speedMps
    if (v === null || v === undefined || !Number.isFinite(v)) {
      this.gearSpeed = null
      this.gearSpeedAt = null
      return
    }
    const dt = this.gearSpeedAt === null ? null : Math.max(0, input.now - this.gearSpeedAt) / 1000
    this.gearSpeedAt = input.now
    if (this.gearSpeed === null || dt === null) this.gearSpeed = v
    else this.gearSpeed += (v - this.gearSpeed) * (1 - Math.exp(-dt / GEAR_SPEED_S))
  }

  private emit(e: ControllerEvent): void {
    for (const l of this.listeners) l(e)
  }
}
