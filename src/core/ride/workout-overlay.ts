// A saved workout ride's power and heart rate laid back over the workout's
// blocks, for the ride page's workout chart (the live chart's, after the ride).
//
// The ride keeps the workout as it started (`workoutJson`), not the rider's
// skips, extensions or rescues during it, and its streams are one record per
// moving second. So record i sits at second i of the workout only while the
// rider rode it straight through. The ride's own target watts say whether they
// did: where both the plan and the ride have a target, the ride's must follow
// the plan's at one steady ratio (the intensity the rider rode it at). A ride
// that doesn't line up gets no overlay, rather than one drawn against the
// wrong blocks.

import { compileWorkout, targetAt, type Timeline } from '../workout/compile'
import type { Workout } from '../workout/model'

export interface WorkoutOverlay {
  timeline: Timeline
  /** Power per second of the workout (null = missing). */
  power: (number | null)[]
  /** Heart rate per second of the workout (null = missing). */
  hr: (number | null)[]
}

export interface WorkoutOverlayInput {
  workoutJson: string | undefined
  /** The FTP the ride's targets were sized to (the ride's snapshot). */
  ftpW: number
  power: ArrayLike<number | null>
  hr: ArrayLike<number | null>
  /** The target the ride set each second (null where ERG was off). */
  targetW?: ArrayLike<number | null> | null
}

/** Seconds where plan and ride both have a target needed before their agreement counts. */
export const MIN_COMPARED_S = 60
/** Share of those seconds that must follow the plan at the ride's steady ratio. */
export const MIN_AGREEMENT = 0.9
/** How far a second's ratio may stray from the ride's (rounding to whole watts, ramps between ticks). */
const RATIO_SLACK = 0.04
/** With no targets to compare, the ride's length must be the workout's within this (or a stop short of it). */
const LENGTH_SLACK_S = 30

const num = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The workout a ride carried, compiled, or null when there was none or it can't be read. */
export function rideTimeline(workoutJson: string | undefined): Timeline | null {
  if (!workoutJson) return null
  try {
    const w = JSON.parse(workoutJson) as Workout
    if (!w || !Array.isArray(w.segments)) return null
    const tl = compileWorkout(w)
    return tl.durationS > 0 && tl.steps.length > 0 ? tl : null
  } catch {
    return null
  }
}

/**
 * Whether a ride's recorded targets follow the plan second for second: true or false when there are enough targets to
 * tell, null when there aren't (a workout that's all free ride, or a ride saved before targets were recorded).
 */
export function followsPlan(tl: Timeline, ftpW: number, targetW: ArrayLike<number | null>): boolean | null {
  const n = Math.min(targetW.length, Math.ceil(tl.durationS))
  const ratios: number[] = []
  for (let i = 0; i < n; i++) {
    const rec = num(targetW[i])
    const plan = targetAt(tl, i + 0.5, ftpW)?.watts ?? null
    if (rec === null || rec <= 0 || plan === null || plan <= 0) continue
    ratios.push(rec / plan)
  }
  if (ratios.length < MIN_COMPARED_S) return null
  const sorted = [...ratios].sort((a, b) => a - b)
  const ratio = sorted[Math.floor(sorted.length / 2)]!
  const agree = ratios.filter((r) => Math.abs(r / ratio - 1) <= RATIO_SLACK).length
  return agree / ratios.length >= MIN_AGREEMENT
}

/** The ride's power and heart rate on its workout's timeline, or null when it had no workout or didn't ride it straight. */
export function workoutOverlay(input: WorkoutOverlayInput): WorkoutOverlay | null {
  const tl = rideTimeline(input.workoutJson)
  if (!tl || !(input.ftpW > 0)) return null
  const follows = input.targetW ? followsPlan(tl, input.ftpW, input.targetW) : null
  if (follows === false) return null
  const length = Math.max(input.power.length, input.hr.length)
  // nothing to compare: only a ride of about the workout's length, or one stopped short, is taken as ridden straight
  if (follows === null && length > tl.durationS + LENGTH_SLACK_S) return null
  const n = Math.ceil(tl.durationS - 1e-6)
  const power = new Array<number | null>(n).fill(null)
  const hr = new Array<number | null>(n).fill(null)
  for (let i = 0; i < Math.min(n, length); i++) {
    power[i] = num(input.power[i])
    hr[i] = num(input.hr[i])
  }
  return { timeline: tl, power, hr }
}
