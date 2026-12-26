// A planned session as the day's advice reads it: how long, how hard and at what heart rate. Shared by Home's words
// (core/home/day-call.ts `planWords`) and the readiness card's swap, so a session one calls hard the other offers to ease.
import { HARD_IF, type TodaySession } from '@core/health/swap'
import type { PlannedToday } from '@core/home/day-call'
import { stepsEffort, type SessionThresholds } from '@core/multisport/estimate'
import { parseSession } from '@core/multisport/parse'
import type { Effort } from '@core/sport/load'
import { entrySport, type ScheduledWorkout } from '@core/workout/schedule'
import { workoutStats } from '@core/workout/stats'
import { getWorkout } from '../workouts/library'
import { sessionSteps } from '../workouts/sessions-repo'

/** A bike workout up to this intensity factor is an easy one. */
const EASY_IF = 0.72

/** The one heart-rate range the words ask for ("120-139 bpm"), or null when there's none, or more than one to choose from. */
export function bpmRange(words: string): string | null {
  const found = new Set([...words.matchAll(/\b(\d{2,3})\s*(?:-|–|to)\s*(\d{2,3})\s*bpm\b/gi)].filter((m) => Number(m[1]) < Number(m[2])).map((m) => `${m[1]}–${m[2]} bpm`))
  return found.size === 1 ? [...found][0]! : null
}

export async function todaySession(e: ScheduledWorkout, ftpW: number, thresholds: SessionThresholds): Promise<TodaySession & PlannedToday> {
  const sport = entrySport(e)
  let s: TodaySession = { id: e.id, name: e.name, sport, durationS: e.session?.durationS ?? null, effort: e.session?.effort }
  if (sport === 'ride') {
    const w = e.workout ?? (e.workoutId ? await getWorkout(e.workoutId) : null)
    if (w) {
      const st = workoutStats(w, ftpW)
      const effort: Effort | undefined = st.if === null ? undefined : st.if >= HARD_IF ? 'hard' : st.if <= EASY_IF ? 'easy' : 'moderate'
      s = { ...s, intensity: st.if, durationS: st.durationS, effort }
    }
    return { ...s, bpm: bpmRange(e.session?.notes ?? '') }
  }
  const text = e.session ? await sessionSteps(e.name, e.session) : null
  // most plans give steps and no effort: the steps say how hard it is
  if (!s.effort && text) s = { ...s, effort: stepsEffort(sport, parseSession(e.name, `sport: ${sport}\n\n${text}`).sections, thresholds) }
  return { ...s, bpm: bpmRange(`${e.session?.notes ?? ''}\n${text ?? ''}`) }
}
