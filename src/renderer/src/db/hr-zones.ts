// The rider's heart-rate zones (core/metrics/hr-zones5.ts: Garmin's five), from
// what CrankHog knows: their Garmin's own FIT files, their WHOOP, Settings → Athlete & FTP,
// intervals.icu and their birthday (never their rides). Every heart-rate zone in the app
// reads these: the ride screen and each ride (through athleteSnapshot), Settings,
// the coach, and Hogbucks, which pins its own copy for pay (hogbucks/zone-inputs.ts).
// What's remembered lives in the synced kv, so every device of the rider's has
// the same zones; the keys keep the names Hogbucks gave them first.
import { garminZonesOf, isMaxHr, maxHeld10s, mergeGarminRecords, resolveHrZones, type HrZones, type ZoneInputs } from '@core/metrics/hr-zones5'
import { db, type ProfileEntry } from './db'

/** The rider's Garmin's own heart-rate numbers, from its FIT files: { lthr, maxHr, bottoms, at } (bottoms since the five zones). Synced. */
export const GARMIN_ZONES_KEY = 'hogbucks.zones.garmin'
/** The Garmin's own zone edges in a record of their own: { maxHr, bottoms, at }, which 2.3.x devices never write. Synced. */
export const GARMIN_EDGES_KEY = 'hogbucks.zones.garminEdges'
/** The max heart rate the rider's WHOOP has for them, while it's connected: { maxHr } (health/whoop-max.ts keeps it). Synced. */
export const WHOOP_MAX_KEY = 'hrZones.whoop'
/** The highest 10-second heart rate of each ride Hogbucks paid, newest last: [{ rideId, at, maxHr }]. Synced. */
export const SEEN_KEY = 'hogbucks.seen'
/**
 * The rider has overruled their Garmin's zones, or their WHOOP's max, with the max HR set in Settings (Ray: "garmin first, but you can
 * overrule"): true or false. Synced, so every device of theirs goes by the same zones.
 */
export const OWN_MAX_FIRST_KEY = 'hrZones.ownMaxFirst'

const SIX_MONTHS_MS = 183 * 86_400_000

const kvGet = async <T>(key: string): Promise<T | undefined> => (await db().kv.get(key))?.value as T | undefined

export interface SeenMax {
  rideId: string
  at: number
  maxHr: number
}

/** The highest seen in six months, and on how many rides it came within 2 bpm. */
export function seenMax(rows: unknown, now: number): { maxHr: number; rides: number } | null {
  // a synced record: anything that isn't a list of rows with numbers is left out, never thrown over
  const ok = (r: unknown): r is SeenMax =>
    !!r && typeof r === 'object' && typeof (r as SeenMax).at === 'number' && typeof (r as SeenMax).maxHr === 'number' && Number.isFinite((r as SeenMax).maxHr)
  const recent = (Array.isArray(rows) ? rows : []).filter(ok).filter((r) => now - r.at <= SIX_MONTHS_MS && r.maxHr >= 120 && r.maxHr <= 230)
  if (recent.length === 0) return null
  const top = Math.max(...recent.map((r) => r.maxHr))
  return { maxHr: top, rides: recent.filter((r) => r.maxHr >= top - 2).length }
}

/** Remembers a paid ride's highest 10-second heart rate (six months of them). */
export async function rememberSeen(rideId: string, at: number, hr: ArrayLike<number>, now = Date.now()): Promise<void> {
  const maxHr = maxHeld10s(hr)
  if (maxHr === null) return
  const kept = await kvGet<unknown>(SEEN_KEY)
  const rows = (Array.isArray(kept) ? (kept as SeenMax[]) : []).filter((r) => !!r && typeof r === 'object' && typeof r.at === 'number' && typeof r.maxHr === 'number' && r.rideId !== rideId && now - r.at <= SIX_MONTHS_MS)
  rows.push({ rideId, at, maxHr })
  rows.sort((a, b) => a.at - b.at)
  await db().kv.put({ key: SEEN_KEY, value: rows.slice(-400) })
}

/** The newest max heart rate intervals.icu gave with an activity, or null. */
async function intervalsMax(): Promise<number | null> {
  const a = await db().activities.orderBy('startedAt').reverse().filter((r) => r.source === 'intervals' && (r.icuMaxHr ?? null) !== null).first()
  return a?.icuMaxHr ?? null
}

/** The max heart rate from the rider's WHOOP, or null. */
async function whoopMax(): Promise<number | null> {
  const max = (await kvGet<{ maxHr?: unknown } | null>(WHOOP_MAX_KEY))?.maxHr
  return isMaxHr(max as number) ? Math.round(max as number) : null
}

/** Keeps the max heart rate the rider's WHOOP has now, or forgets it (null). Written only on a change. */
export async function rememberWhoopMax(maxHr: number | null): Promise<void> {
  const next = isMaxHr(maxHr) ? Math.round(maxHr) : null
  if ((await whoopMax()) === next) return
  if (next === null) await db().kv.delete(WHOOP_MAX_KEY)
  else await db().kv.put({ key: WHOOP_MAX_KEY, value: { maxHr: next } })
}

/** Everything the zones can come from, now, with the rider's profile as of then (`currentProfile`). */
export async function zoneInputsFor(profile: Pick<ProfileEntry, 'maxHr' | 'birthYear'> | null, now = Date.now()): Promise<ZoneInputs> {
  const [garmin, edges, whoop, icuMax, seen, ownFirst] = await Promise.all([
    kvGet<unknown>(GARMIN_ZONES_KEY),
    kvGet<unknown>(GARMIN_EDGES_KEY),
    whoopMax(),
    intervalsMax(),
    kvGet<SeenMax[]>(SEEN_KEY),
    kvGet<unknown>(OWN_MAX_FIRST_KEY),
  ])
  return {
    garmin: mergeGarminRecords(garmin, edges),
    whoopMax: whoop,
    setMax: profile?.maxHr ?? null,
    setMaxFirst: ownFirst === true,
    seen: seenMax(seen ?? [], now),
    intervalsMax: icuMax,
    birthYear: profile?.birthYear ?? null,
    now,
  }
}

/**
 * The rider's zones, from the best source there is, with their profile as of `now`. `whoop` false leaves their WHOOP's
 * max out, for what goes where they haven't let WHOOP's numbers go (their coach, friends).
 */
export async function hrZonesFor(profile: Pick<ProfileEntry, 'maxHr' | 'birthYear'> | null, now = Date.now(), opts: { whoop?: boolean } = {}): Promise<HrZones> {
  const inputs = await zoneInputsFor(profile, now)
  return resolveHrZones(opts.whoop === false ? { ...inputs, whoopMax: null } : inputs)
}

/** The rider's zones, and what Settings needs to offer the choice between their Garmin's or WHOOP's and their own max. */
export interface HrZonesChoice {
  zones: HrZones
  /** What the rider's Garmin alone gives, or null without its FIT files' numbers. */
  garmin: HrZones | null
  /** The max their WHOOP has, or null. */
  whoop: number | null
  /** The max HR set in Settings, or null. */
  setMax: number | null
  /** That max overrules the Garmin's, or the WHOOP's. */
  ownFirst: boolean
}

export async function hrZonesChoiceFor(profile: Pick<ProfileEntry, 'maxHr' | 'birthYear'> | null, now = Date.now()): Promise<HrZonesChoice> {
  const inputs = await zoneInputsFor(profile, now)
  const setMax = isMaxHr(inputs.setMax) ? Math.round(inputs.setMax) : null
  return { zones: resolveHrZones(inputs), garmin: garminZonesOf(inputs.garmin), whoop: inputs.whoopMax ?? null, setMax, ownFirst: !!inputs.setMaxFirst && setMax !== null }
}

/** Whether something the rider wears has brought zones of its own: their Garmin's FIT files (a max, or edges) or their WHOOP (a max). */
export async function hasWornZones(): Promise<boolean> {
  const [garmin, edges, whoop] = await Promise.all([kvGet<unknown>(GARMIN_ZONES_KEY), kvGet<unknown>(GARMIN_EDGES_KEY), whoopMax()])
  return whoop !== null || garminZonesOf(mergeGarminRecords(garmin, edges)) !== null
}

/** Puts the max HR set in Settings over the rider's Garmin's zones or WHOOP's max, or those back first. Written only on a change. */
export async function setOwnMaxFirst(on: boolean): Promise<void> {
  if (((await kvGet<unknown>(OWN_MAX_FIRST_KEY)) === true) === on) return
  await db().kv.put({ key: OWN_MAX_FIRST_KEY, value: on })
}

/**
 * Remembers what a Garmin's own FIT file carried (its zones' edges, max and threshold), when it's the newest. The
 * threshold stays in the record for 2.3.0 devices, which read their Hogbucks zones from it.
 */
export async function rememberGarminZones(z: { lthr: number | null; maxHr: number | null; bottoms: number[] | null; at: number }): Promise<void> {
  if (z.lthr === null && z.maxHr === null && z.bottoms === null) return
  // the edges in a record of their own too, which a 2.3.x device importing a newer file can't write over
  if (z.bottoms !== null) {
    const edges = await kvGet<{ at?: number }>(GARMIN_EDGES_KEY)
    if (!edges?.at || edges.at < z.at) await db().kv.put({ key: GARMIN_EDGES_KEY, value: { maxHr: z.maxHr, bottoms: z.bottoms, at: z.at } })
  }
  const prev = await kvGet<{ at?: number }>(GARMIN_ZONES_KEY)
  if (prev?.at && prev.at >= z.at) return
  await db().kv.put({ key: GARMIN_ZONES_KEY, value: z })
}
