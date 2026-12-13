// A Garmin activity in full, as the rider's own device reads it back (December 2026). CrankHog's server keeps two
// files of each activity in the rider's own storage (supabase/functions/garmin-oauth/handler-detail.ts, which must
// agree with this; a test round-trips them):
// - `garmin/detail/<id>.json.gz`, its samples: time, heart rate, power, speed, cadence, elevation, distance, air
//   temperature, moving time and the GPS track, with the laps' starts;
// - `garmin/detail/<id>.fit.json.gz`, what only its FIT file holds: each session (a multisport's legs), each lap in
//   full, the pool's lengths, Garmin's own time in zones, running dynamics second by second, and for an activity past
//   24 hours (Garmin sends no samples for those) the whole recording.
// Plus, on the activity's row, the seconds at each heart rate (`hrHist`), which Hogbucks pays the exact time in
// each zone by. Pure: the History page (renderer features/garmin/) and the earn pass read these.
//
// The track is read for the rider's own map, under the Real map rules for their own routes, and goes to friends only
// in the copy the rider's device makes under their Community switches (core/community/garmin-share.ts: its ends cut off
// there by default), never to crew-mates who aren't friends, watchers, the coach or Claude. The row keeps no position.

/** The files' layout this build reads (handler-detail.ts DETAIL_VERSION); a newer one is left unread. */
export const DETAIL_VERSION = 1

export const garminDetailPath = (activityId: string) => `garmin/detail/${activityId}.json.gz`
export const garminFitDetailPath = (activityId: string) => `garmin/detail/${activityId}.fit.json.gz`

/** Seconds at each heart rate: `s[i]` seconds at `lo + i` bpm. */
export interface HrHist {
  lo: number
  s: number[]
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Reads the seconds at each heart rate from a row, or null when they don't make sense. */
export function readHrHist(v: unknown): HrHist | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { lo?: unknown; s?: unknown }
  if (!isNum(o.lo) || !Number.isInteger(o.lo) || o.lo < 1 || !Array.isArray(o.s) || o.s.length === 0 || o.lo + o.s.length - 1 > 250) return null
  if (!o.s.every((x) => isNum(x) && x >= 0 && x <= 30 * 86_400)) return null
  return { lo: o.lo, s: o.s as number[] }
}

/** Every second the histogram holds. */
export const hrHistSeconds = (h: HrHist): number => h.s.reduce((a, b) => a + b, 0)

/** Seconds in each of `zones` zones: each heart rate's seconds go to the zone `zoneOf` gives it (0-based, kept in range). */
export function hrHistZones(h: HrHist, zoneOf: (bpm: number) => number, zones: number): number[] {
  const out = new Array<number>(zones).fill(0)
  for (let i = 0; i < h.s.length; i++) {
    const secs = h.s[i] ?? 0
    if (secs <= 0) continue
    const z = Math.max(0, Math.min(zones - 1, Math.floor(zoneOf(h.lo + i))))
    out[z] = (out[z] ?? 0) + secs
  }
  return out
}

/** The highest heart rate the histogram saw. */
export const hrHistMax = (h: HrHist): number | null => {
  for (let i = h.s.length - 1; i >= 0; i--) if ((h.s[i] ?? 0) > 0) return h.lo + i
  return null
}

// Streams -----------------------------------------------------------------------------------------------------------

/** One column a sample, NaN where the sample had none (RideStreams' convention). */
type Column = Float64Array

/** An activity's samples, decoded: units as the app uses them (m/s, m, °C, degrees). */
export interface GarminStreams {
  /** Start, epoch seconds. */
  start: number
  /** Seconds from the start of each sample. */
  t: Float64Array
  length: number
  hr: Column | null
  power: Column | null
  /** m/s */
  speed: Column | null
  bikeCadence: Column | null
  runCadence: Column | null
  swimCadence: Column | null
  /** m */
  elevation: Column | null
  /** m from the start */
  distance: Column | null
  /** °C */
  temperature: Column | null
  lat: Column | null
  lon: Column | null
  /** Moving seconds so far, by the device. */
  moving: Column | null
  /** Each lap's start, seconds from the start. */
  laps: number[]
}

/** At most this many samples are read (a few days at one a second). */
const MAX_SAMPLES = 400_000

/** A column as given, or null when it's missing or the wrong length. */
function rawColumn(v: unknown, n: number): (number | null)[] | null {
  if (!Array.isArray(v) || v.length !== n) return null
  for (const x of v) if (x !== null && !isNum(x)) return null
  return v as (number | null)[]
}

/** A column back from its changes (handler-detail.ts `deltas`): each value the last given plus its change. */
function undelta(col: readonly (number | null)[]): (number | null)[] {
  let last: number | null = null
  return col.map((d) => {
    if (d === null) return null
    last = last === null ? d : last + d
    return last
  })
}

const scaledColumn = (col: readonly (number | null)[] | null, k: number): Column | null => (col ? Float64Array.from(col, (x) => (x === null ? Number.NaN : x / k)) : null)

/** Reads a streams file (JSON already parsed), or null when it isn't one this build reads. */
export function readStreams(v: unknown): GarminStreams | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.v !== DETAIL_VERSION || !isNum(o.start) || !Array.isArray(o.t) || o.t.length === 0 || o.t.length > MAX_SAMPLES) return null
  const n = o.t.length
  const tRaw = rawColumn(o.t, n)
  if (!tRaw || tRaw.some((x) => x === null)) return null
  const t = Float64Array.from(undelta(tRaw) as number[])
  const col = (k: string, scale: number, delta = false) => {
    const raw = rawColumn(o[k], n)
    return scaledColumn(raw && (delta ? undelta(raw) : raw), scale)
  }
  const laps = Array.isArray(o.laps) ? (o.laps.filter((x) => isNum(x) && x >= 0) as number[]).slice(0, 5000) : []
  return {
    start: o.start,
    t,
    length: n,
    hr: col('hr', 1),
    power: col('w', 1),
    speed: col('spd', 100),
    bikeCadence: col('bikeCad', 1),
    runCadence: col('runCad', 1),
    swimCadence: col('swimCad', 1),
    elevation: col('ele', 10),
    distance: col('dist', 10, true),
    temperature: col('temp', 10),
    lat: col('lat', 1e6, true),
    lon: col('lon', 1e6, true),
    moving: col('mov', 1, true),
    laps,
  }
}

// The FIT file --------------------------------------------------------------------------------------------------------

/** A session of the FIT file: the activity's own numbers (a multisport has one a leg). */
export interface FitSession {
  /** Epoch seconds. */
  start: number
  sport: string | null
  subSport: string | null
  elapsedS: number | null
  /** Garmin's Training Effect, aerobic and anaerobic (0–5), and its load. */
  te: number | null
  teAn: number | null
  garminLoad: number | null
  /** Running dynamics: vertical oscillation (mm), ground contact (ms) and its balance (% left), vertical ratio (%), stride (m). */
  vo: number | null
  gct: number | null
  gctBal: number | null
  vr: number | null
  stride: number | null
  /** A swim: the pool's length (m), strokes, metres a stroke, the main stroke. */
  poolM: number | null
  strokes: number | null
  strokeM: number | null
  stroke: string | null
  /** Left leg's share of the power, %. */
  lrBal: number | null
  avgTemp: number | null
  maxTemp: number | null
  minTemp: number | null
  /** Breaths a minute. */
  breaths: number | null
  sweatMl: number | null
  /** The watch's after-workout question: how hard (1–10) and how it felt (0–100). */
  rpe: number | null
  feel: number | null
}

export interface FitLap {
  /** Epoch seconds. */
  start: number
  elapsedS: number | null
  timerS: number | null
  movingS: number | null
  distM: number | null
  avgHr: number | null
  maxHr: number | null
  avgW: number | null
  maxW: number | null
  npW: number | null
  /** m/s */
  avgSpd: number | null
  maxSpd: number | null
  avgCad: number | null
  maxCad: number | null
  upM: number | null
  downM: number | null
  kcal: number | null
  /** active, rest, warmup, cooldown… */
  kind: string | null
  trigger: string | null
  sport: string | null
  stroke: string | null
  lengths: number | null
  strokes: number | null
  vo: number | null
  gct: number | null
  stride: number | null
  vr: number | null
  avgTemp: number | null
}

export interface FitLength {
  /** Epoch seconds. */
  start: number
  elapsedS: number | null
  timerS: number | null
  strokes: number | null
  stroke: string | null
  active: boolean
  cad: number | null
  spd: number | null
}

/** Garmin's own time in its zones for a session, with its zones' tops. */
export interface FitZones {
  session: number
  hrS: number[] | null
  hrTop: number[] | null
  pwS: number[] | null
  pwTop: number[] | null
}

/** Running dynamics second by second (vertical oscillation mm, ground contact ms, stride cm, vertical ratio %). */
export interface RunDynamics {
  /** Epoch seconds. */
  t: Float64Array
  vo: Column | null
  gct: Column | null
  stride: Column | null
  vr: Column | null
}

export interface GarminFitDetail {
  /** Epoch seconds. */
  start: number
  sessions: FitSession[]
  laps: FitLap[]
  lengths: FitLength[]
  zones: FitZones[]
  dynamics: RunDynamics | null
  /** The whole recording, only for an activity past 24 hours. */
  streams: GarminStreams | null
}

const n = (v: unknown): number | null => (isNum(v) ? v : null)
const s = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 60 ? v : null)
const nums = (v: unknown, max = 12): number[] | null => (Array.isArray(v) && v.length <= max && v.every(isNum) ? (v as number[]) : null)
const objects = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, max).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)) : [])

function sessionOf(o: Record<string, unknown>, origin: number): FitSession | null {
  if (!isNum(o.start)) return null
  return {
    start: origin + o.start,
    sport: s(o.sport),
    subSport: s(o.subSport),
    elapsedS: n(o.elapsedS),
    te: n(o.te),
    teAn: n(o.teAn),
    garminLoad: n(o.garminLoad),
    vo: n(o.vo),
    gct: n(o.gct),
    gctBal: n(o.gctBal),
    vr: n(o.vr),
    stride: n(o.stride),
    poolM: n(o.poolM),
    strokes: n(o.strokes),
    strokeM: n(o.strokeM),
    stroke: s(o.stroke),
    lrBal: n(o.lrBal),
    avgTemp: n(o.avgTemp),
    maxTemp: n(o.maxTemp),
    minTemp: n(o.minTemp),
    breaths: n(o.breaths),
    sweatMl: n(o.sweatMl),
    rpe: n(o.rpe),
    feel: n(o.feel),
  }
}

function lapOf(o: Record<string, unknown>, origin: number): FitLap | null {
  if (!isNum(o.start)) return null
  return {
    start: origin + o.start,
    elapsedS: n(o.elapsedS),
    timerS: n(o.timerS),
    movingS: n(o.movingS),
    distM: n(o.distM),
    avgHr: n(o.avgHr),
    maxHr: n(o.maxHr),
    avgW: n(o.avgW),
    maxW: n(o.maxW),
    npW: n(o.npW),
    avgSpd: n(o.avgSpd),
    maxSpd: n(o.maxSpd),
    avgCad: n(o.avgCad),
    maxCad: n(o.maxCad),
    upM: n(o.upM),
    downM: n(o.downM),
    kcal: n(o.kcal),
    kind: s(o.kind),
    trigger: s(o.trigger),
    sport: s(o.sport),
    stroke: s(o.stroke),
    lengths: n(o.lengths),
    strokes: n(o.strokes),
    vo: n(o.vo),
    gct: n(o.gct),
    stride: n(o.stride),
    vr: n(o.vr),
    avgTemp: n(o.avgTemp),
  }
}

function lengthOf(o: Record<string, unknown>, origin: number): FitLength | null {
  if (!isNum(o.start)) return null
  return { start: origin + o.start, elapsedS: n(o.elapsedS), timerS: n(o.timerS), strokes: n(o.strokes), stroke: s(o.stroke), active: o.active !== false, cad: n(o.cad), spd: n(o.spd) }
}

function zonesOf(o: Record<string, unknown>): FitZones {
  return { session: isNum(o.session) ? o.session : 0, hrS: nums(o.hrS), hrTop: nums(o.hrTop), pwS: nums(o.pwS), pwTop: nums(o.pwTop) }
}

function dynamicsOf(v: unknown, origin: number): RunDynamics | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.t) || o.t.length === 0 || o.t.length > MAX_SAMPLES) return null
  const len = o.t.length
  const tRaw = rawColumn(o.t, len)
  if (!tRaw || tRaw.some((x) => x === null)) return null
  const col = (k: string) => scaledColumn(rawColumn(o[k], len), 1)
  const vr = col('vr')
  return { t: Float64Array.from(undelta(tRaw) as number[], (x) => origin + x), vo: col('vo'), gct: col('gct'), stride: col('stride'), vr: vr && vr.map((x) => x / 10) }
}

/** Reads a FIT detail file (JSON already parsed), or null when it isn't one this build reads. */
export function readFitFile(v: unknown): GarminFitDetail | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.v !== DETAIL_VERSION || !isNum(o.start)) return null
  const origin = o.start
  const sessions = objects(o.sessions, 50)
    .map((x) => sessionOf(x, origin))
    .filter((x): x is FitSession => x !== null)
  if (sessions.length === 0) return null
  return {
    start: origin,
    sessions,
    laps: objects(o.laps, 5000)
      .map((x) => lapOf(x, origin))
      .filter((x): x is FitLap => x !== null),
    lengths: objects(o.lengths, 5000)
      .map((x) => lengthOf(x, origin))
      .filter((x): x is FitLength => x !== null),
    zones: objects(o.zones, 50).map(zonesOf),
    dynamics: dynamicsOf(o.rd, origin),
    streams: o.streams ? readStreams(o.streams) : null,
  }
}

/** How far a multisport leg's start may be from its session's in the parent's file (handler.ts LEG_SLACK_S). */
const LEG_SLACK_S = 300

/**
 * A multisport leg's part of its parent's file: the session starting nearest the leg (within five minutes), with the
 * laps, lengths, zones and running dynamics inside it. Null when no session is near.
 */
export function legOf(file: GarminFitDetail, legStart: number): GarminFitDetail | null {
  let best = -1
  file.sessions.forEach((x, i) => {
    const d = Math.abs(x.start - legStart)
    if (d <= LEG_SLACK_S && (best < 0 || d < Math.abs(file.sessions[best]!.start - legStart))) best = i
  })
  if (best < 0) return null
  const session = file.sessions[best]!
  const next = file.sessions[best + 1]?.start ?? Number.POSITIVE_INFINITY
  const end = session.elapsedS !== null ? Math.min(next, session.start + session.elapsedS) : next
  const inside = (t: number) => t >= session.start - 1 && t < end
  const d = file.dynamics
  let dynamics: RunDynamics | null = null
  if (d) {
    const keep = Array.from(d.t, (t, i) => (inside(t) ? i : -1)).filter((i) => i >= 0)
    const pick = (c: Column | null) => (c ? Float64Array.from(keep, (i) => c[i]!) : null)
    if (keep.length > 0) dynamics = { t: Float64Array.from(keep, (i) => d.t[i]!), vo: pick(d.vo), gct: pick(d.gct), stride: pick(d.stride), vr: pick(d.vr) }
  }
  return {
    start: session.start,
    sessions: [session],
    laps: file.laps.filter((l) => inside(l.start)),
    lengths: file.lengths.filter((l) => inside(l.start)),
    zones: file.zones.filter((z) => z.session === best).map((z) => ({ ...z, session: 0 })),
    dynamics,
    streams: null,
  }
}

// Laps from the samples ------------------------------------------------------------------------------------------------

/** A lap worked out from the samples, for an activity whose FIT file hasn't been read (or has none). */
export interface SampleLap {
  /** Seconds from the start. */
  start: number
  elapsedS: number
  movingS: number | null
  distM: number | null
  avgHr: number | null
  maxHr: number | null
  avgW: number | null
  avgSpd: number | null
  avgCad: number | null
  upM: number | null
}

/** A sample's value holds until the next one, five seconds at most (a longer gap is a pause). */
const HOLD_S = 5

/** Laps from the samples: between each lap's start and the next's (the whole activity as one lap without any). */
export function lapsFromStreams(g: GarminStreams): SampleLap[] {
  if (g.length === 0) return []
  const end = g.t[g.length - 1]! + 1
  const starts = [...new Set([0, ...g.laps.filter((x) => x > 0 && x < end)])].sort((a, b) => a - b)
  const cadence = g.bikeCadence ?? g.runCadence ?? g.swimCadence
  const out: SampleLap[] = []
  for (let k = 0; k < starts.length; k++) {
    const from = starts[k]!
    const to = starts[k + 1] ?? end
    const acc = { hr: [0, 0], w: [0, 0], cad: [0, 0] }
    let maxHr: number | null = null
    let up = 0
    let lastEle: number | null = null
    let first = -1
    let last = -1
    for (let i = 0; i < g.length; i++) {
      const t = g.t[i]!
      if (t < from || t >= to) continue
      if (first < 0) first = i
      last = i
      const next = i + 1 < g.length ? g.t[i + 1]! - t : 1
      const w = next > HOLD_S ? 1 : Math.max(0, next)
      const add = (a: number[], v: number | undefined) => {
        if (v === undefined || Number.isNaN(v)) return
        a[0]! += v * w
        a[1]! += w
      }
      const hr = g.hr?.[i]
      add(acc.hr, hr)
      if (hr !== undefined && !Number.isNaN(hr)) maxHr = Math.max(maxHr ?? 0, hr)
      add(acc.w, g.power?.[i])
      add(acc.cad, cadence?.[i])
      const ele = g.elevation?.[i]
      if (ele !== undefined && !Number.isNaN(ele)) {
        if (lastEle !== null && ele > lastEle) up += ele - lastEle
        lastEle = ele
      }
    }
    if (first < 0) continue
    const mean = (a: number[]) => (a[1]! > 0 ? a[0]! / a[1]! : null)
    const at = (c: Column | null, i: number) => (c && !Number.isNaN(c[i]!) ? c[i]! : null)
    const d0 = at(g.distance, first)
    const d1 = to === end ? at(g.distance, last) : nextValue(g.distance, last + 1) ?? at(g.distance, last)
    const m0 = at(g.moving, first)
    const m1 = to === end ? at(g.moving, last) : nextValue(g.moving, last + 1) ?? at(g.moving, last)
    const distM = d0 !== null && d1 !== null ? Math.max(0, d1 - d0) : null
    const movingS = m0 !== null && m1 !== null ? Math.max(0, m1 - m0) : null
    const elapsedS = to - from
    out.push({
      start: from,
      elapsedS,
      movingS,
      distM,
      avgHr: round(mean(acc.hr)),
      maxHr: maxHr === null ? null : Math.round(maxHr),
      avgW: round(mean(acc.w)),
      avgSpd: distM !== null && (movingS ?? elapsedS) > 0 ? distM / (movingS || elapsedS) : null,
      avgCad: round(mean(acc.cad)),
      upM: g.elevation ? Math.round(up) : null,
    })
  }
  return out
}

const round = (v: number | null) => (v === null ? null : Math.round(v))

/** The first value at or after `i` (a lap's distance runs to where the next lap starts). */
function nextValue(c: Column | null, i: number): number | null {
  if (!c) return null
  for (let k = i; k < c.length; k++) if (!Number.isNaN(c[k]!)) return c[k]!
  return null
}

// Charts and the map ----------------------------------------------------------------------------------------------------

/**
 * The samples ready for a chart: x in seconds from the start and one row per column, with a gap (nulls) wherever the
 * watch paused, so a line never bridges a stop.
 */
export function chartRows<K extends string>(t: ArrayLike<number>, cols: Record<K, ArrayLike<number> | null>): { x: number[]; cols: Record<K, (number | null)[]> } {
  const keys = (Object.keys(cols) as K[]).filter((k) => cols[k] !== null)
  const x: number[] = []
  const out = Object.fromEntries(keys.map((k) => [k, [] as (number | null)[]])) as Record<K, (number | null)[]>
  for (let i = 0; i < t.length; i++) {
    const ti = t[i]!
    if (i > 0 && ti - t[i - 1]! > HOLD_S) {
      x.push(t[i - 1]! + 1)
      for (const k of keys) out[k].push(null)
    }
    x.push(ti)
    for (const k of keys) {
      const v = cols[k]![i]
      out[k].push(v === undefined || Number.isNaN(v) ? null : v)
    }
  }
  return { x, cols: out }
}

/** The GPS track, thinned to at most `max` points: what the rider's own map draws. Null with no positions. */
export function trackOf(g: GarminStreams, max = 4000): { lat: number; lon: number; ele: number | null; t: number }[] | null {
  if (!g.lat || !g.lon) return null
  const all: { lat: number; lon: number; ele: number | null; t: number }[] = []
  for (let i = 0; i < g.length; i++) {
    const lat = g.lat[i]!
    const lon = g.lon[i]!
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue
    const ele = g.elevation?.[i]
    all.push({ lat, lon, ele: ele === undefined || Number.isNaN(ele) ? null : ele, t: g.start + g.t[i]! })
  }
  if (all.length < 2) return null
  if (all.length <= max) return all
  const step = (all.length - 1) / (max - 1)
  return Array.from({ length: max }, (_, k) => all[Math.round(k * step)]!)
}
