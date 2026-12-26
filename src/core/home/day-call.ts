// The one call on how hard today should be, which Home's headline, suggested
// workout and readiness card all go by, so none of them says go hard while
// another says go easy. Last night's recovery, how the last ride felt and form
// each have a say, and the easiest one wins.
//
// What's on today's plan goes into the words (`planWords`), so an easy day over a long run talks about the run, and never
// says to spin. The plan doesn't change the call itself: it's how the rider is, not what they meant to do.
import type { ReadinessLevel } from '../health/readiness'
import type { Effort } from '../sport/load'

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
 * Days of training CrankHog needs before form says anything: fitness is a 42-day average that starts at nothing, and
 * fatigue a 7-day one, so for the first weeks form reads "very tired" whatever the athlete does.
 */
export const FORM_LEARNING_DAYS = 42

/** Too little history for form to count toward the day's call (`days` since the first session with a load, that day included). */
export const learningForm = (days: number | null): boolean => days !== null && days < FORM_LEARNING_DAYS

/** A session planned for today and not done yet, as much as the words need. */
export interface PlannedToday {
  name: string
  /** How hard it's planned, when that can be told. */
  effort?: Effort | null
  durationS?: number | null
  /** The heart rate its notes or steps ask for ("120–139 bpm"). */
  bpm?: string | null
}

const hardPlan = (p: PlannedToday) => p.effort === 'hard' || p.effort === 'max'

/** The one of today's sessions the day turns on: a hard one if there is one, else the longest. */
export function mainSession<T extends PlannedToday>(plans: readonly T[]): T | null {
  return [...plans].sort((a, b) => Number(hardPlan(b)) - Number(hardPlan(a)) || (b.durationS ?? 0) - (a.durationS ?? 0))[0] ?? null
}

/** An easy session this long is still a lot on a tired day. */
const LONG_S = 75 * 60

/** What the day's call means for today's session, as a sentence: the same one on the headline and the readiness card. */
export function planWords(call: DayCall['call'], p: PlannedToday): string {
  if (hardPlan(p) && call !== 'open') return `${p.name} is on your plan, and it’s a hard one: ${call === 'easy' ? 'make it easy, or move it' : 'keep it steady, or move it'}.`
  const easy = `keep it easy${p.effort === 'easy' && p.bpm ? `, ${p.bpm}` : ''}`
  if (call === 'easy') return `${p.name} is on your plan: ${easy}${(p.durationS ?? 0) >= LONG_S ? ', and cut it short if it stops feeling that way' : ''}.`
  if (p.effort === 'easy') return `${p.name} is on your plan: ${easy}.`
  return call === 'steady' ? `${p.name} is on your plan: keep it steady.` : `${p.name} is on your plan today.`
}

/**
 * The readiness card's title and advice when the day's call is easier than last night's numbers alone would make it;
 * null when the card's own words (READINESS_WORDS) already agree.
 */
export function easedWords(level: ReadinessLevel, day: DayCall, plan: PlannedToday | null = null): { title: string; advice: string } | null {
  if (level === 'rest' || day.why === null || day.why === 'recovery') return null
  const good = level === 'ready'
  if (day.why === 'load') return good ? { title: 'Recovered', advice: plan ? `A good night, on top of a solid week. ${planWords(day.call, plan)}` : 'A good night, on top of a solid week: steady riding does more than another hard one.' } : null
  const why = day.why === 'fatigue' ? 'you’re carrying a lot of fatigue' : 'your last ride felt close to all-out'
  const then = plan ? `. ${planWords(day.call, plan)}` : ': spin easy today, hard work later.'
  return good
    ? { title: 'Rested, but go easy', advice: `A good night, but ${why}${then}` }
    : { title: 'Easy day', advice: `On top of that, ${why}${then}` }
}
