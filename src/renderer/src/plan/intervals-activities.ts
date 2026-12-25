// Completed activities from intervals.icu onto the calendar: runs, swims,
// squash games and outdoor rides recorded on a Garmin and synced there. The
// rules are in @core/sport/intervals-activity; this fetches, applies the
// result in one transaction, and runs it on a schedule while the rider has
// it turned on (Settings, Connections).
//
// Activities intervals.icu got from Strava can't be passed on (Strava's API
// terms), so they are only counted, and the rider is told to connect Garmin
// to intervals.icu directly. What is synced goes to the AI with the coach chat,
// like everything else kept in CrankHog; nothing from Strava ever does.
import { icuStart, onARide, planClimbBackfill, planIntervalsSync, SAME_ACTIVITY_MS, type IcuActivity } from '@core/sport/intervals-activity'
import { countSources } from '@core/sport/intervals-sources'
import { addDays, dateKey, dateKeyToMs } from '@core/workout/schedule'
import { db, type OtherActivity } from '../db/db'
import { activityOf, keepOwnCopies } from '../db/icu-copies'
import { bridge } from '../platform/bridge'
import { settingsStore } from '../stores/settings'
import { GARMIN_CARRY_KEY, GARMIN_COVERS_KEY, HIDDEN_KEY } from './activities-repo'
import { foldConfirmed } from './session-done'
import { restoreHandCopies } from '../db/hand-copies'

/** The first sync, and the one when the rider turns it on, look at least this far back, so fitness has the weeks it needs. */
export const FIRST_SYNC_DAYS = 90
/** Later syncs look at least this far back, for activities that reached intervals.icu late or changed. */
export const RESYNC_DAYS = 14
/** The most one request to intervals.icu may cover (main's MAX_PLANNED_RANGE_DAYS, 92 days between its two dates). */
const CHUNK_DAYS = 91
const LAST_KEY = 'intervals.activities.lastSync'
/**
 * Set once a full sync has kept each activity's climbing, power and eFTP: rows from before have none, so the first sync
 * after an update looks back over the whole year for them (the year in review counts outdoor rides' climbing).
 * Set again (DETAIL) once rows kept where intervals.icu got each one (`icuSource`).
 */
const DETAIL_KEY = 'intervals.activities.detailed'
const DETAIL = 2

export interface ActivitySyncResult {
  added: number
  updated: number
  removed: number
  /** Activities intervals.icu got from Strava, which it can't pass on. */
  fromStrava: number
  /** How many of the activities it passed on came from where ("GARMIN_CONNECT", "COROS"…): core/sport/intervals-sources.ts. Missing before December 2026. */
  sources?: Record<string, number>
  at: number
}

const kvGet = async <T>(key: string): Promise<T | undefined> => (await db().kv.get(key))?.value as T | undefined

/** The last sync's result, or undefined before the first. */
export const lastActivitySync = () => kvGet<ActivitySyncResult>(LAST_KEY)

/**
 * How far a full sync looks back: to the first of January of the year in review (in its first two weeks, January
 * looks back over last year, as the year in review does), and never less than 90 days.
 */
export function fullLookbackDays(now: number): number {
  const year = new Date(now - 14 * 86_400_000).getFullYear()
  const t = new Date(now)
  // whole days between the two dates, whatever the clocks did in between
  const days = Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(year, 0, 1)) / 86_400_000)
  return Math.max(FIRST_SYNC_DAYS, days)
}

/**
 * How many days a sync looks back: the whole year in review the first time and whenever the rider turns it on
 * (`full`), so a spell with it off comes back whole. Otherwise two weeks, or back to the day before the last sync when
 * CrankHog wasn't open for longer than that, up to 90.
 */
export function lookbackDays(last: ActivitySyncResult | undefined, now: number, full = false): number {
  if (!last || full) return fullLookbackDays(now)
  const sinceLast = Math.ceil((now - last.at) / 86_400_000) + 1
  return Math.min(FIRST_SYNC_DAYS, Math.max(RESYNC_DAYS, sinceLast))
}

/** [oldest, newest] local days in pieces intervals.icu will answer for, oldest first. */
export function chunkDays(oldest: string, newest: string): [string, string][] {
  const out: [string, string][] = []
  for (let from = oldest; from <= newest; ) {
    const end = addDays(from, CHUNK_DAYS)
    const to = end < newest ? end : newest
    out.push([from, to])
    from = addDays(to, 1)
  }
  return out
}

/** Fetches recent activities from intervals.icu and brings the calendar in line. */
/** Only what the rider sets on an activity, from a carried-over entry. */
const pick = (o: Partial<OtherActivity>): Partial<OtherActivity> => Object.fromEntries((['label', 'effort', 'notes', 'manualLoad'] as const).filter((k) => o[k] != null).map((k) => [k, o[k]]))

export async function syncIntervalsActivities(now = Date.now(), opts: { full?: boolean } = {}): Promise<ActivitySyncResult> {
  const last = await lastActivitySync()
  const today = dateKey(now)
  const oldest = addDays(today, -lookbackDays(last, now, opts.full))
  const fetched: IcuActivity[] = []
  let fromStrava = 0
  for (const [from, to] of chunkDays(oldest, today)) {
    const got = await bridge().invoke('intervals.activities', { oldest: from, newest: to })
    fetched.push(...got.activities)
    fromStrava += got.fromStrava
  }

  const window = [dateKeyToMs(oldest), dateKeyToMs(addDays(today, 1))] as const
  const d = db()
  let gone: string[] = []
  const result = await d.transaction('rw', [d.activities, d.rides, d.kv], async () => {
    // a day either side, so a twin a few seconds over the window's edge still matches
    const lo = window[0] - 86_400_000
    const hi = window[1] + 86_400_000
    const [existing, rides, hidden, covered] = await Promise.all([
      // a session only marked done by hand keeps nothing out: the recording takes its place (session-done.ts)
      d.activities.where('startedAt').between(lo, hi).filter((a) => !a.confirms).toArray(),
      d.rides.where('startedAt').between(lo - SAME_ACTIVITY_MS, hi + SAME_ACTIVITY_MS).toArray(),
      kvGet<string[]>(HIDDEN_KEY),
      kvGet<string[]>(GARMIN_COVERS_KEY),
    ])
    const plan = planIntervalsSync({ fetched, existing, rides: rides.filter((r) => !r.simulated), hidden: new Set(hidden ?? []), covered: new Set(covered ?? []), window })
    // the rider's own copies of what Garmin's rows stand for, for the AI alone
    await keepOwnCopies(plan.copies, window)
    // a twin coming back after Garmin was disconnected takes back what the rider set on Garmin's row
    const carry = (await kvGet<Record<string, Partial<OtherActivity>>>(GARMIN_CARRY_KEY)) ?? {}
    const rows: OtherActivity[] = plan.put.map((a) => ({ ...activityOf(a), ...(a.externalId && carry[a.externalId] ? pick(carry[a.externalId]!) : {}) }))
    await d.activities.bulkPut(rows)
    const used = plan.put.map((a) => a.externalId).filter((id): id is string => !!id && !!carry[id])
    if (used.length > 0) {
      const left = Object.fromEntries(Object.entries(carry).filter(([id]) => !used.includes(id)))
      if (Object.keys(left).length > 0) await d.kv.put({ key: GARMIN_CARRY_KEY, value: left })
      else await d.kv.delete(GARMIN_CARRY_KEY)
    }
    for (const a of plan.attach) await d.activities.update(a.id, { externalId: a.externalId, icuLoad: a.icuLoad })
    for (const f of plan.fill) await d.activities.update(f.id, { climbM: f.climbM, elapsedS: f.elapsedS })
    // a Garmin row of the same activity takes intervals.icu's load, eFTP and anything Garmin didn't send
    for (const { id, ...fields } of plan.enrich) await d.activities.update(id, fields)
    // a ride already in the history with no power (a file without it) takes intervals.icu's load, so fitness counts it
    for (const r of rides) {
      if (r.simulated || r.tss !== null || r.icuLoad != null) continue
      // the sync's own test, so only a ride lends a ride its load by overlapping it (a run alongside it never does)
      const twin = fetched.find((a) => a.icu_training_load !== null && onARide(a, icuStart(a) ?? -Infinity, [r]))
      if (twin) await d.rides.update(r.id, { icuLoad: twin.icu_training_load })
    }
    gone = plan.remove
    await d.activities.bulkDelete(gone)
    const r: ActivitySyncResult = { added: plan.counts.added, updated: plan.counts.updated, removed: plan.counts.removed, fromStrava, sources: countSources(fetched), at: now }
    await d.kv.put({ key: LAST_KEY, value: r })
    if (opts.full || !last) await d.kv.put({ key: DETAIL_KEY, value: DETAIL })
    return r
  })
  await restoreHandCopies(gone)
  await foldConfirmed(now).catch(() => 0)
  return result
}

/** Where the one-time climbing back-fill says it finished, ms (crew race tuning keys on it: community/crew-race.ts). */
export const CLIMB_BACKFILL_KEY = 'intervals.activities.climbBackfill'
/** How far back the back-fill looks, in the 90-day pages main allows. */
export const CLIMB_BACKFILL_DAYS = 3 * 365
const PAGE_DAYS = 90

/**
 * Three years back from intervals.icu, in 90-day pages, so crew race tuning can find past races
 * (core/crew-race/calibrate.ts): fills in the climbing and time start to finish of activities already here (rows
 * synced before CrankHog kept them, and FIT imports), and adds the swim, bike and run of past triathlons that were
 * never brought in (older than the first sync's 90 days). Nothing else is added or changed. Once per account, after
 * an activity sync, until it has finished (`CLIMB_BACKFILL_KEY`, in kv, which syncs along with the rows it filled): so
 * a rider who connects intervals.icu later gets it too. A failure throws, and the next sync tries again.
 */
export async function backfillIntervalsClimbing(now = Date.now()): Promise<{ filled: number; added: number }> {
  const today = dateKey(now)
  let filled = 0
  let added = 0
  for (let back = 0; back < CLIMB_BACKFILL_DAYS; back += PAGE_DAYS) {
    const newest = addDays(today, -back)
    const oldest = addDays(today, -Math.min(back + PAGE_DAYS, CLIMB_BACKFILL_DAYS))
    const { activities: fetched } = await bridge().invoke('intervals.activities', { oldest, newest })
    if (fetched.length === 0) continue
    const d = db()
    const lo = dateKeyToMs(oldest) - 86_400_000
    const hi = dateKeyToMs(addDays(newest, 1)) + 86_400_000
    const done = await d.transaction('rw', [d.activities, d.rides, d.kv], async () => {
      const [existing, rides, hidden] = await Promise.all([
        d.activities.where('startedAt').between(lo, hi).toArray(),
        d.rides.where('startedAt').between(lo - SAME_ACTIVITY_MS, hi + SAME_ACTIVITY_MS).toArray(),
        kvGet<string[]>(HIDDEN_KEY),
      ])
      const plan = planClimbBackfill(fetched, existing, { rides: rides.filter((r) => !r.simulated), hidden: new Set(hidden ?? []) })
      for (const f of plan.fill) await d.activities.update(f.id, { climbM: f.climbM, elapsedS: f.elapsedS })
      await d.activities.bulkPut(plan.add.map(activityOf))
      return { filled: plan.fill.length, added: plan.add.length }
    })
    filled += done.filled
    added += done.added
  }
  await db().kv.put({ key: CLIMB_BACKFILL_KEY, value: now })
  return { filled, added }
}

/** How long after the last sync a window focus syncs again. */
export const FOCUS_RESYNC_MS = 30 * 60_000
/** How often it syncs while the app is open. */
export const RESYNC_EVERY_MS = 2 * 3_600_000

let running: Promise<ActivitySyncResult | null> | null = null

/** Syncs when the rider has it turned on and intervals.icu is set up; failures wait for the next try. One at a time. */
export function syncIfOn(now = Date.now(), opts: { full?: boolean } = {}): Promise<ActivitySyncResult | null> {
  if (!settingsStore.getState().intervalsSync.activities) return Promise.resolve(null)
  // the 90-day sync from turning it on waits for a shorter one already under way, rather than settling for it
  if (running && opts.full) return running.then(() => syncIfOn(now, opts))
  running ??= (async () => {
    try {
      const status = await bridge().invoke('intervals.status', {})
      if (!status.configured) return null
      // rows from before climbing, power and their source were kept get them once, over the whole year
      const detailed = (await kvGet<unknown>(DETAIL_KEY)) === DETAIL
      const result = await syncIntervalsActivities(now, detailed ? opts : { ...opts, full: true })
      // once per device, after a sync that worked, whenever intervals.icu was connected: the climbing three years back
      if (!(await kvGet(CLIMB_BACKFILL_KEY))) await backfillIntervalsClimbing(now).catch((e) => console.warn('[intervals] climbing back-fill will try again', e))
      return result
    } catch {
      return null
    } finally {
      running = null
    }
  })()
  return running
}

/** At launch, on focus after a while away, and every couple of hours while open. */
export function startActivitySync(): () => void {
  void syncIfOn()
  const onFocus = () =>
    void lastActivitySync().then((last) => {
      if (!last || Date.now() - last.at > FOCUS_RESYNC_MS) void syncIfOn()
    })
  window.addEventListener('focus', onFocus)
  const timer = window.setInterval(() => void syncIfOn(), RESYNC_EVERY_MS)
  const off = settingsStore.subscribe((s, prev) => {
    if (s.intervalsSync.activities && !prev.intervalsSync.activities) void syncIfOn(Date.now(), { full: true })
  })
  return () => {
    window.removeEventListener('focus', onFocus)
    window.clearInterval(timer)
    off()
  }
}
