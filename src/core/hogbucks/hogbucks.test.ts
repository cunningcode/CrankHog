import { describe, expect, it } from 'vitest'
import { cadenceLocked, earnedOfRide, earnedOfSummary, LOCK_S, powerZoneOf, readIcuZones } from './earn'
import { hogState, hungryBite, hungryPlan } from './hungry'
import { activityKind, EMPTY_MEMORY, existingRefs, MEMORY_VERSION, pruneMemory, readMemory, refWorkout, remember, RETRY_MS, STREAMS_WAIT_MS, workoutRef, workoutsToPay } from './plan'
import { hogbucks, nextRank, rankedUp, rankFor } from './ranks'
import { payFor, payMilli, readRates, wholeSeconds } from './rates'
import { ageMaxHr, flooredForPay, hrZoneOf, LOWER_EVERY_MS, lowerWaitsUntil, maxHeld10s, mergeGarminRecords, nextPayZones, payMaxOf, readBottoms, readPayZones, resolveHrZones, zoneBottoms, type HrZones } from './zones'

const NOW = Date.UTC(2026, 11, 13)
const DAY = 86_400_000

const fill = (n: number, v: number) => Array.from({ length: n }, () => v)

describe('rates', () => {
  it('pays 1, 2, 3, 5 and 7 a minute by zone', () => {
    expect(payFor([60, 0, 0, 0, 0])).toBe(1)
    expect(payFor([0, 0, 0, 60, 0])).toBe(5)
    expect(payFor([0, 0, 0, 0, 60])).toBe(7)
    expect(payFor([600, 600, 600, 600, 600])).toBe(180)
  })
  it('carries fractions instead of rounding them away', () => {
    // 37:20 in Zone 2 is 74.67 Hogbucks: 74 now, 666 thousandths carried
    expect(payMilli([0, 37 * 60 + 20, 0, 0, 0])).toBe(74_666)
    expect(payFor([0, 37 * 60 + 20, 0, 0, 0])).toBe(74)
    expect(payFor([0, 37 * 60 + 20, 0, 0, 0], undefined, 400)).toBe(75)
  })
  it('falls back to the defaults for rates that make no sense', () => {
    expect(readRates([1, 2, 3])).toEqual([1, 2, 3, 5, 7])
    expect(readRates([2, 2, 2, 2, 2])).toEqual([2, 2, 2, 2, 2])
    expect(readRates(['1', 2, 3, 5, 7])).toEqual([1, 2, 3, 5, 7])
    // the seven zones' rates (2.3.0's `rates`) are no five
    expect(readRates([1, 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 5, 7])
  })
  it('rounds seconds so the whole stays whole', () => {
    expect(wholeSeconds([0.4, 0.4, 0.4, 0, 0]).reduce((a, b) => a + b)).toBe(1)
  })
})

describe('zones', () => {
  const base = { now: NOW }
  // Ray's watch: Z1 102–119, Z2 120–139, Z3 140–163, Z4 164–179, Z5 over 179
  const RAY = [102, 120, 140, 164, 180]
  it('start at 50, 60, 70, 80 and 90 % of max heart rate, as Garmin’s do', () => {
    expect(zoneBottoms(199)).toEqual([100, 120, 140, 160, 180])
    expect(zoneBottoms(200)).toEqual([100, 120, 140, 160, 180])
    expect(zoneBottoms(185)).toEqual([93, 111, 130, 148, 167])
    expect(zoneBottoms(190)).toEqual([95, 114, 133, 152, 171])
  })
  it('put a heart rate in the highest zone it reaches, and anything under Zone 1 in Zone 1', () => {
    expect([90, 101, 119, 120, 139, 140, 163, 164, 179, 180, 205].map((bpm) => hrZoneOf(bpm, RAY))).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
  })
  it('take the rider’s own Garmin first, its own edges as they are', () => {
    expect(resolveHrZones({ ...base, garmin: { maxHr: 199, bottoms: RAY }, setMax: 190 })).toEqual({ maxHr: 199, bottoms: RAY, source: 'garmin', own: true })
    // a max alone: Garmin's percentages of it
    expect(resolveHrZones({ ...base, garmin: { maxHr: 199 }, setMax: 190 })).toEqual({ maxHr: 199, bottoms: zoneBottoms(199), source: 'garmin' })
    // edges alone: the max its Zone 5 implies
    expect(resolveHrZones({ ...base, garmin: { bottoms: RAY } })).toMatchObject({ maxHr: 200, bottoms: RAY, own: true })
    // edges that don't fit under its max: percentages of the max
    expect(resolveHrZones({ ...base, garmin: { maxHr: 170, bottoms: RAY } })).toEqual({ maxHr: 170, bottoms: zoneBottoms(170), source: 'garmin' })
    expect(resolveHrZones({ ...base, garmin: { maxHr: null, bottoms: null }, setMax: 190 }).source).toBe('set')
  })
  it('then intervals.icu, a max set in Athlete & FTP, age and a guess, in that order', () => {
    const all = { ...base, setMax: 190, intervalsMax: 180, birthYear: 1990 }
    expect(resolveHrZones(all)).toEqual({ maxHr: 180, bottoms: zoneBottoms(180), source: 'intervals' })
    expect(resolveHrZones({ ...all, intervalsMax: null })).toEqual({ maxHr: 190, bottoms: zoneBottoms(190), source: 'set' })
    expect(resolveHrZones({ ...base, birthYear: 1990 })).toEqual({ maxHr: 184, bottoms: zoneBottoms(184), source: 'age' })
    expect(resolveHrZones(base)).toEqual({ maxHr: 185, bottoms: zoneBottoms(185), source: 'guess' })
  })
  it('estimates max heart rate from age as 220 − age', () => {
    // 36 in 2026
    expect(ageMaxHr(1990, NOW)).toBe(184)
    expect(ageMaxHr(2024, NOW)).toBeNull()
  })
  it('never go by the highest a rider’s rides have seen, lower or higher', () => {
    // only steady rides so far, 163 bpm at most: Zone 5 started at 147
    for (const maxHr of [163, 198]) {
      const seen = { maxHr, rides: 2 }
      expect(resolveHrZones({ ...base, seen })).toMatchObject({ maxHr: 185, source: 'guess' })
      expect(resolveHrZones({ ...base, seen, birthYear: 1990 })).toEqual({ maxHr: 184, bottoms: zoneBottoms(184), source: 'age' })
      expect(resolveHrZones({ ...base, seen, birthYear: 1990, intervalsMax: 192 })).toEqual({ maxHr: 192, bottoms: zoneBottoms(192), source: 'intervals' })
      expect(resolveHrZones({ ...base, seen, garmin: { maxHr: 180, bottoms: [90, 108, 126, 144, 162] } })).toEqual({ maxHr: 180, bottoms: [90, 108, 126, 144, 162], source: 'garmin', own: true })
    }
  })
  it('only hold a max the rider typed to what their strap has seen twice', () => {
    expect(resolveHrZones({ ...base, setMax: 170, seen: { maxHr: 190, rides: 2 } })).toEqual({ maxHr: 190, bottoms: zoneBottoms(190), source: 'set', floored: true })
    expect(resolveHrZones({ ...base, setMax: 170, seen: { maxHr: 190, rides: 1 } }).maxHr).toBe(170)
    expect(resolveHrZones({ ...base, setMax: 190, seen: { maxHr: 170, rides: 2 } })).toEqual({ maxHr: 190, bottoms: zoneBottoms(190), source: 'set' })
  })
  it('pay by no max under one the strap has seen twice, whatever the source, raising a Garmin’s own edges with it', () => {
    const seen = { maxHr: 198, rides: 2 }
    const pay = (i: Parameters<typeof resolveHrZones>[0], s = seen) => flooredForPay(resolveHrZones({ ...i, seen: s }), s)
    for (const [i, source] of [[{ setMax: 150 }, 'set'], [{ intervalsMax: 150 }, 'intervals'], [{ birthYear: 1940 }, 'age'], [{ garmin: { maxHr: 150 } }, 'garmin'], [{}, 'guess']] as const) {
      expect(pay({ ...base, ...i })).toEqual({ maxHr: 198, bottoms: zoneBottoms(198), source, floored: true })
    }
    expect(pay({ ...base, intervalsMax: 150 }, { maxHr: 198, rides: 1 })).toMatchObject({ maxHr: 150, source: 'intervals' })
    // rounded up, so the max they pay by is the strap's, never a beat under
    expect(pay({ ...base, garmin: { maxHr: 180, bottoms: [90, 108, 126, 144, 162] } })).toEqual({ maxHr: 198, bottoms: [99, 119, 139, 159, 179], source: 'garmin', own: true, floored: true })
    // a Garmin's own edges set low under a high max (Zone 5 from 110, so they'd pay by a max of 122)
    const low = pay({ ...base, garmin: { maxHr: 190, bottoms: [70, 80, 90, 100, 110] } }, { maxHr: 185, rides: 2 })
    expect(low).toMatchObject({ maxHr: 190, bottoms: [107, 122, 137, 152, 167], own: true, floored: true })
    expect(payMaxOf(low)).toBe(185)
    // a max seen under the zones' own changes nothing
    expect(pay({ ...base, garmin: { maxHr: 199, bottoms: RAY } }, { maxHr: 163, rides: 2 })).toEqual({ maxHr: 199, bottoms: RAY, source: 'garmin', own: true })
    expect(pay(base, { maxHr: 163, rides: 2 })).toMatchObject({ maxHr: 185, source: 'guess' })
  })
  it('keep a Garmin’s edges when a 2.3.x device writes a newer file’s numbers over the shared record without them', () => {
    // a newer device's file: both records
    expect(mergeGarminRecords({ maxHr: 199, bottoms: RAY, lthr: 177, at: 10 }, { maxHr: 199, bottoms: RAY, at: 10 })).toEqual({ maxHr: 199, bottoms: RAY })
    // a 2.3.x device's newer file: its max wins, the edges stay
    expect(mergeGarminRecords({ maxHr: 201, lthr: 178, at: 20 }, { maxHr: 199, bottoms: RAY, at: 10 })).toEqual({ maxHr: 201, bottoms: RAY })
    // only one record, or none
    expect(mergeGarminRecords({ maxHr: 190, lthr: 170, at: 5 }, undefined)).toEqual({ maxHr: 190, bottoms: null })
    expect(mergeGarminRecords(undefined, { maxHr: 199, bottoms: RAY, at: 10 })).toEqual({ maxHr: 199, bottoms: RAY })
    expect(mergeGarminRecords(undefined, null)).toBeNull()
  })
  it('send the database a max no higher than the zones’ own edges imply', () => {
    expect(payMaxOf({ maxHr: 199, bottoms: zoneBottoms(199) })).toBe(199)
    expect(payMaxOf({ maxHr: 199, bottoms: RAY })).toBe(199)
    // a watch whose Zone 5 starts at 170 under a 200 max: 170 is 90 % of 188
    expect(payMaxOf({ maxHr: 200, bottoms: [100, 120, 140, 160, 170] })).toBe(188)
    expect(payMaxOf({ maxHr: 150, bottoms: [60, 70, 80, 90, 100] })).toBe(120)
  })
  it('apply a change that pays less at once, and one that pays more only every 30 days', () => {
    const z = (max: number): HrZones => ({ maxHr: max, bottoms: zoneBottoms(max), source: 'set' })
    const first = nextPayZones(null, z(190), NOW)
    expect(first).toMatchObject({ maxHr: 190, loweredAt: null })
    const higher = nextPayZones(first, z(195), NOW + DAY)
    expect(higher).toMatchObject({ maxHr: 195, loweredAt: null })
    const lower = nextPayZones(higher, z(180), NOW + 2 * DAY)
    expect(lower).toMatchObject({ maxHr: 180, loweredAt: NOW + 2 * DAY })
    const again = nextPayZones(lower, z(175), NOW + 10 * DAY)
    expect(again).toBe(lower)
    expect(lowerWaitsUntil(lower, z(175))).toBe(NOW + 2 * DAY + LOWER_EVERY_MS)
    expect(lowerWaitsUntil(lower, z(185))).toBeNull()
    const later = nextPayZones(lower, z(175), NOW + 2 * DAY + LOWER_EVERY_MS)
    expect(later.maxHr).toBe(175)
  })
  it('count a Garmin edge moved down as paying more, but never Zone 1’s, which pays the same below it', () => {
    const pinned = nextPayZones(nextPayZones(null, { maxHr: 199, bottoms: RAY, source: 'garmin', own: true }, NOW), { maxHr: 180, bottoms: zoneBottoms(180), source: 'set' }, NOW + DAY)
    expect(pinned.loweredAt).toBe(NOW + DAY)
    const back = nextPayZones(null, { maxHr: 199, bottoms: RAY, source: 'garmin', own: true }, NOW)
    const z4Down = { maxHr: 199, bottoms: [102, 120, 140, 160, 180], source: 'garmin' as const, own: true }
    expect(nextPayZones({ ...back, loweredAt: NOW }, z4Down, NOW + DAY).bottoms).toEqual(RAY)
    const z1Down = { maxHr: 199, bottoms: [95, 120, 140, 164, 180], source: 'garmin' as const, own: true }
    expect(nextPayZones({ ...back, loweredAt: NOW }, z1Down, NOW + DAY).bottoms).toEqual(z1Down.bottoms)
  })
  it('keep the same object when nothing changed, and read pinned zones back, never 2.3.0’s LTHR pin', () => {
    const z = nextPayZones(null, { maxHr: 199, bottoms: RAY, source: 'garmin', own: true }, NOW)
    expect(nextPayZones(z, { maxHr: 199, bottoms: [...RAY], source: 'garmin', own: true }, NOW + DAY)).toBe(z)
    expect(readPayZones(JSON.parse(JSON.stringify(z)))).toEqual(z)
    expect(readPayZones({ lthr: 170, maxHr: 190, source: 'set', at: 1, loweredAt: null })).toBeNull()
    expect(readPayZones({ maxHr: 190, bottoms: [95, 114, 114, 152, 171], source: 'set', at: 1 })).toBeNull()
    expect(readBottoms([95, 114, 133, 152])).toBeNull()
  })
  it('finds the highest 10-second heart rate, spikes left out', () => {
    const hr = [...fill(30, 150), ...fill(10, 180), 240, ...fill(20, 150)]
    expect(maxHeld10s(hr)).toBe(180)
    expect(maxHeld10s(fill(5, 150))).toBeNull()
  })
})

describe('earning', () => {
  const ride = (hr: number[], power: number[], cadence = fill(hr.length, 90)) => ({ hr, power, cadence, length: hr.length })
  // max 200: Zones 1 to 5 from 100, 120, 140, 160 and 180
  const MAX200 = { bottoms: zoneBottoms(200), ftpW: 250 }
  it('pays a ride by heart rate in the five zones, under Zone 1 as Zone 1', () => {
    const e = earnedOfRide(ride([...fill(60, 90), ...fill(60, 130), ...fill(60, 165)], fill(180, 200)), MAX200)
    expect(e.zoneS).toEqual([60, 60, 0, 60, 0])
    expect(e.basis).toBe('hr')
  })
  it('fills strap drop-outs with power, and seconds with neither at Zone 2', () => {
    const e = earnedOfRide(ride([...fill(10, 150), ...fill(10, Number.NaN), ...fill(10, Number.NaN)], [...fill(20, 300), ...fill(10, Number.NaN)]), MAX200)
    // 150 of 200 → Z3; 300 W at FTP 250 = 120 % → Coggan Z5; then Zone 2
    expect(e.zoneS).toEqual([0, 10, 10, 0, 10])
    expect(e.basis).toBe('mixed')
  })
  it('pays Coggan’s Zones 5 to 7 as Zone 5', () => {
    // 400 W at FTP 250 is 160 %, Coggan Z7
    expect(earnedOfRide(ride(fill(10, Number.NaN), fill(10, 400)), MAX200)).toEqual({ zoneS: [0, 0, 0, 0, 10], basis: 'power' })
    expect(powerZoneOf(240, 250)).toBe(3)
    expect(powerZoneOf(320, 250)).toBe(4)
  })
  it('pays a cadence-locked wrist strap by power', () => {
    const n = LOCK_S + 10
    const s = ride(fill(n, 91), fill(n, 150), fill(n, 90))
    expect(cadenceLocked(s).filter(Boolean).length).toBe(n)
    const e = earnedOfRide(s, MAX200)
    // 150 W at FTP 250 = 60 % → Z2
    expect(e.zoneS[1]).toBe(n)
    expect(e.lockedS).toBe(n)
  })
  it('doesn’t call a short spell near the cadence a lock', () => {
    const s = ride(fill(120, 91), fill(120, 150), fill(120, 90))
    expect(cadenceLocked(s).some(Boolean)).toBe(false)
  })
  it('maps intervals.icu’s zones onto the rider’s, by each one’s middle', () => {
    const icu = readIcuZones({ s: [600, 1200, 300, 0, 0], bpm: [119, 139, 163, 179, 199] })!
    // middles 104 (Z1), 129 (Z2) and 151 (Z3) against Ray's watch
    const zones = { bottoms: [102, 120, 140, 164, 180], ftpW: null }
    expect(earnedOfSummary({ movingS: 2100, group: 'run', avgHr: 140, icuZones: icu }, zones)).toEqual({ zoneS: [600, 1200, 300, 0, 0], basis: 'zones' })
    // time intervals.icu had no heart rate for pays at the average's zone
    expect(earnedOfSummary({ movingS: 2400, group: 'run', avgHr: 150, icuZones: icu }, zones).zoneS).toEqual([600, 1200, 600, 0, 0])
  })
  it('pays an average-only workout at the average’s zone, and nothing-known at Zone 2', () => {
    expect(earnedOfSummary({ movingS: 600, group: 'swim', avgHr: 150 }, MAX200).zoneS).toEqual([0, 0, 600, 0, 0])
    expect(earnedOfSummary({ movingS: 600, group: 'other', avgHr: null }, MAX200)).toEqual({ zoneS: [0, 600, 0, 0, 0], basis: 'z2' })
    expect(earnedOfSummary({ movingS: 600, group: 'ride', avgHr: null, watts: 240 }, MAX200)).toMatchObject({ basis: 'avg-power', zoneS: [0, 0, 0, 600, 0] })
    expect(earnedOfSummary({ movingS: 600, group: 'ride', avgHr: null, watts: 320 }, MAX200).zoneS).toEqual([0, 0, 0, 0, 600])
  })
  it('uses one max for every sport: a run pays as a ride at the same heart rate', () => {
    expect(earnedOfSummary({ movingS: 600, group: 'run', avgHr: 165 }, MAX200)).toEqual(earnedOfSummary({ movingS: 600, group: 'ride', avgHr: 165 }, MAX200))
  })
  it('refuses zone times that make no sense', () => {
    expect(readIcuZones({ s: [1, 2], bpm: [150, 140] })).toBeNull()
    expect(readIcuZones({ s: [-1], bpm: [150] })).toBeNull()
    expect(readIcuZones(null)).toBeNull()
  })
})

describe('the hungry hog', () => {
  it('eats 1, 2, 4… up to 1 % a day, then 1 % until it has had half', () => {
    const bites = hungryPlan(50_000)
    expect(bites.slice(0, 10)).toEqual([1, 2, 4, 8, 16, 32, 64, 128, 256, 500])
    expect(bites.reduce((a, b) => a + b)).toBe(25_000)
    expect(Math.max(...bites)).toBe(500)
  })
  it('takes at least 1 a day from a small piggy bank, and nothing from an empty one', () => {
    expect(hungryPlan(300).reduce((a, b) => a + b)).toBe(150)
    expect(hungryPlan(300).slice(0, 4)).toEqual([1, 2, 3, 3])
    expect(hungryPlan(0)).toEqual([])
    expect(hungryBite(1000, 0, 0, -5)).toBe(0)
  })
  it('sleeps for 14 days after a workout', () => {
    expect(hogState(100, 110, null, 0, 500)).toEqual({ awake: false, wakesInDays: 5 })
    expect(hogState(100, 115, 500, 1, 499)).toMatchObject({ awake: true, dayAwake: 0, nextBite: 2 })
  })
})

describe('ranks', () => {
  it('goes Piglet to Hog God by the lifetime meter', () => {
    expect(rankFor(0).name).toBe('Piglet')
    expect(rankFor(2_499).name).toBe('Piglet')
    expect(rankFor(2_500).name).toBe('Shoat')
    expect(rankFor(10_000_000).name).toBe('Hog God')
    expect(nextRank(5_000)).toMatchObject({ toGo: 5_000 })
    expect(nextRank(600_000)).toBeNull()
    expect(rankedUp(2_400, 2_600)?.id).toBe('shoat')
    expect(rankedUp(2_600, 2_700)).toBeNull()
  })
  it('writes Hogbucks with separators and a real minus sign', () => {
    expect(hogbucks(1240)).toBe('1,240')
    expect(hogbucks(-50)).toBe('−50')
  })
})

describe('what to pay', () => {
  const NOW_MS = Date.UTC(2026, 11, 13, 12)
  const base = (memory = EMPTY_MEMORY) => ({
    rides: [
      { id: 'r1', startedAt: 300, simulated: false },
      { id: 'sim', startedAt: 400, simulated: true },
      { id: 'old', startedAt: 50, simulated: false },
      { id: 'paid', startedAt: 500, simulated: false },
    ],
    activities: [
      { id: 'a1', startedAt: 200 },
      { id: 'unsynced', startedAt: 250 },
    ],
    startedAt: 100,
    memory,
    synced: (_k: string, key: string) => key !== 'unsynced',
    now: NOW_MS,
  })
  it('asks for synced, unpaid, real workouts since the start, oldest first', () => {
    const plan = workoutsToPay(base({ ...EMPTY_MEMORY, done: [workoutRef('db:rides', 'paid')] }))
    expect(plan.map((p) => p.key)).toEqual(['a1', 'r1'])
  })
  it('waits out a back-off, and lets a twin wait while its other copy stands', () => {
    const later = { [workoutRef('db:activities', 'a1')]: NOW_MS + 1000 }
    expect(workoutsToPay(base({ ...EMPTY_MEMORY, later })).map((p) => p.key)).toEqual(['r1', 'paid'])
    const twins = { [workoutRef('db:activities', 'a1')]: workoutRef('db:rides', 'r1') }
    // r1 stands (here and known paid): a1 waits
    expect(workoutsToPay(base({ ...EMPTY_MEMORY, twins, done: [workoutRef('db:rides', 'r1')] })).map((p) => p.key)).toEqual(['paid'])
    // r1 not known paid yet: a1 is asked again (the database says twin again, or pays it)
    expect(workoutsToPay(base({ ...EMPTY_MEMORY, twins })).map((p) => p.key)).toContain('a1')
  })
  it('waits up to a week for a ride’s streams before paying from its summary', () => {
    const withStreams = (id: string) => id !== 'r1'
    expect(workoutsToPay({ ...base(), hasStreams: withStreams, now: 300 + 1000 }).map((p) => p.key)).not.toContain('r1')
    expect(workoutsToPay({ ...base(), hasStreams: withStreams, now: 300 + STREAMS_WAIT_MS + 1 }).map((p) => p.key)).toContain('r1')
  })
  it('remembers final answers, twins and back-offs, and forgets what’s gone', () => {
    const ref = workoutRef('db:rides', 'r1')
    expect(remember(EMPTY_MEMORY, ref, { reason: undefined }, NOW_MS).done).toEqual([ref])
    expect(remember(EMPTY_MEMORY, ref, { reason: 'before' }, NOW_MS).done).toEqual([ref])
    const twin = remember(EMPTY_MEMORY, ref, { reason: 'twin', twin: 'workout:db:activities:x' }, NOW_MS)
    expect(twin.twins[ref]).toBe('workout:db:activities:x')
    expect(twin.later[ref]).toBe(NOW_MS + RETRY_MS.gone)
    expect(remember(EMPTY_MEMORY, ref, { reason: 'short' }, NOW_MS).done).toEqual([ref])
    expect(remember(EMPTY_MEMORY, ref, { reason: 'early' }, NOW_MS).later[ref]).toBe(NOW_MS + RETRY_MS.early)
    expect(remember(EMPTY_MEMORY, ref, { reason: 'gone' }, NOW_MS).later[ref]).toBe(NOW_MS + RETRY_MS.gone)
    expect(remember(EMPTY_MEMORY, ref, null, NOW_MS).later[ref]).toBe(NOW_MS + RETRY_MS.error)
    // a workout deleted here drops out, so a restored one is asked (and paid under its next ref)
    const m = pruneMemory({ ...EMPTY_MEMORY, done: [ref, 'workout:db:rides:gone'], later: { [ref]: NOW_MS - 1 } }, new Set([ref]), NOW_MS)
    expect(m.done).toEqual([ref])
    expect(m.later).toEqual({})
    expect(readMemory({ done: [1, 'x'], twins: { a: 2 }, later: { b: 'soon' } })).toEqual({ done: ['x'], twins: {}, later: {}, ftp: [] })
  })
  it('asks once more for Garmin activities an older memory settled, some of them as empty', () => {
    const done = ['workout:db:rides:r1', 'workout:db:garminActivities:garmin-9']
    expect(readMemory({ done }).done).toEqual(['workout:db:rides:r1'])
    expect(readMemory({ done, v: MEMORY_VERSION }).done).toEqual(done)
  })
  it('reads a workout back out of its refs', () => {
    expect(refWorkout('workout:db:rides:abc')).toEqual({ kind: 'db:rides', key: 'abc' })
    expect(refWorkout('workout:db:rides:abc#2')).toEqual({ kind: 'db:rides', key: 'abc' })
    expect(refWorkout('clawback:workout:db:activities:icu-1')).toEqual({ kind: 'db:activities', key: 'icu-1' })
    expect(refWorkout('repay:workout:db:activities:icu-1#3')).toEqual({ kind: 'db:activities', key: 'icu-1' })
    expect(refWorkout('ftp:x')).toBeNull()
    expect(refWorkout('clawback:workout:db:garminActivities:garmin-123#2')).toEqual({ kind: 'db:garminActivities', key: 'garmin-123' })
  })
  it('asks for a Garmin Connect activity under its own record kind, never as an activity', () => {
    expect(activityKind({ source: 'garmin' })).toBe('db:garminActivities')
    expect(activityKind({ source: 'intervals' })).toBe('db:activities')
    expect(activityKind({})).toBe('db:activities')
    const seen: string[] = []
    const plan = workoutsToPay({
      rides: [],
      activities: [{ id: 'garmin-9', startedAt: 200, source: 'garmin' }, { id: 'icu-1', startedAt: 300, source: 'intervals' }],
      startedAt: 100,
      memory: EMPTY_MEMORY,
      synced: (kind, key) => (seen.push(`${kind}|${key}`), true),
      now: NOW_MS,
    })
    expect(plan.map((p) => `${p.kind}:${p.key}`)).toEqual(['db:garminActivities:garmin-9', 'db:activities:icu-1'])
    expect(seen).toContain('db:garminActivities|garmin-9')
    expect(existingRefs([], [{ id: 'garmin-9', startedAt: 0, source: 'garmin' }])).toEqual(new Set(['workout:db:garminActivities:garmin-9']))
  })
})

describe('zones from a Garmin’s own files', () => {
  const garmin = { file_ids: [{ manufacturer: 'garmin' }] }
  it('reads where the watch’s zones start: a beat over each top, from zone 0 (under Zone 1) up, the session’s first', async () => {
    const { garminHrNumbers } = await import('../fit/import')
    const lap = { reference_mesg: 'lap', hr_zone_high_boundary: [90, 110, 130, 150, 170, 190] }
    const session = { reference_mesg: 'session', hr_zone_high_boundary: [101, 119, 139, 163, 179, 199], max_heart_rate: 199, threshold_heart_rate: 171 }
    expect(garminHrNumbers({ ...garmin, time_in_zone: [lap, session] })).toEqual({ lthr: 171, maxHr: 199, bottoms: [102, 120, 140, 164, 180] })
    // five tops (zones 0 to 4, Zone 5 open) are enough
    expect(garminHrNumbers({ ...garmin, time_in_zone: [{ hr_zone_high_boundary: [101, 119, 139, 163, 179] }] })).toEqual({ lthr: null, maxHr: null, bottoms: [102, 120, 140, 164, 180] })
    // a sixth is Zone 5's top: the max, when nothing else gives one
    expect(garminHrNumbers({ ...garmin, time_in_zone: [{ hr_zone_high_boundary: [101, 119, 139, 163, 179, 199] }] })!.maxHr).toBe(199)
    // the user profile's max
    expect(garminHrNumbers({ ...garmin, user_profile: { default_max_heart_rate: 197 }, time_in_zone: [{ hr_zone_high_boundary: [101, 119, 139, 163, 179, 199] }] })!.maxHr).toBe(197)
    // tops that don't rise make no zones
    expect(garminHrNumbers({ ...garmin, time_in_zone: [{ hr_zone_high_boundary: [101, 119, 119, 163, 179], max_heart_rate: 199 }] })).toEqual({ lthr: null, maxHr: 199, bottoms: null })
  })
  it('reads the threshold and max heart rate a Garmin writes, and nothing from anyone else', async () => {
    const { garminHrNumbers } = await import('../fit/import')
    expect(garminHrNumbers({ ...garmin, zones_target: { threshold_heart_rate: 171, max_heart_rate: 193 } })).toEqual({ lthr: 171, maxHr: 193, bottoms: null })
    expect(garminHrNumbers({ ...garmin, time_in_zone: [{ max_heart_rate: 190 }] })).toEqual({ lthr: null, maxHr: 190, bottoms: null })
    expect(garminHrNumbers({ file_ids: [{ manufacturer: 'wahoo_fitness' }], zones_target: { threshold_heart_rate: 171 }, time_in_zone: [{ hr_zone_high_boundary: [101, 119, 139, 163, 179] }] })).toBeNull()
    expect(garminHrNumbers({ ...garmin, zones_target: { threshold_heart_rate: 20 } })).toBeNull()
  })
})
