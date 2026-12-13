import { describe, expect, it } from 'vitest'
import type { GarminFitDetail, GarminStreams } from '../sport/garmin-detail'
import { readFitFile, readStreams } from '../sport/garmin-detail'
import { EXTRA_NUMBERS } from '../sport/garmin-activity'
import { DEFAULT_SHARE } from './share'
import {
  activityFromGarmin,
  encodeFitFile,
  FRIEND_EXTRAS,
  encodeStreams,
  friendStreams,
  garminShareFile,
  garminShareId,
  garminShareName,
  hideTrackEnds,
  HIDE_ENDS_M,
  readGarminShare,
  shouldShareGarmin,
  sportShareFrom,
  type GarminShareInput,
  type GarminSharePrefs,
} from './garmin-share'

const START = 1_797_058_800
/** Metres north per degree of latitude. */
const M_PER_DEG = 111_195

/** A straight run north, `metres` long at 5 m/s, a sample a second; `still` seconds standing at the door first, wandering. */
function streams(metres: number, still = 0): GarminStreams {
  const moving = Math.round(metres / 5)
  const n = still + moving + 1
  const lat0 = 40.7
  const col = (f: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => f(i))
  // standing still: a few metres of GPS wander each way, never ten from where it started
  const north = (i: number) => (i < still ? (i % 3) * 3 : (i - still) * 5)
  return {
    start: START,
    t: col((i) => i),
    length: n,
    hr: col((i) => 120 + (i % 30)),
    power: null,
    speed: col((i) => (i < still ? 0 : 5)),
    bikeCadence: null,
    runCadence: col(() => 85),
    swimCadence: null,
    elevation: col((i) => 10 + i / 100),
    distance: col((i) => Math.max(0, i - still) * 5),
    temperature: col(() => 18.5),
    lat: col((i) => lat0 + north(i) / M_PER_DEG),
    lon: col((i) => -74 + (i < still ? ((i % 2) * 2) / 84_000 : 0)),
    moving: col((i) => Math.max(0, i - still)),
    laps: [0, 200],
  }
}

const fit = (): GarminFitDetail => ({
  start: START,
  sessions: [{ start: START, sport: 'running', subSport: null, elapsedS: 600, te: 3.1, teAn: 1.2, garminLoad: 88, vo: 82, gct: 240, gctBal: 50.1, vr: 7.5, stride: 1.1, poolM: null, strokes: null, strokeM: null, stroke: null, lrBal: null, avgTemp: 19, maxTemp: 20, minTemp: 18, breaths: 32, sweatMl: 400, rpe: 6, feel: 75 }],
  laps: [
    { start: START, elapsedS: 300, timerS: 300, movingS: 300, distM: 1500, avgHr: 135, maxHr: 150, avgW: null, maxW: null, npW: null, avgSpd: 5, maxSpd: 5.5, avgCad: 85, maxCad: 90, upM: 3, downM: 1, kcal: 80, kind: 'active', trigger: 'distance', sport: 'running', stroke: null, lengths: null, strokes: null, vo: 82, gct: 240, stride: 1.1, vr: 7.5, avgTemp: 19 },
  ],
  lengths: [],
  zones: [{ session: 0, hrS: [10, 100, 200, 250, 40, 0], hrTop: [100, 120, 140, 160, 180], pwS: [5, 6], pwTop: [150, 210] }],
  dynamics: { t: Float64Array.from([START, START + 1, START + 2]), vo: Float64Array.from([81.5, 82, Number.NaN]), gct: Float64Array.from([240, 241, 239]), stride: null, vr: Float64Array.from([7.5, 7.6, 7.4]) },
  streams: null,
})

const activity = (extra: Partial<GarminShareInput> = {}): GarminShareInput => ({
  id: 'garmin-1',
  startedAt: START * 1000,
  sport: 'Run',
  subSport: null,
  group: 'run',
  source: 'garmin',
  device: 'Forerunner 265',
  movingS: 600,
  elapsedS: 620,
  distanceM: 3000,
  climbM: 6,
  avgHr: 135,
  maxHr: 162,
  avgW: null,
  npW: null,
  trainingEffect: { aerobic: 3.1, anaerobic: 1.2 },
  garminLoad: 88,
  garmin: { offsetS: -18_000, kcal: 240, avgRunCad: 85, rpe: 6, feel: 75, hrHist: { lo: 120, s: [100, 200, 300] }, files: { streams: 1, fit: 1 }, vo: 82 },
  ...extra,
})

const prefs = (extra: Partial<GarminSharePrefs> = {}, share: Partial<typeof DEFAULT_SHARE> = {}): GarminSharePrefs => ({ share: { ...DEFAULT_SHARE, ...share }, routes: true, hideEnds: false, ...extra })

/** The copy as a friend reads it back. */
const roundTrip = (a: GarminShareInput, g: GarminStreams | null, f: GarminFitDetail | null, p: GarminSharePrefs, zones: number[] | null = [93, 111, 130, 148, 167]) => {
  const built = garminShareFile(a, { streams: g, fit: f }, zones, p)
  return built ? readGarminShare(JSON.parse(JSON.stringify(built.file))) : null
}

const validPoints = (c: Float64Array | null) => (c ? Array.from(c).filter((x) => !Number.isNaN(x)).length : 0)

describe('a Garmin activity for friends', () => {
  it('goes up under its totals’ id, named with its kind and credited to Garmin and the device', () => {
    expect(garminShareId(activity())).toBe(`garmin-${START * 1000}`)
    expect(garminShareName(activity())).toBe('Run · Garmin Forerunner 265')
    expect(garminShareName(activity({ device: null, sport: 'OpenWaterSwim' }))).toBe('Open water swim · Garmin')
    const now = START * 1000 + 86_400_000
    expect(shouldShareGarmin(activity(), now)).toBe(true)
    expect(shouldShareGarmin(activity({ source: 'intervals' }), now)).toBe(false)
    expect(shouldShareGarmin(activity({ movingS: 30 }), now)).toBe(false)
    expect(shouldShareGarmin(activity(), now + 40 * 86_400_000)).toBe(false)
  })

  it('a ride is a feed card whose totals count as before, a run a profile entry', () => {
    const ride = activityFromGarmin(activity({ sport: 'Ride', group: 'ride', avgW: 201.26, npW: 220 }), prefs(), { powerTrace: [200, 210], streamsPath: 'community/garmin-1.json.gz' })
    expect(ride).toEqual(expect.objectContaining({ kind: 'garmin', name: 'Ride · Garmin Forerunner 265', movingS: 600, distanceM: 3000, climbM: 6, kj: 0, tss: null, avgPower: 201.3, np: 220, avgHr: 135, ftpW: null, weightKg: null, detail: null, streamsPath: 'community/garmin-1.json.gz' }))
    expect(activityFromGarmin(activity(), prefs({}, { heartRate: false }), { powerTrace: null, streamsPath: null }).avgHr).toBeNull()
    expect(sportShareFrom(activity(), null)).toEqual({ shareId: `garmin-${START * 1000}`, startedAt: START * 1000, name: 'Run · Garmin Forerunner 265', sport: 'run', movingS: 600, distanceM: 3000, climbM: 6, path: null })
  })

  it('by default sends the page in full: every number, the samples, the route, the FIT file’s laps, zones and running dynamics', () => {
    const s = roundTrip(activity(), streams(3000), fit(), prefs())!
    expect(s.a).toEqual(expect.objectContaining({ sport: 'Run', group: 'run', device: 'Forerunner 265', avgHr: 135, maxHr: 162, trainingEffect: { aerobic: 3.1, anaerobic: 1.2 }, garminLoad: 88 }))
    expect(s.a.garmin).toEqual({ kcal: 240, avgRunCad: 85, rpe: 6, feel: 75, hrHist: { lo: 120, s: [100, 200, 300] }, vo: 82 })
    expect(s.zones).toEqual([93, 111, 130, 148, 167])
    expect(s.streams!.length).toBe(601)
    expect(s.streams!.hr![10]).toBe(130)
    expect(s.streams!.speed![10]).toBe(5)
    expect(validPoints(s.streams!.lat)).toBe(601)
    expect(s.fit!.laps[0]!.avgHr).toBe(135)
    expect(s.fit!.zones[0]).toEqual({ session: 0, hrS: [10, 100, 200, 250, 40, 0], hrTop: [100, 120, 140, 160, 180], pwS: [5, 6], pwTop: [150, 210] })
    expect(Array.from(s.fit!.dynamics!.gct!)).toEqual([240, 241, 239])
    expect(s.fit!.sessions[0]).toEqual(expect.objectContaining({ te: 3.1, rpe: 6, feel: 75 }))
    expect(s.hidden).toBeNull()
  })

  it('never sends the device clock’s offset or which files the server keeps', () => {
    const built = garminShareFile(activity(), null, null, prefs())!
    const text = JSON.stringify(built.file)
    expect(text).not.toContain('offsetS')
    expect(text).not.toContain('files')
  })

  it('heart rate off: none anywhere', () => {
    const p = prefs({}, { heartRate: false })
    const s = roundTrip(activity(), streams(3000), fit(), p)!
    expect(s.a.avgHr).toBeNull()
    expect(s.a.maxHr).toBeNull()
    expect(s.a.garmin.hrHist).toBeUndefined()
    expect(s.zones).toBeNull()
    expect(s.streams!.hr).toBeNull()
    expect(s.fit!.laps[0]).toEqual(expect.objectContaining({ avgHr: null, maxHr: null }))
    expect(s.fit!.zones[0]).toEqual(expect.objectContaining({ hrS: null, hrTop: null, pwS: [5, 6] }))
  })

  it('FTP and weight off: Garmin’s power zones go, times too (their edges are shares of the FTP); notes off: the watch’s questions go', () => {
    expect(roundTrip(activity(), null, fit(), prefs({}, { ftpWeight: false }))!.fit!.zones[0]).toEqual(expect.objectContaining({ pwS: null, pwTop: null, hrS: [10, 100, 200, 250, 40, 0] }))
    const s = roundTrip(activity(), null, fit(), prefs({}, { notes: false }))!
    expect(s.a.garmin.rpe).toBeUndefined()
    expect(s.a.garmin.feel).toBeUndefined()
    expect(s.fit!.sessions[0]).toEqual(expect.objectContaining({ rpe: null, feel: null, te: 3.1 }))
  })

  it('charts off: the route alone, its points untimed so no speed can be worked back; the route off too: no samples at all', () => {
    const s = roundTrip(activity(), streams(3000), fit(), prefs({}, { charts: false }))!
    expect(s.streams).not.toBeNull()
    for (const k of ['hr', 'power', 'speed', 'elevation', 'distance', 'moving', 'temperature', 'runCadence'] as const) expect(s.streams![k]).toBeNull()
    // a point every 25 m along it, numbered, not timed
    expect(s.streams!.length).toBeGreaterThanOrEqual(120)
    expect(s.streams!.length).toBeLessThanOrEqual(121)
    expect(Array.from(s.streams!.t.slice(0, 4))).toEqual([0, 1, 2, 3])
    expect(s.streams!.laps).toEqual([])
    expect(validPoints(s.streams!.lat)).toBe(s.streams!.length)
    expect(s.fit!.dynamics).toBeNull()
    expect(roundTrip(activity(), streams(3000), fit(), prefs({ routes: false }, { charts: false }))!.streams).toBeNull()
  })

  it('a route going alone gives no speed away: the same points at any pace', () => {
    // the same 3 km north, a fix a second, at 8 m/s and at 14 m/s
    const at = (speed: number): GarminStreams => {
      const n = Math.round(3000 / speed) + 1
      const col = (f: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => f(i))
      return { ...streams(3000), t: col((i) => i), length: n, hr: null, speed: null, runCadence: null, elevation: null, distance: null, temperature: null, moving: null, lat: col((i) => 40.7 + (Math.min(3000, i * speed) / M_PER_DEG)), lon: col(() => -74) }
    }
    const slow = roundTrip(activity(), at(8), null, prefs({}, { charts: false }))!.streams!
    const fast = roundTrip(activity(), at(14), null, prefs({}, { charts: false }))!.streams!
    expect(slow.length).toBe(fast.length)
    const gaps = (g: GarminStreams) => Array.from({ length: g.length - 1 }, (_, i) => Math.round((g.lat![i + 1]! - g.lat![i]!) * M_PER_DEG))
    expect(new Set(gaps(slow))).toEqual(new Set([25]))
    expect(gaps(fast)).toEqual(gaps(slow))
  })

  it('friends get only the numbers named for them, never the server’s whole list', () => {
    expect(FRIEND_EXTRAS).not.toContain('offsetS')
    for (const k of FRIEND_EXTRAS) expect(EXTRA_NUMBERS).toContain(k)
  })

  it('Show my routes to friends off: the charts go, the track doesn’t', () => {
    const s = roundTrip(activity(), streams(3000), fit(), prefs({ routes: false }))!
    expect(s.streams!.lat).toBeNull()
    expect(s.streams!.lon).toBeNull()
    expect(s.streams!.hr).not.toBeNull()
    expect(s.hidden).toBeNull()
  })

  it('a run’s power goes only with FTP and weight (it’s about weight times speed); a ride’s always', () => {
    const power = (g: GarminStreams) => ({ ...g, power: Float64Array.from({ length: g.length }, () => 240) })
    const f = fit()
    f.laps[0] = { ...f.laps[0]!, avgW: 250, maxW: 400, npW: 255 }
    const runOff = roundTrip(activity({ avgW: 250, npW: 255 }), power(streams(3000)), f, prefs({}, { ftpWeight: false }))!
    expect([runOff.a.avgW, runOff.a.npW, runOff.streams!.power]).toEqual([null, null, null])
    expect(runOff.fit!.laps[0]).toEqual(expect.objectContaining({ avgW: null, maxW: null, npW: null }))
    const runOn = roundTrip(activity({ avgW: 250, npW: 255 }), power(streams(3000)), f, prefs())!
    expect(runOn.a.avgW).toBe(250)
    expect(runOn.streams!.power![5]).toBe(240)
    const rideOff = roundTrip(activity({ sport: 'Ride', group: 'ride', avgW: 250, npW: 255 }), power(streams(3000)), f, prefs({}, { ftpWeight: false }))!
    expect(rideOff.a.avgW).toBe(250)
    expect(rideOff.streams!.power![5]).toBe(240)
    expect(rideOff.fit!.laps[0]!.avgW).toBe(250)
  })

  it('sends only the numbers it knows by name: a field a later server adds never goes by itself', () => {
    const a = activity({ garmin: { ...activity().garmin, startLat: 40.7, startLon: -74, breaths: 31 } as GarminShareInput['garmin'] })
    const sent = garminShareFile(a, null, null, prefs())!.file as { a: { garmin: Record<string, unknown> } }
    expect(sent.a.garmin).not.toHaveProperty('startLat')
    expect(sent.a.garmin).not.toHaveProperty('startLon')
    expect(sent.a.garmin.breaths).toBe(31)
    // heart rate off takes the breathing rate with it, on the row and the session
    const off = roundTrip(a, null, fit(), prefs({}, { heartRate: false }))!
    expect(off.a.garmin.breaths).toBeUndefined()
    expect(off.fit!.sessions[0]!.breaths).toBeNull()
  })

  it('the whole page off: no copy at all', () => {
    expect(garminShareFile(activity(), { streams: streams(3000), fit: fit() }, null, prefs({}, { details: false }))).toBeNull()
  })
})

describe('Hide where I start and finish', () => {
  it('cuts at least the first and last 500 m off the track before it goes up', () => {
    const g = streams(3000)
    const s = roundTrip(activity(), g, null, prefs({ hideEnds: true }))!
    expect(s.hidden).toBe(HIDE_ENDS_M)
    // the samples' other columns stay whole
    expect(s.streams!.hr!.length).toBe(601)
    // nothing of the ends is in what goes up, whatever reads it: a little more than 500 m (the first and last 20 s count
    // as the door too), the middle kept
    const built = garminShareFile(activity(), { streams: g, fit: null }, null, prefs({ hideEnds: true }))!
    const sent = readStreams((built.file as { streams: unknown }).streams)!
    const north = (i: number) => (sent.lat![i]! - 40.7) * M_PER_DEG
    const shown = Array.from({ length: sent.length }, (_, i) => i).filter((i) => !Number.isNaN(sent.lat![i]!))
    expect(Math.min(...shown.map(north))).toBeGreaterThan(500)
    expect(Math.min(...shown.map(north))).toBeLessThan(700)
    expect(Math.max(...shown.map(north))).toBeLessThan(2500)
    expect(Math.max(...shown.map(north))).toBeGreaterThan(2300)
  })

  it('a track under a kilometre goes altogether, exactly 1 km too', () => {
    for (const m of [400, 999, 1000]) {
      const t = hideTrackEnds(streams(m))
      expect([m, t.lat, t.lon]).toEqual([m, null, null])
      const s = roundTrip(activity(), streams(m), null, prefs({ hideEnds: true }))!
      expect(s.streams!.lat).toBeNull()
      expect(s.hidden).toBe(HIDE_ENDS_M)
    }
    expect(validPoints(hideTrackEnds(streams(1800)).lat)).toBeGreaterThan(1)
  })

  /** Every point it keeps is more than 500 m in a straight line from `door`. */
  const awayFrom = (t: { lat: Float64Array | null; lon: Float64Array | null }, door: [number, number]) => {
    const kept = Array.from(t.lat ?? [], (v, i) => [v, t.lon![i]!] as const).filter(([v]) => !Number.isNaN(v))
    return { kept: kept.length, nearest: Math.min(...kept.map(([la, lo]) => Math.hypot((la - door[0]) * M_PER_DEG, (lo - door[1]) * M_PER_DEG * Math.cos((door[0] * Math.PI) / 180)))) }
  }

  it('counts no distance while the watch stands at the door wandering, a few metres or more', () => {
    // two minutes standing still with GPS wander before setting off: the wander mustn't use up the 500 m
    const g = streams(3000, 120)
    const t = hideTrackEnds(g)
    const first = Array.from(t.lat!).findIndex((x) => !Number.isNaN(x))
    expect((g.lat![first]! - 40.7) * M_PER_DEG).toBeGreaterThanOrEqual(499)
    // two fixes 12 m apart, back and forth for 42 s, would use up all 500 m along the track: what's near the door still goes
    const w = streams(3000, 42)
    const lat = Float64Array.from(w.lat!, (v, i) => (i < 42 ? 40.7 + ((i % 2) * 12) / M_PER_DEG : v))
    const r = awayFrom(hideTrackEnds({ ...w, lat }), [40.7, -74])
    expect(r.kept).toBeGreaterThan(100)
    expect(r.nearest).toBeGreaterThan(500)
  })

  it('a cold start’s jump: the door is still hidden', () => {
    // the first fix 300 m east, the next ones at the door, then off north
    const g = streams(3000, 10)
    const lon = Float64Array.from(g.lon!, (v, i) => (i < 2 ? -74 + 300 / (M_PER_DEG * Math.cos((40.7 * Math.PI) / 180)) : v))
    const r = awayFrom(hideTrackEnds({ ...g, lon }), [40.7, -74])
    expect(r.kept).toBeGreaterThan(100)
    expect(r.nearest).toBeGreaterThan(500)
  })

  it('a lap course from the door: never a point near it, lap after lap', () => {
    // a 2 km loop three times round from home, a fix every 5 m
    const n = 1200
    const radius = 2000 / (2 * Math.PI)
    const cosLat = Math.cos((40.7 * Math.PI) / 180)
    const lat = Float64Array.from({ length: n + 1 }, (_, i) => 40.7 + (radius * Math.sin((2 * Math.PI * i * 5) / 2000)) / M_PER_DEG)
    const lon = Float64Array.from({ length: n + 1 }, (_, i) => -74 + (radius * (1 - Math.cos((2 * Math.PI * i * 5) / 2000))) / (M_PER_DEG * cosLat))
    const r = awayFrom(hideTrackEnds({ lat, lon, length: n + 1, t: Float64Array.from({ length: n + 1 }, (_, i) => i) }), [40.7, -74])
    expect(r.kept).toBeGreaterThan(50)
    expect(r.nearest).toBeGreaterThan(500)
  })

  it('with no track, nothing to cut', () => {
    expect(hideTrackEnds({ ...streams(3000), lat: null })).toEqual({ lat: null, lon: null })
    expect(friendStreams({ ...streams(3000), lat: null, lon: null }, prefs({ hideEnds: true })).streams!.lat).toBeNull()
  })
})

describe('the layout friends read', () => {
  it('samples go in the server’s layout and read back as they were', () => {
    const g = streams(3000)
    const back = readStreams(JSON.parse(JSON.stringify(encodeStreams(g))))!
    expect(back.length).toBe(g.length)
    expect(back.start).toBe(START)
    expect(Array.from(back.t)).toEqual(Array.from(g.t))
    for (const k of ['hr', 'speed', 'runCadence', 'elevation', 'distance', 'temperature', 'moving'] as const) {
      // whole numbers at the server's scales: a tenth of a metre, of a degree, a centimetre a second
      Array.from(g[k]!).forEach((v, i) => expect(Math.abs(back[k]![i]! - v)).toBeLessThanOrEqual(0.05 + 1e-9))
    }
    Array.from(g.lat!).forEach((v, i) => expect(back.lat![i]).toBeCloseTo(v, 6))
    expect(back.power).toBeNull()
    expect(back.laps).toEqual([0, 200])
  })

  it('what’s read from the FIT file reads back as it was', () => {
    const f = fit()
    const back = readFitFile(JSON.parse(JSON.stringify(encodeFitFile(f))))!
    expect(back.sessions).toEqual(f.sessions)
    expect(back.laps).toEqual(f.laps)
    expect(back.zones).toEqual(f.zones)
    expect(Array.from(back.dynamics!.t)).toEqual(Array.from(f.dynamics!.t))
    expect(Array.from(back.dynamics!.vr!)).toEqual([7.5, 7.6, 7.4])
    expect(Number.isNaN(back.dynamics!.vo![2]!)).toBe(true)
  })

  it('a copy this build doesn’t read, or a friend’s made-up one, is refused field by field', () => {
    expect(readGarminShare(null)).toBeNull()
    expect(readGarminShare({ v: 2, a: {} })).toBeNull()
    expect(readGarminShare({ v: 1, a: { startedAt: 1, sport: '<script>', movingS: 1 } })).toBeNull()
    const s = readGarminShare({ v: 1, a: { startedAt: 1, sport: 'Run', movingS: 60, device: 'x'.repeat(200), garmin: { kcal: 'lots', vo: 80, offsetS: 3600, files: { streams: 1 } } }, zones: [200, 100, 1, 2, 3], hidden: -5 })!
    expect(s.a.device).toBeNull()
    expect(s.a.garmin).toEqual({ vo: 80 })
    expect(s.zones).toBeNull()
    expect(s.hidden).toBeNull()
    expect(s.streams).toBeNull()
  })
})
