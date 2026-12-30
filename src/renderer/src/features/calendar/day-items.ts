// What a day of the Calendar holds, as one list the month and the week both
// draw: rides first, then other sports, then what is still planned.
import type { RideSummary } from '@core/ride/types'
import { assumedLengthS } from '@core/multisport/length'
import { activityDiscipline, entryDiscipline, type Discipline } from '@core/sport/discipline'
import { formatSportDistance } from '@core/sport/format'
import { garminCredit } from '@core/sport/garmin-activity'
import { activityGroup } from '@core/sport/group'
import { activityLoad } from '@core/sport/load'
import type { UnitSystem } from '@core/units'
import { entrySport, isBikeWorkout, plannedWorkoutId } from '@core/workout/schedule'
import type { OtherActivity } from '../../db/db'
import { formatDurationShort } from '../../ui/format'
import type { CalendarDay, PlannedOnDay } from './calendar'
import { hoursMinutes, type WorkoutPreview } from './preview'
import type { PlannedStats } from './use-calendar-data'

export type DayItem = {
  id: string
  name: string
  discipline: Discipline
  /** `done` was recorded; `asPlanned` when it completed a planned session. */
  state: 'done' | 'planned' | 'today' | 'missed'
  asPlanned: boolean
  /** Its length, for the week's heights: a guess where `assumed`. */
  seconds: number | null
  assumed: boolean
  /** "1h 02m", "32.1 km", "75 TSS": what a card says, in order. */
  stats: string[]
  preview?: WorkoutPreview
  /** The line under a card: the plan it's from. */
  note?: string
  title: string
} & ({ kind: 'ride'; ride: RideSummary } | { kind: 'activity'; activity: OtherActivity } | { kind: 'planned'; planned: PlannedOnDay })

export interface ItemContext {
  units: UnitSystem
  previews: ReadonlyMap<string, WorkoutPreview>
  stats?: ReadonlyMap<string, PlannedStats>
  planNames: ReadonlyMap<string, string>
}

const there = (xs: (string | null | undefined | false | 0)[]): string[] => xs.filter((x): x is string => !!x)
const tssText = (v: number | null | undefined) => (v !== null && v !== undefined && v > 0 ? `${Math.round(v)} TSS` : null)

export function dayItems(d: CalendarDay, { units, previews, stats, planNames }: ItemContext): DayItem[] {
  const plannedRides = new Set(d.plannedRideIds)
  const plannedActivities = new Set(d.plannedActivityIds)
  const rides = d.rides.map((r): DayItem => {
    const asPlanned = plannedRides.has(r.id)
    const lines = there([formatDurationShort(r.movingS), r.distanceM > 0 && formatSportDistance(r.distanceM, 'ride', units), r.tss !== null && `${Math.round(r.tss)} TSS`])
    return {
      kind: 'ride',
      ride: r,
      id: r.id,
      name: r.name,
      discipline: 'ride',
      state: 'done',
      asPlanned,
      seconds: r.movingS,
      assumed: false,
      stats: lines,
      // a ride done as planned keeps the planned workout's shape
      ...(asPlanned && r.workoutId ? { preview: previews.get(r.workoutId) } : {}),
      title: [r.name, ...lines, ...(asPlanned ? ['done, as planned'] : [])].join(' · '),
    }
  })
  const activities = d.activities.map((a): DayItem => {
    const asPlanned = plannedActivities.has(a.id)
    const group = activityGroup(a)
    const load = activityLoad(a)
    const lines = there([
      formatDurationShort(a.movingS),
      group !== 'other' && a.distanceM && a.distanceM > 0 && formatSportDistance(a.distanceM, group, units),
      load !== null && `${Math.round(load)} TSS`,
      // Garmin's brand rules: each of its activities credited with the device (the page credits them too)
      a.source === 'garmin' && garminCredit(a.device),
    ])
    return {
      kind: 'activity',
      activity: a,
      id: a.id,
      name: a.name,
      discipline: activityDiscipline(a),
      state: 'done',
      asPlanned,
      seconds: a.movingS,
      assumed: false,
      stats: lines,
      title: [a.name, ...lines, ...(a.trainingEffect ? [`Training Effect ${a.trainingEffect.aerobic.toFixed(1)}`] : []), ...(asPlanned ? ['done, as planned'] : [])].join(' · '),
    }
  })
  const planned = d.planned.map((p): DayItem => {
    const e = p.entry
    const bike = isBikeWorkout(e)
    const id = plannedWorkoutId(e)
    const preview = bike && id ? previews.get(id) : undefined
    const known = preview?.plannedS ?? stats?.get(e.id)?.durationS ?? e.session?.durationS ?? null
    const guess = known ? null : assumedLengthS(e)
    const lines = there([
      preview ? hoursMinutes(preview.plannedS) : known ? formatDurationShort(known) : null,
      preview?.ramp ? 'ramp' : preview && preview.avgW !== null && `${preview.avgW} W`,
      !bike && e.session?.distanceM && formatSportDistance(e.session.distanceM, entrySport(e), units),
      guess && `about ${formatDurationShort(guess)}`,
      tssText(stats?.get(e.id)?.tss),
    ])
    const planName = e.planId ? planNames.get(e.planId) : undefined
    return {
      kind: 'planned',
      planned: p,
      id: e.id,
      name: e.name,
      discipline: entryDiscipline(e),
      state: p.status,
      asPlanned: false,
      seconds: known ?? guess,
      assumed: guess !== null,
      stats: lines,
      ...(preview ? { preview } : {}),
      ...(planName ? { note: planName } : {}),
      title: `${[e.name, ...lines, STATE_WORDS[p.status], ...(planName ? [planName] : [])].join(' · ')}. Drag to another day to move it.`,
    }
  })
  return [...rides, ...activities, ...planned]
}

export const STATE_WORDS: Record<PlannedOnDay['status'], string> = { planned: 'planned', today: 'planned for today', missed: 'missed' }
