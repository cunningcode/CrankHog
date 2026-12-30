// CrankHog's workouts as Garmin Connect's Training API takes them, so a
// rider can send a planned session to their Garmin watch or bike computer
// (renderer plan/garmin-push.ts; CrankHog's server sends it,
// supabase/functions/garmin-oauth). Pure, so the shapes are tested here.
//
// - A bike workout: power targets in watts from the rider's FTP as it is when
//   sent (Garmin's percent would use the device's own FTP), each with a little
//   room either side; intervals as repeats; a ramp, which Garmin has no step
//   for, as a few steady steps climbing (or falling) through it; free ride and
//   max efforts open; cadence as a second target.
// - A run: time or distance steps with pace (as speed), heart rate or nothing;
//   percent targets worked out from the rider's thresholds.
// - A swim: distance steps in the pool's unit, rests as fixed rests, the stroke
//   and drill from the step's words, a pace as Garmin's pace target.
// - Strength and other sessions written before they had a kind: timed steps
//   with their words, as a strength, yoga or pilates workout when the name says
//   so, else cardio.
// - Strength, cardio, yoga and pilates sessions (a `kind:` line, or reps or
//   weights in the steps): each step's exercise from Garmin's own list
//   (core/workout/exercises.ts), counted in reps (strength and cardio; Garmin
//   counts reps in no other sport, so elsewhere a step of reps waits for the lap
//   button) or time, with its weight (strength only, as Garmin takes it), rests
//   as rests, and a heart-rate target where the step has one.
// - A session with no steps but a length (an easy run, 40 minutes): one step.
// - A day's sessions together (a brick, a triathlon day): one multisport workout,
//   each sport a segment, with transitions.
// Garmin takes at most 100 steps in a workout (250 across a multisport); more is refused here, with words.
import type { CadenceTarget, PowerTarget, Segment, Workout } from './model'
import { isSessionKind, KIND_FAMILY, matchExercise, type SessionKind } from './exercises'
import { yardPool } from '../multisport/pool'
import type { PoolLength, SessionSection, SessionStep, StepTarget } from '../multisport/model'
import type { SessionThresholds } from '../multisport/estimate'
import { PACE_ZONE_FRACTION } from '../multisport/estimate'

/** One step of a Garmin workout (WorkoutStep), or a repeat of some (WorkoutRepeatStep). */
export type GarminStep = GarminWorkoutStep | GarminRepeatStep

export interface GarminWorkoutStep {
  type: 'WorkoutStep'
  stepOrder: number
  intensity: 'WARMUP' | 'COOLDOWN' | 'ACTIVE' | 'INTERVAL' | 'RECOVERY' | 'REST'
  description: string | null
  durationType: 'TIME' | 'DISTANCE' | 'OPEN' | 'FIXED_REST' | 'REPS'
  durationValue: number | null
  durationValueType: 'METER' | 'YARD' | null
  targetType: 'POWER' | 'HEART_RATE' | 'PACE' | 'OPEN' | null
  targetValue: number | null
  targetValueLow: number | null
  targetValueHigh: number | null
  targetValueType: 'PERCENT' | null
  secondaryTargetType: 'CADENCE' | 'PACE_ZONE' | null
  secondaryTargetValue: number | null
  secondaryTargetValueLow: number | null
  secondaryTargetValueHigh: number | null
  secondaryTargetValueType: null
  strokeType: 'FREESTYLE' | 'BACKSTROKE' | 'BREASTSTROKE' | 'BUTTERFLY' | 'IM' | 'CHOICE' | 'MIXED' | null
  drillType: 'KICK' | 'PULL' | null
  equipmentType: null
  /** Strength, cardio, yoga and pilates: the exercise, from Garmin's own list. */
  exerciseCategory: string | null
  exerciseName: string | null
  /** Strength: kilograms, and the unit the watch shows them in. */
  weightValue: number | null
  weightDisplayUnit: 'KILOGRAM' | 'POUND' | null
}

export interface GarminRepeatStep {
  type: 'WorkoutRepeatStep'
  stepOrder: number
  repeatType: 'REPEAT_UNTIL_STEPS_CMPLT'
  repeatValue: number
  skipLastRestStep: boolean
  steps: GarminWorkoutStep[]
}

export type GarminSport = 'CYCLING' | 'RUNNING' | 'LAP_SWIMMING' | 'STRENGTH_TRAINING' | 'CARDIO_TRAINING' | 'YOGA' | 'PILATES'
type GarminWorkoutSport = GarminSport | 'MULTI_SPORT'

export interface GarminSegment {
  segmentOrder: number
  sport: GarminSport
  poolLength: number | null
  poolLengthUnit: 'METER' | 'YARD' | null
  steps: GarminStep[]
}

export interface GarminWorkout {
  workoutName: string
  description: string | null
  sport: GarminWorkoutSport
  poolLength: number | null
  poolLengthUnit: 'METER' | 'YARD' | null
  workoutProvider: string
  workoutSourceId: string
  isSessionTransitionEnabled: boolean
  segments: GarminSegment[]
}

/** Garmin's most steps across a multisport workout, and segments in one. */
export const GARMIN_MAX_MULTISPORT_STEPS = 250
const MAX_SEGMENTS = 25

/**
 * The newest version of how sessions are built for Garmin here. Each workout made carries the version its rules need
 * (`version` on the result): bump this, and give that version to what would come out differently, whenever a change
 * makes the same session come out differently, so a newer app sends what an older one sent again (once), and an older
 * app leaves a newer one's alone rather than the two re-sending each other's forever (renderer plan/garmin-push.ts
 * `followGarminEdits`). 2: strength, cardio, yoga and pilates sessions by exercise (a kind, reps or weights); 3: a swim
 * written in yards with no pool goes as a 25 yd pool (as 25 m before, so 200 yd went as 175 m). Every other session
 * still comes out as in 1, so it isn't sent again.
 */
export const GARMIN_WORKOUT_VERSION = 3

/** Garmin's most steps in a single-sport workout. */

export const GARMIN_MAX_STEPS = 100
/** A ramp becomes at most this many steady steps. */
const RAMP_STEPS = 4
/** Room either side of a power target with no range of its own: 3 %, at least 5 W. */
const POWER_ROOM = 0.03
const PROVIDER = 'CrankHog'

/** A workout for Garmin, and the version of the rules it was made by (GARMIN_WORKOUT_VERSION), or why there's none. */
export type GarminWorkoutResult = { ok: true; workout: GarminWorkout; version: number } | { ok: false; problem: string }

const blank = (): Omit<GarminWorkoutStep, 'stepOrder' | 'intensity' | 'durationType' | 'durationValue'> => ({
  type: 'WorkoutStep',
  description: null,
  durationValueType: null,
  targetType: 'OPEN',
  targetValue: null,
  targetValueLow: null,
  targetValueHigh: null,
  targetValueType: null,
  secondaryTargetType: null,
  secondaryTargetValue: null,
  secondaryTargetValueLow: null,
  secondaryTargetValueHigh: null,
  secondaryTargetValueType: null,
  strokeType: null,
  drillType: null,
  equipmentType: null,
  exerciseCategory: null,
  exerciseName: null,
  weightValue: null,
  weightDisplayUnit: null,
})

const clip = (s: string | undefined | null, max: number) => {
  const t = s?.trim()
  return t ? t.slice(0, max) : null
}

/** Numbers each step in order, a repeat before the steps in it (Garmin's examples), from `start`. Returns how many plain steps there are. */
function number(steps: GarminStep[], start = 0): number {
  let order = start
  let plain = 0
  for (const s of steps) {
    s.stepOrder = ++order
    if (s.type === 'WorkoutRepeatStep') {
      for (const c of s.steps) {
        c.stepOrder = ++order
        plain++
      }
    } else plain++
  }
  return plain
}

function finish(name: string, description: string | null, sport: GarminSport, steps: GarminStep[], pool: { length: number; unit: 'METER' | 'YARD' } | null, version = 1): GarminWorkoutResult {
  if (steps.length === 0) return { ok: false, problem: 'It has no steps to send.' }
  const count = number(steps)
  if (count > GARMIN_MAX_STEPS) return { ok: false, problem: `It has ${count} steps, and Garmin takes at most ${GARMIN_MAX_STEPS}.` }
  const poolLength = pool?.length ?? null
  const poolLengthUnit = pool?.unit ?? null
  return {
    ok: true,
    workout: {
      workoutName: clip(name, 80) ?? 'CrankHog workout',
      description: clip(description, 1024),
      sport,
      poolLength,
      poolLengthUnit,
      workoutProvider: PROVIDER,
      workoutSourceId: PROVIDER,
      isSessionTransitionEnabled: false,
      segments: [{ segmentOrder: 1, sport, poolLength, poolLengthUnit, steps }],
    },
    version,
  }
}

// Bike workouts ----------------------------------------------------------------------------------

const watts = (p: PowerTarget, ftpW: number, v = p.value) => (p.unit === 'ftp' ? v * ftpW : v)

/** A power target as a watt range: its own range when it has one, else 3 % either side (at least 5 W). */
function powerRange(p: PowerTarget, ftpW: number): { low: number; high: number } {
  if (p.low !== undefined && p.high !== undefined && p.low < p.high) return { low: Math.round(watts(p, ftpW, p.low)), high: Math.round(watts(p, ftpW, p.high)) }
  const w = watts(p, ftpW)
  const room = Math.max(5, w * POWER_ROOM)
  return { low: Math.max(0, Math.round(w - room)), high: Math.round(w + room) }
}

/** Easy, steady, hard: Garmin's intensity for a power held at `fraction` of FTP. */
const intensityOf = (fraction: number): GarminWorkoutStep['intensity'] => (fraction >= 0.9 ? 'INTERVAL' : fraction < 0.6 ? 'RECOVERY' : 'ACTIVE')

function cadence(step: GarminWorkoutStep, c: CadenceTarget | undefined): GarminWorkoutStep {
  if (!c) return step
  const low = c.low ?? c.rpm
  const high = c.high ?? c.rpm
  if (low === undefined || high === undefined) return step
  return { ...step, secondaryTargetType: 'CADENCE', secondaryTargetValueLow: Math.round(low), secondaryTargetValueHigh: Math.round(high) }
}

function powerStep(durationS: number, p: PowerTarget, ftpW: number, intensity: GarminWorkoutStep['intensity'], label?: string, c?: CadenceTarget): GarminWorkoutStep {
  const { low, high } = powerRange(p, ftpW)
  return cadence({ ...blank(), stepOrder: 0, intensity, description: clip(label, 512), durationType: 'TIME', durationValue: Math.round(durationS), targetType: 'POWER', targetValueLow: low, targetValueHigh: high }, c)
}

function openStep(durationS: number, intensity: GarminWorkoutStep['intensity'], description: string | null, c?: CadenceTarget): GarminWorkoutStep {
  return cadence({ ...blank(), stepOrder: 0, intensity, description, durationType: 'TIME', durationValue: Math.round(durationS) }, c)
}

const fractionOf = (p: PowerTarget, ftpW: number) => watts(p, ftpW) / ftpW

function segmentSteps(s: Segment, ftpW: number): GarminStep[] {
  switch (s.kind) {
    case 'steady':
      return [powerStep(s.durationS, s.power, ftpW, intensityOf(fractionOf(s.power, ftpW)), s.label, s.cadence)]
    case 'ramp': {
      // Garmin has no ramp: a few steady steps through it, each at the ramp's power halfway through its slice
      const n = Math.max(1, Math.min(RAMP_STEPS, Math.floor(s.durationS / 60)))
      const from = watts(s.from, ftpW)
      const to = watts(s.to, ftpW)
      const intensity = s.role === 'warmup' ? 'WARMUP' : s.role === 'cooldown' ? 'COOLDOWN' : intensityOf(Math.max(from, to) / ftpW)
      const out: GarminWorkoutStep[] = []
      let done = 0
      for (let i = 0; i < n; i++) {
        const length = i === n - 1 ? s.durationS - done : Math.round(s.durationS / n)
        done += length
        const w = from + ((to - from) * (i + 0.5)) / n
        out.push(powerStep(length, { unit: 'watts', value: w }, ftpW, intensity, s.label, s.cadence))
      }
      return out
    }
    case 'intervals':
      return [
        {
          type: 'WorkoutRepeatStep',
          stepOrder: 0,
          repeatType: 'REPEAT_UNTIL_STEPS_CMPLT',
          repeatValue: Math.max(1, Math.round(s.repeat)),
          skipLastRestStep: false,
          steps: [
            powerStep(s.on.durationS, s.on.power, ftpW, 'INTERVAL', s.on.label ?? s.label, s.on.cadence ?? s.cadence),
            powerStep(s.off.durationS, s.off.power, ftpW, 'RECOVERY', s.off.label, s.off.cadence ?? s.cadence),
          ],
        },
      ]
    case 'freeride':
      return [openStep(s.durationS, 'ACTIVE', clip(s.label, 512) ?? 'Free ride', s.cadence)]
    case 'maxeffort':
      return [openStep(s.durationS, 'INTERVAL', clip(s.label, 512) ?? 'All out', s.cadence)]
  }
}

/** A bike workout for a Garmin bike computer or watch, its power in watts from `ftpW`. */
export function garminBikeWorkout(w: Pick<Workout, 'name' | 'description' | 'segments'>, ftpW: number): GarminWorkoutResult {
  if (!(ftpW > 0)) return { ok: false, problem: 'Set your FTP first: the power targets go in watts.' }
  return finish(w.name, w.description ?? null, 'CYCLING', w.segments.flatMap((s) => segmentSteps(s, ftpW)), null)
}

// Runs and swims ---------------------------------------------------------------------------------

/** Speed in m/s for a pace of `seconds` per `per`. */
const speed = (seconds: number, per: 'km' | 'mi' | '100m' | '100y') => (per === 'km' ? 1000 : per === 'mi' ? 1609.344 : per === '100m' ? 100 : 91.44) / seconds

const POOL: Record<PoolLength, { length: number; unit: 'METER' | 'YARD' }> = { '25m': { length: 25, unit: 'METER' }, '50m': { length: 50, unit: 'METER' }, '25y': { length: 25, unit: 'YARD' } }

/** A pace target as a speed range in m/s (slow to fast), or null when it can't be worked out. */
function paceRange(t: StepTarget, swim: boolean, th: SessionThresholds): { low: number; high: number } | null {
  const threshold = swim ? th.swimCssSPer100m : th.runPaceSPerKm
  const per = swim ? '100m' : 'km'
  if (t.kind === 'pace') {
    const a = speed(t.high, t.per)
    const b = speed(t.low, t.per)
    return { low: Math.min(a, b), high: Math.max(a, b) }
  }
  if (!threshold) return null
  const at = speed(threshold, per)
  if (t.kind === 'pacePct') return { low: (at * Math.min(t.low, t.high)) / 100, high: (at * Math.max(t.low, t.high)) / 100 }
  if (t.kind === 'paceZone') {
    const f = PACE_ZONE_FRACTION[t.zone - 1]
    return f === undefined ? null : { low: at * (f - 0.03), high: at * (f + 0.03) }
  }
  return null
}

const round2 = (v: number) => Math.round(v * 1000) / 1000

function runTarget(step: GarminWorkoutStep, t: StepTarget | undefined, th: SessionThresholds): GarminWorkoutStep {
  if (!t) return step
  if (t.kind === 'hrZone') return { ...step, targetType: 'HEART_RATE', targetValue: Math.min(5, Math.max(1, t.zone)) }
  if (t.kind === 'bpm') return { ...step, targetType: 'HEART_RATE', targetValueLow: Math.round(t.low), targetValueHigh: Math.round(t.high) }
  if (t.kind === 'lthrPct') {
    // in beats from the rider's threshold heart rate when CrankHog knows it (a device's percent may be of its max)
    if (!th.lthr) return step
    return { ...step, targetType: 'HEART_RATE', targetValueLow: Math.round((th.lthr * Math.min(t.low, t.high)) / 100), targetValueHigh: Math.round((th.lthr * Math.max(t.low, t.high)) / 100) }
  }
  const r = paceRange(t, false, th)
  return r ? { ...step, targetType: 'PACE', targetValueLow: round2(r.low), targetValueHigh: round2(r.high) } : step
}

const STROKES: [RegExp, GarminWorkoutStep['strokeType']][] = [
  [/\bback/i, 'BACKSTROKE'],
  [/\bbreast/i, 'BREASTSTROKE'],
  [/\b(fly|butterfly)\b/i, 'BUTTERFLY'],
  [/\bIM\b/, 'IM'],
  [/\bchoice\b/i, 'CHOICE'],
  [/\bmixed\b/i, 'MIXED'],
]

/** The words of a run or swim section's title or step, as Garmin's intensity. */
function sessionIntensity(st: SessionStep, title: string | undefined, inRepeat: boolean): GarminWorkoutStep['intensity'] {
  const words = `${title ?? ''} ${st.note ?? ''}`
  if (st.rest) return inRepeat ? 'RECOVERY' : 'REST'
  if (/warm/i.test(words)) return 'WARMUP'
  if (/cool/i.test(words)) return 'COOLDOWN'
  if (/\b(easy|recover)/i.test(words)) return 'RECOVERY'
  return inRepeat ? 'INTERVAL' : 'ACTIVE'
}

/** A swim distance in the pool's own unit, in whole lengths of it (a watch counts lengths): 100 m in a 25 yd pool is 109 yd, so 100 yd, four lengths. */
function poolDistance(distanceM: number, pool: { length: number; unit: 'METER' | 'YARD' }): number {
  const inUnit = pool.unit === 'YARD' ? distanceM / 0.9144 : distanceM
  return Math.max(1, Math.round(inUnit / pool.length)) * pool.length
}

function sessionStep(st: SessionStep, title: string | undefined, inRepeat: boolean, swim: boolean, th: SessionThresholds, pool: { length: number; unit: 'METER' | 'YARD' } | null = null, other = false): GarminWorkoutStep {
  const base = { ...blank(), stepOrder: 0, intensity: sessionIntensity(st, title, inRepeat), description: clip(st.note, 512) }
  const length =
    st.distanceM !== undefined && swim && pool
      ? // a swim's lengths go in the pool's unit, whatever the step was written in: the watch counts that pool's lengths
        { durationType: 'DISTANCE' as const, durationValue: poolDistance(st.distanceM, pool), durationValueType: pool.unit }
      : st.distanceM !== undefined
      ? st.distanceUnit === 'y'
        ? { durationType: 'DISTANCE' as const, durationValue: Math.round(st.distanceM / 0.9144), durationValueType: 'YARD' as const }
        : { durationType: 'DISTANCE' as const, durationValue: Math.round(st.distanceM), durationValueType: 'METER' as const }
      : { durationType: 'TIME' as const, durationValue: Math.round(st.durationS ?? 0), durationValueType: null }
  // a strength or other session's step: its time and its words, no target
  if (other) return { ...base, ...length, targetType: 'OPEN' }
  if (!swim) return runTarget({ ...base, ...length }, st.target, th)
  // a swim: rests are fixed rests in seconds; targets go as Garmin's swim pace, never a primary target
  if (st.rest) return { ...base, durationType: 'FIXED_REST', durationValue: Math.round(st.durationS ?? 0), targetType: null }
  const note = st.note ?? ''
  const stroke = STROKES.find(([re]) => re.test(note))?.[1] ?? 'FREESTYLE'
  const drill = /\bkick/i.test(note) ? 'KICK' : /\bpull/i.test(note) ? 'PULL' : null
  const r = st.target ? paceRange(st.target, true, th) : null
  return {
    ...base,
    ...length,
    targetType: null,
    strokeType: stroke,
    drillType: drill,
    ...(r ? { secondaryTargetType: 'PACE_ZONE' as const, secondaryTargetValueLow: round2(r.low), secondaryTargetValueHigh: round2(r.high) } : {}),
  }
}

/** Garmin's sport for each kind of other session. */
export const KIND_SPORT: Record<SessionKind, GarminSport> = { strength: 'STRENGTH_TRAINING', cardio: 'CARDIO_TRAINING', yoga: 'YOGA', pilates: 'PILATES' }

/**
 * A strength, cardio, yoga or pilates step: its exercise when its words name one (the rest of the words its
 * description), counted in reps or time, its weight, a rest as a rest.
 */
function exerciseStep(st: SessionStep, title: string | undefined, sport: GarminSport, th: SessionThresholds): GarminWorkoutStep {
  const family = sport === 'YOGA' || sport === 'PILATES' ? KIND_FAMILY.yoga : KIND_FAMILY.strength
  const found = st.rest ? null : matchExercise(st.note, family)
  const words = `${title ?? ''} ${st.note ?? ''}`
  const intensity: GarminWorkoutStep['intensity'] = st.rest ? 'REST' : /warm/i.test(words) ? 'WARMUP' : /cool/i.test(words) ? 'COOLDOWN' : 'ACTIVE'
  // Garmin counts reps in strength and cardio only; anywhere else the step waits for the lap button, its count in its words
  const counted = sport === 'STRENGTH_TRAINING' || sport === 'CARDIO_TRAINING'
  const description = clip([st.reps !== undefined && !counted ? `${st.reps} reps` : '', found ? found.rest : (st.note ?? '')].filter(Boolean).join(' '), 512)
  const length =
    st.reps !== undefined
      ? counted
        ? { durationType: 'REPS' as const, durationValue: st.reps, durationValueType: null }
        : { durationType: 'OPEN' as const, durationValue: null, durationValueType: null }
      : st.distanceM !== undefined
        ? { durationType: 'DISTANCE' as const, durationValue: Math.round(st.distanceM), durationValueType: 'METER' as const }
        : { durationType: 'TIME' as const, durationValue: Math.round(st.durationS ?? 0), durationValueType: null }
  // Garmin takes a weight on strength steps only, always in kilograms (the Training API's weightValue, as the FIT SDK
  // keeps exercise weight): weightDisplayUnit only says how the watch shows it, so 35 lb goes as 15.88 with POUND
  const weight = sport === 'STRENGTH_TRAINING' && st.weightKg !== undefined && !st.rest ? { weightValue: Math.round(st.weightKg * 100) / 100, weightDisplayUnit: st.weightUnit === 'lb' ? ('POUND' as const) : ('KILOGRAM' as const) } : {}
  const step: GarminWorkoutStep = {
    ...blank(),
    stepOrder: 0,
    intensity,
    description,
    ...length,
    targetType: 'OPEN',
    ...(found ? { exerciseCategory: found.exercise.category, exerciseName: found.exercise.name } : {}),
    ...weight,
  }
  // a heart-rate target goes as one; no pace in a gym
  const t = st.target
  return t && !st.rest && (t.kind === 'hrZone' || t.kind === 'bpm' || t.kind === 'lthrPct') ? runTarget(step, t, th) : step
}

/** Whether a session of another kind is written by exercise: a kind, or reps or weights in its steps. */
const byExercise = (sections: readonly SessionSection[], kind: SessionKind | null | undefined) => !!kind || sections.some((s) => s.steps.some((st) => st.reps !== undefined || st.weightKg !== undefined))

/** What sport a session of another kind goes as: strength, yoga or pilates when its name says so, else cardio. */
export function otherSport(name: string): GarminSport {
  if (/yoga/i.test(name)) return 'YOGA'
  if (/pilates/i.test(name)) return 'PILATES'
  if (/\b(strength|gym|weights?|lift|lifting|core|circuit|crossfit|kettlebell)\b/i.test(name)) return 'STRENGTH_TRAINING'
  return 'CARDIO_TRAINING'
}

/**
 * Whether another sport's session goes to Garmin: one with a kind or written by exercise, or one whose name says gym,
 * yoga or pilates. A squash game has nothing for a watch to guide.
 */
export function otherGoesToGarmin(name: string, sections: readonly SessionSection[], kind: SessionKind | null | undefined): boolean {
  return byExercise(sections, isSessionKind(kind) ? kind : null) || otherSport(name) !== 'CARDIO_TRAINING'
}

/** Effort words as a heart-rate zone for a run with no steps of its own (zones 1-5). */
const EFFORT_ZONE: Record<string, number> = { easy: 2, moderate: 3, hard: 4, max: 5 }

/**
 * A run, swim or other session (its steps as parsed from intervals.icu text, core/multisport/parse.ts) for a Garmin
 * watch. One with no steps but a length goes as a single step of that length (a run at the effort's heart-rate zone).
 * Swims need their pool: one with none goes as a 25 yd pool when it's
 * written in yards, else as a 25 m one.
 */
export function garminSessionWorkout(input: {
  sport: 'run' | 'swim' | 'other'
  name: string
  notes?: string | null
  sections: readonly SessionSection[]
  pool?: PoolLength | null
  thresholds: SessionThresholds
  /** For a session with no steps: how long, and how hard. */
  durationS?: number | null
  effort?: string | null
  /** Other sessions: strength, cardio, yoga or pilates (its `kind:` line). */
  kind?: SessionKind | null
}): GarminWorkoutResult {
  const swim = input.sport === 'swim'
  const other = input.sport === 'other'
  // a kind this build doesn't know (synced from a newer one) is no kind
  const kind = isSessionKind(input.kind) ? input.kind : null
  const exercises = other && byExercise(input.sections, kind)
  const yards = swim && !input.pool ? yardPool(input.sections) : null
  const pool = swim ? POOL[input.pool ?? yards ?? '25m'] : null
  const sport: GarminSport = swim ? 'LAP_SWIMMING' : other ? (kind ? KIND_SPORT[kind] : otherSport(input.name)) : 'RUNNING'
  const steps: GarminStep[] = []
  for (const sec of input.sections) {
    const inRepeat = sec.repeat > 1
    const made = sec.steps
      .filter((st) => st.durationS !== undefined || st.distanceM !== undefined || st.reps !== undefined)
      .map((st) => (exercises ? exerciseStep(st, sec.title, sport, input.thresholds) : sessionStep(st, sec.title, inRepeat, swim, input.thresholds, pool, other)))
    if (made.length === 0) continue
    if (inRepeat) steps.push({ type: 'WorkoutRepeatStep', stepOrder: 0, repeatType: 'REPEAT_UNTIL_STEPS_CMPLT', repeatValue: Math.round(sec.repeat), skipLastRestStep: swim, steps: made })
    else steps.push(...made)
  }
  if (steps.length === 0 && input.durationS && input.durationS > 0 && !swim) {
    const zone = input.sport === 'run' && input.effort ? EFFORT_ZONE[input.effort] : undefined
    steps.push({
      ...blank(),
      stepOrder: 0,
      intensity: 'ACTIVE',
      description: clip(input.effort ? `${input.effort.charAt(0).toUpperCase()}${input.effort.slice(1)}` : null, 512),
      durationType: 'TIME',
      durationValue: Math.round(input.durationS),
      ...(zone ? { targetType: 'HEART_RATE' as const, targetValue: zone } : {}),
    })
  }
  return finish(input.name, input.notes ?? null, sport, steps, pool, exercises ? 2 : yards ? 3 : 1)
}

/**
 * A day's sessions as one multisport workout (a brick, a triathlon day): each one's steps a segment, in order, with
 * transitions between. At most 25 sports and 250 steps; a swim's pool goes for the workout.
 */
export function garminMultisport(name: string, parts: readonly GarminWorkout[], version = 1): GarminWorkoutResult {
  if (parts.length < 2) return { ok: false, problem: 'A multisport workout needs two sessions or more.' }
  if (parts.length > MAX_SEGMENTS) return { ok: false, problem: `Garmin takes at most ${MAX_SEGMENTS} sports in one workout.` }
  const segments: GarminSegment[] = []
  let order = 0
  let plain = 0
  for (const [i, p] of parts.entries()) {
    const seg = p.segments[0]
    if (!seg || p.segments.length !== 1) return { ok: false, problem: 'Each part must be a single sport.' }
    // fresh copies, numbered on from the part before
    const steps = JSON.parse(JSON.stringify(seg.steps)) as GarminStep[]
    plain += number(steps, order)
    order += steps.reduce((n, s) => n + 1 + (s.type === 'WorkoutRepeatStep' ? s.steps.length : 0), 0)
    segments.push({ ...seg, segmentOrder: i + 1, steps })
  }
  if (plain > GARMIN_MAX_MULTISPORT_STEPS) return { ok: false, problem: `It has ${plain} steps, and Garmin takes at most ${GARMIN_MAX_MULTISPORT_STEPS} in a multisport workout.` }
  const pool = parts.find((p) => p.poolLength !== null)
  return {
    ok: true,
    workout: {
      workoutName: clip(name, 80) ?? 'CrankHog multisport',
      description: null,
      sport: 'MULTI_SPORT',
      poolLength: pool?.poolLength ?? null,
      poolLengthUnit: pool?.poolLengthUnit ?? null,
      workoutProvider: PROVIDER,
      workoutSourceId: PROVIDER,
      isSessionTransitionEnabled: true,
      segments,
    },
    version,
  }
}
