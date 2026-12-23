// The rider's heart-rate zones (core/metrics/hr-zones5.ts: Garmin's five), from
// what CrankHog knows: their Garmin's own FIT files (imported by hand, or from Garmin Connect), their WHOOP, Settings → Athlete & FTP,
// intervals.icu and their birthday (never their rides). Every heart-rate zone in the app
// reads these: the ride screen and each ride (through athleteSnapshot), Settings,
// the coach, and Hogbucks, which pins its own copy for pay (hogbucks/zone-inputs.ts).
// What's remembered lives in the synced kv, so every device of the rider's has
// the same zones; the keys keep the names Hogbucks gave them first.
import { garminZonesOf, isMaxHr, maxHeld10s, mergeGarminRecords, readBottoms, resolveHrZones, zoneOptions, ZONE_SOURCES, type GarminZones, type HrZones, type ZoneInputs, type ZoneSource } from '@core/metrics/hr-zones5'
import { GARMIN_HEART_KEY, garminConsent } from '../plan/garmin-consent'
import { db, type ProfileEntry } from './db'

/** The rider's Garmin's own heart-rate numbers, from its FIT files: { lthr, maxHr, bottoms, at } (bottoms since the five zones). Synced. */
export const GARMIN_ZONES_KEY = 'hogbucks.zones.garmin'
/** The Garmin's own zone edges in a record of their own: { maxHr, bottoms, at }, which 2.3.x devices never write. Synced. */
export const GARMIN_EDGES_KEY = 'hogbucks.zones.garminEdges'
/**
 * The zones set on the rider's Garmin, from an activity Garmin Connect sent: { activityId, at, maxHr, bottoms }
 * (health/garmin-zones.ts keeps it). A record of its own, so disconnecting takes it and leaves what the rider imported
 * themselves; read only while Use my heart rate from Garmin Connect is on. Synced.
 */
export const GARMIN_CONNECT_ZONES_KEY = 'hrZones.garminConnect'
/** The max heart rate the rider's WHOOP has for them, while it's connected: { maxHr } (health/whoop-max.ts keeps it). Synced. */
export const WHOOP_MAX_KEY = 'hrZones.whoop'
/** The highest 10-second heart rate of each ride Hogbucks paid, newest last: [{ rideId, at, maxHr }]. Synced. */
export const SEEN_KEY = 'hogbucks.seen'
/**
 * The rider has overruled their Garmin's zones, or their WHOOP's max, with the max HR set in Settings (Ray: "garmin first, but you can
 * overrule"): true or false. Synced, so every device of theirs goes by the same zones.
 */
export const OWN_MAX_FIRST_KEY = 'hrZones.ownMaxFirst'

/**
 * The source the rider picked for their zones in Settings, when it isn't their own max (OWN_MAX_FIRST_KEY, which older
 * versions know too) nor the one that comes first anyway. Synced.
 */
export const ZONE_CHOICE_KEY = 'hrZones.choice'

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

/** The zones set on the rider's Garmin, as an activity from Garmin Connect carried them. */
export interface ConnectZones {
  activityId: string
  /** The activity's start, epoch ms. */
  at: number
  maxHr: number | null
  bottoms: number[]
}

/** What Garmin Connect last brought, whatever the switch says, or null. */
export async function connectZones(): Promise<ConnectZones | null> {
  const v = await kvGet<Partial<ConnectZones> | null>(GARMIN_CONNECT_ZONES_KEY)
  const bottoms = readBottoms(v?.bottoms)
  if (!v || !bottoms || typeof v.activityId !== 'string' || typeof v.at !== 'number') return null
  return { activityId: v.activityId, at: v.at, maxHr: isMaxHr(v.maxHr) ? Math.round(v.maxHr) : null, bottoms }
}

/** Keeps the zones an activity from Garmin Connect carried, or forgets them (null). */
export async function rememberConnectZones(z: ConnectZones | null): Promise<void> {
  if (z) await db().kv.put({ key: GARMIN_CONNECT_ZONES_KEY, value: z })
  else if (await db().kv.get(GARMIN_CONNECT_ZONES_KEY)) await db().kv.delete(GARMIN_CONNECT_ZONES_KEY)
}

/** The rider's Garmin's zones: from a FIT file they imported or from Garmin Connect (while its switch is on), whichever is newer. */
async function garminNow(connect: boolean): Promise<GarminZones | null> {
  const [shared, edges, fromConnect] = await Promise.all([
    kvGet<{ at?: unknown }>(GARMIN_ZONES_KEY),
    kvGet<{ at?: unknown }>(GARMIN_EDGES_KEY),
    connect ? garminConsent(GARMIN_HEART_KEY).then((on) => (on ? connectZones() : null)) : null,
  ])
  const imported = mergeGarminRecords(shared, edges)
  if (!fromConnect || !garminZonesOf(fromConnect)) return imported
  const at = Math.max(...[shared, edges].map((r) => (typeof r?.at === 'number' ? r.at : 0)))
  return garminZonesOf(imported) && at > fromConnect.at ? imported : fromConnect
}

/** What an answer may leave out: a source whose numbers the rider hasn't let go where the zones are going. */
export interface ZoneSourcesAllowed {
  /** False: without their WHOOP's max. */
  whoop?: boolean
  /** False: without what Garmin Connect brought (a FIT file they imported themselves still counts). */
  garminConnect?: boolean
}

/** Everything the zones can come from, now, with the rider's profile as of then (`currentProfile`). */
export async function zoneInputsFor(profile: Pick<ProfileEntry, 'maxHr' | 'birthYear'> | null, now = Date.now(), opts: ZoneSourcesAllowed = {}): Promise<ZoneInputs> {
  const [garmin, whoop, icuMax, seen, ownFirst, choice] = await Promise.all([
    garminNow(opts.garminConnect !== false),
    opts.whoop === false ? null : whoopMax(),
    intervalsMax(),
    kvGet<SeenMax[]>(SEEN_KEY),
    kvGet<unknown>(OWN_MAX_FIRST_KEY),
    kvGet<unknown>(ZONE_CHOICE_KEY),
  ])
  return {
    garmin,
    whoopMax: whoop,
    setMax: profile?.maxHr ?? null,
    setMaxFirst: ownFirst === true,
    choice: ZONE_SOURCES.includes(choice as ZoneSource) ? (choice as ZoneSource) : null,
    seen: seenMax(seen ?? [], now),
    intervalsMax: icuMax,
    birthYear: profile?.birthYear ?? null,
    now,
  }
}

/**
 * The rider's zones, from the best source there is, with their profile as of `now`. `opts` leaves out a source
 * for what goes where the rider hasn't let its numbers go (their coach, friends).
 */
export async function hrZonesFor(profile: Pick<ProfileEntry, 'maxHr' | 'birthYear'> | null, now = Date.now(), opts: ZoneSourcesAllowed = {}): Promise<HrZones> {
  return resolveHrZones(await zoneInputsFor(profile, now, opts))
}

/** The rider's zones, and every source they could switch to in Settings, best first. */
export interface HrZonesChoice {
  zones: HrZones
  options: HrZones[]
}

export async function hrZonesChoiceFor(profile: Pick<ProfileEntry, 'maxHr' | 'birthYear'> | null, now = Date.now()): Promise<HrZonesChoice> {
  const inputs = await zoneInputsFor(profile, now)
  return { zones: resolveHrZones(inputs), options: zoneOptions(inputs) }
}

/** Puts the max HR set in Settings over every other source, or not. Written only on a change. */
async function setOwnMaxFirst(on: boolean): Promise<void> {
  if (((await kvGet<unknown>(OWN_MAX_FIRST_KEY)) === true) === on) return
  await db().kv.put({ key: OWN_MAX_FIRST_KEY, value: on })
}

/** The rider picks where their zones come from; null goes back to the best source there is. */
export async function chooseZoneSource(source: ZoneSource | null): Promise<void> {
  await setOwnMaxFirst(source === 'set')
  if (source === null || source === 'set') await db().kv.delete(ZONE_CHOICE_KEY)
  else await db().kv.put({ key: ZONE_CHOICE_KEY, value: source })
}

/** The max HR typed in Settings was cleared: it can't come first any more, and whatever else the rider picked stays. */
export const ownMaxCleared = (): Promise<void> => setOwnMaxFirst(false)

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
