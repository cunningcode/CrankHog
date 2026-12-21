// When the rider is busy, from their own Google calendar (free or busy times
// only, never what an event is: main/integrations/google.ts `busy`), and
// whether what's planned fits round it. A day is read between waking hours on
// the rider's clock; what counts is the longest stretch free in one go, since
// a session needs one, with time to change and wash round it. Pure.
import type { DateKey } from '../workout/schedule'
import { addDays, dateKey, dateKeyToMs } from '../workout/schedule'

export interface BusyTime {
  /** Epoch ms. */
  start: number
  end: number
}

export interface DayRoom {
  date: DateKey
  /** The longest stretch free in one go between waking hours, in minutes, and when it starts ('HH:MM'). */
  longestFreeMin: number
  freeFrom: string | null
  busyMin: number
}

/** Nobody trains at 3 AM: gaps are looked for from here to here. */
export const DAY_FROM_H = 5
export const DAY_TO_H = 21
/** Getting changed, to the pool, washed: a session needs this much more than its own length. */
export const ROUND_IT_MIN = 20

const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
/** `h` o'clock on `day` by the clock, whatever a clock change does to the day's length. */
const at = (day: DateKey, h: number) => new Date(dateKeyToMs(day)).setHours(h, 0, 0, 0)

/** Each day's room from `from` to `to`. `now`: today's past hours aren't free any more. */
export function dayRooms(busy: readonly BusyTime[], from: DateKey, to: DateKey, now: number): DayRoom[] {
  const times = [...busy].filter((b) => b.end > b.start).sort((a, b) => a.start - b.start)
  const out: DayRoom[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const end = at(day, DAY_TO_H)
    let free = Math.min(end, Math.max(at(day, DAY_FROM_H), dateKey(now) === day ? now : 0))
    let best = { ms: 0, from: 0 }
    let busyMs = 0
    const gap = (until: number) => {
      if (until - free > best.ms) best = { ms: until - free, from: free }
    }
    for (const b of times) {
      if (b.end <= free) continue
      if (b.start >= end) break
      gap(Math.max(free, b.start))
      busyMs += Math.min(end, b.end) - Math.max(free, b.start)
      free = Math.min(end, b.end)
    }
    gap(end)
    out.push({ date: day, longestFreeMin: Math.floor(best.ms / 60_000), freeFrom: best.ms > 0 ? hhmm(best.from) : null, busyMin: Math.round(busyMs / 60_000) })
  }
  return out
}

export interface PlannedLength {
  id: string
  date: DateKey
  name: string
  durationS: number | null
}

export interface TightDay {
  id: string
  date: DateKey
  name: string
  sessionMin: number
  longestFreeMin: number
}

/** The planned sessions that don't fit in their day's longest free stretch, in the order they come. */
export function tightDays(rooms: readonly DayRoom[], planned: readonly PlannedLength[]): TightDay[] {
  const room = new Map(rooms.map((r) => [r.date, r]))
  return planned
    .flatMap((p) => {
      const r = room.get(p.date)
      const min = p.durationS ? Math.round(p.durationS / 60) : 0
      return r && min > 0 && min + ROUND_IT_MIN > r.longestFreeMin ? [{ id: p.id, date: p.date, name: p.name, sessionMin: min, longestFreeMin: r.longestFreeMin }] : []
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}
