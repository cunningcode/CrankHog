// The plans on the calendar as the overview draws them: every week of each,
// what was planned and what was done by discipline, under the plan's blocks.
import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { assumedLengthS } from '@core/multisport/length'
import { activityDiscipline, entryDiscipline } from '@core/sport/discipline'
import { activityGroup } from '@core/sport/group'
import type { DayMark, TrainingPlan } from '@core/workout/plan'
import { deriveBlocks, groupWeeks, planWeeks, type BlockWeeks, type PlanBlock, type PlanWeek } from '@core/workout/plan-blocks'
import { addDays, completions, dateKey, type DateKey, type ScheduledWorkout } from '@core/workout/schedule'
import { db } from '../../db/db'
import { useFtp } from '../../db/use-athlete'
import { plannedStatsOf, type LibraryEntry } from '../../workouts/library'
import { plannedStats } from './use-calendar-data'

export interface PlanOverviewData {
  /** Null for sessions planned with no plan of their own (from intervals.icu, or one by one). */
  plan: TrainingPlan | null
  name: string
  weeks: PlanWeek[]
  groups: BlockWeeks[]
  blocks: PlanBlock[]
  /** The plan names no blocks: these come from its lighter weeks. */
  derived: boolean
  race: DayMark | null
  /** Sessions whose length is worked out at an ordinary pace. */
  assumed: number
  /** Sessions with nothing to say how long they are. */
  untimed: number
}

/** The race a plan builds to: its own event, else the most important within two weeks of its last session. */
function raceOf(plan: TrainingPlan | null, last: DateKey, marks: readonly DayMark[]): DayMark | null {
  const own = plan?.eventId ? marks.find((m) => m.id === plan.eventId) : undefined
  if (own) return own
  const near = marks.filter((m) => m.kind === 'event' && m.date >= last && m.date <= addDays(last, 14))
  return near.sort((a, b) => (a.priority ?? 'C').localeCompare(b.priority ?? 'C') || a.date.localeCompare(b.date))[0] ?? null
}

/**
 * Every plan with sessions on the calendar, the one under way first. The
 * hours are everything planned and done in the plan's weeks, as the month's
 * weeks count them, whichever plan a session came from.
 */
export function usePlanOverviews(today: DateKey, plans: readonly TrainingPlan[] | undefined, library: readonly LibraryEntry[] | undefined): PlanOverviewData[] | undefined {
  const schedule = useLiveQuery(() => db().schedule.toArray(), [])
  const rides = useLiveQuery(() => db().rides.toArray(), [])
  const activities = useLiveQuery(() => db().activities.toArray(), [])
  const marks = useLiveQuery(() => db().dayMarks.toArray(), [])
  const { ftpW } = useFtp()
  return useMemo(() => {
    if (!schedule || !rides || !activities || !marks || !plans || !library) return undefined
    const stats = plannedStats(schedule, new Map(library.map((e) => [e.workout.id, plannedStatsOf(e.workout, e.stats)])), ftpW)
    const doneIds = completions(
      schedule,
      rides.map((r) => ({ id: r.id, startedAt: r.startedAt, workoutId: r.workoutId, simulated: r.simulated })),
      activities.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a) })),
    )
    const lengthOf = new Map(schedule.map((e) => {
      const known = stats.get(e.id)?.durationS ?? null
      return [e.id, { s: known ?? assumedLengthS(e), assumed: !known }] as const
    }))
    const input = {
      today,
      planned: schedule.map((e) => ({ date: e.date, durationS: lengthOf.get(e.id)!.s, done: doneIds.has(e.id), discipline: entryDiscipline(e) })),
      done: [
        ...rides.filter((r) => !r.simulated).map((r) => ({ date: dateKey(r.startedAt), movingS: r.movingS, discipline: 'ride' as const })),
        ...activities.map((a) => ({ date: dateKey(a.startedAt), movingS: a.movingS, discipline: activityDiscipline(a) })),
      ],
    }
    const build = (plan: TrainingPlan | null, own: readonly ScheduledWorkout[]): PlanOverviewData => {
      const dates = own.map((e) => e.date).sort()
      const last = dates.at(-1)!
      const race = raceOf(plan, last, marks)
      const end = race && race.date > last ? race.date : last
      const weeks = planWeeks(dates[0]!, end, input)
      const named = plan?.blocks ?? []
      const blocks = named.length > 0 ? named : deriveBlocks(weeks, race !== null)
      const inPlan = schedule.filter((e) => e.date >= weeks[0]!.start && e.date <= weeks.at(-1)!.end)
      return {
        plan,
        name: plan?.name ?? 'Planned training',
        weeks,
        groups: groupWeeks(weeks, blocks),
        blocks,
        derived: named.length === 0,
        race,
        assumed: inPlan.filter((e) => lengthOf.get(e.id)!.assumed && lengthOf.get(e.id)!.s).length,
        untimed: weeks.reduce((n, w) => n + w.untimed, 0),
      }
    }
    const out: PlanOverviewData[] = []
    for (const p of plans) {
      const own = schedule.filter((e) => e.planId === p.id)
      if (p.onCalendar && own.length > 0) out.push(build(p, own))
    }
    if (out.length === 0 && schedule.length > 0) {
      const ahead = schedule.filter((e) => e.date >= today)
      if (ahead.length > 0) out.push(build(null, ahead))
    }
    // under way, then coming up, then over
    const rank = (o: PlanOverviewData) => (o.weeks[0]!.start <= today && o.weeks.at(-1)!.end >= today ? 0 : o.weeks[0]!.start > today ? 1 : 2)
    return out.sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.weeks[0]!.start.localeCompare(a.weeks[0]!.start) : a.weeks[0]!.start.localeCompare(b.weeks[0]!.start)))
  }, [schedule, rides, activities, marks, plans, library, ftpW, today])
}

/** "Week 8" in the plan for the week starting `monday`, or null outside it. */
export function planWeekNumber(o: PlanOverviewData | undefined, monday: DateKey): number | null {
  const i = o?.plan ? o.weeks.findIndex((w) => w.start === monday) : -1
  return i < 0 ? null : i + 1
}

export const daysBetween = (from: DateKey, to: DateKey): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
