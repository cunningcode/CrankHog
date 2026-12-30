import type { ReadinessLevel } from '../health/readiness'
import { dayCall } from '../home/day-call'

// "What should I ride next?" from last night's recovery, form (TSB), how the
// last ride felt (RPE) and recent load. Recovery goes first: fresh form is no
// reason for intervals after a bad night. Deliberately simple rules a coach would sign off on.

export interface SuggestInput {
  hasFtp: boolean
  daysSinceTest: number | null
  /** Training stress balance today (form). */
  tsb: number | null
  /** RPE (1–10) of the most recent ride, if rated. */
  lastRpe: number | null
  /** Rides in the last 7 days with IF ≥ 0.85 or TSS ≥ 80. */
  hardRidesLast7: number
  /** Hours since the last ride ended. */
  hoursSinceLastRide: number | null
  /** Last night's recovery (health/readiness.ts); null or left out when nothing was measured. */
  recovery?: ReadinessLevel | null
  /** Training load already done today, every sport. */
  loadToday?: number
}

export interface Suggestion {
  workoutId: string
  reason: string
}

export const RETEST_AFTER_DAYS = 42

/** Today's training is done from this load on (about an hour easy): whatever the sport, no hard ride goes on top of it. */
export const TRAINED_LOAD = 50

export function suggestNextWorkout(i: SuggestInput): Suggestion {
  const day = dayCall(i)
  if (day.call === 'easy') {
    const later = i.hasFtp ? '' : ' The FTP test can wait.'
    if (day.why === 'recovery') return { workoutId: 'builtin:recovery-spin-30', reason: `Recovery looked low this morning. Spin easy today and save the hard work.${later}` }
    if (day.why === 'last-ride') return { workoutId: 'builtin:recovery-spin-30', reason: `Your last ride felt close to all-out. Spin easy today and let it land.${later}` }
    return { workoutId: 'builtin:recovery-spin-30', reason: `You're carrying a lot of fatigue (form ${Math.round(i.tsb ?? 0)}). Easy spinning today, hard work later.${later}` }
  }
  // a long run this morning is no reason for sweet spot this afternoon
  if ((i.loadToday ?? 0) >= TRAINED_LOAD) return { workoutId: 'builtin:recovery-spin-30', reason: `You've trained today. An easy spin if you want more, or call it done.${i.hasFtp ? '' : ' The FTP test can wait.'}` }
  if (!i.hasFtp && day.call === 'steady') return { workoutId: 'builtin:endurance-60', reason: `${day.why === 'recovery' ? 'Recovery was down this morning' : 'A solid week already'}, so the FTP test can wait: keep it steady today.` }
  if (!i.hasFtp) return { workoutId: 'builtin:ramp-test', reason: 'Find your FTP first: every workout is sized to it, and the ramp test takes about 20 minutes.' }
  const tsb = i.tsb ?? 0
  if (i.recovery === 'steady') return { workoutId: 'builtin:endurance-60', reason: 'Recovery was down this morning. A steady aerobic hour today, hard work another day.' }
  if (i.daysSinceTest !== null && i.daysSinceTest > RETEST_AFTER_DAYS && day.call === 'open') {
    return { workoutId: 'builtin:ftp-test-20min', reason: `Your last FTP test was ${Math.round(i.daysSinceTest / 7)} weeks ago and you're fresh enough to test.` }
  }
  if (day.call === 'steady') return { workoutId: 'builtin:endurance-60', reason: 'A solid week already. An easy aerobic hour builds fitness without digging the hole deeper.' }
  if (tsb > 5) return { workoutId: 'builtin:vo2max-5x4', reason: `You're fresh (form +${Math.round(tsb)}): a good day to go hard.` }
  return { workoutId: 'builtin:sweet-spot-3x12', reason: 'Balanced load: sweet spot gives the most fitness for the fatigue.' }
}
