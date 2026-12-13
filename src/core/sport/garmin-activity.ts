// Activities from Garmin Connect onto CrankHog's calendar. Garmin pushes each
// activity a rider records to CrankHog's server (supabase/functions/garmin-oauth),
// which keeps a summary of it in the rider's account (`garmin_activities`); the
// app reads the new ones and this decides what to do with each. Pure, so the
// rules are tested here; src/renderer/src/plan/garmin-activities.ts applies them.
//
// Garmin is the source, so when the same activity is here twice it's kept as
// Garmin's (Ray's call, December 2026):
// - an intervals.icu row of the same activity (intervals.icu got it from
//   Garmin too) gives way: the Garmin row takes its place, keeping what
//   intervals.icu worked out that Garmin doesn't send (its load, eFTP, power)
//   and what the rider set on it (effort, notes, label, load), and the
//   intervals.icu sync leaves it out from then on (intervals-activity.ts);
// - a CrankHog ride recorded on the watch too stays the CrankHog ride, as an
//   intervals.icu one does (`sameRide`);
// - a FIT file the rider imported, or a session they entered by hand, stays:
//   the rider put it there.
import { SAME_ACTIVITY_MS, sameRide, type RideSpan } from './intervals-activity'
import { groupOfFitSport, groupOfIntervalsType, type SportGroup } from './group'

/**
 * One activity as CrankHog's server keeps it (`garmin_activities.data`, written by the webhook from Garmin's
 * activity summary and, once it arrives, its details). Only these numbers: never the GPS track or the samples.
 */
export interface GarminSummary {
  /** Garmin Connect's id for the activity. */
  activityId: string
  /** Garmin's activity type ("TRAIL_RUNNING"). */
  type: string
  name: string | null
  /** Start, epoch seconds. */
  start: number
  /** Seconds from start to finish, as Garmin gives it. */
  durationS: number
  /** Moving seconds, from the details (null until they come). */
  movingS: number | null
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  /** The mean of heart rate squared over the details' samples, for a heart-rate load nearer the per-second one. */
  hrSq: number | null
  climbM: number | null
  device: string | null
  /** Entered or changed by hand on Garmin Connect rather than recorded on a device. */
  manual: boolean
  /** Average and normalized watts, from the details' samples. */
  avgW: number | null
  npW: number | null
  /** A multisport activity's parent: its legs come as activities of their own. */
  parent: boolean
  /** A multisport leg's parent's id: the file of the whole race is under it. */
  parentId?: string | null
}

/** The id a Garmin activity is stored under. */
export const garminRowId = (activityId: string) => `garmin-${activityId}`

/** What every Garmin activity type is stored as: intervals.icu's names, so everything that reads synced activities reads these the same way. */
const TYPES: Record<string, { sport: string; indoor?: true }> = {
  CYCLING: { sport: 'Ride' },
  ROAD_BIKING: { sport: 'Ride' },
  RECUMBENT_CYCLING: { sport: 'Ride' },
  CYCLOCROSS: { sport: 'GravelRide' },
  GRAVEL_CYCLING: { sport: 'GravelRide' },
  MOUNTAIN_BIKING: { sport: 'MountainBikeRide' },
  DOWNHILL_BIKING: { sport: 'MountainBikeRide' },
  ENDURO_MTB: { sport: 'MountainBikeRide' },
  BMX: { sport: 'MountainBikeRide' },
  E_BIKE_FITNESS: { sport: 'EBikeRide' },
  E_BIKE_MOUNTAIN: { sport: 'EMountainBikeRide' },
  E_ENDURO_MTB: { sport: 'EMountainBikeRide' },
  TRACK_CYCLING: { sport: 'TrackRide' },
  HANDCYCLING: { sport: 'Handcycle' },
  INDOOR_HANDCYCLING: { sport: 'Handcycle', indoor: true },
  INDOOR_CYCLING: { sport: 'VirtualRide', indoor: true },
  VIRTUAL_RIDE: { sport: 'VirtualRide', indoor: true },
  RUNNING: { sport: 'Run' },
  STREET_RUNNING: { sport: 'Run' },
  TRACK_RUNNING: { sport: 'Run' },
  ULTRA_RUN: { sport: 'Run' },
  OBSTACLE_RUN: { sport: 'Run' },
  INDOOR_RUNNING: { sport: 'Run', indoor: true },
  TREADMILL_RUNNING: { sport: 'Run', indoor: true },
  VIRTUAL_RUN: { sport: 'VirtualRun', indoor: true },
  TRAIL_RUNNING: { sport: 'TrailRun' },
  WALKING: { sport: 'Walk' },
  CASUAL_WALKING: { sport: 'Walk' },
  SPEED_WALKING: { sport: 'Walk' },
  HIKING: { sport: 'Hike' },
  RUCKING: { sport: 'Hike' },
  SWIMMING: { sport: 'Swim' },
  LAP_SWIMMING: { sport: 'Swim', indoor: true },
  OPEN_WATER_SWIMMING: { sport: 'OpenWaterSwim' },
  STRENGTH_TRAINING: { sport: 'WeightTraining', indoor: true },
  HIIT: { sport: 'HighIntensityIntervalTraining', indoor: true },
  INDOOR_CARDIO: { sport: 'Workout', indoor: true },
  FITNESS_EQUIPMENT: { sport: 'Workout', indoor: true },
  ELLIPTICAL: { sport: 'Elliptical', indoor: true },
  STAIR_CLIMBING: { sport: 'StairStepper', indoor: true },
  INDOOR_ROWING: { sport: 'Rowing', indoor: true },
  ROWING: { sport: 'Rowing' },
  ROWING_V2: { sport: 'Rowing' },
  YOGA: { sport: 'Yoga', indoor: true },
  PILATES: { sport: 'Pilates', indoor: true },
  SQUASH: { sport: 'Squash' },
  TENNIS: { sport: 'Tennis' },
  TENNIS_V2: { sport: 'Tennis' },
  PADDELBALL: { sport: 'Padel' },
  PICKLEBALL: { sport: 'Pickleball' },
  BADMINTON: { sport: 'Badminton' },
  RACQUETBALL: { sport: 'Racquetball' },
  TABLE_TENNIS: { sport: 'TableTennis' },
}

/** Types that are never an activity of their own: a multisport's transitions. */
const SKIPPED = /TRANSITION/

/** "PICKLEBALL" → "Pickleball", "ROCK_CLIMBING" → "RockClimbing": a type CrankHog has no name for, in intervals.icu's style. */
const pascal = (type: string) =>
  type
    .replace(/_V2$/, '')
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('')

/** What a Garmin activity type is stored as: its sport (intervals.icu's name for it), group, and whether it was done indoors. */
export function garminSport(type: string): { sport: string; group: SportGroup; indoor: boolean } {
  const known = TYPES[type]
  const sport = known?.sport ?? (pascal(type) || 'Workout')
  return { sport, group: groupOfIntervalsType(sport), indoor: known?.indoor === true }
}

/** "TRAIL_RUNNING" → "Trail running", for an activity Garmin sent without a name. */
const plainType = (type: string) => {
  const s = type.replace(/_V2$/, '').toLowerCase().replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * The heart-rate load (hrTSS, core/metrics/hr-load.ts) of a Garmin activity: its moving hours at its mean squared
 * heart rate over the threshold's, each second's share capped as the per-second load caps it. From the average heart
 * rate alone until the details come. Null without heart rate or a threshold: missing is not zero.
 */
export function garminHrLoad(g: Pick<GarminSummary, 'avgHr' | 'hrSq' | 'movingS' | 'durationS'>, lthr: number | null): number | null {
  if (lthr === null || !(lthr > 0)) return null
  const sq = g.hrSq ?? (g.avgHr && g.avgHr > 0 ? g.avgHr * g.avgHr : null)
  if (sq === null || !(sq > 0)) return null
  const seconds = g.movingS ?? g.durationS
  if (!(seconds > 0)) return null
  const share = Math.min(sq / (lthr * lthr), 1.5 * 1.5)
  return Math.round((seconds / 3600) * share * 100 * 10) / 10
}

/** A Garmin activity's own fields, as the renderer stores them (OtherActivity, source 'garmin'). */
export interface GarminRow {
  id: string
  startedAt: number
  sport: string
  name: string
  movingS: number
  distanceM: number | null
  avgHr: number | null
  maxHr: number | null
  hrLoad: number | null
  icuLoad: number | null
  group: SportGroup
  garminId: string
  /** A multisport leg's parent (race pace reads the bike from the parent's file). */
  garminParentId?: string
  climbM: number | null
  elapsedS: number | null
  avgW: number | null
  npW: number | null
  eftpW: number | null
  indoor: boolean
  device: string | null
}

/** What the plan needs to know about an activity already stored (the renderer's OtherActivity will do). */
export interface StoredForGarmin {
  id: string
  startedAt: number
  sport: string
  subSport?: string | null
  group?: SportGroup | null
  source?: 'fit' | 'intervals' | 'manual' | 'garmin'
  movingS: number
  externalId?: string
  garminId?: string
  // what an intervals.icu twin hands on, and what a stored Garmin row already says
  name?: string
  distanceM?: number | null
  avgHr?: number | null
  maxHr?: number | null
  hrLoad?: number | null
  icuLoad?: number | null
  climbM?: number | null
  elapsedS?: number | null
  avgW?: number | null
  npW?: number | null
  eftpW?: number | null
  indoor?: boolean
  device?: string | null
  garminParentId?: string
  // what the rider set on it
  label?: string
  effort?: unknown
  notes?: string
  manualLoad?: number | null
}

export interface GarminPlanInput {
  fetched: readonly GarminSummary[]
  existing: readonly StoredForGarmin[]
  /** CrankHog's own rides (not simulated). */
  rides: readonly RideSpan[]
  /** Garmin activity ids the rider removed here. */
  hidden: ReadonlySet<string>
  /** The rider's threshold heart rate (lthrFor), for the load of an activity without power. */
  lthr: number | null
}

export interface GarminPlan {
  /**
   * Rows to write: new ones, ones with fresh numbers, and ones taking an intervals.icu twin's place (with what the rider
   * set on it, and the twin's intervals.icu id as `externalId`, so that sync knows it's covered and a removal or a
   * race's file can still name it there).
   */
  put: (GarminRow & Partial<Pick<StoredForGarmin, 'label' | 'effort' | 'notes' | 'manualLoad' | 'externalId'>>)[]
  /** intervals.icu twins a Garmin row takes the place of, and Garmin rows now under a CrankHog ride. */
  remove: string[]
  /**
   * The intervals.icu ids of the twins replaced: kept on intervals.icu's hidden list while Garmin covers them, so an
   * older CrankHog (which never sees Garmin's rows) doesn't bring them back; put back on disconnecting.
   */
  covered: string[]
  counts: { added: number; updated: number; unchanged: number; replaced: number; rides: number; kept: number; hidden: number; skipped: number }
}

/** A stored row's group: as stored, else from its sport, named intervals.icu's way on synced rows and the FIT way on the rest. */
const groupOf = (e: StoredForGarmin): SportGroup =>
  e.group ?? (e.source === 'intervals' || e.source === 'garmin' ? groupOfIntervalsType(e.sport) : groupOfFitSport(e.sport, e.subSport))

/** Whether a stored activity is the same activity as a Garmin one: the same kind, and a ride alongside it (`sameRide`) or anything else starting within 90 s. */
export function sameActivity(group: SportGroup, startedAt: number, seconds: number, e: Pick<StoredForGarmin, 'startedAt' | 'movingS'> & { group: SportGroup }): boolean {
  if (e.group !== group) return false
  if (group === 'ride') return sameRide(startedAt, seconds, { startedAt: e.startedAt, movingS: e.movingS })
  return Math.abs(e.startedAt - startedAt) < SAME_ACTIVITY_MS
}

const FIELDS = ['startedAt', 'sport', 'name', 'movingS', 'distanceM', 'avgHr', 'maxHr', 'hrLoad', 'icuLoad', 'group', 'climbM', 'elapsedS', 'avgW', 'npW', 'eftpW', 'indoor', 'device', 'garminParentId'] as const

const unchanged = (stored: StoredForGarmin, next: GarminRow) => FIELDS.every((k) => (stored[k] ?? null) === (next[k] ?? null))

const round = (v: number | null) => (v !== null && Number.isFinite(v) && v > 0 ? Math.round(v) : null)

/** The row a Garmin activity is stored as, before anything is handed on from a twin. */
export function garminRow(g: GarminSummary, lthr: number | null): GarminRow {
  const { sport, group, indoor } = garminSport(g.type)
  const movingS = Math.round(g.movingS ?? g.durationS)
  return {
    id: garminRowId(g.activityId),
    startedAt: g.start * 1000,
    sport,
    name: g.name?.trim() || plainType(g.type),
    movingS,
    distanceM: g.distanceM !== null && g.distanceM > 0 ? g.distanceM : null,
    avgHr: round(g.avgHr),
    maxHr: round(g.maxHr),
    hrLoad: garminHrLoad(g, lthr),
    icuLoad: null,
    group,
    garminId: g.activityId,
    ...(g.parentId ? { garminParentId: g.parentId } : {}),
    climbM: g.climbM !== null && g.climbM >= 0 ? Math.round(g.climbM) : null,
    elapsedS: g.durationS > 0 ? Math.round(g.durationS) : null,
    avgW: round(g.avgW),
    npW: round(g.npW),
    eftpW: null,
    indoor,
    device: g.device?.trim() || null,
  }
}

/**
 * What an intervals.icu twin hands on to the Garmin row taking its place, or that a later intervals.icu sync adds to
 * one: intervals.icu's load (which then counts instead of the heart-rate estimate), its eFTP for a ride, and power
 * and climbing where Garmin had none.
 */
export function fromIntervals(row: GarminRow, icu: Pick<StoredForGarmin, 'icuLoad' | 'eftpW' | 'avgW' | 'npW' | 'climbM'>): GarminRow {
  const icuLoad = icu.icuLoad ?? row.icuLoad
  return {
    ...row,
    icuLoad,
    hrLoad: icuLoad != null ? null : row.hrLoad,
    eftpW: row.group === 'ride' ? (icu.eftpW ?? row.eftpW) : null,
    avgW: row.avgW ?? icu.avgW ?? null,
    npW: row.npW ?? icu.npW ?? null,
    climbM: row.climbM ?? icu.climbM ?? null,
  }
}

export function planGarminSync(input: GarminPlanInput): GarminPlan {
  const counts = { added: 0, updated: 0, unchanged: 0, replaced: 0, rides: 0, kept: 0, hidden: 0, skipped: 0 }
  const put: GarminPlan['put'] = []
  const remove: string[] = []
  const covered: string[] = []
  const stored = input.existing.map((e) => ({ ...e, group: groupOf(e) }))
  const byGarmin = new Map(stored.filter((e) => e.source === 'garmin' && e.garminId).map((e) => [e.garminId!, e]))
  const taken = new Set<string>()

  // newest last, so an activity Garmin sent twice ends as its latest
  for (const g of input.fetched) {
    if (g.parent || SKIPPED.test(g.type) || !(g.start > 0) || !(g.durationS > 0)) {
      counts.skipped++
      continue
    }
    if (input.hidden.has(g.activityId)) {
      counts.hidden++
      continue
    }
    let row = garminRow(g, input.lthr)
    const known = byGarmin.get(g.activityId)
    // a CrankHog ride recorded on the watch too counts once: as the CrankHog ride
    const onRide =
      row.group === 'ride'
        ? input.rides.some((r) => sameRide(row.startedAt, row.movingS, r))
        : input.rides.some((r) => Math.abs(r.startedAt - row.startedAt) < SAME_ACTIVITY_MS)
    if (onRide) {
      counts.rides++
      if (known && !taken.has(known.id)) remove.push(known.id)
      continue
    }
    const twins = stored.filter((e) => e.source !== 'garmin' && !taken.has(e.id) && sameActivity(row.group, row.startedAt, row.movingS, e))
    // what the rider put here themselves stays: a FIT file they imported, a session they entered by hand
    if (twins.some((e) => e.source !== 'intervals')) {
      counts.kept++
      if (known && !taken.has(known.id)) remove.push(known.id)
      continue
    }
    const icu = twins.find((e) => e.source === 'intervals')
    let keep: Partial<Pick<StoredForGarmin, 'label' | 'effort' | 'notes' | 'manualLoad' | 'externalId'>> = {}
    if (icu) {
      taken.add(icu.id)
      remove.push(icu.id)
      row = fromIntervals(row, icu)
      keep = Object.fromEntries((['label', 'effort', 'notes', 'manualLoad', 'externalId'] as const).filter((k) => icu[k] != null).map((k) => [k, icu[k]]))
      if (icu.externalId) covered.push(icu.externalId)
      counts.replaced++
    } else if (known) {
      // what an intervals.icu sync handed on to it before stays, unless Garmin now says otherwise
      row = fromIntervals(row, known)
    }
    if (known && !icu && unchanged(known, row)) {
      counts.unchanged++
      continue
    }
    put.push({ ...row, ...keep })
    if (known) counts.updated++
    else if (!icu) counts.added++
  }
  return { put, remove, covered, counts }
}

/**
 * Stored Garmin rows that no longer belong: one under a CrankHog ride, or with a FIT file or a hand-entered session of
 * the same activity, which stand over Garmin's. Run over every recent Garmin row on each pass, not only the ones just
 * fetched: a ride recorded here may sync over to this device after Garmin's copy came in. `rides` and `existing` must
 * cover the rows' times.
 */
export function sweepGarminRows(existing: readonly StoredForGarmin[], rides: readonly RideSpan[]): string[] {
  const stored = existing.map((e) => ({ ...e, group: groupOf(e) }))
  const out: string[] = []
  for (const g of stored) {
    if (g.source !== 'garmin') continue
    const onRide = g.group === 'ride' ? rides.some((r) => sameRide(g.startedAt, g.movingS, r)) : rides.some((r) => Math.abs(r.startedAt - g.startedAt) < SAME_ACTIVITY_MS)
    const own = stored.some((e) => e.id !== g.id && e.source !== 'garmin' && e.source !== 'intervals' && sameActivity(g.group, g.startedAt, g.movingS, e))
    if (onRide || own) out.push(g.id)
  }
  return out
}

/** "Garmin Forerunner 965", "Garmin": how a Garmin activity is credited wherever it's shown (Garmin's brand rules: Garmin and the device). */
export function garminCredit(device: string | null | undefined): string {
  const d = device?.trim()
  if (!d || /^unknown$/i.test(d)) return 'Garmin'
  return /^garmin\b/i.test(d) ? `Garmin ${d.replace(/^garmin\s*/i, '')}`.trim() : `Garmin ${d}`
}

/**
 * The line crediting Garmin on a page with Garmin data (Garmin's API brand guidelines): "Includes data from Garmin
 * Forerunner 965.", up to two devices by name, else "from Garmin devices." (`devices`: device models, '' for unknown).
 */
export function garminDataLine(devices: readonly string[]): string {
  const named = [...new Set(devices.map((d) => garminCredit(d)))]
  if (named.length === 0) return ''
  const known = named.filter((n) => n !== 'Garmin')
  if (known.length === 0) return 'Includes data from Garmin.'
  if (known.length > 2) return 'Includes data from Garmin devices.'
  return `Includes data from ${known.join(' and ')}.`
}

/** Reads one row of `garmin_activities.data` as the server wrote it; anything malformed is null (and left out). */
export function readGarminSummary(v: unknown): GarminSummary | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const str = (x: unknown) => (typeof x === 'string' && x.length > 0 && x.length <= 200 ? x : null)
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
  const activityId = str(o.activityId)
  const type = str(o.type)
  const start = num(o.start)
  const durationS = num(o.durationS)
  if (!activityId || !/^[0-9A-Za-z_-]{1,40}$/.test(activityId) || !type || start === null || durationS === null) return null
  return {
    activityId,
    type,
    name: str(o.name),
    start,
    durationS,
    movingS: num(o.movingS),
    distanceM: num(o.distanceM),
    avgHr: num(o.avgHr),
    maxHr: num(o.maxHr),
    hrSq: num(o.hrSq),
    climbM: num(o.climbM),
    device: str(o.device),
    manual: o.manual === true,
    avgW: num(o.avgW),
    npW: num(o.npW),
    parent: o.parent === true,
    ...(str(o.parentId) ? { parentId: str(o.parentId) } : {}),
  }
}
