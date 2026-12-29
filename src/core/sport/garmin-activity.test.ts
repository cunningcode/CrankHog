import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ON_THE_SPOT, garminCredit, garminDataLine, garminHrLoad, garminSport, planGarminSync, readGarminSummary, sweepGarminRows, type GarminSummary, type StoredForGarmin } from './garmin-activity'
import { planIntervalsSync, type IcuActivity, type StoredActivityRef } from './intervals-activity'

const t = (h: number, m = 0) => Date.UTC(2026, 11, 12, h, m)
const s = (ms: number) => ms / 1000

const g = (activityId: string, at: number, extra: Partial<GarminSummary> = {}): GarminSummary => ({
  activityId,
  type: 'RUNNING',
  name: 'Norfolk Running',
  start: s(at),
  durationS: 2500,
  movingS: 2400,
  distanceM: 8000,
  avgHr: 150.4,
  maxHr: 171.6,
  hrSq: null,
  climbM: 40.4,
  device: 'Forerunner 965',
  manual: false,
  avgW: null,
  npW: null,
  parent: false,
  ...extra,
})

const plan = (fetched: GarminSummary[], existing: StoredForGarmin[] = [], rides: { startedAt: number; movingS?: number }[] = [], hidden: string[] = [], lthr: number | null = 165) =>
  planGarminSync({ fetched, existing, rides, hidden: new Set(hidden), lthr })

const icuRow = (id: string, at: number, extra: Partial<StoredForGarmin> = {}): StoredForGarmin => ({
  id: `icu-${id}`,
  startedAt: at,
  sport: 'Run',
  group: 'run',
  source: 'intervals',
  externalId: id,
  movingS: 2400,
  icuLoad: 52,
  ...extra,
})

describe('garminSport', () => {
  it('stores Garmin types under intervals.icu’s names, so everything reading synced activities reads them alike', () => {
    expect(garminSport('ROAD_BIKING')).toEqual({ sport: 'Ride', group: 'ride', indoor: false })
    expect(garminSport('INDOOR_CYCLING')).toEqual({ sport: 'VirtualRide', group: 'ride', indoor: true })
    expect(garminSport('TRAIL_RUNNING')).toEqual({ sport: 'TrailRun', group: 'run', indoor: false })
    expect(garminSport('OPEN_WATER_SWIMMING')).toEqual({ sport: 'OpenWaterSwim', group: 'swim', indoor: false })
    expect(garminSport('LAP_SWIMMING').group).toBe('swim')
    expect(garminSport('SQUASH')).toEqual({ sport: 'Squash', group: 'other', indoor: false })
    // one CrankHog has no name for reads as itself
    expect(garminSport('ROCK_CLIMBING')).toEqual({ sport: 'RockClimbing', group: 'other', indoor: false })
    expect(garminSport('KAYAKING_V2').sport).toBe('Kayaking')
  })
})

describe('how long an activity counts for', () => {
  // Ray, December 2026: Garmin's strength sessions added 0 minutes to the calendar's week
  it('gives a strength session its time when Garmin says it moved for 0 s, and its load with it', () => {
    const row = plan([g('1', t(7), { type: 'STRENGTH_TRAINING', durationS: 3600, movingS: 0, distanceM: null, avgHr: 165 })]).put[0]!
    expect(row).toMatchObject({ group: 'other', movingS: 3600, hrLoad: 100 })
  })
  it('gives an indoor ride with no speed sensor its time', () => {
    expect(plan([g('1', t(7), { type: 'INDOOR_CYCLING', durationS: 1258, movingS: 0 })]).put[0]!.movingS).toBe(1258)
  })
  it('counts the timer for what’s done on the spot, and moving time everywhere else', () => {
    expect(plan([g('1', t(7), { type: 'PICKLEBALL', durationS: 2770, movingS: 135 })]).put[0]!.movingS).toBe(2770)
    expect(plan([g('1', t(7), { type: 'HIKING', durationS: 7533, movingS: 5000 })]).put[0]!.movingS).toBe(5000)
    expect(plan([g('1', t(7))]).put[0]!.movingS).toBe(2400)
  })
  it('puts right a row stored with 0 once Garmin’s comes again', () => {
    const fetched = [g('1', t(7), { type: 'STRENGTH_TRAINING', movingS: null })]
    const stored = { ...plan(fetched).put[0]!, source: 'garmin' as const, movingS: 0 }
    expect(plan(fetched, [stored]).put[0]).toMatchObject({ id: 'garmin-1', movingS: 2500 })
  })
  it('names the same types as the server', () => {
    const sql = readFileSync('supabase/migrations/20270102000000_garmin_moving_time.sql', 'utf8')
    expect(sql).toContain(`!~ '${ON_THE_SPOT.source}'`)
  })
})

describe('garminHrLoad', () => {
  it('scores moving hours at the heart rate over threshold, squared, as hrTSS does', () => {
    // an hour at threshold is 100
    expect(garminHrLoad({ type: 'RUNNING', avgHr: 165, hrSq: null, movingS: 3600, durationS: 3700 }, 165)).toBe(100)
    // the details' mean square counts over the average once it's there
    expect(garminHrLoad({ type: 'RUNNING', avgHr: 150, hrSq: 165 * 165, movingS: 1800, durationS: 1800 }, 165)).toBe(50)
    // capped like a second at 1.5 × threshold
    expect(garminHrLoad({ type: 'RUNNING', avgHr: 400, hrSq: null, movingS: 3600, durationS: 3600 }, 165)).toBe(225)
  })

  it('is missing, not zero, without heart rate or a threshold', () => {
    expect(garminHrLoad({ type: 'RUNNING', avgHr: null, hrSq: null, movingS: 3600, durationS: 3600 }, 165)).toBeNull()
    expect(garminHrLoad({ type: 'RUNNING', avgHr: 150, hrSq: null, movingS: 3600, durationS: 3600 }, null)).toBeNull()
  })
})

describe('planGarminSync', () => {
  it('adds a run with Garmin’s numbers and a heart-rate load', () => {
    const p = plan([g('111', t(7))])
    expect(p.put).toEqual([
      {
        id: 'garmin-111',
        startedAt: t(7),
        sport: 'Run',
        name: 'Norfolk Running',
        movingS: 2400,
        distanceM: 8000,
        avgHr: 150,
        maxHr: 172,
        hrLoad: expect.any(Number),
        icuLoad: null,
        group: 'run',
        garminId: '111',
        climbM: 40,
        elapsedS: 2500,
        avgW: null,
        npW: null,
        eftpW: null,
        indoor: false,
        device: 'Forerunner 965',
        trainingEffect: null,
        garminLoad: null,
      },
    ])
    expect(p.counts).toMatchObject({ added: 1 })
  })

  it('names an activity Garmin sent without one by its type, and leaves out a multisport parent and its transitions', () => {
    const p = plan([g('1', t(6), { name: null, type: 'TRAIL_RUNNING' }), g('2', t(8), { type: 'MULTI_SPORT', parent: true }), g('3', t(9), { type: 'SWIM_TO_BIKE_TRANSITION_V2' })])
    expect(p.put.map((r) => r.name)).toEqual(['Trail running'])
    expect(p.counts.skipped).toBe(2)
  })

  // Ray, 2026-12-12: with Garmin and intervals.icu both connected (and intervals.icu fed by Garmin), the same activity
  // mustn't come in twice; Garmin, the source, is the one kept.
  it('takes the place of intervals.icu’s copy of the same activity, keeping its load, eFTP and what the rider set', () => {
    const icu = icuRow('i9', t(7) + 2_000, { icuLoad: 61, effort: 'hard', notes: 'legs heavy', label: 'Tempo run' })
    const p = plan([g('111', t(7))], [icu])
    expect(p.remove).toEqual(['icu-i9'])
    expect(p.put).toHaveLength(1)
    expect(p.put[0]).toMatchObject({ id: 'garmin-111', icuLoad: 61, hrLoad: null, effort: 'hard', notes: 'legs heavy', label: 'Tempo run' })
    expect(p.counts).toMatchObject({ replaced: 1, added: 0 })
    // the twin's intervals.icu id stays with Garmin's row, and is held back from intervals.icu while Garmin covers it
    expect(p.put[0]!.externalId).toBe('i9')
    expect(p.covered).toEqual(['i9'])
  })

  it('hands a ride its intervals.icu eFTP and power when Garmin has none', () => {
    const icu = icuRow('i5', t(9), { sport: 'Ride', group: 'ride', movingS: 7200, eftpW: 268, avgW: 190, npW: 210, icuLoad: 140 })
    const p = plan([g('5', t(9) + 1_000, { type: 'ROAD_BIKING', movingS: 7150, durationS: 7600 })], [icu])
    expect(p.put[0]).toMatchObject({ group: 'ride', eftpW: 268, avgW: 190, npW: 210, icuLoad: 140 })
    // Garmin's own power stands over intervals.icu's
    const own = plan([g('5', t(9) + 1_000, { type: 'ROAD_BIKING', movingS: 7150, durationS: 7600, avgW: 195, npW: 205 })], [icu])
    expect(own.put[0]).toMatchObject({ avgW: 195, npW: 205 })
  })

  it('never takes the place of a different activity: another sport, or a ride that only overlaps a little', () => {
    const swim = icuRow('s1', t(7) + 10_000, { sport: 'Swim', group: 'swim' })
    const warmup = icuRow('w1', t(9), { sport: 'VirtualRide', group: 'ride', movingS: 900 })
    const p = plan([g('1', t(7)), g('2', t(9) + 60_000, { type: 'ROAD_BIKING', movingS: 7200, durationS: 7300 })], [swim, warmup])
    expect(p.remove).toEqual([])
    expect(p.counts).toMatchObject({ added: 2, replaced: 0 })
  })

  it('stays out where a CrankHog ride is the same ride, and goes if one arrives later', () => {
    const ride = { startedAt: t(18), movingS: 3600 }
    const watch = g('7', t(18) + 120_000, { type: 'INDOOR_CYCLING', movingS: 3500, durationS: 3500 })
    expect(plan([watch], [], [ride]).put).toEqual([])
    const stored: StoredForGarmin = { id: 'garmin-7', startedAt: t(18) + 120_000, sport: 'VirtualRide', group: 'ride', source: 'garmin', garminId: '7', movingS: 3500 }
    const p = plan([watch], [stored], [ride])
    expect(p.remove).toEqual(['garmin-7'])
    expect(p.counts.rides).toBe(1)
  })

  it('leaves what the rider put here themselves: a FIT file imported, a session entered by hand', () => {
    const fit: StoredForGarmin = { id: 'f1', startedAt: t(7) + 5_000, sport: 'running', source: 'fit', movingS: 2400 }
    const typed: StoredForGarmin = { id: 'm1', startedAt: t(12), sport: 'generic', group: 'other', source: 'manual', movingS: 3600 }
    const p = plan([g('1', t(7)), g('2', t(12) + 30_000, { type: 'SQUASH', distanceM: null })], [fit, typed])
    expect(p.put).toEqual([])
    expect(p.remove).toEqual([])
    expect(p.counts.kept).toBe(2)
  })

  it('updates a row Garmin sent again with its details, keeping what intervals.icu handed on, and skips one unchanged', () => {
    const first = plan([g('3', t(7))]).put[0]!
    const stored: StoredForGarmin = { ...first, source: 'garmin', icuLoad: 52, hrLoad: null, effort: 'easy' }
    const again = plan([g('3', t(7), { avgW: 250, npW: 260 })], [stored])
    expect(again.put[0]).toMatchObject({ avgW: 250, npW: 260, icuLoad: 52, hrLoad: null })
    expect(again.put[0]).not.toHaveProperty('effort')
    expect(again.counts.updated).toBe(1)
    expect(plan([g('3', t(7))], [stored]).counts.unchanged).toBe(1)
  })

  it('leaves out an activity the rider removed here', () => {
    expect(plan([g('9', t(7))], [], [], ['9']).counts).toMatchObject({ hidden: 1, added: 0 })
  })
})

describe('sweepGarminRows', () => {
  const garmin = (id: string, at: number, extra: Partial<StoredForGarmin> = {}): StoredForGarmin => ({ id, startedAt: at, sport: 'Ride', group: 'ride', source: 'garmin', movingS: 3600, garminId: id, ...extra })
  it('takes a stored Garmin row away once a CrankHog ride of it, or a FIT file of it, turns up here', () => {
    const rows = [garmin('garmin-1', t(7)), garmin('garmin-2', t(12)), garmin('garmin-3', t(18), { sport: 'Run', group: 'run', movingS: 2400 })]
    const fit: StoredForGarmin = { id: 'act-1', startedAt: t(18) + 20_000, sport: 'running', source: 'fit', movingS: 2400 }
    const icu: StoredForGarmin = { id: 'icu-1', startedAt: t(12), sport: 'Ride', group: 'ride', source: 'intervals', movingS: 3600 }
    // a ride recorded here alongside the first, a FIT import of the third; intervals.icu's copy of the second never wins
    expect(sweepGarminRows([...rows, fit, icu], [{ startedAt: t(7) + 30_000, movingS: 3500 }])).toEqual(['garmin-1', 'garmin-3'])
  })
})

describe('intervals.icu after Garmin', () => {
  const icu = (id: string, at: number, extra: Partial<IcuActivity> = {}): IcuActivity => ({
    id,
    start_date_local: '2026-12-12T07:00:00',
    start_date: new Date(at).toISOString(),
    type: 'Run',
    name: 'Morning Run',
    moving_time: 2400,
    distance: 8000,
    average_heartrate: 150,
    max_heartrate: 172,
    icu_training_load: 55,
    source: 'GARMIN_CONNECT',
    external_id: null,
    ...extra,
  })
  const garminRow = (extra: Partial<StoredActivityRef> = {}): StoredActivityRef => ({ id: 'garmin-1', startedAt: t(7), sport: 'Run', group: 'run', source: 'garmin', movingS: 2400, hrLoad: 48, ...extra })

  it('leaves out an activity Garmin brought in, handing the Garmin row its load', () => {
    const p = planIntervalsSync({ fetched: [icu('i1', t(7) + 3_000)], existing: [garminRow()], rides: [], hidden: new Set(), window: [t(0), t(24)] })
    expect(p.put).toEqual([])
    expect(p.enrich).toEqual([{ id: 'garmin-1', icuLoad: 55, hrLoad: null, eftpW: null, avgW: null, npW: null, climbM: null }])
    expect(p.counts.garmin).toBe(1)
  })

  it('removes its own copy synced before Garmin’s arrived, and never matches a Garmin row to a FIT import’s place', () => {
    const before: StoredActivityRef = { id: 'icu-i1', startedAt: t(7) + 3_000, sport: 'Run', group: 'run', source: 'intervals', externalId: 'i1', movingS: 2400 }
    const p = planIntervalsSync({ fetched: [icu('i1', t(7) + 3_000), icu('i2', t(15))], existing: [garminRow(), before], rides: [], hidden: new Set(), window: [t(0), t(24)] })
    expect(p.remove).toContain('icu-i1')
    expect(p.attach).toEqual([])
    expect(p.put.map((a) => a.id)).toEqual(['icu-i2'])
  })

  it('finds the Garmin row that replaced its twin by the twin’s id, even when the times drift', () => {
    const p = planIntervalsSync({ fetched: [icu('i1', t(7) + 600_000)], existing: [garminRow({ externalId: 'i1' })], rides: [], hidden: new Set(), window: [t(0), t(24)] })
    expect(p.put).toEqual([])
    expect(p.enrich.map((e) => e.id)).toEqual(['garmin-1'])
  })

  it('lets a CrankHog ride win before Garmin’s copy can take intervals.icu’s numbers', () => {
    const ride = garminRow({ sport: 'Ride', group: 'ride', movingS: 3600 })
    const p = planIntervalsSync({ fetched: [icu('i1', t(7), { type: 'Ride', moving_time: 3600 })], existing: [ride], rides: [{ startedAt: t(7) + 10_000, movingS: 3600 }], hidden: new Set(), window: [t(0), t(24)] })
    expect(p.enrich).toEqual([])
    expect(p.counts).toMatchObject({ rides: 1, garmin: 0 })
  })

  it('hands nothing on when the Garmin row has it all already', () => {
    const p = planIntervalsSync({ fetched: [icu('i1', t(7))], existing: [garminRow({ icuLoad: 55, hrLoad: null })], rides: [], hidden: new Set(), window: [t(0), t(24)] })
    expect(p.enrich).toEqual([])
  })
})

describe('garminCredit', () => {
  it('names Garmin and the device, once', () => {
    expect(garminCredit('Forerunner 965')).toBe('Garmin Forerunner 965')
    expect(garminCredit('Garmin fenix 8')).toBe('Garmin fenix 8')
    expect(garminCredit('unknown')).toBe('Garmin')
    expect(garminCredit(null)).toBe('Garmin')
  })
})

describe('garminDataLine', () => {
  it('credits Garmin and up to two devices by name', () => {
    expect(garminDataLine(['Forerunner 965'])).toBe('Includes data from Garmin Forerunner 965.')
    expect(garminDataLine(['Forerunner 965', 'Garmin Edge 840', 'Forerunner 965'])).toBe('Includes data from Garmin Forerunner 965 and Garmin Edge 840.')
    expect(garminDataLine(['a', 'b', 'c'])).toBe('Includes data from Garmin devices.')
    expect(garminDataLine([''])).toBe('Includes data from Garmin.')
    expect(garminDataLine([])).toBe('')
  })
})

describe('readGarminSummary', () => {
  it('keeps a leg’s multisport parent, and leaves it out of a summary with none', () => {
    const leg = { ...g('222', t(8), { type: 'CYCLING' }), parentId: '111' }
    expect(readGarminSummary(JSON.parse(JSON.stringify(leg)))).toMatchObject({ activityId: '222', parentId: '111' })
    expect(readGarminSummary(JSON.parse(JSON.stringify(g('223', t(8)))))).not.toHaveProperty('parentId')
  })

  it('writes a leg again when only its parent changed', () => {
    const p1 = plan([{ ...g('222', t(8), { type: 'CYCLING' }), parentId: '111' }])
    const stored = { ...p1.put[0]!, source: 'garmin' as const }
    expect(plan([{ ...g('222', t(8), { type: 'CYCLING' }), parentId: '111' }], [stored]).counts.unchanged).toBe(1)
    expect(plan([{ ...g('222', t(8), { type: 'CYCLING' }), parentId: '999' }], [stored]).counts.updated).toBe(1)
  })

  it('reads what the server wrote and refuses anything malformed', () => {
    const ok = g('42', t(7))
    expect(readGarminSummary(JSON.parse(JSON.stringify(ok)))).toEqual({ ...ok, te: null, teAn: null, garminLoad: null, extras: {} })
    expect(readGarminSummary({ ...ok, activityId: '../x' })).toBeNull()
    expect(readGarminSummary({ ...ok, start: 'soon' })).toBeNull()
    expect(readGarminSummary(null)).toBeNull()
  })
})

// Ray, 2026-12-13: "bring in all of it"
describe('everything else Garmin sends', () => {
  const row = { activityId: '42', type: 'RUNNING', name: 'Long run', start: s(t(7)), durationS: 3700, movingS: 3600, distanceM: 12_000, avgHr: 150, maxHr: 171, device: 'Forerunner 965' }

  it('carries Training Effect and load in the fields a FIT import fills, and the rest as Garmin’s extras', () => {
    const full = { ...row, te: 3.4, teAn: 0.8, garminLoad: 142.6, kcal: 812, avgSpeed: 3.33, avgRunCad: 86, steps: 10_300, startLat: 36.85, startLon: -76.29, hrHist: { lo: 140, s: [1800, 1800] }, detail: 1, fit: 1, vo: 85.3, stroke: 'freestyle', junk: 'x' }
    const p = plan([readGarminSummary(JSON.parse(JSON.stringify(full)))!])
    expect(p.put[0]).toMatchObject({
      trainingEffect: { aerobic: 3.4, anaerobic: 0.8 },
      garminLoad: 143,
      garmin: { kcal: 812, avgSpeed: 3.33, avgRunCad: 86, steps: 10_300, vo: 85.3, stroke: 'freestyle', hrHist: { lo: 140, s: [1800, 1800] }, files: { streams: 1, fit: 1 } },
    })
    // a row from a server that once kept where it started: never on the device
    expect(JSON.stringify(p.put[0])).not.toContain('junk')
    expect(JSON.stringify(p.put[0])).not.toContain('36.85')
  })

  it('leaves the extras off an activity from before, and anything malformed out', () => {
    expect(plan([readGarminSummary(row)!]).put[0]).not.toHaveProperty('garmin')
    expect(readGarminSummary({ ...row, hrHist: { lo: 140, s: [-1] } })!.extras).toEqual({})
  })

  // a device that has the activity gets the details when its row updates
  it('writes a row again when the details or the FIT file add to it, and not when nothing changed', () => {
    const first = plan([readGarminSummary(row)!])
    const stored = { ...first.put[0]!, source: 'garmin' as const }
    expect(plan([readGarminSummary(row)!], [stored]).counts.unchanged).toBe(1)
    const withDetails = plan([readGarminSummary({ ...row, hrHist: { lo: 140, s: [3600] }, detail: 1 })!], [stored])
    expect(withDetails.counts.updated).toBe(1)
    const stored2 = { ...withDetails.put[0]!, source: 'garmin' as const }
    // a stored copy round-tripped through sync compares the same, even with its keys in another order (jsonb sorts them)
    expect(plan([readGarminSummary({ ...row, hrHist: { lo: 140, s: [3600] }, detail: 1 })!], [JSON.parse(JSON.stringify(stored2))]).counts.unchanged).toBe(1)
    const reordered = { ...stored2, garmin: Object.fromEntries(Object.entries(stored2.garmin!).reverse()) }
    expect(plan([readGarminSummary({ ...row, hrHist: { lo: 140, s: [3600] }, detail: 1 })!], [reordered]).counts.unchanged).toBe(1)
    expect(plan([readGarminSummary({ ...row, hrHist: { lo: 140, s: [3600] }, detail: 1, te: 2.9 })!], [stored2]).counts.updated).toBe(1)
  })
})
