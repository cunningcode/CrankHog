// Activities that aren't rides in the history: those entered by hand, and
// removing any of them. FIT imports are in db/fit-import.ts, and intervals.icu
// syncs in plan/intervals-activities.ts.
import { SPORT_GROUP_LABEL, type SportGroup } from '@core/sport/group'
import { effortLoad, type Effort } from '@core/sport/load'
import { dateKey, dateKeyToMs, type DateKey } from '@core/workout/schedule'
import { db, type OtherActivity } from '../db/db'
import { handCopyKey } from '../db/hand-copies'

/** intervals.icu activity ids the rider removed here, so a sync doesn't bring them back. */
export const HIDDEN_KEY = 'intervals.activities.hidden'
/** Garmin Connect activity ids the rider removed here, so they don't come back (plan/garmin-activities.ts). */
export const GARMIN_HIDDEN_KEY = 'garmin.activities.hidden'
/** intervals.icu ids put on its hidden list because a Garmin row covers them, not because the rider removed them (plan/garmin-activities.ts). */
export const GARMIN_COVERS_KEY = 'garmin.activities.covers'
/** What the rider set on Garmin rows that replaced intervals.icu twins, by intervals.icu id, waiting for those twins to come back. */
export const GARMIN_CARRY_KEY = 'garmin.activities.carry'

/** The FIT sport an activity entered by hand is stored under, so icons and names work as for imports. */
const FIT_SPORT: Record<SportGroup, string> = { ride: 'cycling', run: 'running', swim: 'swimming', other: 'generic' }

export interface ManualActivityInput {
  date: DateKey
  /** When it started, for one CrankHog timed (a gym session); otherwise worked out from the day (manualStart). */
  startedAt?: number
  group: SportGroup
  label?: string
  durationS: number
  distanceM?: number | null
  effort?: Effort
  /** A load typed in; otherwise the effort gives one. */
  load?: number | null
  notes?: string
  /** The calendar entry it marks done (plan/session-done.ts). */
  confirms?: string
}

const newId = () => `man-${Date.now().toString(36)}${crypto.randomUUID().slice(0, 6)}`

/** When an activity entered for a day happened: just finished, today; midday, any other day. */
export function manualStart(date: DateKey, durationS: number, now = Date.now()): number {
  if (date === dateKey(now)) return Math.max(dateKeyToMs(date), now - durationS * 1000)
  return dateKeyToMs(date) + 12 * 3_600_000
}

function fields(input: ManualActivityInput): Omit<OtherActivity, 'id' | 'startedAt'> {
  const label = input.label?.trim() || undefined
  return {
    sport: FIT_SPORT[input.group],
    subSport: null,
    name: label ?? SPORT_GROUP_LABEL[input.group],
    movingS: input.durationS,
    distanceM: input.distanceM ?? null,
    avgHr: null,
    maxHr: null,
    hrLoad: null,
    trainingEffect: null,
    garminLoad: null,
    device: null,
    source: 'manual',
    group: input.group,
    label,
    manualLoad: input.load ?? effortLoad(input.durationS, input.effort),
    effort: input.effort,
    notes: input.notes?.trim() || undefined,
  }
}

/** Saves an activity typed in for a day. */
export async function addManualActivity(input: ManualActivityInput, now = Date.now()): Promise<OtherActivity> {
  const row: OtherActivity = { id: newId(), startedAt: input.startedAt ?? manualStart(input.date, input.durationS, now), ...fields(input), ...(input.confirms ? { confirms: input.confirms } : {}) }
  await db().activities.put(row)
  return row
}

/** Changes an activity entered by hand. Its day stays unless the date changes. */
export async function updateManualActivity(id: string, input: ManualActivityInput, now = Date.now()): Promise<void> {
  const old = await db().activities.get(id)
  if (!old || old.source !== 'manual') throw new Error('Only activities entered by hand can be edited.')
  const startedAt = dateKey(old.startedAt) === input.date ? old.startedAt : manualStart(input.date, input.durationS, now)
  await db().activities.put({ ...old, ...fields(input), startedAt })
}

/** Removes an activity. One from intervals.icu or Garmin Connect is remembered, so the next sync leaves it out. */
export async function removeActivity(a: Pick<OtherActivity, 'id' | 'source' | 'externalId' | 'garminId'>): Promise<void> {
  const remember = async (key: string, id: string) => {
    const row = await db().kv.get(key)
    const hidden = Array.isArray(row?.value) ? (row.value as string[]) : []
    if (!hidden.includes(id)) await db().kv.put({ key, value: [...hidden, id] })
  }
  await db().transaction('rw', db().activities, db().kv, db().schedule, async () => {
    // the session it was is no longer done by it
    await db().schedule.filter((e) => e.doneBy === a.id).modify((e) => {
      delete e.doneBy
    })
    if (a.externalId) await remember(HIDDEN_KEY, a.externalId)
    if (a.garminId) await remember(GARMIN_HIDDEN_KEY, a.garminId)
    // removed by the rider, so it stays off intervals.icu's list after Garmin is disconnected too
    if (a.source === 'garmin' && a.externalId) {
      const covers = await db().kv.get(GARMIN_COVERS_KEY)
      if (Array.isArray(covers?.value)) await db().kv.put({ key: GARMIN_COVERS_KEY, value: (covers.value as string[]).filter((id) => id !== a.externalId) })
    }
    await db().activities.delete(a.id)
    // its sets (db/gym-repo.ts) mean nothing without it
    await db().kv.delete(`gym.log.${a.id}`)
    // nor what was typed in for it before its recording came: that's gone too, not back in its place
    await db().kv.delete(handCopyKey(a.id))
  })
}

/** What removing an activity means, for the confirmation. */
export function removeWarning(a: Pick<OtherActivity, 'source' | 'externalId'>): string {
  if (a.source === 'garmin') return a.externalId ? 'Remove it from the calendar? It won’t come back from Garmin Connect or intervals.icu.' : 'Remove it from the calendar? It won’t come back from Garmin Connect.'
  if (a.source === 'intervals' || a.externalId) return 'Remove it from the calendar? It won’t come back from intervals.icu.'
  if (a.source === 'manual') return 'Remove it from the calendar? This can’t be undone.'
  return 'Remove it from the calendar? Importing its file again brings it back.'
}
