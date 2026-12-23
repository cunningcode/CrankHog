// Sleep and recovery from the rider's Garmin (Health API, through their CrankHog
// account: src/cloud/garmin.ts), read when wanted rather than kept here: Home's
// readiness card and the coach (only with "Let my coach see Garmin data" on)
// ask for the last few weeks, and a read is kept for ten minutes (the account is
// asked first every time). Nothing when the rider isn't signed in, isn't
// connected or didn't share their health. With the rider's say-so, a weigh-in
// becomes their weight (`followGarminWeight`) and Garmin's heart rate fills
// resting and max HR (`followGarminHeartRate`).
import { addDays, dateKey } from '@core/workout/schedule'
import { latestWeight, readHealthDay, type HealthDay } from '@core/health/readiness'
import { maxHrPeaks, REST_MOVE_BPM, steadyRestingHr, type HrActivity, type SteadyRest } from '@core/health/garmin-heart'
import { currentProfile, updateProfile } from '../db/athlete-repo'
import { db, type ProfileEntry } from '../db/db'
import { connectZones } from '../db/hr-zones'
import { bridge } from '../platform/bridge'
import { GARMIN_HEART_KEY, GARMIN_WEIGHT_KEY, garminConsent } from '../plan/garmin-consent'

/** How far back a read goes by default: the readiness baseline's week and a fortnight for the coach. */
const DAYS_BACK = 21
const KEEP_MS = 10 * 60_000

const kept = new Map<string, { at: number; days: HealthDay[] }>()

/** Forgets every read: Garmin was disconnected (here or in Garmin Connect), so nothing read before may show. */
export function forgetGarminHealth(): void {
  kept.clear()
}

/** The last `back` days from Garmin (three weeks unless said), oldest first; empty when there are none to read. Never throws. */
export async function garminHealthDays(now = Date.now(), back = DAYS_BACK): Promise<HealthDay[]> {
  const from = addDays(dateKey(now), -back)
  try {
    // asked every time, before anything kept is shown: Health turned off in Garmin Connect, or a disconnect, shows
    // nothing at once
    const status = await bridge().invoke('garmin', { op: 'status' })
    const s = status.ok ? (status.data as { connected: boolean; permissions: string[] }) : null
    if (!s?.connected || !s.permissions.includes('HEALTH_EXPORT')) {
      forgetGarminHealth()
      return []
    }
    const hit = kept.get(from)
    if (hit && now - hit.at < KEEP_MS) return hit.days
    const r = await bridge().invoke('garmin', { op: 'health', from })
    if (!r.ok) return []
    const days = (r.data as { day: string; data: unknown }[]).map((x) => readHealthDay(x.day, x.data)).filter((d): d is HealthDay => d !== null)
    kept.set(from, { at: now, days })
    return days
  } catch {
    return []
  }
}

/** A Garmin weigh-in: its day and the weight, to a tenth of a kilo. */
export interface WeighIn {
  day: string
  weightKg: number
}

/** The newest Garmin weigh-in (an Index scale, or typed into Garmin Connect), or null. Read from the server. */
export async function latestWeighIn(now = Date.now()): Promise<WeighIn | null> {
  const w = latestWeight(await garminHealthDays(now))
  return w ? { day: w.day, weightKg: w.weightKg } : null
}

/**
 * The last weigh-in Use my weight from Garmin Connect made the rider's weight: its day, and the profile row it wrote
 * (kv, synced, so no device applies it twice and a weight it wrote isn't taken for one the rider typed).
 */
export const WEIGH_IN_APPLIED_KEY = 'garmin.weighIn.applied'
interface Applied {
  day: string
  from: number
}

/** When one of the rider's numbers now was set: the first of the latest profile rows that hold it (an edit of another field since keeps it). */
async function setAt(field: 'weightKg' | 'restHr' | 'maxHr', now: number): Promise<number | null> {
  const rows = await db().profile.orderBy('from').reverse().filter((r) => r.from <= now).toArray()
  const v = rows[0]?.[field]
  if (v == null) return null
  let at = rows[0]!.from
  for (const r of rows) {
    if (r[field] !== v) break
    at = r.from
  }
  return at
}

let following: Promise<boolean> | null = null

/**
 * With Settings → Athlete & FTP → Use my weight from Garmin Connect on (consent `garmin.consent.weight`, off by default):
 * the newest weigh-in becomes the rider's weight, as typing it would, once. Never a first weight (a rider who never
 * set one keeps none), never over a weight typed on the weigh-in's day or later, never one older than the last applied.
 * Run after each Garmin read (garmin-activities.ts) and when the switch goes on, one at a time. Returns whether the
 * weight changed.
 */
export function followGarminWeight(now = Date.now()): Promise<boolean> {
  following ??= followOnce(now).finally(() => {
    following = null
  })
  return following
}

async function followOnce(now: number): Promise<boolean> {
  if (!(await garminConsent(GARMIN_WEIGHT_KEY))) return false
  const w = await latestWeighIn(now)
  if (!w) return false
  const applied = (await db().kv.get(WEIGH_IN_APPLIED_KEY))?.value as Applied | undefined
  if (applied && w.day <= applied.day) return false
  const cur = await currentProfile(now)
  const set = await setAt('weightKg', now)
  if (cur?.weightKg == null || set === null) return false
  // a weight the rider typed stands over a weigh-in from its day or before; one this wrote doesn't
  if (set !== applied?.from && dateKey(set) >= w.day) return false
  if (Math.abs(cur.weightKg - w.weightKg) < 0.05) {
    await db().kv.put({ key: WEIGH_IN_APPLIED_KEY, value: { day: w.day, from: set } satisfies Applied })
    return false
  }
  const row = await updateProfile({ weightKg: w.weightKg })
  await db().kv.put({ key: WEIGH_IN_APPLIED_KEY, value: { day: w.day, from: row.from } satisfies Applied })
  return true
}

/** What Garmin says about the rider's heart rate: resting HR lately, and the highest max an activity saw that counts. */
export interface GarminHeart {
  rest: SteadyRest | null
  peak: (HrActivity & { maxHr: number }) | null
}

/** This device's Garmin activities with a max heart rate (they sync, and go when Garmin is disconnected). */
async function garminActivityPeaks(now: number): Promise<(HrActivity & { maxHr: number })[]> {
  try {
    return maxHrPeaks(await db().activities.where('source').equals('garmin').toArray(), now)
  } catch {
    return []
  }
}

/** Resting HR from the last three weeks of Garmin's daily summaries (read from the server), and max HR from Garmin activities here. */
export async function garminHeartRate(now = Date.now()): Promise<GarminHeart> {
  const [days, peaks] = await Promise.all([garminHealthDays(now), garminActivityPeaks(now)])
  return { rest: steadyRestingHr(days), peak: peaks[0] ?? null }
}

/**
 * What Use my heart rate from Garmin Connect last made the rider's: the resting HR figure's newest day, and the
 * activity a max HR came from, each with the profile row it wrote (kv, synced, so no device applies one twice and a
 * number it wrote isn't taken for one the rider typed).
 */
export const REST_HR_APPLIED_KEY = 'garmin.restingHr.applied'
export const MAX_HR_APPLIED_KEY = 'garmin.maxHr.applied'
interface RestApplied {
  day: string
  from: number
  /** The number in that row is one the rider typed: Garmin's was as good as the same, so nothing was written. */
  typed?: boolean
}
interface MaxApplied {
  id: string
  from: number
}

let followingHeart: Promise<boolean> | null = null

/**
 * With Settings → Athlete & FTP → Use my heart rate from Garmin Connect on (consent `garmin.consent.heartRate`, on
 * until the rider turns it off): resting HR becomes Garmin's figure (the middle of its newest seven days, `steadyRestingHr`) when that's
 * 2 bpm or more off, and max HR goes up to the highest an activity saw in 90 days (`maxHrPeaks`), never down. As
 * Use my weight does: never a first value (an empty field stays empty), never over a number typed on the day of
 * Garmin's figure or later, each new figure once. Threshold HR is never touched: Garmin doesn't share it. Run after
 * each Garmin read (garmin-activities.ts) and when the switch goes on, one at a time. Returns whether anything changed.
 */
export function followGarminHeartRate(now = Date.now()): Promise<boolean> {
  followingHeart ??= followHeartOnce(now).finally(() => {
    followingHeart = null
  })
  return followingHeart
}

/**
 * The profile for what goes to an AI without the rider's say-so for Garmin data (Let my coach see Garmin data): without
 * a resting or max HR that came from Garmin Connect, whichever switch brought it in. What the rider typed stays.
 */
export async function withoutGarminHeartRate(profile: ProfileEntry | null, now = Date.now()): Promise<ProfileEntry | null> {
  if (!profile) return null
  const [rest, max, restAt, maxAt] = await Promise.all([
    db().kv.get(REST_HR_APPLIED_KEY).then((r) => r?.value as RestApplied | undefined),
    db().kv.get(MAX_HR_APPLIED_KEY).then((r) => r?.value as MaxApplied | undefined),
    setAt('restHr', now),
    setAt('maxHr', now),
  ])
  const out = { ...profile }
  if (rest && !rest.typed && restAt === rest.from) delete out.restHr
  if (max && maxAt === max.from) delete out.maxHr
  return out
}

/** Whether a number of the rider's now comes from Garmin Connect: their zones, or a resting or max HR it wrote. */
export async function garminHeartInUse(now = Date.now()): Promise<boolean> {
  if (await connectZones()) return true
  const cur = await currentProfile(now)
  const own = await withoutGarminHeartRate(cur, now)
  return cur?.restHr !== own?.restHr || cur?.maxHr !== own?.maxHr
}

async function followHeartOnce(now: number): Promise<boolean> {
  if (!(await garminConsent(GARMIN_HEART_KEY))) return false
  const cur = await currentProfile(now)
  if (!cur || (cur.restHr == null && cur.maxHr == null)) return false
  const patch: { restHr?: number; maxHr?: number } = {}
  let rest: SteadyRest | null = null
  let peak: (HrActivity & { maxHr: number }) | null = null

  if (cur.restHr != null) {
    rest = steadyRestingHr(await garminHealthDays(now))
    const applied = (await db().kv.get(REST_HR_APPLIED_KEY))?.value as RestApplied | undefined
    const set = await setAt('restHr', now)
    // a resting HR the rider typed stands over Garmin's figure from its day or before; one this wrote doesn't
    if (rest && set !== null && !(applied && rest.day <= applied.day) && (set === applied?.from || dateKey(set) < rest.day)) {
      if (Math.abs(cur.restHr - rest.bpm) >= REST_MOVE_BPM) patch.restHr = rest.bpm
      else await db().kv.put({ key: REST_HR_APPLIED_KEY, value: { day: rest.day, from: set, ...(set === applied?.from && !applied.typed ? {} : { typed: true }) } satisfies RestApplied })
    }
  }

  if (cur.maxHr != null) {
    const applied = (await db().kv.get(MAX_HR_APPLIED_KEY))?.value as MaxApplied | undefined
    const set = await setAt('maxHr', now)
    // only activities after a max HR the rider typed count, from the day after it; after one this wrote, all of them
    peak = set === null ? null : ((await garminActivityPeaks(now)).find((a) => set === applied?.from || dateKey(a.startedAt) > dateKey(set)) ?? null)
    if (peak && peak.maxHr > cur.maxHr) patch.maxHr = peak.maxHr
  }

  if (patch.restHr === undefined && patch.maxHr === undefined) return false
  const row = await updateProfile(patch)
  if (patch.restHr !== undefined && rest) await db().kv.put({ key: REST_HR_APPLIED_KEY, value: { day: rest.day, from: row.from } satisfies RestApplied })
  if (patch.maxHr !== undefined && peak) await db().kv.put({ key: MAX_HR_APPLIED_KEY, value: { id: peak.id, from: row.from } satisfies MaxApplied })
  return true
}
