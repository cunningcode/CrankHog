// Sir Loin: the hog. He is the only thing in CrankHog that is faster than the
// rider, and the only one who doesn't have to explain himself. He laps the
// Home velodrome, he takes over the track entirely on a week with no rides,
// and he passes you at random on a route.
//
// His lines are his own, not a coach's: dry, posh and completely unbothered.
// He never comments on a body, a weight or a number the rider can't change,
// and he is clean at every language setting, because he isn't a persona and
// doesn't go through the content gate.
//
// This module is who he is and when he turns up. What he does when he gets
// there is in ./stunts, and the race you can have with him is in ./race.
import { carriesSirLoin } from '../wardrobe/bike-kinds'
import type { Look } from '../wardrobe/look'

export const HOG = {
  id: 'sir-loin',
  name: 'Sir Loin',
  /** For alt text and titles: "Sir Loin, a hog on a bike". */
  what: 'a hog on a bike',
} as const

/** Tooltips for the rider circling the Home velodrome. */
export const TRACK_QUIPS: readonly string[] = [
  'Sir Loin, lapping the boards, as always',
  "Sir Loin, holding the stayers' line",
  'Sir Loin, who has not missed a week',
  'Sir Loin, pace pig',
  'Sir Loin, up on the banking',
  'Sir Loin, not here for your approval',
]

/** Quiet corners: empty states and the loading screen. */
export const IDLE_QUIPS: readonly string[] = [
  'Sir Loin is waiting.',
  'Sir Loin has seen worse.',
  'Sir Loin is already warm.',
]

/**
 * Whether his racing and stunting self turns up for a rider in `look` (on the Pixel Road, in the race readout, passing on
 * a route): not while he rides in their rickshaw's cab (the Hogbucks shop's `bike.rickshaw`, Ray's call, December 2026),
 * so there's only ever one Sir Loin on screen. The race holds while he's in the cab and he's back as it's taken off.
 */
export function hogOnTheRoad(look: Pick<Look, 'bike'> | null | undefined): boolean {
  return !look || !carriesSirLoin(look.bike.frame)
}

/** One line from a pool. */
export function hogLine(pool: readonly string[], rng: () => number = Math.random): string {
  return pool[Math.floor(rng() * pool.length) % pool.length]!
}

// --- Passing you on a route -------------------------------------------------

/** He lets you settle in before the first one, but not for long. */
export const FIRST_PASS_S = { min: 60, max: 150 } as const
/** Then often enough to be worth watching for, with eleven stunts to get through. */
export const NEXT_PASS_S = { min: 120, max: 300 } as const
/** How long one pass takes to cross the screen. */
export const PASS_MS = 5_200

export interface PassRanges {
  first: { min: number; max: number }
  next: { min: number; max: number }
}

/** Coming past you on the road ahead: rare, and he says something each time. */
export const ROUTE_PASSES: PassRanges = { first: FIRST_PASS_S, next: NEXT_PASS_S }

export interface HogPass {
  /** Rising, so React can key on it. */
  id: number
  /** Which side of the road he takes: it alternates, so two passes never overlay. */
  lane: 'near' | 'far'
}

export interface HogSchedule {
  /** Ride seconds at which the next pass is due. */
  nextAtS: number
  /** Passes so far this ride. */
  passes: number
  /** How often this one comes round; carried so step() doesn't need telling again. */
  ranges: PassRanges
}

const between = (r: { min: number; max: number }, rng: () => number): number => r.min + rng() * (r.max - r.min)

/** A fresh schedule for a ride that is just starting. */
export function startHogSchedule(rng: () => number = Math.random, ranges: PassRanges = ROUTE_PASSES): HogSchedule {
  return { nextAtS: between(ranges.first, rng), passes: 0, ranges }
}

/**
 * Moves the schedule to `elapsedS` of *moving* time. Returns a pass when one
 * has come due, and the schedule to hold onto either way. Only ever one pass
 * per call, so a long stall (a paused tab) doesn't send the whole herd
 * through at once.
 */
export function stepHogSchedule(s: HogSchedule, elapsedS: number, rng: () => number = Math.random): { schedule: HogSchedule; pass: HogPass | null } {
  if (elapsedS < s.nextAtS) return { schedule: s, pass: null }
  const passes = s.passes + 1
  return {
    schedule: { nextAtS: elapsedS + between(s.ranges.next, rng), passes, ranges: s.ranges },
    pass: { id: passes, lane: passes % 2 === 1 ? 'far' : 'near' },
  }
}
