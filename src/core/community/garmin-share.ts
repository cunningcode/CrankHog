// A Garmin activity as friends get it (December 2026, Ray: "it should be showing all data to friends (visibility can
// be edited in settings)"): what the rider's own page shows (renderer features/garmin/GarminActivityPage.tsx), less
// whatever they turned off in Settings → Community, as the share options do for a CrankHog ride (share.ts sharedRide):
// - the whole page off (`details`): no copy, the card alone;
// - heart rate off: no heart rate anywhere (the column, the averages, the laps', the seconds at each beat, Garmin's zone
//   times and edges, the rider's own zones), nor the breathing rate;
// - FTP & weight off: Garmin's power zones go (edges and times: their edges are shares of the FTP), and anything but a
//   ride sends no power at all (a run's power is about weight times speed);
// - notes off: the watch's effort and feel questions;
// - charts off: no columns through the activity and no running dynamics second by second (a route going alone goes as
//   its points with no times, so no speed or pace can be worked back from it);
// - Show my routes to friends off: no track; Hide where I start and finish on (it starts off: the whole route goes): the
//   first and last 500 m of it cut off here, before it goes up, and anything within 500 m of where it started or ended
//   (a track under a kilometre goes altogether), never hidden in the friend's view, and the copies already up sent
//   again cut.
// Only the numbers listed here (an allowlist: a field a later server adds never goes by itself), never the device clock's
// offset (a time zone), the rider's own words, or which files the server keeps. The rider's own
// device builds it from the server's private detail files (sport/garmin-detail.ts) and puts it up in its own folder as
// `community/garmin-<start ms>.json.gz` (renderer community/garmin-publish.ts); friends can read only that copy, never
// the private files, and draw the route as an outline on their own device, never on a map service. A ride is a feed
// card (activities, kind 'garmin'); anything else is listed on the rider's profile (sport_shares), never in activities,
// whose every row counts as a ride.
import { readBottoms } from '../metrics/hr-zones5'
import { garminCredit, type GarminExtras } from '../sport/garmin-activity'
import { DETAIL_VERSION, readFitFile, readHrHist, readStreams, type GarminFitDetail, type GarminStreams } from '../sport/garmin-detail'
import { activityGroup, SPORT_GROUPS, type SportGroup } from '../sport/group'
import { typeName } from '../sport/intervals-activity'
import { GARMIN_RIDE_PREFIX, SHARE_WINDOW_DAYS, type ActivityPush } from './activity'
import { cleanText } from './filter'
import { sharedStreamsPath, type SharePrefs } from './share'

/** The activities kind a Garmin ride goes up as in full: a feed card with a page (the database checks its id). */
export const GARMIN_KIND = 'garmin'

/**
 * The copy's layout; a build that doesn't know a newer one shows the card's numbers alone. It's also the top of every
 * row's `garmin_shape` (garminShapeOf), so bumping it takes every copy made under the old rules down (narrowerNow):
 * anything that makes a copy show less than before under the same switches (HIDE_ENDS_M or the trim's other rules,
 * FRIEND_EXTRAS, TRACK_STEP_M, what a switch strips in friendStreams, friendFit or sharedGarmin) must bump it, or
 * copies already up keep showing what the new rules leave out.
 */
export const GARMIN_SHARE_VERSION = 1

/** How much of the track Hide where I start and finish leaves off at each end. Raising it shows less: bump GARMIN_SHARE_VERSION. */
export const HIDE_ENDS_M = 500

/**
 * Whether Hide where I start and finish starts on: off, so friends get the whole route (Ray, December 2026: "lets do they
 * keep full route (start and end is fine) but you can edit that visibility in settings as well"). The one place to flip
 * it; the settings schema's default reads this.
 */
export const HIDE_ROUTE_ENDS_DEFAULT = false

/**
 * What a copy shows, as the bits of its `garmin_shape` (with GARMIN_SHARE_VERSION over them): each row with a copy
 * says what it was made under, so a switch turned off finds every copy that shows more than the rider allows now,
 * whichever device made it and whenever (garminShapeOf, narrowerNow).
 */
export const SHAPE_BITS = { details: 1, charts: 2, heartRate: 4, ftpWeight: 8, notes: 16, routes: 32, ends: 64 } as const

/** The shape of what copies made under these settings show: their bits, and the layout's version over them. */
export function garminShapeOf(p: GarminSharePrefs): number {
  const b = SHAPE_BITS
  let bits = 0
  if (p.share.details) bits |= b.details
  if (p.share.charts) bits |= b.charts
  if (p.share.heartRate) bits |= b.heartRate
  if (p.share.ftpWeight) bits |= b.ftpWeight
  if (p.share.notes) bits |= b.notes
  if (p.routes) bits |= b.routes
  if (p.routes && !p.hideEnds) bits |= b.ends
  return (GARMIN_SHARE_VERSION << 8) | bits
}

/**
 * Whether a row made under `was` shows more than the settings now allow (`now`, garminShapeOf): something now kept back,
 * another layout, or no shape at all. Showing less never is: turning something on drops nothing.
 */
export function narrowerNow(was: number | null | undefined, now: number): boolean {
  if (was === null || was === undefined || !Number.isInteger(was)) return true
  if (was >> 8 !== now >> 8) return true
  return (was & 0xff & ~(now & 0xff)) !== 0
}

/** Settings → Community, as a Garmin activity's copy reads it. */
export interface GarminSharePrefs {
  share: SharePrefs
  /** Show my routes to friends. */
  routes: boolean
  /** Hide where I start and finish. */
  hideEnds: boolean
}

/** What a copy is built from (the renderer's OtherActivity will do). */
export interface GarminShareInput {
  id: string
  startedAt: number
  sport: string
  subSport?: string | null
  group?: SportGroup | null
  source?: string
  device: string | null
  movingS: number
  elapsedS?: number | null
  distanceM: number | null
  climbM?: number | null
  avgHr: number | null
  maxHr: number | null
  avgW?: number | null
  npW?: number | null
  trainingEffect: { aerobic: number; anaerobic: number | null } | null
  garminLoad: number | null
  garmin?: GarminExtras
}

/** The activity's numbers as friends get them. */
export interface SharedGarmin {
  startedAt: number
  sport: string
  subSport: string | null
  group: SportGroup
  device: string | null
  movingS: number
  elapsedS: number | null
  distanceM: number | null
  climbM: number | null
  avgHr: number | null
  maxHr: number | null
  avgW: number | null
  npW: number | null
  trainingEffect: { aerobic: number; anaerobic: number | null } | null
  garminLoad: number | null
  garmin: GarminExtras
}

/** A friend's copy, read back: what the page shows. */
export interface GarminShare {
  a: SharedGarmin
  /** Where the rider's five heart-rate zones start (bpm, the app's one model: metrics/hr-zones5.ts), for the time in each; null without heart rate. */
  zones: number[] | null
  streams: GarminStreams | null
  fit: GarminFitDetail | null
  /** Metres of track left off at each end (Hide where I start and finish); null when the whole track went as it was. */
  hidden: number | null
}

/** A run, swim or other activity as its row goes up (sport_shares): listed on the profile, its page in the copy. */
export interface SportSharePush {
  shareId: string
  startedAt: number
  name: string
  sport: Exclude<SportGroup, 'ride'>
  movingS: number
  distanceM: number
  climbM: number | null
  /** The copy in the rider's folder (`community/garmin-<start ms>.json.gz`); null with the card alone. */
  path: string | null
  /** What it was put up under (garminShapeOf). */
  shape?: number | null
}

/** A shared run, swim or other activity, the rider's own or a friend's. */
export interface SportShare extends Omit<SportSharePush, 'path'> {
  id: string
  userId: string
  hasPage: boolean
}

/** Whether an activity is Garmin Connect's and long enough to go to friends. */
export const isGarminShare = (a: Pick<GarminShareInput, 'source' | 'movingS'>): boolean => a.source === 'garmin' && a.movingS >= 60

/** Whether a Garmin activity goes up: the feed's five weeks, as CrankHog's rides. */
export const shouldShareGarmin = (a: Pick<GarminShareInput, 'source' | 'movingS' | 'startedAt'>, now: number): boolean =>
  isGarminShare(a) && a.startedAt >= now - SHARE_WINDOW_DAYS * 86_400_000 && a.startedAt <= now + 86_400_000

/** The id it goes up under: its totals' id (activity.ts syncedRideId), so the full row takes their place. */
export const garminShareId = (a: Pick<GarminShareInput, 'startedAt'>): string => `${GARMIN_RIDE_PREFIX}${Math.round(a.startedAt)}`

/** Where its copy goes in the rider's folder: the path the community migrations let a row name. */
export const garminSharePath = (shareId: string): string => sharedStreamsPath(shareId)

/** Its name wherever friends see it, credited as Garmin's brand rules ask: "Run · Garmin Forerunner 265". */
export const garminShareName = (a: Pick<GarminShareInput, 'sport' | 'device'>): string => `${typeName(a.sport)} · ${garminCredit(a.device)}`.slice(0, 120)

const round1 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10) / 10)
const whole = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.max(0, Math.round(x)))

/**
 * A Garmin ride's feed card. Time, distance and climbing count in the boards as its totals did; its energy and load
 * stay out of them (0 and none, as before), so nothing a ride already scored with friends moves.
 */
export function activityFromGarmin(a: GarminShareInput, p: GarminSharePrefs, extra: { powerTrace: number[] | null; streamsPath: string | null }): ActivityPush {
  return {
    garminShape: garminShapeOf(p),
    rideId: garminShareId(a),
    startedAt: a.startedAt,
    name: garminShareName(a),
    kind: GARMIN_KIND,
    movingS: Math.max(0, Math.round(a.movingS)),
    distanceM: whole(a.distanceM) ?? 0,
    climbM: a.climbM && a.climbM > 0 ? Math.round(a.climbM) : null,
    kj: 0,
    tss: null,
    avgPower: round1(a.avgW),
    np: round1(a.npW),
    avgHr: p.share.heartRate ? round1(a.avgHr) : null,
    ftpW: null,
    weightKg: null,
    powerTrace: extra.powerTrace,
    detail: null,
    streamsPath: extra.streamsPath,
    extras: null,
  }
}

/** A run, swim or other activity's row. */
export function sportShareFrom(a: GarminShareInput, path: string | null, p?: GarminSharePrefs): SportSharePush {
  const g = activityGroup(a)
  return {
    ...(p ? { shape: garminShapeOf(p) } : {}),
    shareId: garminShareId(a),
    startedAt: a.startedAt,
    name: garminShareName(a),
    sport: g === 'ride' ? 'other' : g,
    movingS: Math.max(0, Math.round(a.movingS)),
    distanceM: whole(a.distanceM) ?? 0,
    climbM: a.climbM && a.climbM > 0 ? Math.round(a.climbM) : null,
    path,
  }
}

/** The activity's numbers with the rider's choices applied. */
export function sharedGarmin(a: GarminShareInput, p: GarminSharePrefs): SharedGarmin {
  const x: GarminExtras = {}
  const from = a.garmin ?? {}
  for (const k of FRIEND_EXTRAS) {
    const v = from[k]
    if (typeof v === 'number' && Number.isFinite(v)) x[k] = v
  }
  if (typeof from.stroke === 'string' && /^[A-Za-z0-9_ -]{1,40}$/.test(from.stroke)) x.stroke = from.stroke
  if (p.share.heartRate && from.hrHist) x.hrHist = from.hrHist
  if (!p.share.heartRate) delete x.breaths
  if (!p.share.notes) {
    delete x.rpe
    delete x.feel
  }
  const power = sendsPower(activityGroup(a), p)
  return {
    startedAt: a.startedAt,
    sport: a.sport,
    subSport: a.subSport ?? null,
    group: activityGroup(a),
    device: a.device,
    movingS: a.movingS,
    elapsedS: a.elapsedS ?? null,
    distanceM: a.distanceM,
    climbM: a.climbM ?? null,
    avgHr: p.share.heartRate ? a.avgHr : null,
    maxHr: p.share.heartRate ? a.maxHr : null,
    avgW: power ? (a.avgW ?? null) : null,
    npW: power ? (a.npW ?? null) : null,
    trainingEffect: a.trainingEffect,
    garminLoad: a.garminLoad,
    garmin: x,
  }
}

/**
 * (Taking one out shows less: bump GARMIN_SHARE_VERSION.) The numbers of GarminExtras that go to friends, named one by one: never read from the server's own list
 * (garmin-activity.ts EXTRA_NUMBERS), so a number added there for the rider's own page reaches friends only once it's
 * added here too. `stroke` and `hrHist` are added by name; never the clock's offset.
 */
export const FRIEND_EXTRAS = [
  'kcal',
  'avgSpeed',
  'maxSpeed',
  'avgPace',
  'maxPace',
  'avgBikeCad',
  'maxBikeCad',
  'avgRunCad',
  'maxRunCad',
  'avgSwimCad',
  'steps',
  'lengths',
  'lossM',
  'lapCount',
  'vo',
  'gct',
  'gctBal',
  'vr',
  'stride',
  'poolM',
  'strokes',
  'strokeM',
  'lrBal',
  'avgTemp',
  'maxTemp',
  'minTemp',
  'breaths',
  'sweatMl',
  'rpe',
  'feel',
] as const satisfies readonly (keyof GarminExtras)[]

/** Whether an activity's power goes: a ride's always, anything else's only with FTP and weight shared (a run's power is about weight times speed). */
const sendsPower = (group: SportGroup, p: GarminSharePrefs) => group === 'ride' || p.share.ftpWeight

// The track's ends -------------------------------------------------------------------------------------------------------

/** GPS wanders a few metres while the watch stands still: movement counts only once it's this far from the last point counted. */
const STILL_M = 10
/** The first and last 20 seconds of fixes count as being at the door, whatever distance they seem to cover (a cold start's jump). Raising it: bump GARMIN_SHARE_VERSION. */
const ENDS_S = 20
/** Points near an end are compared with these few, at least this far apart (a wander at the door is one). */
const ANCHOR_STEP_M = 25

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = (d: number) => (d * Math.PI) / 180
  const h = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * The track with what's near where it started and ended left off (positions blanked), so a ride from the door never
 * shows it: the first and last `m` metres along it, measured over the positions themselves with a watch's wander at
 * the door counted as no distance, and also every point within `m` in a straight line of the first and last fixes and
 * those of the first and last 20 seconds (a wander of more than a few metres, a cold start's jump, a lap course passing
 * the door again). At least `m` goes from each end, a little more on a fast start. Null columns when fewer than two
 * points would be left, or there was no track: a track under twice `m` goes altogether.
 */
export function hideTrackEnds(g: Pick<GarminStreams, 'lat' | 'lon' | 'length' | 't'>, m = HIDE_ENDS_M): { lat: Float64Array | null; lon: Float64Array | null } {
  if (!g.lat || !g.lon) return { lat: null, lon: null }
  const lat = g.lat
  const lon = g.lon
  const ok = (i: number) => !Number.isNaN(lat[i]!) && !Number.isNaN(lon[i]!)
  const along = new Float64Array(g.length).fill(Number.NaN)
  let total = 0
  let anchor = -1
  let first = -1
  let last = -1
  for (let i = 0; i < g.length; i++) {
    if (!ok(i)) continue
    if (first < 0) first = i
    last = i
    if (anchor < 0) anchor = i
    else {
      const d = haversine(lat[anchor]!, lon[anchor]!, lat[i]!, lon[i]!)
      if (d >= STILL_M) {
        total += d
        anchor = i
      }
    }
    along[i] = total
  }
  if (first < 0 || total < 2 * m) return { lat: null, lon: null }
  const t0 = g.t[first] ?? 0
  const t1 = g.t[last] ?? 0
  // the points standing for each end: its first and last fixes and those of its first and last 20 seconds, thinned
  const anchors: [number, number][] = []
  for (let i = first; i <= last; i++) {
    if (!ok(i)) continue
    const nearEnd = i === first || i === last || (g.t[i] ?? 0) - t0 <= ENDS_S || t1 - (g.t[i] ?? 0) <= ENDS_S
    if (!nearEnd) continue
    if (anchors.some(([a, b]) => haversine(a, b, lat[i]!, lon[i]!) < ANCHOR_STEP_M)) continue
    anchors.push([lat[i]!, lon[i]!])
  }
  // anything within `m` of one, give or take the thinning
  const near = (i: number) => anchors.some(([a, b]) => haversine(a, b, lat[i]!, lon[i]!) < m + ANCHOR_STEP_M)
  const kept = (i: number) => ok(i) && along[i]! >= m && along[i]! <= total - m && !near(i)
  let count = 0
  const outLat = Float64Array.from(lat, (v, i) => (kept(i) ? (count++, v) : Number.NaN))
  if (count < 2) return { lat: null, lon: null }
  return { lat: outLat, lon: Float64Array.from(outLat, (v, i) => (Number.isNaN(v) ? Number.NaN : lon[i]!)) }
}

/** A route going without the charts has a point this far apart along it, whatever the watch's pace. Changing it: bump GARMIN_SHARE_VERSION. */
export const TRACK_STEP_M = 25

/**
 * A track going without the charts: a point every TRACK_STEP_M metres along it, numbered rather than timed, so neither
 * the times nor the spacing of the watch's fixes (one a second, further apart the faster it went) give a speed or pace
 * away. A gap in it (where its ends were cut) starts it again on the far side.
 */
function trackOnly(g: GarminStreams, lat: Float64Array, lon: Float64Array): GarminStreams | null {
  const outLat: number[] = []
  const outLon: number[] = []
  let prev = -1
  // how far along the current stretch the next point falls
  let need = 0
  for (let i = 0; i < g.length; i++) {
    if (Number.isNaN(lat[i]!) || Number.isNaN(lon[i]!)) {
      prev = -1
      continue
    }
    if (prev < 0) {
      outLat.push(lat[i]!)
      outLon.push(lon[i]!)
      prev = i
      need = TRACK_STEP_M
      continue
    }
    const d = haversine(lat[prev]!, lon[prev]!, lat[i]!, lon[i]!)
    // every point due along this step, placed by interpolation
    let along = need
    while (along <= d) {
      const f = along / d
      outLat.push(lat[prev]! + (lat[i]! - lat[prev]!) * f)
      outLon.push(lon[prev]! + (lon[i]! - lon[prev]!) * f)
      along += TRACK_STEP_M
    }
    need = along - d
    prev = i
  }
  if (outLat.length < 2) return null
  const n = outLat.length
  return {
    start: g.start,
    t: Float64Array.from({ length: n }, (_, j) => j),
    length: n,
    hr: null,
    power: null,
    speed: null,
    bikeCadence: null,
    runCadence: null,
    swimCadence: null,
    elevation: null,
    distance: null,
    temperature: null,
    lat: Float64Array.from(outLat),
    lon: Float64Array.from(outLon),
    moving: null,
    laps: [],
  }
}

// What goes ---------------------------------------------------------------------------------------------------------------

/**
 * The samples as friends get them, and whether the track's ends were left off; null samples when nothing's left to
 * send. `group` says whether its power goes with FTP and weight kept back (a ride's does).
 */
export function friendStreams(g: GarminStreams, p: GarminSharePrefs, group: SportGroup = 'ride'): { streams: GarminStreams | null; hidden: number | null } {
  const charts = p.share.charts
  let lat: Float64Array | null = null
  let lon: Float64Array | null = null
  let hidden: number | null = null
  if (p.routes && g.lat && g.lon) {
    if (p.hideEnds) {
      ;({ lat, lon } = hideTrackEnds(g))
      hidden = HIDE_ENDS_M
    } else {
      lat = g.lat
      lon = g.lon
    }
  }
  // the route without the charts: its points alone, untimed
  if (!charts) return { streams: lat && lon ? trackOnly(g, lat, lon) : null, hidden }
  const out: GarminStreams = {
    start: g.start,
    t: g.t,
    length: g.length,
    hr: p.share.heartRate ? g.hr : null,
    power: sendsPower(group, p) ? g.power : null,
    speed: g.speed,
    bikeCadence: g.bikeCadence,
    runCadence: g.runCadence,
    swimCadence: g.swimCadence,
    elevation: g.elevation,
    distance: g.distance,
    temperature: g.temperature,
    lat,
    lon,
    moving: g.moving,
    laps: g.laps,
  }
  const { start: _s, t: _t, length: _n, laps: _l, ...cols } = out
  return { streams: Object.values(cols).some((x) => x !== null) ? out : null, hidden }
}

/** What's read from the FIT file as friends get it (never the whole recording, which goes as the samples). */
export function friendFit(f: GarminFitDetail, p: GarminSharePrefs, group: SportGroup = 'ride'): GarminFitDetail {
  const hr = p.share.heartRate
  const power = sendsPower(group, p)
  const ftp = p.share.ftpWeight
  return {
    start: f.start,
    sessions: f.sessions.map((s) => ({ ...s, rpe: p.share.notes ? s.rpe : null, feel: p.share.notes ? s.feel : null, breaths: hr ? s.breaths : null })),
    laps: f.laps.map((l) => ({ ...l, avgHr: hr ? l.avgHr : null, maxHr: hr ? l.maxHr : null, avgW: power ? l.avgW : null, maxW: power ? l.maxW : null, npW: power ? l.npW : null })),
    lengths: f.lengths,
    // Garmin's power zones are shares of the FTP: their times give it away with the power, so they go with FTP and weight
    zones: f.zones.map((z) => ({ ...z, hrS: hr ? z.hrS : null, hrTop: hr ? z.hrTop : null, pwS: ftp ? z.pwS : null, pwTop: ftp ? z.pwTop : null })),
    dynamics: p.share.charts ? f.dynamics : null,
    streams: null,
  }
}

/**
 * A Garmin activity's copy for friends, as JSON to gzip, from its numbers and what was read of its files (`streams`
 * already the whole recording's for one past 24 hours); null with the whole page off. `power` is its watts, for the card.
 */
export function garminShareFile(
  a: GarminShareInput,
  detail: { streams: GarminStreams | null; fit: GarminFitDetail | null } | null,
  zones: readonly number[] | null,
  p: GarminSharePrefs,
): { file: Record<string, unknown>; hidden: number | null; power: Float64Array | null } | null {
  if (!p.share.details) return null
  const group = activityGroup(a)
  const s = detail?.streams ? friendStreams(detail.streams, p, group) : { streams: null, hidden: null }
  const fit = detail?.fit ? friendFit(detail.fit, p, group) : null
  return {
    file: {
      v: GARMIN_SHARE_VERSION,
      a: sharedGarmin(a, p),
      zones: p.share.heartRate && zones && zones.length > 0 ? [...zones] : null,
      streams: s.streams ? encodeStreams(s.streams) : null,
      fit: fit ? encodeFitFile(fit) : null,
      hidden: s.hidden,
    },
    hidden: s.hidden,
    power: detail?.streams?.power ?? null,
  }
}

// The files' layout (garmin-detail.ts reads it back) -----------------------------------------------------------------------

const ints = (c: Float64Array, k: number): (number | null)[] => Array.from(c, (v) => (Number.isNaN(v) ? null : Math.round(v * k)))

/** Each value as its change from the last value given (garmin-detail.ts `undelta` reads it back). */
function deltas(xs: readonly (number | null)[]): (number | null)[] {
  let last: number | null = null
  return xs.map((x) => {
    if (x === null) return null
    const d = last === null ? x : x - last
    last = x
    return d
  })
}

/** Samples in the server's streams layout (supabase/functions/garmin-oauth/handler-detail.ts), which readStreams reads. */
export function encodeStreams(g: GarminStreams): Record<string, unknown> {
  const out: Record<string, unknown> = { v: DETAIL_VERSION, start: g.start, t: deltas(Array.from(g.t, (x) => Math.round(x))) }
  const put = (key: string, c: Float64Array | null, k: number, delta = false) => {
    if (!c) return
    const v = ints(c, k)
    out[key] = delta ? deltas(v) : v
  }
  put('hr', g.hr, 1)
  put('w', g.power, 1)
  put('spd', g.speed, 100)
  put('bikeCad', g.bikeCadence, 1)
  put('runCad', g.runCadence, 1)
  put('swimCad', g.swimCadence, 1)
  put('ele', g.elevation, 10)
  put('dist', g.distance, 10, true)
  put('temp', g.temperature, 10)
  put('lat', g.lat, 1e6, true)
  put('lon', g.lon, 1e6, true)
  put('mov', g.moving, 1, true)
  out.laps = g.laps.map((x) => Math.round(x))
  return out
}

const tenths = (c: Float64Array | null) => (c ? Array.from(c, (v) => (Number.isNaN(v) ? null : Math.round(v * 10) / 10)) : undefined)

/** What's read from a FIT file in the server's layout (handler-detail.ts `fitDetail`), which readFitFile reads. */
export function encodeFitFile(f: GarminFitDetail): Record<string, unknown> {
  const rel = <T extends { start: number }>(x: T) => ({ ...x, start: x.start - f.start })
  const d = f.dynamics
  return {
    v: DETAIL_VERSION,
    start: f.start,
    sessions: f.sessions.map(rel),
    laps: f.laps.map(rel),
    lengths: f.lengths.map(rel),
    zones: f.zones,
    ...(d ? { rd: { t: deltas(Array.from(d.t, (x) => Math.round(x - f.start))), vo: tenths(d.vo), gct: tenths(d.gct), stride: tenths(d.stride), vr: d.vr ? ints(d.vr, 10) : undefined } } : {}),
    ...(f.streams ? { streams: encodeStreams(f.streams) } : {}),
  }
}

// Reading a friend's copy ----------------------------------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const num = (v: unknown): number | null => (isNum(v) ? v : null)
const word = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max && /^[\p{L}\p{N} _.,()'+-]+$/u.test(v) ? v : null)

function readShared(v: unknown): SharedGarmin | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const sport = word(o.sport, 40)
  if (!isNum(o.startedAt) || !sport || !isNum(o.movingS) || o.movingS < 0) return null
  const group = SPORT_GROUPS.includes(o.group as SportGroup) ? (o.group as SportGroup) : activityGroup({ sport })
  const x: GarminExtras = {}
  const g = o.garmin && typeof o.garmin === 'object' ? (o.garmin as Record<string, unknown>) : {}
  for (const k of FRIEND_EXTRAS) if (isNum(g[k])) x[k] = g[k]
  if (typeof g.stroke === 'string' && /^[A-Za-z0-9_ -]{1,40}$/.test(g.stroke)) x.stroke = g.stroke
  const hist = readHrHist(g.hrHist)
  if (hist) x.hrHist = hist
  const te = o.trainingEffect && typeof o.trainingEffect === 'object' ? (o.trainingEffect as Record<string, unknown>) : null
  return {
    startedAt: o.startedAt,
    sport: cleanText(sport),
    subSport: word(o.subSport, 40),
    group,
    // a friend's own writing, as far as this build can tell: masked as their names are
    device: ((d) => (d ? cleanText(d) : null))(word(o.device, 80)),
    movingS: o.movingS,
    elapsedS: num(o.elapsedS),
    distanceM: num(o.distanceM),
    climbM: num(o.climbM),
    avgHr: num(o.avgHr),
    maxHr: num(o.maxHr),
    avgW: num(o.avgW),
    npW: num(o.npW),
    trainingEffect: te && isNum(te.aerobic) ? { aerobic: te.aerobic, anaerobic: num(te.anaerobic) } : null,
    garminLoad: num(o.garminLoad),
    garmin: x,
  }
}

/** Reads a friend's copy (JSON already parsed), or null when it isn't one this build reads. */
export function readGarminShare(v: unknown): GarminShare | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.v !== GARMIN_SHARE_VERSION) return null
  const a = readShared(o.a)
  if (!a) return null
  return {
    a,
    zones: readBottoms(o.zones),
    streams: o.streams ? readStreams(o.streams) : null,
    fit: o.fit ? readFitFile(o.fit) : null,
    hidden: isNum(o.hidden) && o.hidden > 0 && o.hidden <= 10_000 ? o.hidden : null,
  }
}
