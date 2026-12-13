// FIT activity (decoded by fit-file-parser in 'list' mode) → CrankHog ride
// records: one record per second of moving time, exactly like a ride
// recorded here, so history, PMC and the power curve treat both the same.
//
// - Timer stop/start events and gaps longer than maxGapS count as stopped.
// - Shorter gaps (Garmin "smart recording") hold the previous values.
// - A field a device didn't record stays null: missing is never zero.

import type { RideRecord } from '../ride/recorder'
import { groupOfFitSport } from '../sport/group'

type When = Date | string | number

export interface DecodedRecord {
  timestamp?: When
  power?: number
  heart_rate?: number
  cadence?: number
  speed?: number
  enhanced_speed?: number
  distance?: number
  altitude?: number
  enhanced_altitude?: number
  grade?: number
  /** FIT left_right_balance: % for the side flagged by `right` (unset = unknown, treated as left). */
  left_right_balance?: number | { value?: number; right?: boolean }
  core_temperature?: number
  saturated_hemoglobin_percent?: number
  /** CrankHog developer field. */
  target_power?: number
  position_lat?: number
  position_long?: number
}

export interface DecodedFit {
  records?: DecodedRecord[]
  sessions?: {
    sport?: string
    sub_sport?: string
    start_time?: When
    total_ascent?: number
    total_timer_time?: number
    total_distance?: number
    avg_heart_rate?: number
    max_heart_rate?: number
    /** Garmin's aerobic Training Effect, 0-5. */
    total_training_effect?: number
    total_anaerobic_training_effect?: number
    /** Garmin's training load for the activity (Exercise Load). */
    training_load_peak?: number
  }[]
  laps?: { start_time?: When }[]
  events?: { event?: string; event_type?: string; timestamp?: When }[]
  file_ids?: { manufacturer?: string; product?: number | string; product_name?: string; garmin_product?: string }[]
  /** The watch's own heart-rate settings (FIT message 7), and per-session and per-lap time in zones with the same (message 216). */
  zones_target?: { max_heart_rate?: number; threshold_heart_rate?: number }
  time_in_zone?: DecodedTimeInZone[]
  /** The watch's user profile (message 3). */
  user_profile?: { default_max_heart_rate?: number }
}

/** FIT's time_in_zone: `hr_zone_high_boundary` is the top of each heart-rate zone, bpm, from Garmin's zone 0 (below Zone 1) up. */
export interface DecodedTimeInZone {
  reference_mesg?: string
  hr_zone_high_boundary?: (number | null)[]
  max_heart_rate?: number
  threshold_heart_rate?: number
}

/** What a Garmin's own FIT file says about its heart-rate zones. */
export interface GarminHrNumbers {
  lthr: number | null
  maxHr: number | null
  /** Where the watch's own Zones 1 to 5 start, bpm. */
  bottoms: number[] | null
}

/**
 * The heart-rate zones a Garmin's own FIT file carries, for the rider's zones (core/metrics/hr-zones5.ts): where its five
 * zones start, from a time in zone's `hr_zone_high_boundary` (zone 0's top, below Zone 1, and then each zone's, so each
 * zone starts a beat over the one below's top; the session's first), its max heart rate (its zones_target, time in
 * zone or user profile, else the top of its Zone 5) and its threshold (for 2.3.0 devices, which read it from the
 * same synced record). Null from anything but a Garmin, or a file with none of them.
 */
export function garminHrNumbers(fit: DecodedFit): GarminHrNumbers | null {
  if (fit.file_ids?.[0]?.manufacturer !== 'garmin') return null
  const bpm = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null)
  const inZones = [...(fit.time_in_zone ?? [])].sort((a, b) => Number(b.reference_mesg === 'session') - Number(a.reference_mesg === 'session'))
  const from = [fit.zones_target, ...inZones].filter((x): x is { max_heart_rate?: number; threshold_heart_rate?: number } => !!x)
  const lthr = from.map((z) => bpm(z.threshold_heart_rate, 90, 220)).find((x) => x !== null) ?? null
  let maxHr = [...from.map((z) => z.max_heart_rate), fit.user_profile?.default_max_heart_rate].map((v) => bpm(v, 120, 230)).find((x) => x !== null) ?? null
  let bottoms: number[] | null = null
  for (const z of inZones) {
    const tops = (z.hr_zone_high_boundary ?? []).map((v) => bpm(v, 30, 250))
    const five = tops.slice(0, 5)
    if (five.length < 5 || five.some((t, i) => t === null || (i > 0 && t <= five[i - 1]!))) continue
    bottoms = (five as number[]).map((t) => t + 1)
    // the sixth is Zone 5's top: the max, when nothing else says it
    const top = tops[5]
    if (maxHr === null && top != null && top > five[4]! && top >= 120 && top <= 230) maxHr = top
    break
  }
  return lthr === null && maxHr === null && bottoms === null ? null : { lthr, maxHr, bottoms }
}

/**
 * A multisport file (a triathlon: swim, bike and run, with transitions
 * between) as one file per leg, each with its own session and the records
 * and laps from its start to the next session's. Transitions are left out.
 * A file with one session, or sessions without start times, comes back whole.
 */
export function splitMultisport(fit: DecodedFit): DecodedFit[] {
  const sessions = fit.sessions ?? []
  const starts = sessions.map((s) => toSeconds(s.start_time))
  if (sessions.length < 2 || starts.some((t) => t === null)) return [fit]
  const legs = sessions.map((session, i) => ({ session, start: starts[i]! })).sort((a, b) => a.start - b.start)
  return legs.flatMap(({ session, start }, i) => {
    if (session.sport === 'transition') return []
    const end = legs[i + 1]?.start ?? Infinity
    const inLeg = (w: When | undefined) => {
      const t = toSeconds(w)
      return t !== null && t >= start && t < end
    }
    return [{ ...fit, sessions: [session], records: (fit.records ?? []).filter((r) => inLeg(r.timestamp)), laps: (fit.laps ?? []).filter((l) => inLeg(l.start_time)) }]
  })
}

export interface ImportedActivity {
  /** Epoch ms at the start of the first moving second. */
  startedAt: number
  sport: string | null
  subSport: string | null
  indoor: boolean
  /** "garmin edge_530", "wahoo_fitness", or null. */
  device: string | null
  /** A file CrankHog wrote itself. */
  fromCrankHog: boolean
  records: RideRecord[]
  elevationGainM: number | null
}

export type FitImportErrorCode = 'not-cycling' | 'no-records' | 'too-short'

export class FitImportError extends Error {
  constructor(
    readonly code: FitImportErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'FitImportError'
  }
}

const CYCLING_SUB_SPORTS = new Set(['indoor_cycling', 'virtual_activity', 'spin', 'road', 'mountain', 'gravel_cycling', 'cyclocross', 'track_cycling', 'bike_to_work', 'commuting'])
const INDOOR_SUB_SPORTS = new Set(['indoor_cycling', 'virtual_activity', 'spin'])
export const DEFAULT_MAX_GAP_S = 15
export const MIN_MOVING_S = 60

export function importFitActivity(fit: DecodedFit, opts: { maxGapS?: number } = {}): ImportedActivity {
  const maxGap = opts.maxGapS ?? DEFAULT_MAX_GAP_S
  const session = fit.sessions?.[0]
  const sport = session?.sport ?? null
  const subSport = session?.sub_sport ?? null
  const cycling = sport === 'cycling' || (subSport !== null && CYCLING_SUB_SPORTS.has(subSport))
  if (sport !== null && !cycling) throw new FitImportError('not-cycling', `This is a ${sport.replace(/_/g, ' ')} activity, not a ride.`)

  const { records, samples } = movingRecords(fit, maxGap)
  if (samples.length === 0) throw new FitImportError('no-records', 'The file has no recorded data.')
  if (records.length < MIN_MOVING_S) throw new FitImportError('too-short', 'Less than a minute of riding in this file.')

  // Indoor by sub-sport; without one, a ride with no GPS fix at all was indoors.
  const hasGps = samples.some(({ r }) => typeof r.position_lat === 'number' && typeof r.position_long === 'number')
  const indoor = subSport !== null && subSport !== 'generic' ? INDOOR_SUB_SPORTS.has(subSport) : !hasGps
  const id = fit.file_ids?.[0]
  const fromCrankHog = id?.manufacturer === 'development' && id.product_name === 'CrankHog'
  return {
    startedAt: records[0]!.ts - 1000,
    sport,
    subSport,
    indoor,
    device: deviceOf(fit),
    fromCrankHog,
    records,
    elevationGainM: typeof session?.total_ascent === 'number' ? session.total_ascent : null,
  }
}

/**
 * One record per second of moving time, with laps: timer pauses and gaps
 * longer than `maxGap` are left out, shorter gaps (Garmin "smart recording")
 * hold the previous values.
 */
function movingRecords(fit: DecodedFit, maxGap: number): { records: RideRecord[]; samples: { r: DecodedRecord; s: number }[] } {
  const samples = (fit.records ?? [])
    .map((r) => ({ r, s: toSeconds(r.timestamp) }))
    .filter((x): x is { r: DecodedRecord; s: number } => x.s !== null)
    .sort((a, b) => a.s - b.s)
  const stops = timerStops(fit.events ?? [])
  const lapStarts = (fit.laps ?? []).map((l) => toSeconds(l.start_time)).filter((s): s is number => s !== null).sort((a, b) => a - b)

  const records: RideRecord[] = []
  let lap = 0
  let lapCursor = 1 // laps[0] starts the ride
  const push = (sec: number, r: DecodedRecord) => {
    // A record stamped `sec` covers (sec-1, sec]: it belongs to a lap that started before it.
    while (lapCursor < lapStarts.length && lapStarts[lapCursor]! < sec) {
      lapCursor++
      lap++
    }
    records.push(toRecord(records.length, sec, r, lap))
  }

  for (let i = 0; i < samples.length; i++) {
    const { r, s } = samples[i]!
    const prev = samples[i - 1]
    if (prev && s === prev.s) continue // duplicate second: keep the first
    push(s, r)
    const next = samples[i + 1]
    if (!next) break
    const gap = next.s - s
    // Hold values across short gaps while the timer runs.
    if (gap > 1 && gap <= maxGap && !stops.some(([a, b]) => a < next.s && b > s)) {
      for (let k = 1; k < gap; k++) push(s + k, r)
    }
  }
  return { records, samples }
}

/** A non-cycling activity (a run, a swim, a strength session) as CrankHog keeps it: a summary for the calendar. */
export interface ImportedOtherActivity {
  startedAt: number
  sport: string
  subSport: string | null
  device: string | null
  movingS: number
  distanceM: number | null
  /** Heart rate per moving second (empty when the file has no records). */
  hr: (number | null)[]
  avgHr: number | null
  maxHr: number | null
  /** Garmin's Training Effect, when the file carries it. */
  trainingEffect: { aerobic: number; anaerobic: number | null } | null
  /** Garmin's own training load for the activity, when the file carries it. */
  garminLoad: number | null
}

/**
 * Reads a FIT file that importFitActivity refused as not a ride. Runs and
 * swims follow the rides' pause and gap rules. Anything else (squash, the
 * gym) only pauses when the watch's timer does: with no GPS or speed,
 * Garmin's smart recording writes a sample only when something changes, often
 * minutes apart, and those gaps are play, not rest. A file with no records
 * falls back to the session's own totals.
 */
export function importOtherActivity(fit: DecodedFit, opts: { maxGapS?: number } = {}): ImportedOtherActivity {
  const session = fit.sessions?.[0]
  const sport = session?.sport ?? 'generic'
  const subSport = session?.sub_sport ?? null
  const timerOnly = groupOfFitSport(sport, subSport) === 'other'
  const { records } = movingRecords(fit, timerOnly ? Infinity : (opts.maxGapS ?? DEFAULT_MAX_GAP_S))
  const sessionStart = toSeconds(session?.start_time)
  const timer = num(session?.total_timer_time)
  let startedAt: number
  let movingS: number
  if (records.length > 0) {
    startedAt = records[0]!.ts - 1000
    // the watch's own timer total, when the samples stop short of it
    movingS = timerOnly && timer !== null ? Math.max(records.length, Math.round(timer)) : records.length
  } else if (sessionStart !== null && timer !== null && timer > 0) {
    startedAt = sessionStart * 1000
    movingS = Math.round(timer)
  } else {
    throw new FitImportError('no-records', 'The file has no recorded data.')
  }
  if (movingS < MIN_MOVING_S) throw new FitImportError('too-short', 'Less than a minute of activity in this file.')
  const hr = records.map((r) => r.hr)
  const beats = hr.filter((b): b is number => b !== null && b > 0)
  const lastDistance = [...records].reverse().find((r) => r.distance > 0)?.distance ?? null
  const aerobic = num(session?.total_training_effect)
  return {
    startedAt,
    sport,
    subSport,
    device: deviceOf(fit),
    movingS,
    distanceM: lastDistance ?? num(session?.total_distance),
    hr,
    avgHr: beats.length > 0 ? Math.round(beats.reduce((a, b) => a + b, 0) / beats.length) : num(session?.avg_heart_rate),
    maxHr: beats.length > 0 ? Math.max(...beats) : num(session?.max_heart_rate),
    trainingEffect: aerobic !== null ? { aerobic, anaerobic: num(session?.total_anaerobic_training_effect) } : null,
    garminLoad: num(session?.training_load_peak),
  }
}

/** "garmin edge_530", "wahoo_fitness", or null. */
function deviceOf(fit: DecodedFit): string | null {
  const id = fit.file_ids?.[0]
  return id ? [id.manufacturer, id.product_name ?? id.garmin_product].filter((x) => typeof x === 'string' && x.length > 0).join(' ') || null : null
}

function toRecord(t: number, sec: number, r: DecodedRecord, lap: number): RideRecord {
  return {
    t,
    ts: sec * 1000, // FIT timestamps mark the end of each second, like RideRecord.ts
    power: num(r.power),
    cadence: num(r.cadence),
    hr: num(r.heart_rate),
    speed: num(r.enhanced_speed ?? r.speed),
    distance: num(r.distance) ?? 0,
    altitude: num(r.enhanced_altitude ?? r.altitude),
    grade: num(r.grade),
    targetW: num(r.target_power),
    lrBalance: leftBalance(r.left_right_balance),
    coreTemp: num(r.core_temperature),
    skinTemp: null,
    smo2: num(r.saturated_hemoglobin_percent),
    lap,
    rr: [],
    // the parser hands positions back in degrees
    ...(typeof r.position_lat === 'number' && typeof r.position_long === 'number' ? { lat: r.position_lat, lon: r.position_long } : {}),
  }
}

/** FIT stores the flagged side's share; CrankHog stores % left. */
function leftBalance(b: DecodedRecord['left_right_balance']): number | null {
  if (b === undefined || b === null) return null
  const value = typeof b === 'number' ? b & 0x7f : b.value
  const right = typeof b === 'number' ? (b & 0x80) !== 0 : b.right === true
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) return null
  return right ? 100 - value : value
}

/** [stop, start) pairs, in epoch seconds, from timer events. */
function timerStops(events: NonNullable<DecodedFit['events']>): [number, number][] {
  const out: [number, number][] = []
  let stoppedAt: number | null = null
  const timer = events
    .filter((e) => e.event === 'timer')
    .map((e) => ({ type: e.event_type ?? '', s: toSeconds(e.timestamp) }))
    .filter((e): e is { type: string; s: number } => e.s !== null)
    .sort((a, b) => a.s - b.s)
  for (const e of timer) {
    if (e.type.startsWith('stop') && stoppedAt === null) stoppedAt = e.s
    else if (e.type === 'start' && stoppedAt !== null) {
      out.push([stoppedAt, e.s])
      stoppedAt = null
    }
  }
  return out
}

function toSeconds(w: When | undefined): number | null {
  if (w === undefined || w === null) return null
  const ms = w instanceof Date ? w.getTime() : typeof w === 'number' ? w : Date.parse(w)
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
