// Completed activities from intervals.icu onto CrankHog's calendar: which to
// add, which to update, which an earlier sync added and intervals.icu no
// longer has, and which to leave out. Pure, so the rules are tested here; the
// renderer applies the result (src/renderer/src/plan/intervals-activities.ts).
//
// Left out:
// - CrankHog's own uploads (external id "freegaz-…"): the ride is already
//   in the history, with its streams.
// - anything starting within 90 s of a ride in the history (a ride imported
//   from its FIT file, or recorded here and uploaded by hand);
// - activities the rider removed here.
// An activity already on the calendar from its FIT file is matched rather
// than added twice: it keeps its own heart-rate load and learns its
// intervals.icu id and load. One Garmin Connect brought in (garmin-activity.ts)
// is Garmin's: intervals.icu got it from Garmin too, so it's left out, and only
// hands the Garmin row what Garmin doesn't send (its load, eFTP, power). When
// intervals.icu had its own from somewhere else (a file the rider uploaded
// there: `notFromGarmin`), that's kept beside Garmin's as a copy, for the AI
// alone: Garmin's row never goes to Claude, and the rider's own file may.
import { findTriathlons, isIndoorRide } from '../crew-race/calibrate'
import { notFromGarmin } from './intervals-sources'
import { groupOfFitSport, groupOfIntervalsType, type SportGroup } from './group'

/** One completed activity as main passes it on (src/main/integrations/intervals.ts). */
export interface IcuActivity {
  id: string
  start_date_local: string
  start_date: string | null
  type: string | null
  name: string
  moving_time: number
  distance: number | null
  average_heartrate: number | null
  max_heartrate: number | null
  icu_training_load: number | null
  source: string | null
  external_id: string | null
  /** Metres climbed (a past race's climbing, for the crew race line: core/crew-race/calibrate.ts; the year in review). */
  total_elevation_gain?: number | null
  /** Seconds start to finish, stops and all. */
  elapsed_time?: number | null
  icu_average_watts?: number | null
  /** intervals.icu's normalized power. */
  icu_weighted_avg_watts?: number | null
  /** intervals.icu's estimated FTP (eFTP) as of this activity. */
  icu_rolling_ftp?: number | null
  /** Ridden on a trainer. */
  trainer?: boolean
  /** Seconds in each of intervals.icu's heart-rate zones, and each zone's top in bpm. */
  icu_hr_zone_times?: number[] | null
  icu_hr_zones?: number[] | null
  /** The LTHR and max heart rate intervals.icu used for this activity's sport. */
  lthr?: number | null
  athlete_max_hr?: number | null
}

/** What the sync needs to know about an activity already stored. One it synced before carries its fields, so an unchanged one isn't written again. */
export interface StoredActivityRef extends Partial<Omit<SyncedActivity, 'id' | 'startedAt' | 'externalId'>> {
  id: string
  startedAt: number
  source?: 'fit' | 'intervals' | 'manual' | 'garmin'
  externalId?: string
  /** A Garmin row's heart-rate load, set aside once intervals.icu's load counts instead. */
  hrLoad?: number | null
  /** A FIT import's sub-sport, for its group when it has none stored. */
  subSport?: string | null
}

/** A synced activity's fields, as the renderer stores them. */
export interface SyncedActivity {
  id: string
  startedAt: number
  sport: string
  name: string
  movingS: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  icuLoad: number | null
  group: SportGroup
  externalId: string
  /** Metres climbed, when intervals.icu has it. */
  climbM: number | null
  /** Seconds start to finish, when intervals.icu has it. */
  elapsedS: number | null
  /** Average and normalized watts, for a ride with power. */
  avgW: number | null
  npW: number | null
  /** intervals.icu's estimated FTP as of this ride (rides only): what the rider's power says now, outdoor rides and all. */
  eftpW: number | null
  /** Ridden on a trainer (a virtual ride elsewhere, say). */
  indoor: boolean
  /** Its time in each of intervals.icu's heart-rate zones and their tops (what its Hogbucks pay by), when sent. */
  icuZones: { s: number[]; bpm: number[] } | null
  /** The LTHR and max heart rate intervals.icu used for it (a source of the rider's zones). */
  icuLthr: number | null
  icuMaxHr: number | null
  /** Where intervals.icu got it: "GARMIN_CONNECT", "UPLOAD", "COROS"… (core/sport/intervals-sources.ts). */
  icuSource: string | null
}

export interface SyncInput {
  fetched: readonly IcuActivity[]
  existing: readonly StoredActivityRef[]
  /** CrankHog's own rides (not simulated), each with how long it went on (`elapsedS`), when known. */
  rides: readonly RideSpan[]
  /** intervals.icu ids the rider removed here. */
  hidden: ReadonlySet<string>
  /** The ones on that list only because a Garmin row stands for them (garmin-activities.ts). */
  covered?: ReadonlySet<string>
  /** The range asked for, as epoch ms [from, to): rows an earlier sync put here and gone from intervals.icu are removed. */
  window: readonly [number, number]
}

export interface SyncPlan {
  /** New activities, and ones from an earlier sync with fresh numbers. */
  put: SyncedActivity[]
  /** FIT imports matched to their intervals.icu activity. */
  attach: { id: string; externalId: string; icuLoad: number | null }[]
  /** Rows imported from their FIT file (matched now or before) that take intervals.icu's climbing and time start to finish. */
  fill: ClimbFill[]
  /** Activities an earlier sync added that intervals.icu no longer has, and ones a Garmin row now stands for. */
  remove: string[]
  /** Garmin rows taking what intervals.icu worked out for the same activity. */
  enrich: GarminEnrich[]
  /** The rider's own copies of activities Garmin's row stands for, from anywhere but Garmin: for the AI, never the calendar. */
  copies: SyncedActivity[]
  counts: { added: number; updated: number; unchanged: number; removed: number; ownUploads: number; rides: number; hidden: number; garmin: number }
}

/** What intervals.icu adds to a Garmin row of the same activity (garmin-activity.ts `fromIntervals`, the same rule). */
export interface GarminEnrich {
  id: string
  icuLoad: number | null
  /** Null once intervals.icu's load counts instead of the heart-rate estimate. */
  hrLoad: number | null
  eftpW: number | null
  avgW: number | null
  npW: number | null
  climbM: number | null
}

const SYNCED_FIELDS = ['startedAt', 'sport', 'name', 'movingS', 'distanceM', 'avgHr', 'maxHr', 'icuLoad', 'group', 'climbM', 'elapsedS', 'avgW', 'npW', 'eftpW', 'indoor', 'icuLthr', 'icuMaxHr', 'icuSource'] as const

/** Whether a stored row already says what intervals.icu says. */
const unchanged = (stored: StoredActivityRef, next: SyncedActivity) =>
  SYNCED_FIELDS.every((k) => (stored[k] ?? null) === (next[k] ?? null)) && JSON.stringify(stored.icuZones ?? null) === JSON.stringify(next.icuZones ?? null)

/** Climbing and time start to finish from intervals.icu, for a row that hasn't them (crew race tuning finds past races by them). */
export interface ClimbFill {
  id: string
  climbM: number | null
  elapsedS: number | null
}

const climbOf = (a: IcuActivity) => (a.total_elevation_gain != null && a.total_elevation_gain >= 0 ? Math.round(a.total_elevation_gain) : null)
const elapsedOf = (a: IcuActivity) => (a.elapsed_time != null && a.elapsed_time > 0 ? Math.round(a.elapsed_time) : null)
const wattsOf = (w: number | null | undefined) => (w && w > 0 ? Math.round(w) : null)

/** The climbing and elapsed time a stored row should take from its intervals.icu activity, or null when it has them already (or there are none). */
function fillFor(row: StoredActivityRef, a: IcuActivity): ClimbFill | null {
  const climbM = climbOf(a)
  const elapsedS = elapsedOf(a)
  if (climbM === null && elapsedS === null) return null
  if ((row.climbM ?? null) === climbM && (row.elapsedS ?? null) === elapsedS) return null
  return { id: row.id, climbM, elapsedS }
}

/** Two activities starting this close together are the same activity. */
export const SAME_ACTIVITY_MS = 90_000

/** A CrankHog ride as the sync matches activities to it: when it started and, when known, how long it was ridden. */
export interface RideSpan {
  startedAt: number
  movingS?: number
}

/**
 * Whether an intervals.icu ride ridden for `seconds` from `startedAt` is a CrankHog ride recorded again (a file of it,
 * or a watch or head unit recording the same trainer ride, started minutes apart): alongside it for over half of the
 * longer one. Half the longer, and moving time rather than start to finish, so a 15-minute warm-up on the trainer, or
 * a CrankHog ride left paused, never swallows the outdoor ride it overlaps, even one started with it; two real rides
 * never overlap like that. A ride whose length isn't known matches by starting within SAME_ACTIVITY_MS of it.
 */
export function sameRide(startedAt: number, seconds: number, ride: RideSpan): boolean {
  const ms = Math.max(0, seconds) * 1000
  const rideMs = Math.max(0, ride.movingS ?? 0) * 1000
  if (ms <= 0 || rideMs <= 0) return Math.abs(ride.startedAt - startedAt) < SAME_ACTIVITY_MS
  const overlap = Math.min(startedAt + ms, ride.startedAt + rideMs) - Math.max(startedAt, ride.startedAt)
  return overlap > Math.max(ms, rideMs) / 2
}

/**
 * Whether an intervals.icu activity starting at `startedAt` is already in the history as a CrankHog ride: anything
 * starting within SAME_ACTIVITY_MS of one, or a ride alongside one (`sameRide`). The one test the sync and the back-fill
 * both use.
 */
export function onARide(a: Pick<IcuActivity, 'type' | 'moving_time'>, startedAt: number, rides: readonly RideSpan[]): boolean {
  const ride = groupOfIntervalsType(a.type) === 'ride'
  return rides.some((r) => (ride ? sameRide(startedAt, a.moving_time, r) : Math.abs(r.startedAt - startedAt) < SAME_ACTIVITY_MS))
}

/** Whether a stored Garmin row is this intervals.icu activity: the same kind, and a ride alongside it or anything else starting within 90 s. */
function garminCovers(row: StoredActivityRef, a: IcuActivity, startedAt: number): boolean {
  const group = groupOfIntervalsType(a.type)
  if ((row.group ?? groupOfIntervalsType(row.sport ?? null)) !== group) return false
  if (group === 'ride') return sameRide(startedAt, a.moving_time, { startedAt: row.startedAt, movingS: row.movingS })
  return Math.abs(row.startedAt - startedAt) < SAME_ACTIVITY_MS
}

/** What a Garmin row takes from its intervals.icu twin, or null when it has it all already. */
function enrichFor(row: StoredActivityRef, a: IcuActivity): GarminEnrich | null {
  const ride = (row.group ?? groupOfIntervalsType(row.sport ?? null)) === 'ride'
  const icuLoad = a.icu_training_load ?? row.icuLoad ?? null
  const next: GarminEnrich = {
    id: row.id,
    icuLoad,
    hrLoad: icuLoad != null ? null : (row.hrLoad ?? null),
    eftpW: ride ? (wattsOf(a.icu_rolling_ftp) ?? row.eftpW ?? null) : null,
    avgW: row.avgW ?? wattsOf(a.icu_average_watts),
    npW: row.npW ?? wattsOf(a.icu_weighted_avg_watts),
    climbM: row.climbM ?? climbOf(a),
  }
  const same = (['icuLoad', 'hrLoad', 'eftpW', 'avgW', 'npW', 'climbM'] as const).every((k) => (row[k] ?? null) === next[k])
  return same ? null : next
}

/** The id an intervals.icu activity is stored under. */
export const syncedId = (icuId: string) => `icu-${icuId}`

/** When an activity started: the UTC instant when given, else its local start read as local time. */
export function icuStart(a: Pick<IcuActivity, 'start_date' | 'start_date_local'>): number | null {
  if (a.start_date) {
    const t = Date.parse(a.start_date.endsWith('Z') || /[+-]\d\d:\d\d$/.test(a.start_date) ? a.start_date : `${a.start_date}Z`)
    if (Number.isFinite(t)) return t
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(a.start_date_local)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)).getTime()
}

/** "TrailRun" → "Trail run", for an activity without a name. */
export const typeName = (t: string | null) => (t ? t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()).replace(/ (\w)/g, (_, c: string) => ` ${c.toLowerCase()}`) : 'Activity')

/** The row an intervals.icu activity starting at `startedAt` is stored as. */
export function syncedRow(a: IcuActivity, startedAt: number): SyncedActivity {
  return {
    id: syncedId(a.id),
    startedAt,
    sport: a.type ?? 'Workout',
    name: a.name || typeName(a.type),
    movingS: a.moving_time,
    distanceM: a.distance && a.distance > 0 ? a.distance : null,
    avgHr: a.average_heartrate !== null ? Math.round(a.average_heartrate) : null,
    maxHr: a.max_heartrate !== null ? Math.round(a.max_heartrate) : null,
    icuLoad: a.icu_training_load,
    group: groupOfIntervalsType(a.type),
    externalId: a.id,
    climbM: climbOf(a),
    elapsedS: elapsedOf(a),
    avgW: wattsOf(a.icu_average_watts),
    npW: wattsOf(a.icu_weighted_avg_watts),
    eftpW: groupOfIntervalsType(a.type) === 'ride' ? wattsOf(a.icu_rolling_ftp) : null,
    indoor: a.trainer === true,
    icuZones: zonesOf(a),
    icuLthr: a.lthr && a.lthr > 0 ? Math.round(a.lthr) : null,
    icuMaxHr: a.athlete_max_hr && a.athlete_max_hr > 0 ? Math.round(a.athlete_max_hr) : null,
    icuSource: a.source?.trim() || null,
  }
}

/** intervals.icu's time in each heart-rate zone with the zones' tops, when it sent both and they line up. */
function zonesOf(a: IcuActivity): { s: number[]; bpm: number[] } | null {
  const s = a.icu_hr_zone_times
  const bpm = a.icu_hr_zones
  if (!s || !bpm || s.length === 0 || bpm.length === 0 || s.length > bpm.length + 1 || !s.some((x) => x > 0)) return null
  return { s: s.map((x) => Math.round(x)), bpm: bpm.map((x) => Math.round(x)) }
}

export function planIntervalsSync(input: SyncInput): SyncPlan {
  const counts = { added: 0, updated: 0, unchanged: 0, removed: 0, ownUploads: 0, rides: 0, hidden: 0, garmin: 0 }
  const remove: string[] = []
  const put: SyncedActivity[] = []
  const attach: SyncPlan['attach'] = []
  const fill: ClimbFill[] = []
  const enrich: GarminEnrich[] = []
  const copies: SyncedActivity[] = []
  /** Keeps the rider's own copy of an activity Garmin's row stands for, when intervals.icu didn't have it from Garmin. */
  const copy = (a: IcuActivity, startedAt: number | null) => {
    if (startedAt !== null && notFromGarmin(a.source) && !onARide(a, startedAt, input.rides)) copies.push(syncedRow(a, startedAt))
  }
  // a Garmin row keeps the id of the intervals.icu twin it replaced: it's found as Garmin's, below
  const byExternal = new Map(input.existing.filter((e) => e.externalId && e.source !== 'garmin').map((e) => [e.externalId!, e]))
  const garmin = input.existing.filter((e) => e.source === 'garmin')
  const unmatched = input.existing.filter((e) => e.source !== 'intervals' && e.source !== 'garmin' && !e.externalId)
  const seen = new Set<string>()

  for (const a of input.fetched) {
    seen.add(a.id)
    if (a.external_id?.startsWith('freegaz-')) {
      counts.ownUploads++
      continue
    }
    if (input.hidden.has(a.id)) {
      counts.hidden++
      if (input.covered?.has(a.id)) copy(a, icuStart(a))
      continue
    }
    const startedAt = icuStart(a)
    if (startedAt === null) continue
    const known = byExternal.get(a.id)
    if (known && known.source !== 'intervals') {
      // a FIT import matched before: its own numbers stand, but it takes the climbing it never had
      const f = fillFor(known, a)
      if (f) fill.push(f)
      continue
    }
    // a ride recorded twice (here, and on a watch say) counts once: as the CrankHog ride (a Garmin copy of it is swept
    // by the Garmin sync)
    if (onARide(a, startedAt, input.rides)) {
      counts.rides++
      // its ride reached the history after it was synced (its FIT file, say): the ride counts, so this goes
      if (known) remove.push(known.id)
      continue
    }
    // Garmin Connect brought it in already (the Garmin row names it, or matches it): Garmin's row stands, and takes
    // what intervals.icu worked out
    const own = garmin.find((g) => g.externalId === a.id) ?? garmin.find((g) => garminCovers(g, a, startedAt))
    if (own) {
      counts.garmin++
      if (known && known.source === 'intervals') remove.push(known.id)
      const e = enrichFor(own, a)
      if (e) enrich.push(e)
      copy(a, startedAt)
      continue
    }
    if (!known) {
      const twin = unmatched.find((e) => Math.abs(e.startedAt - startedAt) < SAME_ACTIVITY_MS)
      if (twin) {
        attach.push({ id: twin.id, externalId: a.id, icuLoad: a.icu_training_load })
        const f = fillFor(twin, a)
        if (f) fill.push(f)
        unmatched.splice(unmatched.indexOf(twin), 1)
        continue
      }
    }
    const row = syncedRow(a, startedAt)
    if (known && unchanged(known, row)) {
      counts.unchanged++
      continue
    }
    put.push(row)
    if (known) counts.updated++
    else counts.added++
  }

  const [from, to] = input.window
  remove.push(...input.existing.filter((e) => e.source === 'intervals' && e.externalId && !seen.has(e.externalId) && e.startedAt >= from && e.startedAt < to).map((e) => e.id))
  counts.removed = remove.length
  return { put, attach, fill, remove, enrich, copies, counts }
}

/** A stored row's sport group: as stored, else from its FIT sport, else unknown. */
const groupOfRow = (e: StoredActivityRef): SportGroup | null => e.group ?? (e.sport ? groupOfFitSport(e.sport, e.subSport) : null)

/** What the one-time back-fill does with a page of intervals.icu's activities. */
export interface ClimbBackfill {
  /** Climbing and elapsed time for rows already stored. */
  fill: ClimbFill[]
  /** The legs of past triathlons never stored (older than the first sync's 90 days), so the race can be found. */
  add: SyncedActivity[]
}

/**
 * What to do with a page of intervals.icu's activities, over any range (the one-time back-fill, three years back):
 * - fill in the climbing and elapsed time of rows already stored: one matched by its intervals.icu id, or a FIT import
 *   no sync has matched, of the same sport and starting within 90 s (the nearest, each row once); nothing else about a
 *   row changes;
 * - add the swim, bike and run of any triathlon in the page (calibrate.ts `findTriathlons`) that was never stored, as
 *   a sync would have, so crew race tuning can find it: never CrankHog's own uploads, an activity the rider removed
 *   here, or one on top of a ride in the history or a row already stored.
 */
export function planClimbBackfill(fetched: readonly IcuActivity[], existing: readonly StoredActivityRef[], opts: { rides?: readonly RideSpan[]; hidden?: ReadonlySet<string> } = {}): ClimbBackfill {
  const byExternal = new Map(existing.filter((e) => e.externalId).map((e) => [e.externalId!, e]))
  const loose = existing.filter((e) => !e.externalId && e.source !== 'intervals' && e.source !== 'garmin')
  const fill: ClimbFill[] = []
  const stored = new Set<string>()
  const starts = new Map<string, number>()
  for (const a of fetched) {
    if (a.external_id?.startsWith('freegaz-')) continue
    const start = icuStart(a)
    if (start !== null) starts.set(a.id, start)
    let row = byExternal.get(a.id)
    if (!row && start !== null) {
      const group = groupOfIntervalsType(a.type)
      row = loose
        .filter((e) => Math.abs(e.startedAt - start) < SAME_ACTIVITY_MS && (groupOfRow(e) ?? group) === group)
        .sort((x, y) => Math.abs(x.startedAt - start) - Math.abs(y.startedAt - start))[0]
      if (row) loose.splice(loose.indexOf(row), 1)
    }
    if (!row) continue
    stored.add(a.id)
    const f = fillFor(row, a)
    if (f) fill.push(f)
  }
  const near = (t: number, list: readonly { startedAt: number }[]) => list.some((x) => Math.abs(x.startedAt - t) < SAME_ACTIVITY_MS)
  const candidates = fetched
    .filter((a) => starts.has(a.id) && !opts.hidden?.has(a.id))
    .map((a) => ({
      icu: a,
      id: a.id,
      startedAt: starts.get(a.id)!,
      group: groupOfIntervalsType(a.type),
      indoor: isIndoorRide(a.type ?? ''),
      name: a.name,
      movingS: a.moving_time,
      elapsedS: elapsedOf(a),
      distanceM: a.distance,
      climbM: climbOf(a),
    }))
  const add: SyncedActivity[] = []
  for (const tri of findTriathlons(candidates)) {
    for (const leg of [tri.swim, tri.ride, tri.run]) {
      if (stored.has(leg.id) || add.some((x) => x.externalId === leg.id)) continue
      if (onARide(leg.icu, leg.startedAt, opts.rides ?? []) || near(leg.startedAt, existing)) continue
      add.push(syncedRow(leg.icu, leg.startedAt))
    }
  }
  return { fill, add }
}
