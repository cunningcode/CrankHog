// Hogbucks: gathering what the rider's zones can come from (core/hogbucks/zones.ts),
// and pinning the zones pay uses. Pinned zones live in the synced kv, so every
// device of the rider's pays by the same ones.
import { maxHeld10s, nextPayZones, readPayZones, resolveHrZones, type HrNumbers, type HrZones, type PayZones, type ZoneInputs } from '@core/hogbucks/zones'
import { currentProfile } from '../db/athlete-repo'
import { db } from '../db/db'

/** The zones pay uses (PayZones), synced. */
export const PAY_ZONES_KEY = 'hogbucks.payZones'
/** The rider's Garmin's own threshold and max heart rate, from its FIT files: { lthr, maxHr, at }. Synced. */
export const GARMIN_ZONES_KEY = 'hogbucks.zones.garmin'
/** The highest 10-second heart rate of each paid ride, newest last: [{ rideId, at, maxHr }]. Synced. */
export const SEEN_KEY = 'hogbucks.seen'

const SIX_MONTHS_MS = 183 * 86_400_000

const kvGet = async <T>(key: string): Promise<T | undefined> => (await db().kv.get(key))?.value as T | undefined

export interface SeenMax {
  rideId: string
  at: number
  maxHr: number
}

/** The highest seen in six months, and on how many rides it came within 2 bpm. */
export function seenMax(rows: readonly SeenMax[], now: number): { maxHr: number; rides: number } | null {
  const recent = rows.filter((r) => now - r.at <= SIX_MONTHS_MS && r.maxHr >= 120 && r.maxHr <= 230)
  if (recent.length === 0) return null
  const top = Math.max(...recent.map((r) => r.maxHr))
  return { maxHr: top, rides: recent.filter((r) => r.maxHr >= top - 2).length }
}

/** Remembers a paid ride's highest 10-second heart rate (six months of them). */
export async function rememberSeen(rideId: string, at: number, hr: ArrayLike<number>, now = Date.now()): Promise<void> {
  const maxHr = maxHeld10s(hr)
  if (maxHr === null) return
  const rows = ((await kvGet<SeenMax[]>(SEEN_KEY)) ?? []).filter((r) => r.rideId !== rideId && now - r.at <= SIX_MONTHS_MS)
  rows.push({ rideId, at, maxHr })
  rows.sort((a, b) => a.at - b.at)
  await db().kv.put({ key: SEEN_KEY, value: rows.slice(-400) })
}

/** The newest LTHR and max heart rate intervals.icu gave with an activity, or null. */
async function intervalsNumbers(): Promise<HrNumbers | null> {
  const rows = await db().activities.where('source').equals('intervals').reverse().sortBy('startedAt')
  const withNumbers = rows.find((a) => (a.icuLthr ?? null) !== null || (a.icuMaxHr ?? null) !== null)
  return withNumbers ? { lthr: withNumbers.icuLthr ?? null, maxHr: withNumbers.icuMaxHr ?? null } : null
}

/** Everything the zones can come from, now. */
export async function zoneInputs(now = Date.now()): Promise<ZoneInputs> {
  const [profile, garmin, icu, seen] = await Promise.all([currentProfile(now), kvGet<HrNumbers & { at?: number }>(GARMIN_ZONES_KEY), intervalsNumbers(), kvGet<SeenMax[]>(SEEN_KEY)])
  return {
    set: { lthr: profile?.lthr ?? null, maxHr: profile?.maxHr ?? null },
    garmin: garmin ?? null,
    intervals: icu,
    seen: seenMax(seen ?? [], now),
    birthYear: profile?.birthYear ?? null,
    now,
  }
}

/** The best zones the rider's numbers give, and the zones pay uses from now (pinned, synced). */
export async function payZonesNow(now = Date.now()): Promise<{ best: HrZones; pay: PayZones }> {
  const best = resolveHrZones(await zoneInputs(now))
  const prev = readPayZones(await kvGet(PAY_ZONES_KEY))
  const pay = nextPayZones(prev, best, now)
  if (pay !== prev) await db().kv.put({ key: PAY_ZONES_KEY, value: pay })
  return { best, pay }
}

/** Remembers the threshold and max heart rate a Garmin's own FIT file carried, when it's the newest. */
export async function rememberGarminZones(z: { lthr: number | null; maxHr: number | null; at: number }): Promise<void> {
  if (z.lthr === null && z.maxHr === null) return
  const prev = await kvGet<{ at?: number }>(GARMIN_ZONES_KEY)
  if (prev?.at && prev.at >= z.at) return
  await db().kv.put({ key: GARMIN_ZONES_KEY, value: z })
}
