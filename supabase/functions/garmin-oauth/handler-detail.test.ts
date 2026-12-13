import { gunzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { encodeFitActivity } from '../../../src/core/fit/activity'
import type { RideRecord } from '../../../src/core/ride/recorder'
import { hrHistSeconds, hrHistZones, lapsFromStreams, legOf, readFitFile, readHrHist, readStreams } from '../../../src/core/sport/garmin-detail'
import { readGarminSummary } from '../../../src/core/sport/garmin-activity'
import { detailsOf, handle, summaryRow, type Db, type FileStore } from './handler'
import { fitDetail, gzipJson, hrHistOf, samplesDetail, summaryExtras, type ParsedFit } from './handler-detail'

const T0 = 1_797_058_800

/** A run of `n` seconds: heart rate climbing 120 → 179, a lap every 600 s, a 2-minute pause at 1,000 s, and a track. */
function runSamples(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const t = T0 + i + (i >= 1000 ? 120 : 0)
    return {
      startTimeInSeconds: t,
      heartRate: 120 + Math.floor((i / n) * 60),
      speedMetersPerSecond: 3.25,
      stepsPerMinute: 86,
      elevationInMeters: 10 + (i % 100) / 10,
      totalDistanceInMeters: i * 3.25,
      airTemperatureCelcius: 18.5,
      latitudeInDegree: 36.8501 + i * 1e-5,
      longitudeInDegree: -76.2901 - i * 1e-5,
      movingDurationInSeconds: i,
    }
  })
}

const unzip = (b: Uint8Array) => JSON.parse(strFromU8(gunzipSync(b))) as unknown

describe('the summary’s other numbers', () => {
  it('keeps calories, speed and pace, cadence, steps, lengths, the climbing lost and the clock, never where it started', () => {
    const a = {
      startTimeOffsetInSeconds: -18_000,
      activeKilocalories: 448,
      averageSpeedInMetersPerSecond: 2.889,
      maxSpeedInMetersPerSecond: 4.152,
      averagePaceInMinutesPerKilometer: 5.77,
      maxPaceInMinutesPerKilometer: 4.01,
      averageBikeCadenceInRoundsPerMinute: 88.4,
      maxBikeCadenceInRoundsPerMinute: 120,
      averageRunCadenceInStepsPerMinute: 84,
      maxRunCadenceInStepsPerMinute: 106,
      averageSwimCadenceInStrokesPerMinute: 30,
      steps: 5022,
      numberOfActiveLengths: 40,
      totalElevationLossInMeters: 22,
      startingLatitudeInDegree: 51.053232522681355,
      startingLongitudeInDegree: -114.06880217604339,
      isWebUpload: false,
      // a disability-related detail, left out as it is from health
      pushes: 900,
      averagePushCadenceInPushesPerMinute: 60,
      maxPushCadenceInPushesPerMinute: 70,
    }
    expect(summaryExtras(a)).toEqual({
      offsetS: -18_000,
      kcal: 448,
      avgSpeed: 2.889,
      maxSpeed: 4.152,
      avgPace: 5.77,
      maxPace: 4.01,
      avgBikeCad: 88.4,
      maxBikeCad: 120,
      avgRunCad: 84,
      maxRunCad: 106,
      avgSwimCad: 30,
      steps: 5022,
      lengths: 40,
      lossM: 22,
    })
  })

  it('leaves out what can’t be: a negative calorie count, a speed of light', () => {
    expect(summaryExtras({ activeKilocalories: -5, maxSpeedInMetersPerSecond: 3e8, steps: 10 })).toEqual({ steps: 10 })
  })

  it('reads back on the device, with no position on the row', () => {
    const row = summaryRow({ activityId: 5, activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60, activeKilocalories: 300, startingLatitudeInDegree: 51.05, startingLongitudeInDegree: -114.07, steps: 100 })!
    expect(JSON.stringify(row)).not.toContain('51.05')
    expect(readGarminSummary(row)!.extras).toEqual({ kcal: 300, steps: 100 })
  })
})

describe('the seconds at each heart rate', () => {
  it('counts every second each heart rate held, a pause counting only its own second', () => {
    const h = hrHistOf([
      { t: 0, hr: 140 },
      { t: 3, hr: 141 },
      { t: 4, hr: 140 },
      // a 60 s pause: 140 holds one second
      { t: 64, hr: 160 },
    ])
    expect(h).toEqual({ lo: 140, s: [4, 1, ...new Array(18).fill(0), 1] })
  })

  it('reads back, and divides into whatever zones the rider has', () => {
    const h = readHrHist(hrHistOf(Array.from({ length: 600 }, (_, i) => ({ t: i, hr: 100 + Math.floor(i / 10) }))))!
    expect(hrHistSeconds(h)).toBe(600)
    // two zones split at 130 bpm: 100–129 is 300 s, 130–159 is 300 s
    expect(hrHistZones(h, (bpm) => (bpm < 130 ? 0 : 1), 2)).toEqual([300, 300])
    // five zones; a heart rate past the last goes in the last
    expect(hrHistZones(h, (bpm) => Math.floor((bpm - 100) / 10), 5)).toEqual([100, 100, 100, 100, 200])
  })

  it('refuses one that doesn’t make sense', () => {
    expect(readHrHist({ lo: 0, s: [1] })).toBeNull()
    expect(readHrHist({ lo: 240, s: new Array(20).fill(1) })).toBeNull()
    expect(readHrHist({ lo: 100, s: [1, -1] })).toBeNull()
    expect(readHrHist({ lo: 100, s: [] })).toBeNull()
  })
})

describe('the samples’ file', () => {
  it('round-trips every column, the pause and the laps, and comes out small', async () => {
    const samples = runSamples(3600)
    const laps = [0, 600, 1200, 1800, 2400, 3000].map((x) => ({ startTimeInSeconds: T0 + x + (x >= 1000 ? 120 : 0) }))
    const got = samplesDetail(samples, laps, T0)
    expect(got.lapCount).toBe(6)
    const gz = await gzipJson(got.streams)
    // an hour of eight columns and a track, gzipped
    expect(gz.length).toBeLessThan(40_000)
    const g = readStreams(unzip(gz))!
    expect(g.length).toBe(3600)
    expect(g.start).toBe(T0)
    expect(g.t[999]).toBe(999)
    expect(g.t[1000]).toBe(1120)
    expect(g.hr![3599]).toBe(179)
    expect(g.speed![10]).toBeCloseTo(3.25)
    expect(g.runCadence![0]).toBe(86)
    expect(g.elevation![55]).toBeCloseTo(15.5)
    expect(g.distance![3599]).toBeCloseTo(3599 * 3.25, 0)
    expect(g.temperature![7]).toBeCloseTo(18.5)
    expect(g.lat![3599]).toBeCloseTo(36.8501 + 3599e-5, 6)
    expect(g.lon![3599]).toBeCloseTo(-76.2901 - 3599e-5, 6)
    expect(g.moving![3599]).toBe(3599)
    expect(g.power).toBeNull()
    expect(g.laps).toEqual([0, 600, 1320, 1920, 2520, 3120])
    const l = lapsFromStreams(g)
    expect(l).toHaveLength(6)
    expect(l[0]).toMatchObject({ start: 0, elapsedS: 600, movingS: 600, avgHr: 125 })
    expect(l[0]!.distM).toBeCloseTo(1950, 0)
    // the pause is in the second lap's time, not its moving time
    expect(l[1]).toMatchObject({ elapsedS: 720, movingS: 600 })
  })

  it('keeps a missing value missing, a lost fix out of the track, and the right value after a gap in a column of changes', () => {
    const samples = [
      { startTimeInSeconds: T0, heartRate: 100, latitudeInDegree: 10, longitudeInDegree: 20, totalDistanceInMeters: 0 },
      { startTimeInSeconds: T0 + 1, latitudeInDegree: 0, longitudeInDegree: 0 },
      { startTimeInSeconds: T0 + 2, heartRate: 102, latitudeInDegree: 10.00002, longitudeInDegree: 20.00003, totalDistanceInMeters: 7.5 },
    ]
    const g = readStreams(JSON.parse(JSON.stringify(samplesDetail(samples, [], T0).streams)))!
    expect(Array.from(g.hr!)).toEqual([100, Number.NaN, 102])
    expect(Number.isNaN(g.lat![1]!)).toBe(true)
    expect(g.lat![2]).toBeCloseTo(10.00002, 6)
    expect(g.distance![2]).toBeCloseTo(7.5)
  })

  it('has no file for an activity without samples', () => {
    expect(samplesDetail([], [], T0)).toEqual({ hrHist: null, streams: null, lapCount: null })
  })

  it('refuses a file of a layout it doesn’t know, or with a column the wrong length', () => {
    const f = samplesDetail(runSamples(10), [], T0).streams!
    expect(readStreams({ ...f, v: 2 })).toBeNull()
    expect(readStreams({ ...f, hr: [1, 2] })!.hr).toBeNull()
  })

  it('keeps the row small: the whole row with every number at its longest stays well under the 8 KB the database takes', () => {
    const samples = Array.from({ length: 220 }, (_, i) => ({ startTimeInSeconds: T0 + i * 5, heartRate: 30 + i, movingDurationInSeconds: i * 5, powerInWatts: 999 }))
    const huge = { activityId: '12345678901234567890', activityType: 'OPEN_WATER_SWIMMING', activityName: 'x'.repeat(200), startTimeInSeconds: T0, durationInSeconds: 99_999.999, deviceName: 'd'.repeat(100), parentSummaryId: '98765432109876543210', isParent: true, manual: true }
    for (const k of ['averageSpeedInMetersPerSecond', 'maxSpeedInMetersPerSecond', 'averagePaceInMinutesPerKilometer', 'maxPaceInMinutesPerKilometer', 'averageBikeCadenceInRoundsPerMinute', 'maxBikeCadenceInRoundsPerMinute', 'averageRunCadenceInStepsPerMinute', 'maxRunCadenceInStepsPerMinute', 'averageSwimCadenceInStrokesPerMinute', 'distanceInMeters', 'totalElevationGainInMeters', 'totalElevationLossInMeters', 'averageHeartRateInBeatsPerMinute', 'maxHeartRateInBeatsPerMinute'])
      (huge as Record<string, unknown>)[k] = 99.123456789
    const row = detailsOf({ summaryId: '1-detail', activityId: huge.activityId, summary: { ...huge, startingLatitudeInDegree: -89.123456789, startingLongitudeInDegree: -179.123456789, activeKilocalories: 99_999, steps: 1_999_999, numberOfActiveLengths: 19_999, startTimeOffsetInSeconds: -86_400 }, samples, laps: Array.from({ length: 3000 }, (_, i) => ({ startTimeInSeconds: T0 + i })) })!.row
    const fit = fitDetail({ sessions: [{ start_time: new Date(T0 * 1000), sport: 'swimming', sub_sport: 'open_water', total_elapsed_time: 99_999, total_training_effect: 4.95, total_anaerobic_training_effect: 4.95, training_load_peak: 9999.9, avg_vertical_oscillation: 499.99, avg_stance_time: 1999.9, avg_stance_time_balance: 99.99, avg_vertical_ratio: 99.99, avg_step_length: 4999, pool_length: 999.99, total_cycles: 999_999, avg_stroke_distance: 19.99, swim_stroke: 'individual_medley', left_right_balance: 0x8000 | 4999, avg_temperature: -59.99, max_temperature: -59.99, min_temperature: -59.99, enhanced_avg_respiration_rate: 99.99, est_sweat_loss: 29_999, workout_rpe: 99, workout_feel: 100 }] })!
    const all = { ...row, ...fit.sessions.map((s) => ({ ...s, fit: 1 }))[0], detail: 1, fitParent: 1 }
    expect(new TextEncoder().encode(JSON.stringify(all)).length).toBeLessThan(4096)
  })
})

describe('the FIT file', () => {
  /** A CrankHog-written ride FIT: two laps, power, heart rate and a track, read as the server reads Garmin's. */
  async function rideFit(): Promise<ParsedFit> {
    const n = 1200
    const records: RideRecord[] = Array.from({ length: n }, (_, i) => ({ t: i, ts: (T0 + i) * 1000, power: i < 600 ? 200 : 300, cadence: 90, hr: i < 600 ? 130 : 160, speed: 9, distance: i * 9, altitude: 100, grade: 0, targetW: null, lrBalance: null, coreTemp: null, skinTemp: null, smo2: null, lap: i < 600 ? 0 : 1, rr: [], lat: 45 + i * 1e-5, lon: -122 }))
    const lap = (startIndex: number, endIndex: number, w: number, hr: number) => ({ startIndex, endIndex, avgPower: w, maxPower: w, np: w, avgHr: hr, maxHr: hr, avgCadence: 90, maxCadence: 90, distanceM: 600 * 9, kj: w * 0.6 })
    const bytes = encodeFitActivity({ records, laps: [lap(0, 599, 200, 130), lap(600, 1199, 300, 160)], session: { avgPower: 250, maxPower: 300, np: 260, tss: 30, intensityFactor: 0.8, kj: 300, avgHr: 145, maxHr: 160, avgCadence: 90, maxCadence: 90, avgSpeed: 9, maxSpeed: 9, totalAscentM: 0, thresholdPowerW: 300 }, utcOffsetMin: 0, softwareVersion: 1, serialNumber: 1 })
    const { default: FitParser } = await import('fit-file-parser')
    return (await new FitParser({ mode: 'list', force: true }).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) as unknown as ParsedFit
  }

  it('reads a real file’s session and laps, through fit-file-parser, and round-trips them', async () => {
    const got = fitDetail(await rideFit())!
    expect(got.sessions).toHaveLength(1)
    // CrankHog's writer stamps each second at its end, so the session starts the second before the first record
    const t0 = got.sessions[0]!.start
    expect(Math.abs(t0 - T0)).toBeLessThanOrEqual(1)
    expect(got.sessions[0]!.sport).toBe('cycling')
    const back = readFitFile(unzip(await gzipJson(got.file)))!
    expect(back.sessions[0]!.start).toBe(t0)
    expect(back.laps.map((l) => [l.start - t0, l.avgW, l.avgHr])).toEqual([
      [0, 200, 130],
      [600, 300, 160],
    ])
    // a ride under 24 hours carries no streams: its samples come with the details
    expect(back.streams).toBeNull()
  })

  it('keeps running dynamics, pool lengths, Garmin’s zones and the watch’s effort question', () => {
    const start = new Date(T0 * 1000)
    const fit: ParsedFit = {
      sessions: [{ start_time: start, sport: 'running', total_elapsed_time: 3600, total_training_effect: 3.4, total_anaerobic_training_effect: 1.2, training_load_peak: 142.6, avg_vertical_oscillation: 85.3, avg_stance_time: 251.2, avg_stance_time_balance: 49.6, avg_vertical_ratio: 7.9, avg_step_length: 1234, avg_temperature: 21, workout_rpe: 70, workout_feel: 75, est_sweat_loss: 640 }],
      laps: [{ start_time: start, total_elapsed_time: 3600, total_timer_time: 3500, total_distance: 10_000, avg_heart_rate: 150, intensity: 'active', lap_trigger: 'distance', avg_vertical_oscillation: 85, avg_stance_time: 250, avg_step_length: 1230 }],
      records: Array.from({ length: 3 }, (_, i) => ({ timestamp: new Date((T0 + i) * 1000), vertical_oscillation: 80 + i, stance_time: 250, step_length: 1200, vertical_ratio: 7.5 })),
      time_in_zone: [
        { reference_mesg: 'session', reference_index: 0, time_in_hr_zone: [60, 600, 1800, 900, 240, 0], hr_zone_high_boundary: [101, 119, 139, 163, 179, 199], max_heart_rate: 199, threshold_heart_rate: 177 },
        // a lap's zones aren't kept
        { reference_mesg: 'lap', reference_index: 0, time_in_hr_zone: [1, 2, 3] },
      ],
    }
    const got = fitDetail(fit)!
    expect(got.sessions[0]).toMatchObject({ te: 3.4, teAn: 1.2, garminLoad: 143, vo: 85.3, gct: 251, gctBal: 49.6, vr: 7.9, stride: 1.23, avgTemp: 21, rpe: 7, feel: 75, sweatMl: 640 })
    const back = readFitFile(JSON.parse(JSON.stringify(got.file)))!
    // Garmin's zone times and edges, never the watch's own heart-rate settings that come with them
    expect(back.zones).toEqual([{ session: 0, hrS: [60, 600, 1800, 900, 240, 0], hrTop: [101, 119, 139, 163, 179, 199], pwS: null, pwTop: null }])
    expect(JSON.stringify(got.file)).not.toContain('177')
    expect(back.laps[0]).toMatchObject({ distM: 10_000, kind: 'active', trigger: 'distance', vo: 85, gct: 250, stride: 1.23 })
    expect(Array.from(back.dynamics!.vo!)).toEqual([80, 81, 82])
    expect(Array.from(back.dynamics!.stride!)).toEqual([120, 120, 120])
    expect(back.dynamics!.vr![0]).toBeCloseTo(7.5)

    const swim = fitDetail({
      sessions: [{ start_time: start, sport: 'swimming', sub_sport: 'lap_swimming', pool_length: 25, total_cycles: 640, avg_stroke_distance: 1.6, swim_stroke: 'freestyle' }],
      lengths: [
        { start_time: start, total_elapsed_time: 22.5, total_timer_time: 22.5, total_strokes: 16, swim_stroke: 'freestyle', length_type: 'active', avg_swimming_cadence: 42 },
        { start_time: new Date((T0 + 23) * 1000), total_elapsed_time: 30, length_type: 'idle' },
      ],
    })!
    expect(swim.sessions[0]).toMatchObject({ poolM: 25, strokes: 640, strokeM: 1.6, stroke: 'freestyle' })
    expect(readFitFile(swim.file)!.lengths.map((l) => [l.start - T0, l.strokes, l.active])).toEqual([
      [0, 16, true],
      [23, null, false],
    ])
  })

  it('gives a multisport leg its own session, laps and lengths from the parent’s file', () => {
    const at = (s: number) => new Date((T0 + s) * 1000)
    const file = readFitFile(
      fitDetail({
        sessions: [
          { start_time: at(0), sport: 'swimming', total_elapsed_time: 1800, total_training_effect: 2.1 },
          { start_time: at(1900), sport: 'cycling', total_elapsed_time: 9000, total_training_effect: 3.9 },
          { start_time: at(11_000), sport: 'running', total_elapsed_time: 5400, total_training_effect: 4.2 },
        ],
        laps: [{ start_time: at(0) }, { start_time: at(1900) }, { start_time: at(6000) }, { start_time: at(11_000) }],
        lengths: [{ start_time: at(10) }],
      })!.file,
    )!
    const bike = legOf(file, T0 + 1890)!
    expect(bike.sessions.map((s) => s.te)).toEqual([3.9])
    expect(bike.laps.map((l) => l.start - T0)).toEqual([1900, 6000])
    expect(bike.lengths).toEqual([])
    expect(legOf(file, T0 + 1)!.lengths).toHaveLength(1)
    expect(legOf(file, T0 + 50_000)).toBeNull()
  })

  it('carries the whole recording for an activity past 24 hours, Garmin sending no samples for those', () => {
    const records = Array.from({ length: 4 }, (_, i) => ({ timestamp: new Date((T0 + i) * 1000), heart_rate: 120 + i, cadence: 85, enhanced_speed: 3, distance: i * 3, position_lat: 45 + i * 1e-5, position_long: -122 }))
    const got = fitDetail({ sessions: [{ start_time: new Date(T0 * 1000), sport: 'running', total_elapsed_time: 30 * 3600 }], records })!
    const back = readFitFile(JSON.parse(JSON.stringify(got.file)))!
    expect(Array.from(back.streams!.hr!)).toEqual([120, 121, 122, 123])
    // FIT keeps a run's cadence in strides a minute
    expect(back.streams!.runCadence![0]).toBe(170)
    expect(back.streams!.lat![3]).toBeCloseTo(45.00003, 6)
  })

  it('reads nothing from a file without a session', () => {
    expect(fitDetail({ records: [] })).toBeNull()
  })
})

describe('the webhook', () => {
  const SECRET = 'w'.repeat(40)
  const app = { clientId: 'client-1', clientSecret: 'the-secret', callbackUrl: 'https://fn.test/garmin-oauth/callback', doneUrl: 'https://crankhog.test/garmin/', webhookSecret: SECRET }
  const UID = '11111111-1111-1111-1111-111111111111'
  const ALL = ['ACTIVITY_EXPORT', 'HEALTH_EXPORT']
  const NOW = (T0 + 86_400) * 1000
  const tokens = [{ garmin_user_id: 'g1', access: 'a1', refresh: 'r1', access_expires_at: new Date(NOW + 3_600_000).toISOString(), refresh_expires_at: null }]

  function fakeDb(answers: Record<string, unknown> = {}) {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    const db: Db = {
      async rpc<T>(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args })
        const a = answers[fn] ?? (fn === 'garmin_links_of' ? [{ garmin_user_id: 'g1', user_id: UID, permissions: ALL, connected_at: '2026-12-01T00:00:00Z' }] : fn === 'garmin_tokens' ? tokens : null)
        return (typeof a === 'function' ? (a as (x: Record<string, unknown>) => unknown)(args) : a) as T
      },
      async user() {
        return null
      },
    }
    return { db, calls }
  }
  function store() {
    const bytes = new Map<string, Uint8Array>()
    const removed: string[] = []
    const files: FileStore = {
      put: async (path, b) => void bytes.set(path, b),
      list: async () => [],
      remove: async (paths) => void removed.push(...paths),
    }
    return { files, bytes, removed }
  }
  const push = (body: unknown) => new Request(`https://fn.test/garmin-oauth/webhook/${SECRET}`, { method: 'POST', body: JSON.stringify(body), headers: { 'garmin-client-id': 'client-1' } })
  const putRows = (calls: { fn: string; args: Record<string, unknown> }[]) => calls.filter((c) => c.fn === 'garmin_put_activities').flatMap((c) => c.args.p_rows as Record<string, unknown>[])

  it('keeps an activity’s samples in the rider’s storage, listed first, and its row says so with the seconds at each heart rate', async () => {
    const s = store()
    const { db, calls } = fakeDb()
    const details = { userId: 'g1', summaryId: '77-detail', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 3720 }, samples: runSamples(3600), laps: [{ startTimeInSeconds: T0 }, { startTimeInSeconds: T0 + 600 }] }
    expect((await handle(push({ activityDetails: [details] }), { app, db, files: s.files, now: () => NOW })).status).toBe(200)
    const path = `${UID}/garmin/detail/77.json.gz`
    expect([...s.bytes.keys()]).toEqual([path])
    expect(calls.findIndex((c) => c.fn === 'garmin_detail_kept')).toBeLessThan(calls.findIndex((c) => c.fn === 'garmin_put_activities'))
    expect(calls.find((c) => c.fn === 'garmin_detail_kept')!.args).toEqual({ p_user: UID, p_path: path })
    const [row] = putRows(calls)
    expect(row).toMatchObject({ activityId: '77', detail: 1, lapCount: 2 })
    expect(hrHistSeconds(readHrHist(row!.hrHist)!)).toBe(3600)
    // no position on the row: the track is in the file
    expect(JSON.stringify(row)).not.toContain('36.85')
    expect(readStreams(unzip(s.bytes.get(path)!))!.length).toBe(3600)
  })

  it('stores no file, and says none, with a database too old to list it', async () => {
    const s = store()
    const { db, calls } = fakeDb({
      garmin_detail_kept: () => {
        throw new Error('no such function')
      },
    })
    await handle(push({ activityDetails: [{ userId: 'g1', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60 }, samples: runSamples(60) }] }), { app, db, files: s.files })
    expect(s.bytes.size).toBe(0)
    expect(putRows(calls)[0]!.detail).toBeUndefined()
    expect(putRows(calls)[0]!.hrHist).toBeDefined()
  })

  it('takes the file away again when the rider disconnected while it was stored', async () => {
    const s = store()
    let looks = 0
    const { db, calls } = fakeDb({ garmin_links_of: () => (looks++ === 0 ? [{ garmin_user_id: 'g1', user_id: UID, permissions: ALL, connected_at: '2026-12-01T00:00:00Z' }] : []) })
    await handle(push({ activityDetails: [{ userId: 'g1', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60 }, samples: runSamples(60) }] }), { app, db, files: s.files })
    expect(s.removed).toEqual([`${UID}/garmin/detail/77.json.gz`])
    expect(putRows(calls)[0]!.detail).toBeUndefined()
  })

  it('reads a run’s FIT file once: its numbers onto the row, its laps and dynamics into a file of their own', async () => {
    const s = store()
    const { db, calls } = fakeDb()
    const decoded: ParsedFit = { sessions: [{ start_time: new Date(T0 * 1000), sport: 'running', total_elapsed_time: 3600, total_training_effect: 3.4, total_anaerobic_training_effect: 0.8, training_load_peak: 120, avg_vertical_oscillation: 85 }], laps: [{ start_time: new Date(T0 * 1000), total_distance: 10_000 }] }
    const fetchImpl = (async () => new Response(new Uint8Array([1, 2, 3]))) as typeof fetch
    const file = { userId: 'g1', summaryId: '9-file', activityId: 9, fileType: 'FIT', activityType: 'RUNNING', startTimeInSeconds: T0, callbackURL: 'https://apis.garmin.com/wellness-api/rest/activityFile?id=9', manual: false }
    await handle(push({ activityFiles: [file] }), { app, db, files: s.files, fetch: fetchImpl, now: () => NOW, decodeFit: async () => decoded })
    expect([...s.bytes.keys()]).toEqual([`${UID}/garmin/9.fit`, `${UID}/garmin/detail/9.fit.json.gz`])
    expect(calls.find((c) => c.fn === 'garmin_detail_kept')!.args).toEqual({ p_user: UID, p_path: `${UID}/garmin/detail/9.fit.json.gz` })
    expect(putRows(calls)).toEqual([{ activityId: '9', start: T0, te: 3.4, teAn: 0.8, garminLoad: 120, vo: 85, fit: 1 }])
    expect(readFitFile(unzip(s.bytes.get(`${UID}/garmin/detail/9.fit.json.gz`)!))!.laps[0]!.distM).toBe(10_000)
    // and the device reads Training Effect off the row
    expect(readGarminSummary({ ...putRows(calls)[0], type: 'RUNNING', durationS: 3600 })).toMatchObject({ te: 3.4, teAn: 0.8, garminLoad: 120, extras: { vo: 85, files: { fit: 1 } } })
  })

  it('keeps a file that won’t read, and a file too big to read in time, unread', async () => {
    const s = store()
    const { db, calls } = fakeDb()
    const fetchImpl = (async () => new Response(new Uint8Array(13_000_000))) as typeof fetch
    let reads = 0
    const decodeFit = async () => {
      reads++
      throw new Error('not a FIT')
    }
    const file = { userId: 'g1', summaryId: '9-file', activityId: 9, fileType: 'FIT', activityType: 'RUNNING', startTimeInSeconds: T0, callbackURL: 'https://apis.garmin.com/f?id=9', manual: false }
    await handle(push({ activityFiles: [file] }), { app, db, files: s.files, fetch: fetchImpl, now: () => NOW, decodeFit })
    expect([...s.bytes.keys()]).toEqual([`${UID}/garmin/9.fit`])
    expect(reads).toBe(0)
    const small = (async () => new Response(new Uint8Array([1]))) as typeof fetch
    await handle(push({ activityFiles: [file] }), { app, db, files: s.files, fetch: small, now: () => NOW, decodeFit })
    expect(reads).toBe(1)
    expect(putRows(calls)).toEqual([])
  })

  it('gives each multisport leg already here the numbers of its own session in the parent’s file', async () => {
    const s = store()
    const at = (x: number) => new Date((T0 + x) * 1000)
    const { db, calls } = fakeDb({
      garmin_legs_of: [
        { activity_id: '101', start: T0 + 5 },
        { activity_id: '102', start: T0 + 1900 },
        { activity_id: '103', start: T0 + 99_000 },
      ],
    })
    const decoded: ParsedFit = {
      sessions: [
        { start_time: at(0), sport: 'swimming', total_elapsed_time: 1800, total_training_effect: 2.1 },
        { start_time: at(1900), sport: 'cycling', total_elapsed_time: 9000, total_training_effect: 3.9 },
      ],
    }
    const file = { userId: 'g1', summaryId: '100-file', activityId: 100, fileType: 'FIT', activityType: 'MULTI_SPORT', startTimeInSeconds: T0, callbackURL: 'https://apis.garmin.com/f?id=100', manual: false }
    await handle(push({ activityFiles: [file] }), { app, db, files: s.files, fetch: (async () => new Response(new Uint8Array([1]))) as typeof fetch, now: () => NOW, decodeFit: async () => decoded })
    expect(calls.find((c) => c.fn === 'garmin_legs_of')!.args).toEqual({ p_garmin_user: 'g1', p_parent: '100' })
    expect(putRows(calls)).toEqual([
      { activityId: '100', start: T0, fit: 1 },
      { activityId: '101', start: T0 + 5, te: 2.1, fitParent: 1 },
      { activityId: '102', start: T0 + 1900, te: 3.9, fitParent: 1 },
    ])
  })

  // the review: a November run renamed after connecting today came again with its track, stored with no row to say so
  it('stores nothing of an activity from before the rider connected: no samples, no FIT file', async () => {
    const s = store()
    const later = [{ garmin_user_id: 'g1', user_id: UID, permissions: ALL, connected_at: new Date((T0 + 3600) * 1000).toISOString() }]
    const { db, calls } = fakeDb({ garmin_links_of: later })
    let reads = 0
    const decodeFit = async () => {
      reads++
      return {}
    }
    const details = { userId: 'g1', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60 }, samples: runSamples(60) }
    const file = { userId: 'g1', summaryId: '77-file', activityId: 77, fileType: 'FIT', activityType: 'RUNNING', startTimeInSeconds: T0, callbackURL: 'https://apis.garmin.com/f?id=77', manual: false }
    const fetchImpl = (async () => new Response(new Uint8Array([1]))) as typeof fetch
    await handle(push({ activityDetails: [details], activityFiles: [file] }), { app, db, files: s.files, fetch: fetchImpl, now: () => NOW, decodeFit })
    expect(s.bytes.size).toBe(0)
    expect(reads).toBe(0)
    expect(calls.map((c) => c.fn)).not.toContain('garmin_detail_kept')
    // its row still goes to the database, which refuses it as from before the connection
    expect(putRows(calls)[0]!.detail).toBeUndefined()
  })

  // the review: fail closed, should a look-up ever leave the connection's time out
  it('stores nothing at all when it can’t tell when the rider connected', async () => {
    const s = store()
    const { db, calls } = fakeDb({ garmin_links_of: [{ garmin_user_id: 'g1', user_id: UID, permissions: ALL }] })
    const details = { userId: 'g1', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60 }, samples: runSamples(60) }
    const file = { userId: 'g1', summaryId: '77-file', activityId: 77, fileType: 'FIT', activityType: 'RUNNING', startTimeInSeconds: T0, callbackURL: 'https://apis.garmin.com/f?id=77', manual: false }
    await handle(push({ activityDetails: [details], activityFiles: [file] }), { app, db, files: s.files, fetch: (async () => new Response(new Uint8Array([1]))) as typeof fetch, now: () => NOW, decodeFit: async () => ({}) })
    expect(s.bytes.size).toBe(0)
    expect(calls.map((c) => c.fn)).not.toContain('garmin_detail_kept')
    expect(calls.map((c) => c.fn)).not.toContain('garmin_file_kept')
  })

  // the review: a storage failure took the push's summaries with it, and Garmin doesn't send them again
  it('keeps a push’s summaries when storing their samples fails', async () => {
    const files: FileStore = {
      put: async () => undefined,
      list: async () => [],
      remove: async () => {
        throw new Error('storage down')
      },
    }
    let looks = 0
    const { db, calls } = fakeDb({ garmin_links_of: () => (looks++ === 0 ? [{ garmin_user_id: 'g1', user_id: UID, permissions: ALL }] : []) })
    await handle(push({ activityDetails: [{ userId: 'g1', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60 }, samples: runSamples(60) }] }), { app, db, files })
    expect(putRows(calls).map((r) => r.activityId)).toEqual(['77'])
  })

  it('leaves a detail file listed when Storage refuses it, a copy stored before may still be there', async () => {
    const files: FileStore = {
      put: async () => {
        throw new Error('storage down')
      },
      list: async () => [],
      remove: async () => undefined,
    }
    const { db, calls } = fakeDb()
    await handle(push({ activityDetails: [{ userId: 'g1', activityId: 77, summary: { activityType: 'RUNNING', startTimeInSeconds: T0, durationInSeconds: 60 }, samples: runSamples(60) }] }), { app, db, files })
    expect(calls.map((c) => c.fn)).toContain('garmin_detail_kept')
    expect(calls.map((c) => c.fn)).not.toContain('garmin_files_gone')
    expect(putRows(calls)[0]!.detail).toBeUndefined()
  })

  // the review: four riders' week of files read side by side could run the function past its CPU time
  it('reads one FIT file at a time, none over 5 MB, and only so many bytes a push; the rest are kept unread', async () => {
    const s = store()
    const riders = ['g1', 'g2', 'g3']
    const { db } = fakeDb({
      garmin_links_of: (a: Record<string, unknown>) => (a.p_garmin_users as string[]).filter((g) => riders.includes(g)).map((g) => ({ garmin_user_id: g, user_id: `${riders.indexOf(g) + 1}`.repeat(8) + UID.slice(8), permissions: ALL, connected_at: '2026-12-01T00:00:00Z' })),
    })
    let reading = 0
    let most = 0
    const sizes: number[] = []
    const decodeFit = async (b: Uint8Array) => {
      reading++
      most = Math.max(most, reading)
      sizes.push(b.length)
      await new Promise((r) => setTimeout(r, 5))
      reading--
      return { sessions: [{ start_time: new Date(T0 * 1000), sport: 'running', total_training_effect: 3 }] }
    }
    // each rider sends three 3 MB files and one 6 MB one: 12 MB a push is read, the 6 MB ones never
    const sizeOf = (id: number) => (id % 4 === 3 ? 6_000_000 : 3_000_000)
    const fetchImpl = (async (u: string) => new Response(new Uint8Array(sizeOf(Number(new URL(u).searchParams.get('id')))))) as typeof fetch
    const fileList = riders.flatMap((g, r) => [0, 1, 2, 3].map((k) => ({ userId: g, summaryId: `${r * 4 + k}-file`, activityId: r * 4 + k, fileType: 'FIT', activityType: 'RUNNING', startTimeInSeconds: T0, callbackURL: `https://apis.garmin.com/f?id=${r * 4 + k}`, manual: false })))
    await handle(push({ activityFiles: fileList }), { app, db, files: s.files, fetch: fetchImpl, now: () => NOW, decodeFit })
    expect(most).toBe(1)
    expect(sizes.every((x) => x <= 5_000_000)).toBe(true)
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(12_000_000)
    // every file kept while connected, read or not
    expect([...s.bytes.keys()].filter((p) => p.endsWith('.fit'))).toHaveLength(12)
  })
})
