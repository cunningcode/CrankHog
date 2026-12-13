// A Garmin activity in full (December 2026, Ray's call: "bring in all of it"): what the garmin-oauth webhook keeps of
// an activity beyond its summary numbers. Plain TS, no Deno or Node, so the tests run it under Node and index.ts
// serves it on Deno.
//
// - The summary's other numbers (`summaryExtras`): active calories, average and top speed and pace, bike, run and
//   swim cadence, steps, active lengths, the climbing lost and the device clock's offset. Where it started isn't kept
//   on the row (the track's first point has it, in the rider's own storage). Wheelchair pushes and push cadence are
//   left out, as they are from health (a disability-related detail, left out at review).
// - The details' samples (`samplesDetail`): the seconds spent at each heart rate (`hrHist`, on the row, so the exact
//   time in each zone can be worked out against whatever zones the rider has, now or later: Hogbucks pays by it), and
//   the samples themselves as a compact streams file in the rider's own storage (`garmin/detail/<id>.json.gz`: time,
//   heart rate, power, speed, cadence, elevation, distance, air temperature, moving time and the GPS track, with the
//   laps' starts), never on the row, whose size is capped.
// - The activity's FIT file (`fitDetail`), for every kind of activity that has one: Training Effect and load, running
//   dynamics, swim lengths and strokes, temperatures, the watch's effort rating, each lap in full and Garmin's own time
//   in zones, as numbers on the row (per session, for a multisport's legs) and a second file
//   (`garmin/detail/<id>.fit.json.gz`) with the laps, lengths and running dynamics second by second; and the whole
//   recording's streams when the activity ran past 24 hours, for which Garmin sends no details.
//
// The files are read back by core/sport/garmin-detail.ts; the two must agree (a test round-trips them).

/** The streams file's and the FIT file's layout; bump it with any change core/sport/garmin-detail.ts must know. */
export const DETAIL_VERSION = 1

/** Where an activity's files go in the rider's own folder (`<user id>/garmin/detail/…`). */
export const detailPath = (activityId: string) => `garmin/detail/${activityId}.json.gz`
export const fitDetailPath = (activityId: string) => `garmin/detail/${activityId}.fit.json.gz`

/** Garmin sends no details for an activity longer than this; its FIT file then carries the streams. */
export const DETAILS_MAX_S = 24 * 3600

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
function within(v: unknown, lo: number, hi: number): number | null {
  const n = num(v)
  return n !== null && n >= lo && n <= hi ? n : null
}
const dp = (v: number | null, places: number): number | null => (v === null ? null : Math.round(v * 10 ** places) / 10 ** places)
const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = within(v, lo, hi)
  return n === null ? null : Math.round(n)
}
/** A number divided down (mm to m), or null. */
const scaledBy = (v: unknown, by: number): number | null => {
  const n = num(v)
  return n === null ? null : n / by
}
/** A number at a fixed scale, as a whole number within bounds (of the scaled value). */
const scaled =(v: unknown, k: number, lo: number, hi: number): number | null => {
  const n = num(v)
  return n === null ? null : int(n * k, lo, hi)
}
/** A FIT time (fit-file-parser gives a Date, sometimes a string or ms): epoch seconds. */
function secondsOf(v: unknown): number | null {
  const ms = v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : typeof v === 'number' ? (v > 1e11 ? v : v * 1000) : NaN
  return Number.isFinite(ms) ? Math.round(ms / 1000) : null
}
const word = (v: unknown, max = 40): string | null => (typeof v === 'string' && /^[A-Za-z0-9_ -]{1,60}$/.test(v) ? v.slice(0, max) : null)
const present = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined))

// The summary ------------------------------------------------------------------------------------------------------

/** The summary's numbers beyond the ones `summaryRow` keeps, each bounded so nothing odd swells the row. */
export function summaryExtras(a: Record<string, unknown>): Record<string, unknown> {
  return present({
    offsetS: int(a.startTimeOffsetInSeconds, -86_400, 86_400),
    kcal: int(a.activeKilocalories, 0, 100_000),
    avgSpeed: dp(within(a.averageSpeedInMetersPerSecond, 0, 120), 3),
    maxSpeed: dp(within(a.maxSpeedInMetersPerSecond, 0, 150), 3),
    avgPace: dp(within(a.averagePaceInMinutesPerKilometer, 0, 10_000), 3),
    maxPace: dp(within(a.maxPaceInMinutesPerKilometer, 0, 10_000), 3),
    avgBikeCad: dp(within(a.averageBikeCadenceInRoundsPerMinute, 0, 300), 1),
    maxBikeCad: dp(within(a.maxBikeCadenceInRoundsPerMinute, 0, 300), 1),
    avgRunCad: dp(within(a.averageRunCadenceInStepsPerMinute, 0, 400), 1),
    maxRunCad: dp(within(a.maxRunCadenceInStepsPerMinute, 0, 400), 1),
    avgSwimCad: dp(within(a.averageSwimCadenceInStrokesPerMinute, 0, 200), 1),
    steps: int(a.steps, 0, 2_000_000),
    lengths: int(a.numberOfActiveLengths, 0, 20_000),
    lossM: dp(within(a.totalElevationLossInMeters, 0, 100_000), 1),
    webUpload: a.isWebUpload === true ? true : null,
  })
}

// The details' samples ---------------------------------------------------------------------------------------------

/** Seconds at each heart rate: `s[i]` seconds at `lo + i` bpm. */
export interface HrHist {
  lo: number
  s: number[]
}

/** A column of one value a sample, null where the sample had none. */
type Col = (number | null)[]

/**
 * The samples as the device reads them back (core/sport/garmin-detail.ts `readStreams`). Every value is a whole
 * number at a fixed scale, and the columns that only climb or creep (time, distance, moving time, the GPS track) are
 * kept as the change from the last value given, so the file gzips small: an ultra's day of samples is a megabyte or two.
 */
export interface StreamsFile {
  v: number
  /** Start, epoch seconds: a sample's time is `start` plus its `t`. */
  start: number
  /** Seconds from the start, as changes. */
  t: number[]
  /** bpm */
  hr?: Col
  /** watts */
  w?: Col
  /** cm/s */
  spd?: Col
  /** rpm, steps a minute, strokes a minute */
  bikeCad?: Col
  runCad?: Col
  swimCad?: Col
  /** decimetres */
  ele?: Col
  /** decimetres from the start, as changes */
  dist?: Col
  /** tenths of a degree C */
  temp?: Col
  /** millionths of a degree, as changes */
  lat?: Col
  lon?: Col
  /** moving seconds so far, as changes */
  mov?: Col
  /** Each lap's start, seconds from the start. */
  laps?: number[]
}

/** A sample's value holds until the next one; past a longer gap than this (a pause) it holds for its own second only (handler.ts fromSamples). */
const MAX_GAP_S = 5
/** At most this many laps are kept (an ultra on auto-lap every kilometre has a few hundred). */
const MAX_LAPS = 2000

/** Each value as the change from the last one given (nulls passed over), so slowly changing columns gzip small. */
function deltas(col: Col): Col {
  let last: number | null = null
  return col.map((v) => {
    if (v === null) return null
    const d = last === null ? v : v - last
    last = v
    return d
  })
}

/** A column, or nothing when no sample had a value. */
const kept = (col: Col): Col | undefined => (col.some((v) => v !== null) ? col : undefined)

/** Heart rate at each second, as `fromSamples` counts its seconds: the histogram Hogbucks pays by. */
export function hrHistOf(points: readonly { t: number; hr: number | null }[]): HrHist | null {
  const counts = new Map<number, number>()
  for (let i = 0; i < points.length; i++) {
    const next = i + 1 < points.length ? points[i + 1]!.t - points[i]!.t : 1
    if (next <= 0) continue
    const gap = next > MAX_GAP_S ? 1 : Math.round(next)
    const hr = points[i]!.hr
    if (hr === null || !(hr > 0 && hr < 250)) continue
    const bpm = Math.round(hr)
    counts.set(bpm, (counts.get(bpm) ?? 0) + gap)
  }
  if (counts.size === 0) return null
  const bpms = [...counts.keys()]
  const lo = Math.min(...bpms)
  const hi = Math.max(...bpms)
  return { lo, s: Array.from({ length: hi - lo + 1 }, (_, i) => counts.get(lo + i) ?? 0) }
}

interface Point {
  t: number
  hr: number | null
  w: number | null
  spd: number | null
  bikeCad: number | null
  runCad: number | null
  swimCad: number | null
  ele: number | null
  dist: number | null
  temp: number | null
  lat: number | null
  lon: number | null
  mov: number | null
}

/** Points sorted by time, one a second at most (the later of two at the same second). */
function byTime(points: Point[]): Point[] {
  const out: Point[] = []
  for (const p of points.sort((a, b) => a.t - b.t)) {
    if (out.length > 0 && out[out.length - 1]!.t === p.t) out[out.length - 1] = p
    else out.push(p)
  }
  return out
}

/** The streams file from points (seconds since the epoch), or null with none. */
function streamsOf(points: readonly Point[], start: number, lapStarts: readonly number[]): StreamsFile | null {
  if (points.length === 0) return null
  const col = (k: keyof Omit<Point, 't'>) => points.map((p) => p[k])
  const laps = [...new Set(lapStarts.map((s) => Math.round(s - start)).filter((s) => s >= 0))].sort((a, b) => a - b).slice(0, MAX_LAPS)
  return {
    v: DETAIL_VERSION,
    start,
    t: deltas(points.map((p) => p.t - start)) as number[],
    ...present({
      hr: kept(col('hr')),
      w: kept(col('w')),
      spd: kept(col('spd')),
      bikeCad: kept(col('bikeCad')),
      runCad: kept(col('runCad')),
      swimCad: kept(col('swimCad')),
      ele: kept(col('ele')),
      dist: kept(col('dist')) && deltas(col('dist')),
      temp: kept(col('temp')),
      lat: kept(col('lat')) && deltas(col('lat')),
      lon: kept(col('lon')) && deltas(col('lon')),
      mov: kept(col('mov')) && deltas(col('mov')),
    }),
    ...(laps.length > 0 ? { laps } : {}),
  }
}

/** A position: both or neither, in millionths of a degree. */
function position(lat: unknown, lon: unknown): [number | null, number | null] {
  const a = within(lat, -90, 90)
  const b = within(lon, -180, 180)
  // a device with no fix sends 0,0
  if (a === null || b === null || (a === 0 && b === 0)) return [null, null]
  return [Math.round(a * 1e6), Math.round(b * 1e6)]
}

/**
 * What an activity's details say past its summary: the seconds at each heart rate, the number of laps, and the
 * streams file (null when there are no samples: a manual activity, or a device that doesn't send them).
 */
export function samplesDetail(samples: readonly Record<string, unknown>[], lapList: readonly Record<string, unknown>[], start: number | null): { hrHist: HrHist | null; streams: StreamsFile | null; lapCount: number | null } {
  const points: Point[] = []
  for (const x of samples) {
    const t = num(x.startTimeInSeconds)
    if (t === null) continue
    const [lat, lon] = position(x.latitudeInDegree, x.longitudeInDegree)
    points.push({
      t: Math.round(t),
      hr: int(x.heartRate, 1, 249),
      w: int(x.powerInWatts, 0, 2999),
      spd: scaled(x.speedMetersPerSecond, 100, 0, 15_000),
      bikeCad: int(x.bikeCadenceInRPM, 0, 300),
      runCad: int(x.stepsPerMinute, 0, 400),
      swimCad: int(x.swimCadenceInStrokesPerMinute, 0, 200),
      ele: scaled(x.elevationInMeters, 10, -5_000, 100_000),
      dist: scaled(x.totalDistanceInMeters, 10, 0, 1e10),
      temp: scaled(x.airTemperatureCelcius, 10, -600, 700),
      lat,
      lon,
      mov: int(x.movingDurationInSeconds, 0, 10 * 86_400),
    })
  }
  const sorted = byTime(points)
  const first = start ?? sorted[0]?.t ?? null
  const lapStarts = lapList.map((l) => num(l.startTimeInSeconds)).filter((v): v is number => v !== null)
  return {
    hrHist: hrHistOf(sorted),
    streams: first === null ? null : streamsOf(sorted, first, lapStarts),
    lapCount: lapStarts.length > 0 ? Math.min(lapStarts.length, MAX_LAPS) : null,
  }
}

// The FIT file ------------------------------------------------------------------------------------------------------

/** What fit-file-parser gives in 'list' mode, as far as this reads it. */
export interface ParsedFit {
  sessions?: Record<string, unknown>[]
  laps?: Record<string, unknown>[]
  lengths?: Record<string, unknown>[]
  records?: Record<string, unknown>[]
  time_in_zone?: Record<string, unknown>[]
}

/** A session's numbers that go on the row (core/sport/garmin-activity.ts `GarminSummary`). */
export type SessionExtras = Record<string, unknown> & { start: number }

/** Laps, lengths and running dynamics, as the device reads them back (core/sport/garmin-detail.ts `readFitFile`). */
export interface FitFile {
  v: number
  /** The first session's start, epoch seconds: every `start` below is seconds from it. */
  start: number
  sessions: Record<string, unknown>[]
  laps: Record<string, unknown>[]
  lengths: Record<string, unknown>[]
  /** Garmin's own time in its zones, for each session that has it. */
  zones: Record<string, unknown>[]
  /** Running dynamics second by second (vertical oscillation mm, ground contact ms, stride cm, vertical ratio 0.1 %). */
  rd?: { t: number[]; vo?: Col; gct?: Col; stride?: Col; vr?: Col }
  /** The whole recording, only for an activity past 24 hours (no details come for those). */
  streams?: StreamsFile
}

const MAX_LENGTHS = 5000
const ZONE_SECONDS = 7 * 86_400

/** The share of power from the left leg (FIT left_right_balance_100: 0x8000 marks the right, 0x3FFF the share × 100). */
function leftShare(v: unknown): number | null {
  if (v && typeof v === 'object') {
    const o = v as { value?: unknown; right?: unknown }
    const n = within(o.value, 0, 100)
    return n === null ? null : dp(o.right === true ? 100 - n : n, 1)
  }
  const n = num(v)
  if (n === null || n <= 0) return null
  if (n <= 100) return dp(n, 1)
  const share = (n & 0x3fff) / 100
  if (share > 100) return null
  return dp(n & 0x8000 ? 100 - share : share, 1)
}

/** The watch's effort question, 1–10 (FIT workout_rpe, kept by some parsers ten times over). */
function rpeOf(v: unknown): number | null {
  const n = num(v)
  if (n === null || n <= 0) return null
  return dp(within(n > 10 ? n / 10 : n, 0, 10), 1)
}

/** The numbers kept of one session (a multisport file has one a leg). */
function sessionExtras(s: Record<string, unknown>): SessionExtras | null {
  const start = secondsOf(s.start_time)
  if (start === null) return null
  const swim = /swim/i.test(String(s.sport ?? ''))
  return {
    start,
    ...present({
      sport: word(s.sport),
      subSport: word(s.sub_sport),
      elapsedS: int(s.total_elapsed_time, 0, 30 * 86_400),
      te: dp(within(s.total_training_effect, 0, 5), 1),
      teAn: dp(within(s.total_anaerobic_training_effect, 0, 5), 1),
      garminLoad: int(s.training_load_peak, 0, 10_000),
      // running dynamics: vertical oscillation (mm), ground contact (ms) and its balance (% left), vertical ratio (%), stride (m)
      vo: dp(within(s.avg_vertical_oscillation, 0, 500), 1),
      gct: int(s.avg_stance_time, 0, 2000),
      gctBal: dp(within(s.avg_stance_time_balance, 0, 100), 1),
      vr: dp(within(s.avg_vertical_ratio, 0, 100), 1),
      stride: dp(within(scaledBy(s.avg_step_length, 1000), 0, 5), 2),
      // a swim: the pool, its strokes, and the distance a stroke
      poolM: swim ? dp(within(s.pool_length, 0, 1000), 2) : null,
      strokes: swim ? int(s.total_cycles, 0, 1_000_000) : null,
      strokeM: swim ? dp(within(s.avg_stroke_distance, 0, 20), 2) : null,
      stroke: swim ? word(s.swim_stroke) : null,
      lrBal: leftShare(s.left_right_balance),
      avgTemp: dp(within(s.avg_temperature, -60, 70), 1),
      maxTemp: dp(within(s.max_temperature, -60, 70), 1),
      minTemp: dp(within(s.min_temperature, -60, 70), 1),
      breaths: dp(within(s.enhanced_avg_respiration_rate ?? s.avg_respiration_rate, 0, 100), 1),
      sweatMl: int(s.est_sweat_loss, 0, 30_000),
      // how hard it felt (1–10) and how it felt (0–100), when the rider answered the watch's question after it
      rpe: rpeOf(s.workout_rpe),
      feel: int(s.workout_feel, 0, 100),
    }),
  }
}

/** One lap in full, its start as seconds from the file's start. */
function lapOf(l: Record<string, unknown>, origin: number): Record<string, unknown> | null {
  const start = secondsOf(l.start_time)
  if (start === null) return null
  return present({
    start: start - origin,
    elapsedS: dp(within(l.total_elapsed_time, 0, 30 * 86_400), 1),
    timerS: dp(within(l.total_timer_time, 0, 30 * 86_400), 1),
    movingS: dp(within(l.total_moving_time, 0, 30 * 86_400), 1),
    distM: dp(within(l.total_distance, 0, 1e7), 1),
    avgHr: int(l.avg_heart_rate, 1, 249),
    maxHr: int(l.max_heart_rate, 1, 249),
    avgW: int(l.avg_power, 0, 3000),
    maxW: int(l.max_power, 0, 4000),
    npW: int(l.normalized_power, 0, 3000),
    avgSpd: dp(within(l.enhanced_avg_speed ?? l.avg_speed, 0, 120), 3),
    maxSpd: dp(within(l.enhanced_max_speed ?? l.max_speed, 0, 150), 3),
    avgCad: int(l.avg_cadence, 0, 300),
    maxCad: int(l.max_cadence, 0, 300),
    upM: int(l.total_ascent, 0, 20_000),
    downM: int(l.total_descent, 0, 20_000),
    kcal: int(l.total_calories, 0, 50_000),
    kind: word(l.intensity),
    trigger: word(l.lap_trigger),
    sport: word(l.sport),
    stroke: word(l.swim_stroke),
    lengths: int(l.num_active_lengths ?? l.num_lengths, 0, MAX_LENGTHS),
    strokes: /swim/i.test(String(l.sport ?? '')) || l.swim_stroke !== undefined ? int(l.total_cycles, 0, 1_000_000) : null,
    vo: dp(within(l.avg_vertical_oscillation, 0, 500), 1),
    gct: int(l.avg_stance_time, 0, 2000),
    stride: dp(within(scaledBy(l.avg_step_length, 1000), 0, 5), 2),
    vr: dp(within(l.avg_vertical_ratio, 0, 100), 1),
    avgTemp: dp(within(l.avg_temperature, -60, 70), 1),
  })
}

/** One pool length, its start as seconds from the file's start. */
function lengthOf(l: Record<string, unknown>, origin: number): Record<string, unknown> | null {
  const start = secondsOf(l.start_time)
  if (start === null) return null
  return present({
    start: start - origin,
    elapsedS: dp(within(l.total_elapsed_time, 0, 86_400), 1),
    timerS: dp(within(l.total_timer_time, 0, 86_400), 1),
    strokes: int(l.total_strokes, 0, 10_000),
    stroke: word(l.swim_stroke),
    active: l.length_type === 'idle' ? false : true,
    cad: int(l.avg_swimming_cadence, 0, 200),
    spd: dp(within(l.avg_speed, 0, 10), 3),
  })
}

/**
 * Garmin's own time in its zones for a session (FIT time_in_zone that refers to one), with each zone's top: never the
 * watch's own heart-rate settings or FTP that the same message carries.
 */
function zonesOf(z: Record<string, unknown>, sessionStarts: readonly number[]): Record<string, unknown> | null {
  if (z.reference_mesg !== 'session' && z.reference_mesg !== 18) return null
  const secs = (v: unknown) => (Array.isArray(v) ? v.slice(0, 12).map((x) => int(x, 0, ZONE_SECONDS) ?? 0) : null)
  const tops = (v: unknown, hi: number) => (Array.isArray(v) ? v.slice(0, 12).map((x) => int(x, 0, hi) ?? 0) : null)
  const hrS = secs(z.time_in_hr_zone)
  const pwS = secs(z.time_in_power_zone)
  if (!hrS && !pwS) return null
  const index = int(z.reference_index, 0, 100) ?? 0
  return present({
    session: index < sessionStarts.length ? index : 0,
    hrS,
    hrTop: tops(z.hr_zone_high_boundary, 255),
    pwS,
    pwTop: tops(z.power_zone_high_boundary, 4000),
  })
}

/** Running dynamics second by second, from the records, when the file has any. */
function dynamicsOf(records: readonly Record<string, unknown>[], origin: number): FitFile['rd'] | undefined {
  const rows = records
    .map((r) => ({ t: secondsOf(r.timestamp), vo: int(r.vertical_oscillation, 0, 500), gct: int(r.stance_time, 0, 2000), stride: scaled(r.step_length, 0.1, 0, 500), vr: scaled(r.vertical_ratio, 10, 0, 1000) }))
    .filter((r): r is { t: number; vo: number | null; gct: number | null; stride: number | null; vr: number | null } => r.t !== null && (r.vo !== null || r.gct !== null || r.stride !== null || r.vr !== null))
    .sort((a, b) => a.t - b.t)
  if (rows.length === 0) return undefined
  return {
    t: deltas(rows.map((r) => r.t - origin)) as number[],
    ...present({ vo: kept(rows.map((r) => r.vo)), gct: kept(rows.map((r) => r.gct)), stride: kept(rows.map((r) => r.stride)), vr: kept(rows.map((r) => r.vr)) }),
  }
}

/** The whole recording as a streams file, from the FIT's records (for an activity Garmin sends no details for). */
function recordStreams(records: readonly Record<string, unknown>[], laps: readonly Record<string, unknown>[], origin: number, sport: string): StreamsFile | null {
  const bike = /cycl|bik/i.test(sport)
  const swim = /swim/i.test(sport)
  const points: Point[] = []
  for (const r of records) {
    const t = secondsOf(r.timestamp)
    if (t === null) continue
    const [lat, lon] = position(r.position_lat, r.position_long)
    const speed = num(r.enhanced_speed) ?? num(r.speed)
    const ele = num(r.enhanced_altitude) ?? num(r.altitude)
    const cad = num(r.cadence)
    points.push({
      t,
      hr: int(r.heart_rate, 1, 249),
      w: int(r.power, 0, 2999),
      spd: scaled(speed, 100, 0, 15_000),
      bikeCad: bike ? int(cad, 0, 300) : null,
      // FIT keeps a run's cadence in strides a minute: steps are twice that
      runCad: !bike && !swim ? scaled(cad, 2, 0, 400) : null,
      swimCad: swim ? int(cad, 0, 200) : null,
      ele: scaled(ele, 10, -5_000, 100_000),
      dist: scaled(r.distance, 10, 0, 1e10),
      temp: scaled(r.temperature, 10, -600, 700),
      lat,
      lon,
      mov: null,
    })
  }
  const lapStarts = laps.map((l) => secondsOf(l.start_time)).filter((v): v is number => v !== null)
  return streamsOf(byTime(points), origin, lapStarts)
}

/**
 * What an activity's FIT file adds: each session's numbers (the first is the activity's own; a multisport's are its
 * legs'), and the file of laps, lengths, zones and running dynamics. Null when the file has no session.
 */
export function fitDetail(fit: ParsedFit): { sessions: SessionExtras[]; file: FitFile } | null {
  const sessions = (fit.sessions ?? []).map(sessionExtras).filter((s): s is SessionExtras => s !== null).sort((a, b) => a.start - b.start)
  if (sessions.length === 0) return null
  const origin = sessions[0]!.start
  const starts = sessions.map((s) => s.start)
  const laps = (fit.laps ?? []).slice(0, MAX_LAPS).map((l) => lapOf(l, origin)).filter((l): l is Record<string, unknown> => l !== null)
  const lengths = (fit.lengths ?? []).slice(0, MAX_LENGTHS).map((l) => lengthOf(l, origin)).filter((l): l is Record<string, unknown> => l !== null)
  const zones = (fit.time_in_zone ?? []).map((z) => zonesOf(z, starts)).filter((z): z is Record<string, unknown> => z !== null)
  const records = fit.records ?? []
  const rd = dynamicsOf(records, origin)
  const elapsed = sessions.reduce((a, s) => a + (typeof s.elapsedS === 'number' ? s.elapsedS : 0), 0)
  const streams = elapsed > DETAILS_MAX_S ? recordStreams(records, fit.laps ?? [], origin, String(sessions[0]!.sport ?? '')) : null
  return {
    sessions,
    file: {
      v: DETAIL_VERSION,
      start: origin,
      sessions: sessions.map((s) => ({ ...s, start: s.start - origin })),
      laps,
      lengths,
      zones,
      ...(rd ? { rd } : {}),
      ...(streams ? { streams } : {}),
    },
  }
}

/** What goes on an activity's row from its FIT session (the start is the file's business, not the row's). */
export function sessionRow(s: SessionExtras): Record<string, unknown> {
  const { start: _start, sport: _sport, subSport: _sub, elapsedS: _elapsed, ...rest } = s
  return { ...rest, fit: DETAIL_VERSION }
}

// Files --------------------------------------------------------------------------------------------------------------

/** JSON, gzipped (CompressionStream: Deno and Node alike). */
export async function gzipJson(v: unknown): Promise<Uint8Array> {
  const stream = new Blob([JSON.stringify(v)]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
