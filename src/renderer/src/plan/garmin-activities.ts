// Activities from Garmin Connect onto the calendar. Garmin pushes each one the
// rider records to CrankHog's server within seconds of their watch syncing;
// this reads the new ones from the rider's account (src/cloud/garmin.ts) and
// applies the rules in @core/sport/garmin-activity: Garmin's copy of an
// activity stands over intervals.icu's, a CrankHog ride or a file the rider
// imported stands over Garmin's. The rows sync to the rider's other devices
// under a record kind of their own (`db:garminActivities`, cloud/data-sync.ts),
// which a CrankHog from before Garmin skips, so an older build never hands them
// to its coach or to Claude; the server's counter (`garmin.activities.cursor`,
// in kv, which syncs too) says which rows are new, so each is applied once. An
// intervals.icu twin Garmin replaces goes on intervals.icu's hidden list while
// Garmin covers it (`garmin.activities.covers`), so an older build's
// intervals.icu sync doesn't bring it back, and every pass sweeps the recent
// Garmin rows again, since a CrankHog ride of the same activity can sync over
// from another device after Garmin's copy came in.
//
// Only while the rider is signed in to a CrankHog account and connected. When
// the account says they aren't (they disconnected, here or in Garmin Connect),
// this device's Garmin rows go: the server marked their synced copies deleted
// already, and this covers a device that kept them through that. The twins
// Garmin covered come off intervals.icu's hidden list, what the rider set on
// them waits in `garmin.activities.carry`, and a full intervals.icu sync brings
// them back with it.
import { lthrFor } from '@core/metrics/hr-load'
import { planGarminSync, readGarminSummary, sweepGarminRows, type GarminSummary } from '@core/sport/garmin-activity'
import { SAME_ACTIVITY_MS } from '@core/sport/intervals-activity'
import { athleteSnapshot } from '../db/athlete-repo'
import { db, type OtherActivity } from '../db/db'
import { bridge } from '../platform/bridge'
import { cloudStore } from '../cloud/runtime'
import { followGarminZones, forgetGarminZones } from '../health/garmin-zones'
import { followGarminHeartRate, followGarminWeight, forgetGarminHealth } from '../health/garmin-health'
import { GARMIN_CARRY_KEY, GARMIN_COVERS_KEY, GARMIN_HIDDEN_KEY, HIDDEN_KEY } from './activities-repo'
import { clearLater } from './garmin-later'
import { foldConfirmed } from './session-done'
import { restoreHandCopies } from '../db/hand-copies'
import { forgetGarminDetail } from './garmin-detail'

/** The highest server counter applied. */
export const GARMIN_CURSOR_KEY = 'garmin.activities.cursor'
/** How far back each pass sweeps the stored Garmin rows against rides and imported files. */
const SWEEP_DAYS = 60
/** One read's most rows (src/cloud/garmin.ts PAGE). */
const PAGE = 500
const DAY = 86_400_000

export interface GarminSyncResult {
  connected: boolean
  added: number
  updated: number
  replaced: number
  removed: number
}

const kvGet = async <T>(key: string): Promise<T | undefined> => (await db().kv.get(key))?.value as T | undefined

/** One op on the 'garmin' channel; throws the cloud's words when it fails (signed out, offline…). */
async function garmin<T>(op: { op: 'status' } | { op: 'activities'; since: number }): Promise<T> {
  const r = await bridge().invoke('garmin', op)
  if (!r.ok) throw new Error(r.error ?? 'Garmin Connect didn’t answer.')
  return r.data as T
}

/** Reads what's new from Garmin Connect and brings the calendar in line. Null when there's no account to read. */
export async function syncGarminActivities(now = Date.now()): Promise<GarminSyncResult | null> {
  const status = await garmin<{ connected: boolean }>({ op: 'status' })
  const d = db()
  if (!status.connected) return { connected: false, added: 0, updated: 0, replaced: 0, removed: await dropGarminActivities() }
  const swept = await sweepRecent(now)

  let since = (await kvGet<number>(GARMIN_CURSOR_KEY)) ?? 0
  const fetched: GarminSummary[] = []
  for (;;) {
    const rows = await garmin<{ activityId: string; data: unknown; seq: number }[]>({ op: 'activities', since })
    for (const r of rows) {
      const g = readGarminSummary(r.data)
      if (g) fetched.push(g)
      since = Math.max(since, r.seq)
    }
    if (rows.length < PAGE) break
  }
  const result: GarminSyncResult = { connected: true, added: 0, updated: 0, replaced: 0, removed: swept }
  if (fetched.length === 0) {
    await d.kv.put({ key: GARMIN_CURSOR_KEY, value: since })
    return result
  }

  const starts = fetched.map((g) => g.start * 1000)
  const lo = Math.min(...starts) - DAY
  const hi = Math.max(...starts) + DAY
  const athlete = await athleteSnapshot()
  let gone: string[] = []
  const done = await d.transaction('rw', [d.activities, d.rides, d.kv], async () => {
    const [existing, rides, hidden] = await Promise.all([
      // a session only marked done by hand keeps nothing out: Garmin's recording takes its place (session-done.ts)
      d.activities.where('startedAt').between(lo, hi).filter((a) => !a.confirms).toArray(),
      d.rides.where('startedAt').between(lo - SAME_ACTIVITY_MS, hi + SAME_ACTIVITY_MS).toArray(),
      kvGet<string[]>(GARMIN_HIDDEN_KEY),
    ])
    const plan = planGarminSync({ fetched, existing, rides: rides.filter((r) => !r.simulated), hidden: new Set(hidden ?? []), lthr: lthrFor(athlete) })
    const byId = new Map(existing.map((a) => [a.id, a]))
    const rows = plan.put.map(
      (p): OtherActivity => ({
        // what the rider set on a row Garmin sends again stays
        ...byId.get(p.id),
        subSport: null,
        ...(p as Omit<typeof p, 'effort'>),
        ...(p.effort !== undefined ? { effort: p.effort as OtherActivity['effort'] } : {}),
        source: 'garmin',
      }),
    )
    await d.activities.bulkPut(rows)
    gone = plan.remove
    await d.activities.bulkDelete(gone)
    if (plan.covered.length > 0) {
      await addTo(HIDDEN_KEY, plan.covered)
      await addTo(GARMIN_COVERS_KEY, plan.covered)
    }
    // what the rider set on a twin Garmin replaced waits in a synced list from now on, not only when this device sees
    // the disconnect: one done in Garmin Connect deletes the rows everywhere before any device gets to save it
    const carried = rows.filter((r) => r.externalId && (['label', 'effort', 'notes', 'manualLoad'] as const).some((k) => r[k] != null))
    if (carried.length > 0) {
      const carry = { ...((await kvGet<Record<string, unknown>>(GARMIN_CARRY_KEY)) ?? {}) }
      for (const r of carried) carry[r.externalId!] = Object.fromEntries((['label', 'effort', 'notes', 'manualLoad'] as const).filter((k) => r[k] != null).map((k) => [k, r[k]]))
      await d.kv.put({ key: GARMIN_CARRY_KEY, value: carry })
    }
    await d.kv.put({ key: GARMIN_CURSOR_KEY, value: since })
    return { ...result, added: plan.counts.added, updated: plan.counts.updated, replaced: plan.counts.replaced, removed: swept + plan.remove.length }
  })
  // typed in before a twin Garmin's now replaces: back, for Garmin's to take its place (foldConfirmed, next)
  await restoreHandCopies(gone)
  return done
}

async function addTo(key: string, ids: readonly string[]): Promise<void> {
  const list = (await kvGet<string[]>(key)) ?? []
  const next = [...new Set([...list, ...ids])]
  if (next.length !== list.length) await db().kv.put({ key, value: next })
}

/** Stored Garmin rows of the last weeks that a CrankHog ride, an imported file or an entry by hand now stands over. */
async function sweepRecent(now: number): Promise<number> {
  const d = db()
  const from = now - SWEEP_DAYS * DAY
  const swept = await d.transaction('rw', [d.activities, d.rides], async () => {
    const [existing, rides] = await Promise.all([d.activities.where('startedAt').aboveOrEqual(from - DAY).filter((a) => !a.confirms).toArray(), d.rides.where('startedAt').aboveOrEqual(from - DAY - SAME_ACTIVITY_MS).toArray()])
    if (!existing.some((a) => a.source === 'garmin')) return []
    const gone = sweepGarminRows(existing, rides.filter((r) => !r.simulated))
    if (gone.length > 0) await d.activities.bulkDelete(gone)
    return gone
  })
  await restoreHandCopies(swept)
  return swept.length
}

/**
 * The rider isn't connected (any more): this device's Garmin rows go, the intervals.icu twins they covered come off its
 * hidden list (a twin the rider removed through its Garmin row stays hidden: removeActivity takes it out of the covers),
 * what the rider set on those rows waits for them, and Garmin workouts waiting to be removed or sent again are given up.
 * Returns how many rows went; a full intervals.icu sync follows when anything came off the list.
 */
export async function dropGarminActivities(): Promise<number> {
  // nothing read from Garmin's health or activity details before may show now
  forgetGarminHealth()
  forgetGarminDetail()
  await forgetGarminZones()
  const d = db()
  const { removed, unhid } = await d.transaction('rw', [d.activities, d.kv], async () => {
    const mine = await d.activities.filter((a) => a.source === 'garmin').toArray()
    const carry = { ...((await kvGet<Record<string, unknown>>(GARMIN_CARRY_KEY)) ?? {}) }
    for (const a of mine) {
      if (!a.externalId) continue
      const own = Object.fromEntries((['label', 'effort', 'notes', 'manualLoad'] as const).filter((k) => a[k] != null).map((k) => [k, a[k]]))
      if (Object.keys(own).length > 0) carry[a.externalId] = own
    }
    if (mine.length > 0) await d.activities.bulkDelete(mine.map((a) => a.id))
    if (Object.keys(carry).length > 0) await d.kv.put({ key: GARMIN_CARRY_KEY, value: carry })
    const covers = new Set((await kvGet<string[]>(GARMIN_COVERS_KEY)) ?? [])
    if (covers.size > 0) {
      const hidden = (await kvGet<string[]>(HIDDEN_KEY)) ?? []
      await d.kv.put({ key: HIDDEN_KEY, value: hidden.filter((id) => !covers.has(id)) })
      await d.kv.delete(GARMIN_COVERS_KEY)
    }
    await d.kv.delete(GARMIN_CURSOR_KEY)
    // Garmin workouts waiting to be removed or sent again can't be, now
    await clearLater(d)
    return { removed: mine.length, unhid: covers.size }
  })
  // so do the sessions typed in that Garmin's recordings had taken the place of
  await restoreHandCopies()
  // intervals.icu's copies come back, from as far back as a full sync reaches
  if (unhid > 0) void import('./intervals-activities').then((m) => m.syncIfOn(Date.now(), { full: true })).catch(() => undefined)
  return removed
}

/** How often it reads while the app is open: Garmin pushes within seconds of a watch syncing. */
export const GARMIN_EVERY_MS = 10 * 60_000
/** On focus, if the last read is older than this. */
const FOCUS_AFTER_MS = 2 * 60_000

let running: Promise<GarminSyncResult | null> | null = null
let lastAt = 0

/** Reads now unless a read is under way; failures (signed out, offline, no cloud project) wait for the next try. */
export function syncGarminNow(): Promise<GarminSyncResult | null> {
  running ??= syncGarminActivities()
    .catch(() => null)
    // a new weigh-in becomes the rider's weight, with Use my weight from Garmin Connect on, and Garmin's heart rate
    // their resting and max HR and their zones, with Use my heart rate from Garmin Connect on
    .then(async (r) => {
      if (r?.connected) {
        // a session marked done by hand gives way to Garmin's recording of it
        await foldConfirmed().catch(() => 0)
        await followGarminWeight().catch(() => false)
        await followGarminHeartRate().catch(() => false)
        await followGarminZones().catch(() => false)
      }
      return r
    })
    .finally(() => {
      lastAt = Date.now()
      running = null
    })
  return running
}

const signedIn = () => {
  const s = cloudStore.getState().status
  return s.available && s.signedIn
}

/** While signed in: at launch, on signing in, on focus after a couple of minutes away, and every ten minutes while open. */
export function startGarminSync(): () => void {
  if (signedIn()) void syncGarminNow()
  const off = cloudStore.subscribe((s, prev) => {
    if (s.status.signedIn && !prev.status.signedIn) void syncGarminNow()
  })
  const onFocus = () => {
    if (signedIn() && Date.now() - lastAt > FOCUS_AFTER_MS) void syncGarminNow()
  }
  window.addEventListener('focus', onFocus)
  const timer = window.setInterval(() => {
    if (signedIn()) void syncGarminNow()
  }, GARMIN_EVERY_MS)
  return () => {
    off()
    window.removeEventListener('focus', onFocus)
    window.clearInterval(timer)
  }
}
