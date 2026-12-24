// The readiness card's offer (Home): on a low day, today's hard session swapped
// for an easier one with one tap, as the coach's change card would do it (a
// `replace` action, applied and undone by renderer ai/coach-actions.ts, so
// the swap is today's only and the library workout stays as it was). Pure, so
// what counts as hard and what it becomes are tested here.
import type { CoachAction } from '../coach-actions/actions'
import { refOf } from '../coach-actions/refs'
import type { ReadinessLevel } from './readiness'
import type { Effort } from '../sport/load'

/** A planned session today, as much as the offer needs to know. */
export interface TodaySession {
  id: string
  name: string
  sport: 'ride' | 'run' | 'swim' | 'other'
  /** A bike workout's intensity factor (NP over FTP) and length; a session's length and effort. */
  intensity?: number | null
  durationS?: number | null
  effort?: Effort
}

/** A bike workout this hard (IF), or a session planned hard or all out, is worth swapping on a low day. */
export const HARD_IF = 0.8

export function isHard(s: TodaySession): boolean {
  if (s.sport === 'ride' && typeof s.intensity === 'number') return s.intensity >= HARD_IF
  return s.effort === 'hard' || s.effort === 'max'
}

const clampMin = (s: number | null | undefined, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, (s ?? 3600) / 60)))

/**
 * What a hard session becomes: on an easy day, a short easy one (a bike spin at 55 % FTP, at most 45 minutes); taking
 * it steady, the same length kept steady (endurance at 65 %, a run or swim at moderate effort). Null when it's not hard.
 * `tired`: fatigue or the last ride made it an easy day, not last night, so the note says that.
 */
export function easierAction(s: TodaySession, level: Exclude<ReadinessLevel, 'ready'>, tired = false): CoachAction | null {
  if (!isHard(s)) return null
  const ref = refOf('c', s.id)
  const why = tired ? 'A lot of fatigue today: an easy day instead.' : level === 'rest' ? 'Recovery looked low this morning: an easy day instead.' : 'Recovery was down this morning: steady instead of hard.'
  if (s.sport === 'ride') {
    if (level === 'rest') {
      const min = clampMin(s.durationS, 20, 45)
      return { type: 'replace', why, ref, sport: 'bike', name: 'Easy spin', steps: `- ${min}m 55%`, notes: 'Light legs, high cadence. Stop early if it feels like work.' }
    }
    const min = clampMin(s.durationS, 30, 120)
    return { type: 'replace', why, ref, sport: 'bike', name: 'Steady endurance', steps: `- 10m 50-60%\n- ${Math.max(10, min - 15)}m 65%\n- 5m 50%`, notes: 'Conversational the whole way.' }
  }
  const sport = s.sport === 'other' ? 'other' : s.sport
  const minutes = level === 'rest' ? clampMin(s.durationS, 20, 40) : clampMin(s.durationS, 20, 120)
  return { type: 'replace', why, ref, sport, name: level === 'rest' ? `Easy ${sport === 'other' ? 'session' : sport}` : `Steady ${sport === 'other' ? 'session' : sport}`, steps: '', minutes, effort: level === 'rest' ? 'easy' : 'moderate', notes: null }
}
