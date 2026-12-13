// Sleep and recovery from the rider's Garmin (Health API, through their CrankHog
// account: src/cloud/garmin.ts), read when wanted rather than kept here: Home's
// readiness card and the coach (only with "Let my coach see Garmin data" on)
// ask for the last few weeks, and a read is kept for ten minutes (the account is
// asked first every time). Nothing when the rider isn't signed in, isn't
// connected or didn't share their health.
import { addDays, dateKey } from '@core/workout/schedule'
import { latestWeight, readHealthDay, readiness, type HealthDay, type Readiness } from '@core/health/readiness'
import { currentProfile, updateProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { bridge } from '../platform/bridge'
import { GARMIN_WEIGHT_KEY, garminConsent } from '../plan/garmin-consent'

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

/** Today's readiness from Garmin, or null when there's nothing from last night. */
export async function todaysReadiness(now = Date.now()): Promise<{ readiness: Readiness; days: HealthDay[] } | null> {
  const days = await garminHealthDays(now)
  const r = readiness(days, dateKey(now))
  return r ? { readiness: r, days } : null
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

/** When the rider's weight now was set: the first of the latest profile rows that hold it (an edit of another field since keeps it). */
async function weightSetAt(now: number): Promise<number | null> {
  const rows = await db().profile.orderBy('from').reverse().filter((r) => r.from <= now).toArray()
  const kg = rows[0]?.weightKg
  if (kg == null) return null
  let at = rows[0]!.from
  for (const r of rows) {
    if (r.weightKg !== kg) break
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
  const set = await weightSetAt(now)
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
