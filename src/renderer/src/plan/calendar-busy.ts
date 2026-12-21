// Plan around my calendar (Settings → Connections → Google Calendar): when the
// rider is busy over the next two weeks, read from Google when wanted (kept ten
// minutes, never saved), and the planned sessions that don't fit. Only times
// come over, never what an event is. The Mac app only, as the rest of Google
// Calendar is.
import { useLiveQuery } from 'dexie-react-hooks'
import { dayRooms, tightDays, type BusyTime, type DayRoom, type TightDay } from '@core/calendar-busy/busy'
import { addDays, dateKey, dateKeyToMs } from '@core/workout/schedule'
import { db } from '../db/db'
import { bridge } from '../platform/bridge'

/** The rider's say-so: a kv row of its own (synced), off until they turn it on. */
export const PLAN_AROUND_KEY = 'calendar.planAround'
const DAYS_AHEAD = 13
const KEEP_MS = 10 * 60_000

let kept: { at: number; from: string; busy: BusyTime[] } | null = null
export function forgetBusy(): void {
  kept = null
}

export const planAroundOn = async (): Promise<boolean> => (await db().kv.get(PLAN_AROUND_KEY))?.value === true
export const usePlanAround = (): boolean => useLiveQuery(planAroundOn, []) ?? false
export async function setPlanAround(on: boolean): Promise<void> {
  forgetBusy()
  await db().kv.put({ key: PLAN_AROUND_KEY, value: on })
}

/** Each day's room for the next two weeks, or null when it's off, not allowed by Google, or can't be read. Never throws. */
export async function calendarRooms(now = Date.now()): Promise<DayRoom[] | null> {
  try {
    if (!(await planAroundOn())) return null
    const from = dateKey(now)
    const to = addDays(from, DAYS_AHEAD)
    if (!kept || kept.from !== from || now - kept.at >= KEEP_MS) {
      const r = await bridge().invoke('google.busy', { from: dateKeyToMs(from), to: dateKeyToMs(addDays(to, 1)) })
      if (!r.ok || !r.busy) return null
      kept = { at: now, from, busy: r.busy }
    }
    return dayRooms(kept.busy, from, to, now)
  } catch {
    return null
  }
}

/**
 * The sessions planned from tomorrow over the next two weeks that don't fit their day (today's may be done already, and
 * its hours are running out whatever the calendar says). `lengthOf` works out how long an entry is.
 */
export async function tightSessions(lengthOf: (id: string) => Promise<number | null>, now = Date.now()): Promise<TightDay[]> {
  const rooms = (await calendarRooms(now))?.slice(1)
  if (!rooms?.length) return []
  const entries = await db().schedule.where('date').between(rooms[0]!.date, rooms.at(-1)!.date, true, true).toArray()
  return tightDays(rooms, await Promise.all(entries.map(async (e) => ({ id: e.id, date: e.date, name: e.name, durationS: await lengthOf(e.id) }))))
}
