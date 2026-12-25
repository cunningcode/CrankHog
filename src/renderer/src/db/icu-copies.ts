// The rider's own copies of activities Garmin Connect's row stands for on the
// calendar: a file they uploaded to intervals.icu, or one a COROS or Wahoo sent
// it (core/sport/intervals-activity.ts `copies`). Garmin's row never goes to
// Claude (Garmin's agreement), and these didn't come from Garmin, so the AI
// reads them in its place. Nothing else does: the calendar, fitness and
// friends go by Garmin's row, so nothing counts twice. One kv row each
// (`icuCopy.<id>`), so they sync by themselves and an older CrankHog, which
// doesn't know them, leaves them alone.
import { notFromGarmin } from '@core/sport/intervals-sources'
import { SAME_ACTIVITY_MS, type SyncedActivity } from '@core/sport/intervals-activity'
import { activityGroup } from '@core/sport/group'
import { db, type OtherActivity } from './db'
import { handCopies, unseen } from './hand-copies'

const PREFIX = 'icuCopy.'
const range = () => db().kv.where('key').startsWith(PREFIX)

/** An intervals.icu activity as a calendar row. */
export const activityOf = (a: SyncedActivity): OtherActivity => ({ ...a, subSport: null, hrLoad: null, trainingEffect: null, garminLoad: null, device: null, source: 'intervals' })

/** Every copy since `sinceMs`, oldest first. */
export async function ownCopies(sinceMs = 0): Promise<OtherActivity[]> {
  const rows = (await range().toArray()).map((r) => r.value as OtherActivity | null)
  return rows.filter((a): a is OtherActivity => !!a && typeof a.startedAt === 'number' && a.startedAt > sinceMs && notFromGarmin(a.icuSource)).sort((a, b) => a.startedAt - b.startedAt)
}

/** `rows` (with none of Garmin's) and the rider's own of the ones left out: what they typed in (hand-copies.ts) and these copies, oldest first. */
export async function withOwnCopies(rows: readonly OtherActivity[], sinceMs = 0): Promise<OtherActivity[]> {
  // a file of the same session imported here since is that session already
  const here = (c: OtherActivity) => rows.some((a) => a.id === c.id || (Math.abs(a.startedAt - c.startedAt) < SAME_ACTIVITY_MS && activityGroup(a) === activityGroup(c)))
  const copies = (await ownCopies(sinceMs)).filter((c) => !here(c))
  const typed = unseen(await handCopies(), rows).filter((h) => h.entry.startedAt > sinceMs)
  const own = typed.map(({ at, entry }) => {
    // both of the one session: the copy's numbers, the rider's words
    const i = copies.findIndex((c) => Math.abs(c.startedAt - at) < SAME_ACTIVITY_MS && activityGroup(c) === activityGroup(entry))
    if (i < 0) return entry
    const [c] = copies.splice(i, 1)
    return { ...c!, id: entry.id, label: entry.label, effort: entry.effort, notes: entry.notes }
  })
  return copies.length + own.length === 0 ? [...rows] : [...rows, ...copies, ...own].sort((a, b) => a.startedAt - b.startedAt)
}

/** Brings the copies in `window` in line with a sync's: call it inside a transaction on `kv`. */
export async function keepOwnCopies(copies: readonly SyncedActivity[], window: readonly [number, number]): Promise<void> {
  const keep = new Set(copies.map((a) => PREFIX + a.id))
  const gone = (await range().toArray()).filter((r) => {
    const at = (r.value as OtherActivity | null)?.startedAt ?? 0
    return at >= window[0] && at < window[1] && !keep.has(r.key)
  })
  await db().kv.bulkDelete(gone.map((r) => r.key))
  await db().kv.bulkPut(copies.map((a) => ({ key: PREFIX + a.id, value: activityOf(a) })))
}
