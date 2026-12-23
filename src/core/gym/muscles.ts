// Which muscles an exercise trains most, by Garmin's category for it
// (core/workout/exercises.ts), and what that says about the days around it:
// how many hard sets each has had this week, when the legs last had a real
// session, and which planned leg days sit where they'd cost the rider a long
// or hard ride or run, or a race. Counts and days, never a score for how
// recovered someone is, which nobody can work out from sets alone.
import type { SportGroup } from '../sport/group'
import type { SessionSection } from '../multisport/model'
import { EXERCISES } from '../workout/exercises'
import { addDays, dateKeyToMs, type DateKey } from '../workout/schedule'
import { workingSets, type GymLog } from './model'
import { setsToDo } from './session'

export type Muscle = 'quads' | 'hamstrings' | 'glutes' | 'calves' | 'chest' | 'back' | 'shoulders' | 'arms' | 'core'
export const LEGS: ReadonlySet<Muscle> = new Set(['quads', 'hamstrings', 'glutes', 'calves'])

const BY_CATEGORY: Record<string, readonly Muscle[]> = {
  SQUAT: ['quads', 'glutes'],
  LUNGE: ['quads', 'glutes'],
  DEADLIFT: ['hamstrings', 'glutes', 'back'],
  LEG_CURL: ['hamstrings'],
  HIP_RAISE: ['glutes', 'hamstrings'],
  CALF_RAISE: ['calves'],
  BENCH_PRESS: ['chest', 'arms'],
  PUSH_UP: ['chest', 'arms'],
  SHOULDER_PRESS: ['shoulders', 'arms'],
  TRICEPS_EXTENSION: ['arms'],
  LATERAL_RAISE: ['shoulders'],
  FLYE: ['chest'],
  PULL_UP: ['back', 'arms'],
  ROW: ['back'],
  CURL: ['arms'],
  SHRUG: ['back'],
  PLANK: ['core'],
  CRUNCH: ['core'],
  SIT_UP: ['core'],
  CORE: ['core'],
  CHOP: ['core'],
  HIP_STABILITY: ['core'],
  LEG_RAISE: ['core'],
  HYPEREXTENSION: ['back'],
  OLYMPIC_LIFT: ['quads', 'glutes', 'back'],
  SLED: ['quads', 'glutes'],
  PLYO: ['quads', 'calves'],
}
const BY_NAME = new Map(EXERCISES.map((e) => [e.label.toLowerCase(), BY_CATEGORY[e.category] ?? []]))

/** The muscles an exercise trains most; none for one CrankHog doesn't know. */
export const musclesOf = (name: string): readonly Muscle[] => BY_NAME.get(name.toLowerCase()) ?? []
const trainsLegs = (name: string) => musclesOf(name).some((m) => LEGS.has(m))

/** Working sets for the legs in a log. */
export const legSets = (log: GymLog): number => log.exercises.filter((e) => trainsLegs(e.name)).reduce((n, e) => n + workingSets(e).length, 0)

/** And in a planned session's steps. */
export const plannedLegSets = (sections: readonly SessionSection[]): number => setsToDo(sections).filter((e) => trainsLegs(e.name)).reduce((n, e) => n + e.sets.length, 0)

/** A session planned with no steps, whose name says it's for the legs. */
export const soundsLikeLegs = (name: string): boolean => /\b(legs?|lower|squats?|deadlifts?|glutes?)\b/i.test(name)

/** From here up a session is a leg day: a set or two of squats in a full-body circuit isn't. */
export const LEG_DAY_SETS = 6

export interface GymWeek {
  /** Hard sets each muscle has had in the last seven days, most first; none for one with none. */
  sets: { muscle: Muscle; sets: number }[]
  lastLegDay: { day: DateKey; sets: number; name: string } | null
}

/** The last seven days in the gym, and the last leg day of the last three weeks. */
export function gymWeek(done: readonly { day: DateKey; name: string; log: GymLog }[], today: DateKey): GymWeek {
  const from = addDays(today, -6)
  const count = new Map<Muscle, number>()
  let last: GymWeek['lastLegDay'] = null
  for (const d of done) {
    if (d.day > today) continue
    const n = legSets(d.log)
    if (n >= LEG_DAY_SETS && d.day >= addDays(today, -21) && (!last || d.day >= last.day)) last = { day: d.day, sets: n, name: d.name }
    if (d.day < from) continue
    for (const e of d.log.exercises) for (const m of musclesOf(e.name)) count.set(m, (count.get(m) ?? 0) + workingSets(e).length)
  }
  return { sets: [...count].filter(([, n]) => n > 0).map(([muscle, sets]) => ({ muscle, sets })).sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle)), lastLegDay: last }
}

// ---- leg days in the wrong place ----------------------------------------------

export interface PlannedDay {
  id: string
  day: DateKey
  name: string
  sport: SportGroup
  durationS: number | null
  load: number | null
  /** A gym session: its working sets for the legs, or null when it has no steps to count. */
  legSets?: number | null
}

export interface LegClash {
  id: string
  day: DateKey
  name: string
  /** One sentence. */
  text: string
  /** The nearest day it would sit better, if there's one. */
  better: DateKey | null
}

/** A ride or run that matters: long for its sport, or hard (at about threshold for a good part of it). */
export function isKeySession(p: Pick<PlannedDay, 'sport' | 'durationS' | 'load'>): boolean {
  if ((p.sport !== 'ride' && p.sport !== 'run') || p.durationS === null) return false
  if (p.durationS >= (p.sport === 'run' ? 90 : 150) * 60) return true
  return p.load !== null && p.durationS >= 30 * 60 && p.load / (p.durationS / 3600) >= 75
}
const isLegDay = (p: PlannedDay) => p.sport === 'other' && (p.legSets === null || p.legSets === undefined ? soundsLikeLegs(p.name) : p.legSets >= LEG_DAY_SETS)

/** How many days before a race to leave heavy legs out: a week for the one the season builds to, else three. */
const RACE_DAYS = { A: 7, B: 3, C: 3 } as const

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const weekday = (d: DateKey) => WEEKDAY[new Date(dateKeyToMs(d)).getDay()]!
const daysApart = (a: DateKey, b: DateKey) => Math.round((dateKeyToMs(b) - dateKeyToMs(a)) / 86_400_000)

/**
 * The planned leg days, from today on, the day before a long or hard ride or
 * run, or too near a race; each with the nearest day (three either way) that
 * has neither, no key session of its own, and no leg day beside it.
 */
export function legClashes(i: { today: DateKey; planned: readonly PlannedDay[]; races: readonly { day: DateKey; name: string; priority: 'A' | 'B' | 'C' }[]; daysOff?: ReadonlySet<DateKey> }): LegClash[] {
  const on = (d: DateKey) => i.planned.filter((p) => p.day === d)
  const key = (d: DateKey) => on(d).find(isKeySession) ?? null
  const race = (d: DateKey) => i.races.filter((r) => r.day >= d && daysApart(d, r.day) <= RACE_DAYS[r.priority]).sort((a, b) => a.day.localeCompare(b.day))[0] ?? null
  return i.planned
    .filter((p) => p.day >= i.today && isLegDay(p))
    .sort((a, b) => a.day.localeCompare(b.day))
    .flatMap((p): LegClash[] => {
      const r = race(p.day)
      const next = key(addDays(p.day, 1))
      if (!r && !next) return []
      const text = r
        ? `${p.name} on ${weekday(p.day)} is ${daysApart(p.day, r.day) === 0 ? 'on the day of' : `${daysApart(p.day, r.day)} day${daysApart(p.day, r.day) === 1 ? '' : 's'} before`} ${r.name}.`
        : `${p.name} on ${weekday(p.day)} is the day before ${next!.name}${next!.durationS ? ` (${Math.round(next!.durationS / 60)} min)` : ''}.`
      const legsOn = (d: DateKey) => on(d).some((x) => x.id !== p.id && isLegDay(x))
      const better =
        [1, -1, 2, -2, 3, -3]
          .map((n) => addDays(p.day, n))
          .find((d) => d >= i.today && !i.daysOff?.has(d) && !race(d) && !key(d) && !key(addDays(d, 1)) && !on(d).some((x) => x.sport === 'other') && !legsOn(addDays(d, -1)) && !legsOn(addDays(d, 1))) ?? null
      return [{ id: p.id, day: p.day, name: p.name, text, better }]
    })
}
