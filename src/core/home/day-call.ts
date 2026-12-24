// The one call on how hard today should be, which Home's headline, suggested
// workout and readiness card all go by, so none of them says go hard while
// another says go easy. Last night's recovery, how the last ride felt and form
// each have a say, and the easiest one wins.
import type { ReadinessLevel } from '../health/readiness'

export interface DayInput {
  /** Form (TSB) today, when there is any history. */
  tsb: number | null
  /** Last night's recovery (health/readiness.ts); null or left out when nothing was measured. */
  recovery?: ReadinessLevel | null
  /** RPE (1–10) of the most recent ride, if rated. */
  lastRpe?: number | null
  /** Hours since the last ride ended. */
  hoursSinceLastRide?: number | null
  /** Rides in the last 7 days with IF ≥ 0.85 or TSS ≥ 80. */
  hardRidesLast7?: number
}

export interface DayCall {
  call: 'easy' | 'steady' | 'open'
  /** What decided it: last night, the last ride, fatigue (form), or a week with plenty in it. Null when it's open. */
  why: 'recovery' | 'last-ride' | 'fatigue' | 'load' | null
}

/** Form under this is a lot of fatigue: an easy day. */
export const TIRED_TSB = -25

export function dayCall(i: DayInput): DayCall {
  if (i.recovery === 'rest') return { call: 'easy', why: 'recovery' }
  if ((i.lastRpe ?? 0) >= 9 && (i.hoursSinceLastRide ?? 99) < 36) return { call: 'easy', why: 'last-ride' }
  if (i.tsb !== null && i.tsb < TIRED_TSB) return { call: 'easy', why: 'fatigue' }
  if (i.recovery === 'steady') return { call: 'steady', why: 'recovery' }
  if ((i.tsb !== null && i.tsb < -10) || (i.hardRidesLast7 ?? 0) >= 3) return { call: 'steady', why: 'load' }
  return { call: 'open', why: null }
}

/**
 * The readiness card's title and advice when the day's call is easier than last night's numbers alone would make it;
 * null when the card's own words (READINESS_WORDS) already agree.
 */
export function easedWords(level: ReadinessLevel, day: DayCall): { title: string; advice: string } | null {
  if (level === 'rest' || day.why === null || day.why === 'recovery') return null
  const good = level === 'ready'
  if (day.why === 'load') return good ? { title: 'Recovered', advice: 'A good night, on top of a solid week: steady riding does more than another hard one.' } : null
  const why = day.why === 'fatigue' ? 'you’re carrying a lot of fatigue' : 'your last ride felt close to all-out'
  return good
    ? { title: 'Rested, but go easy', advice: `A good night, but ${why}: spin easy today, hard work later.` }
    : { title: 'Easy day', advice: `On top of that, ${why}: spin easy today, hard work later.` }
}
