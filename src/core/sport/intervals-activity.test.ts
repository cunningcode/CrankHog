import { describe, expect, it } from 'vitest'
import { icuStart, planClimbBackfill, planIntervalsSync, type IcuActivity, type StoredActivityRef } from './intervals-activity'

const t = (h: number, m = 0) => Date.UTC(2026, 10, 18, h, m)
const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '')

const icu = (id: string, at: number, extra: Partial<IcuActivity> = {}): IcuActivity => ({
  id,
  start_date_local: '2026-11-18T07:00:00',
  start_date: iso(at),
  type: 'Run',
  name: 'Morning Run',
  moving_time: 2400,
  distance: 8000,
  average_heartrate: 150.4,
  max_heartrate: 171.6,
  icu_training_load: 52,
  source: 'GARMIN_CONNECT',
  external_id: null,
  ...extra,
})

const window = [t(0), t(24)] as const
const plan = (fetched: IcuActivity[], existing: StoredActivityRef[] = [], rides: { startedAt: number; movingS?: number }[] = [], hidden: string[] = []) =>
  planIntervalsSync({ fetched, existing, rides, hidden: new Set(hidden), window })

describe('planIntervalsSync', () => {
  it('adds a Garmin run and a squash game, each in its sport group, with intervals.icu’s load', () => {
    const p = plan([icu('i1', t(15)), icu('i2', t(19), { type: 'Squash', name: '', distance: 0, icu_training_load: 70 })])
    expect(p.put).toEqual([
      { id: 'icu-i1', startedAt: t(15), sport: 'Run', name: 'Morning Run', movingS: 2400, distanceM: 8000, avgHr: 150, maxHr: 172, icuLoad: 52, group: 'run', externalId: 'i1', climbM: null, elapsedS: null, avgW: null, npW: null, eftpW: null, indoor: false, icuZones: null, icuLthr: null, icuMaxHr: null, icuSource: 'GARMIN_CONNECT' },
      expect.objectContaining({ id: 'icu-i2', name: 'Squash', group: 'other', distanceM: null, icuLoad: 70 }),
    ])
    expect(p.counts).toMatchObject({ added: 2, updated: 0 })
  })

  it('keeps intervals.icu’s time in each heart-rate zone and its LTHR and max, which Hogbucks pay by', () => {
    const run = icu('z', t(9), { icu_hr_zone_times: [600, 1500, 300], icu_hr_zones: [140, 155, 190], lthr: 168, athlete_max_hr: 191 })
    const [row] = plan([run]).put
    expect(row).toMatchObject({ icuZones: { s: [600, 1500, 300], bpm: [140, 155, 190] }, icuLthr: 168, icuMaxHr: 191 })
    // zone times without their zones, or all zero, aren't kept
    expect(plan([icu('n', t(9), { icu_hr_zone_times: [600], icu_hr_zones: null })]).put[0]!.icuZones).toBeNull()
    expect(plan([icu('o', t(9), { icu_hr_zone_times: [0, 0], icu_hr_zones: [150, 190] })]).put[0]!.icuZones).toBeNull()
    // a row synced before Hogbucks is written again once, to take them
    const before = { ...row!, source: 'intervals' as const, icuZones: undefined, icuLthr: undefined, icuMaxHr: undefined }
    expect(plan([run], [before]).counts).toMatchObject({ updated: 1 })
    expect(plan([run], [{ ...before, ...row! }]).counts).toMatchObject({ unchanged: 1 })
  })

  it('leaves out CrankHog’s own uploads, anything on top of a ride in the history, and what the rider removed', () => {
    const p = plan([icu('own', t(6), { type: 'VirtualRide', external_id: 'freegaz-r1' }), icu('dup', t(8), { type: 'Ride' }), icu('gone', t(12))], [], [{ startedAt: t(8) + 30_000 }], ['gone'])
    expect(p.put).toEqual([])
    expect(p.counts).toMatchObject({ ownUploads: 1, rides: 1, hidden: 1, added: 0 })
  })

  it('counts a trainer ride recorded on a watch too, started minutes apart, once: as the CrankHog ride', () => {
    // CrankHog rode 07:00 for an hour; the watch started at 06:57 and ran 66 minutes
    const crankhog = { startedAt: t(7), movingS: 3600 }
    const watch = icu('w', t(6, 57), { type: 'VirtualRide', moving_time: 3960, trainer: true })
    expect(plan([watch], [], [crankhog]).put).toEqual([])
    expect(plan([watch], [], [crankhog]).counts.rides).toBe(1)
    // one already synced before this goes
    expect(plan([watch], [{ id: 'icu-w', startedAt: t(6, 57), source: 'intervals', externalId: 'w' }], [crankhog]).remove).toEqual(['icu-w'])
  })

  it('keeps an outdoor ride straight after a CrankHog one, and a run alongside a ride (a brick, a watch left going)', () => {
    const crankhog = { startedAt: t(7), movingS: 3600 }
    // out the door at 08:01, a minute after the trainer ride ended
    expect(plan([icu('o', t(8, 1), { type: 'Ride', moving_time: 5400 })], [], [crankhog]).put).toHaveLength(1)
    // only rides match by overlap: a run recorded over it isn't the same ride
    expect(plan([icu('r', t(7, 10), { type: 'Run', moving_time: 1800 })], [], [crankhog]).put).toHaveLength(1)
    // a ride with no length known only matches by its start
    expect(plan([icu('x', t(6, 57), { type: 'Ride', moving_time: 3960 })], [], [{ startedAt: t(7) }]).put).toHaveLength(1)
    // a 15-minute warm-up on the trainer never swallows the three hours outside that a watch recorded from its start
    expect(plan([icu('w', t(7), { type: 'Ride', moving_time: 3 * 3600 })], [], [{ startedAt: t(7), movingS: 900 }]).put).toHaveLength(1)
    expect(plan([icu('w', t(6, 58), { type: 'Ride', moving_time: 3 * 3600 })], [], [{ startedAt: t(7), movingS: 900 }]).put).toHaveLength(1)
  })

  it('keeps an outdoor ride from Garmin as a ride in volume', () => {
    expect(plan([icu('r', t(9), { type: 'GravelRide' })]).put[0]!.group).toBe('ride')
  })

  it('keeps a ride’s climbing and its time start to finish, and fills them in on one synced before they were kept', () => {
    const ride = icu('r', t(9), { type: 'Ride', distance: 90_000, moving_time: 10_080, total_elevation_gain: 158.4, elapsed_time: 10_186 })
    expect(plan([ride]).put[0]).toMatchObject({ climbM: 158, elapsedS: 10_186 })
    const before = { id: 'icu-r', startedAt: t(9), source: 'intervals' as const, externalId: 'r', sport: 'Ride', name: 'Morning Run', movingS: 10_080, distanceM: 90_000, avgHr: 150, maxHr: 172, icuLoad: 52, group: 'ride' as const }
    const again = plan([ride], [before])
    expect(again.put[0]).toMatchObject({ id: 'icu-r', climbM: 158 })
    expect(again.counts).toMatchObject({ updated: 1 })
  })

  it('keeps a ride’s climbing, power and eFTP, the eFTP for rides only', () => {
    const p = plan([
      icu('r', t(9), { type: 'Ride', total_elevation_gain: 845.6, icu_average_watts: 201.4, icu_weighted_avg_watts: 233, icu_rolling_ftp: 268, trainer: false }),
      icu('z', t(12), { type: 'VirtualRide', icu_average_watts: 0, trainer: true }),
      icu('run', t(15), { icu_rolling_ftp: 300, total_elevation_gain: 0 }),
    ])
    expect(p.put[0]).toMatchObject({ climbM: 846, avgW: 201, npW: 233, eftpW: 268, indoor: false })
    expect(p.put[1]).toMatchObject({ group: 'ride', avgW: null, indoor: true })
    expect(p.put[2]).toMatchObject({ group: 'run', climbM: 0, eftpW: null })
  })

  it('writes a row an earlier sync added again once intervals.icu gives its climbing and power', () => {
    const before = plan([icu('r', t(9), { type: 'Ride' })]).put[0]!
    const { climbM: _c, elapsedS: _s, avgW: _a, npW: _n, eftpW: _e, indoor: _i, ...old } = before
    const stored: StoredActivityRef = { ...old, source: 'intervals' }
    const p = plan([icu('r', t(9), { type: 'Ride', total_elevation_gain: 300 })], [stored])
    expect(p.put).toEqual([expect.objectContaining({ id: 'icu-r', climbM: 300 })])
    expect(p.counts).toMatchObject({ updated: 1 })
  })

  it('matches a run already imported from its FIT file instead of adding it twice', () => {
    const p = plan([icu('i1', t(15))], [{ id: 'act-x', startedAt: t(15) + 20_000, source: 'fit' }])
    expect(p.put).toEqual([])
    expect(p.attach).toEqual([{ id: 'act-x', externalId: 'i1', icuLoad: 52 }])
    // once matched, a later sync leaves it alone
    const again = plan([icu('i1', t(15))], [{ id: 'act-x', startedAt: t(15) + 20_000, source: 'fit', externalId: 'i1' }])
    expect([again.put, again.attach, again.fill, again.remove]).toEqual([[], [], [], []])
  })

  it('gives a FIT import intervals.icu’s climbing and time start to finish, when matched and on a later sync, and only once', () => {
    const ride = icu('i1', t(15), { type: 'Ride', total_elevation_gain: 158.4, elapsed_time: 10_186 })
    expect(plan([ride], [{ id: 'act-x', startedAt: t(15) + 20_000, source: 'fit' }]).fill).toEqual([{ id: 'act-x', climbM: 158, elapsedS: 10_186 }])
    const matched = { id: 'act-x', startedAt: t(15) + 20_000, source: 'fit' as const, externalId: 'i1' }
    expect(plan([ride], [matched]).fill).toEqual([{ id: 'act-x', climbM: 158, elapsedS: 10_186 }])
    expect(plan([ride], [{ ...matched, climbM: 158, elapsedS: 10_186 }]).fill).toEqual([])
    // nothing to give: nothing to do
    expect(plan([icu('i1', t(15))], [matched]).fill).toEqual([])
  })

  it('updates one an earlier sync added, and removes one intervals.icu no longer has in the range', () => {
    const existing: StoredActivityRef[] = [
      { id: 'icu-i1', startedAt: t(15), source: 'intervals', externalId: 'i1' },
      { id: 'icu-old', startedAt: t(10), source: 'intervals', externalId: 'old' },
      { id: 'icu-outside', startedAt: t(-30), source: 'intervals', externalId: 'outside' },
      { id: 'man-1', startedAt: t(11), source: 'manual' },
    ]
    const p = plan([icu('i1', t(15), { icu_training_load: 60 })], existing)
    expect(p.put).toEqual([expect.objectContaining({ id: 'icu-i1', icuLoad: 60 })])
    expect(p.remove).toEqual(['icu-old'])
    expect(p.counts).toMatchObject({ updated: 1, removed: 1 })
  })
})

describe('planIntervalsSync: a ride that arrives later, and activities that haven’t changed', () => {
  it('drops an outdoor ride it synced once the same ride is in the history, so it counts once', () => {
    const synced: StoredActivityRef = { id: 'icu-r', startedAt: t(9), source: 'intervals', externalId: 'r' }
    const p = plan([icu('r', t(9), { type: 'GravelRide' })], [synced], [{ startedAt: t(9) + 20_000 }])
    expect(p.put).toEqual([])
    expect(p.remove).toEqual(['icu-r'])
    expect(p.counts).toMatchObject({ rides: 1, removed: 1 })
  })

  it('leaves an activity alone when intervals.icu says nothing new about it', () => {
    const first = plan([icu('i1', t(15))])
    const stored: StoredActivityRef = { ...first.put[0]!, source: 'intervals' }
    const again = plan([icu('i1', t(15))], [stored])
    expect(again.put).toEqual([])
    expect(again.counts).toMatchObject({ added: 0, updated: 0, unchanged: 1 })
    // a new load is a change
    expect(plan([icu('i1', t(15), { icu_training_load: 60 })], [stored]).counts).toMatchObject({ updated: 1, unchanged: 0 })
  })
})

describe('icuStart', () => {
  it('uses the UTC start when given, else the local start as local time', () => {
    expect(icuStart({ start_date: '2026-11-18T15:00:00Z', start_date_local: '2026-11-18T07:00:00' })).toBe(t(15))
    expect(icuStart({ start_date: null, start_date_local: '2026-11-18T07:30:00' })).toBe(new Date(2026, 10, 18, 7, 30).getTime())
    expect(icuStart({ start_date: null, start_date_local: 'nonsense' })).toBeNull()
  })
})

describe('planClimbBackfill', () => {
  const ride = (id: string, at: number) => icu(id, at, { type: 'Ride', total_elevation_gain: 760.2, elapsed_time: 11_254 })

  it('fills in rows matched by their intervals.icu id, and FIT imports no sync has matched, and nothing else', () => {
    const existing: StoredActivityRef[] = [
      { id: 'icu-a', startedAt: t(3), source: 'intervals', externalId: 'a' },
      { id: 'act-b', startedAt: t(9) + 30_000, source: 'fit', sport: 'cycling' },
      { id: 'act-c', startedAt: t(12), source: 'fit' },
      { id: 'icu-d', startedAt: t(15), source: 'intervals', externalId: 'd', climbM: 760, elapsedS: 11_254 },
    ]
    expect(planClimbBackfill([ride('a', t(3)), ride('b', t(9)), ride('d', t(15)), ride('z', t(20))], existing)).toEqual({
      fill: [
        { id: 'icu-a', climbM: 760, elapsedS: 11_254 },
        { id: 'act-b', climbM: 760, elapsedS: 11_254 },
      ],
      add: [],
    })
  })

  it('matches a FIT import only to an activity of its own sport, the nearest, and each row once', () => {
    const existing: StoredActivityRef[] = [
      { id: 'act-run', startedAt: t(9), source: 'fit', sport: 'running' },
      { id: 'act-ride', startedAt: t(9) + 60_000, source: 'fit', sport: 'cycling' },
    ]
    // a ride starting with the run's row: it takes the ride's row, a minute off, not the run's
    expect(planClimbBackfill([ride('r1', t(9))], existing).fill.map((f) => f.id)).toEqual(['act-ride'])
    // two uploads of the ride: the row goes to the nearer, once
    expect(planClimbBackfill([ride('r1', t(9) + 50_000), ride('r2', t(9) + 10_000)], existing).fill.map((f) => f.id)).toEqual(['act-ride'])
  })

  it('leaves CrankHog’s own uploads out', () => {
    expect(planClimbBackfill([icu('own', t(3), { external_id: 'freegaz-r1', total_elevation_gain: 100 })], [{ id: 'act-x', startedAt: t(3), source: 'fit' }])).toEqual({ fill: [], add: [] })
  })

  describe('a past triathlon never brought in', () => {
    const swim = icu('s', t(6), { type: 'OpenWaterSwim', moving_time: 2400, elapsed_time: 2460 })
    const bike = icu('b', t(6) + 2_700_000, { type: 'Ride', distance: 90_000, moving_time: 10_080, elapsed_time: 10_186, total_elevation_gain: 158 })
    const run = icu('r', t(6) + 2_700_000 + 10_186_000 + 300_000, { type: 'Run', distance: 21_100, moving_time: 7200 })

    it('adds its swim, bike and run, as a sync would have', () => {
      const { add } = planClimbBackfill([swim, bike, run, icu('x', t(18))], [])
      expect(add.map((a) => [a.id, a.group])).toEqual([
        ['icu-s', 'swim'],
        ['icu-b', 'ride'],
        ['icu-r', 'run'],
      ])
      expect(add[1]).toMatchObject({ climbM: 158, elapsedS: 10_186, distanceM: 90_000, externalId: 'b' })
    })

    it('adds none that’s already here, that the rider removed, or that sits on a ride in the history', () => {
      expect(planClimbBackfill([swim, bike, run], [{ id: 'icu-s', startedAt: t(6), source: 'intervals', externalId: 's' }]).add.map((a) => a.id)).toEqual(['icu-b', 'icu-r'])
      // the rider removed the run here: without it there's no triathlon to find
      expect(planClimbBackfill([swim, bike, run], [], { hidden: new Set(['r']) }).add).toEqual([])
      expect(planClimbBackfill([swim, bike, run], [], { rides: [{ startedAt: t(6) + 2_700_000 + 20_000 }] }).add.map((a) => a.id)).toEqual(['icu-s', 'icu-r'])
    })
  })
})

describe('the rider’s own copies of what Garmin’s row stands for', () => {
  const garmin: StoredActivityRef = { id: 'garmin-9', startedAt: t(15), source: 'garmin', group: 'run', sport: 'Run', movingS: 2400 }
  const go = (a: IcuActivity, opts: { hidden?: string[]; covered?: string[]; rides?: { startedAt: number }[] } = {}) =>
    planIntervalsSync({ fetched: [a], existing: [garmin], rides: opts.rides ?? [], hidden: new Set(opts.hidden ?? []), covered: new Set(opts.covered ?? []), window })

  it('keeps an uploaded file’s activity beside Garmin’s, off the calendar', () => {
    const p = go(icu('up', t(15), { source: 'UPLOAD' }))
    expect(p.put).toEqual([])
    expect(p.copies).toEqual([expect.objectContaining({ id: 'icu-up', icuSource: 'UPLOAD', movingS: 2400 })])
  })

  it('never keeps one intervals.icu had from Garmin, from another app, or with no label', () => {
    for (const source of ['GARMIN_CONNECT', 'OAUTH_CLIENT', null]) expect(go(icu('x', t(15), { source })).copies).toEqual([])
  })

  it('keeps one hidden because Garmin covers it, not one the rider removed, nor one a CrankHog ride is', () => {
    const up = icu('up', t(15), { source: 'UPLOAD' })
    expect(go(up, { hidden: ['up'], covered: ['up'] }).copies).toHaveLength(1)
    expect(go(up, { hidden: ['up'] }).copies).toEqual([])
    expect(go(up, { rides: [{ startedAt: t(15) }] }).copies).toEqual([])
  })
})
