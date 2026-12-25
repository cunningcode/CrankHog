// What the rider typed in for a session their watch's recording then took the
// place of (plan/session-done.ts `foldConfirmed`). The calendar, fitness and
// friends go by the recording, so nothing counts twice. Garmin's never reaches
// Claude, nor the coach without the rider's say-so, but this is the rider's
// own: those read the entry in its place, with its sets and fuel, which wait
// under the recording's id. One kv row each (`handCopy.<recording id>`), so
// they sync by themselves; if the recording goes (Garmin disconnected, a file
// in its place), the entry comes back.
import type { ScheduledWorkout } from '@core/workout/schedule'
import { db, type OtherActivity } from './db'
import { fuelKey } from './fuel-repo'

const PREFIX = 'handCopy.'
export const handCopyKey = (recordedId: string) => `${PREFIX}${recordedId}`
/** What's kept under an activity's id beside it: its sets (gym-repo.ts) and its fuel. */
const BESIDE = [(id: string) => `gym.log.${id}`, fuelKey]
/** What the rider can go on changing on the recording. */
const WORDS = ['label', 'effort', 'notes'] as const

export interface HandCopy {
  recordedId: string
  /** When the recording started: the entry only knows its day. */
  at: number
  entry: OtherActivity
}

const read = (row: { key: string; value: unknown }): HandCopy | null => {
  const v = row.value as { at?: unknown; entry?: OtherActivity } | null
  return v && typeof v.at === 'number' && typeof v.entry?.id === 'string' && typeof v.entry.startedAt === 'number' ? { recordedId: row.key.slice(PREFIX.length), at: v.at, entry: v.entry } : null
}

/** Every entry kept, in the rider's words now: changed on the recording since, those are the ones. */
export async function handCopies(): Promise<HandCopy[]> {
  const kept = (await db().kv.where('key').startsWith(PREFIX).toArray()).map(read).filter((c): c is HandCopy => c !== null)
  if (kept.length === 0) return []
  const rows = await db().activities.bulkGet(kept.map((c) => c.recordedId))
  return kept.map((c, i) => {
    const now = rows[i]
    return now ? { ...c, entry: { ...c.entry, ...Object.fromEntries(WORDS.filter((k) => now[k] != null).map((k) => [k, now[k]])) } } : c
  })
}

/** Moves what's beside an activity to another, unless that has its own. In a transaction on `kv`. */
export async function moveBeside(from: string, to: string): Promise<void> {
  for (const key of BESIDE) {
    const row = await db().kv.get(key(from))
    if (!row) continue
    if (!(await db().kv.get(key(to)))) await db().kv.put({ ...row, key: key(to) })
    await db().kv.delete(key(from))
  }
}

/** Keeps the entry a recording takes the place of. In a transaction on `kv`. */
export async function keepHandCopy(recorded: Pick<OtherActivity, 'id' | 'startedAt'>, entry: OtherActivity): Promise<void> {
  await db().kv.put({ key: handCopyKey(recorded.id), value: { at: recorded.startedAt, entry } })
}

/** Entries whose recording a reader can't see (`rows`), for it to read in their place. */
export const unseen = (copies: readonly HandCopy[], rows: readonly { id: string }[]): HandCopy[] => {
  const seen = new Set(rows.map((r) => r.id))
  return copies.filter((c) => !seen.has(c.recordedId))
}

/** Calendar entries for such a reader: a session a recording it can't see completed was done by what the rider typed. */
export async function doneByHand(entries: readonly ScheduledWorkout[], rows: readonly { id: string }[]): Promise<ScheduledWorkout[]> {
  const by = new Map(unseen(await handCopies(), rows).map((c) => [c.recordedId, c.entry.id]))
  return entries.map((e) => (e.doneBy && by.has(e.doneBy) ? { ...e, doneBy: by.get(e.doneBy)! } : e))
}

/** The entries come back where their recordings are gone: these, or with none named any of Garmin's. Returns how many. */
export async function restoreHandCopies(among?: readonly string[]): Promise<number> {
  const d = db()
  if (among && among.length === 0) return 0
  return d.transaction('rw', [d.activities, d.rides, d.schedule, d.kv], async () => {
    let back = 0
    for (const { recordedId, entry } of await handCopies()) {
      if (among ? !among.includes(recordedId) : !recordedId.startsWith('garmin-')) continue
      if ((await d.activities.get(recordedId)) || (await d.rides.get(recordedId))) continue
      await d.activities.put(entry)
      await moveBeside(recordedId, entry.id)
      await d.schedule.filter((e) => e.doneBy === recordedId).modify({ doneBy: entry.id })
      await d.kv.delete(handCopyKey(recordedId))
      back++
    }
    return back
  })
}
