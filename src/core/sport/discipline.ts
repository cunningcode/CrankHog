// The disciplines the Calendar tells apart: the four sports of the weekly
// volume (group.ts), with strength taken out of "other", because a lift and a
// squash game are different training. Volume totals elsewhere stay on the four.
import { otherSport } from '../workout/garmin-workout'
import { entrySport, type ScheduledWorkout } from '../workout/schedule'
import { activityGroup, type SportGroup } from './group'

export type Discipline = 'ride' | 'run' | 'swim' | 'strength' | 'other'

/** In the order they stack, from the bottom of a bar up. */
export const DISCIPLINES: readonly Discipline[] = ['ride', 'run', 'swim', 'strength', 'other']

export const DISCIPLINE_LABEL: Record<Discipline, string> = { ride: 'Ride', run: 'Run', swim: 'Swim', strength: 'Strength', other: 'Other' }

/** A planned session's discipline: strength by its kind, else by a name that says so ("Gym", "Lift A"). */
export function entryDiscipline(e: Pick<ScheduledWorkout, 'sport' | 'name' | 'session'>): Discipline {
  const sport = entrySport(e)
  if (sport !== 'other') return sport
  const kind = e.session?.kind
  if (kind) return kind === 'strength' ? 'strength' : 'other'
  return otherSport(e.name) === 'STRENGTH_TRAINING' ? 'strength' : 'other'
}

/** FIT's and intervals.icu's words for a strength session. */
const STRENGTH = new Set(['training', 'WeightTraining', 'strength_training'])

/** What a recording was. Its sport decides; a session typed in by hand can only say it in its name. */
export function activityDiscipline(a: { sport: string; subSport?: string | null; name?: string; group?: SportGroup | null }): Discipline {
  const group = activityGroup(a)
  if (group !== 'other') return group
  if (STRENGTH.has(a.sport) || (a.subSport && STRENGTH.has(a.subSport))) return 'strength'
  return a.name && otherSport(a.name) === 'STRENGTH_TRAINING' ? 'strength' : 'other'
}
