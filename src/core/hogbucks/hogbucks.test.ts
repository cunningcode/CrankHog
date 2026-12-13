import { describe, expect, it } from 'vitest'
import { cadenceLocked, earnedOfRide, earnedOfSummary, lthrForWorkout, LOCK_S, readIcuZones } from './earn'
import { hogState, hungryBite, hungryPlan } from './hungry'
import { activityKind, EMPTY_MEMORY, existingRefs, pruneMemory, readMemory, refWorkout, remember, RETRY_MS, STREAMS_WAIT_MS, workoutRef, workoutsToPay } from './plan'
import { hogbucks, nextRank, rankedUp, rankFor } from './ranks'
import { payFor, payMilli, readRates, wholeSeconds } from './rates'
import { LOWER_EVERY_MS, maxHeld10s, nextPayZones, readPayZones, resolveHrZones, tanakaMaxHr } from './zones'

const NOW = Date.UTC(2026, 11, 13)
const DAY = 86_400_000

const fill = (n: number, v: number) => Array.from({ length: n }, () => v)

describe('rates', () => {
  it('pays 1 to 7 a minute by zone', () => {
    expect(payFor([60, 0, 0, 0, 0, 0, 0])).toBe(1)
    expect(payFor([0, 0, 0, 0, 0, 0, 60])).toBe(7)
    expect(payFor([600, 600, 600, 600, 600, 600, 600])).toBe(280)
  })
  it('carries fractions instead of rounding them away', () => {
    // 37:20 in Zone 2 is 74.67 Hogbucks: 74 now, 666 thousandths carried
    expect(payMilli([0, 37 * 60 + 20, 0, 0, 0, 0, 0])).toBe(74_666)
    expect(payFor([0, 37 * 60 + 20, 0, 0, 0, 0, 0])).toBe(74)
    expect(payFor([0, 37 * 60 + 20, 0, 0, 0, 0, 0], undefined, 400)).toBe(75)
  })
  it('falls back to the defaults for rates that make no sense', () => {
    expect(readRates([1, 2, 3])).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(readRates([2, 2, 2, 2, 2, 2, 2])).toEqual([2, 2, 2, 2, 2, 2, 2])
    expect(readRates(['1', 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('rounds seconds so the whole stays whole', () => {
    expect(wholeSeconds([0.4, 0.4, 0.4, 0, 0, 0, 0]).reduce((a, b) => a + b)).toBe(1)
  })
})

describe('zones', () => {
  const base = { set: {}, now: NOW }
  it('takes the rider’s own numbers first', () => {
    expect(resolveHrZones({ ...base, set: { lthr: 170 }, garmin: { lthr: 160 } })).toMatchObject({ lthr: 170, source: 'set' })
    expect(resolveHrZones({ ...base, set: { maxHr: 190 } })).toMatchObject({ lthr: 169, maxHr: 190, source: 'set' })
  })
  it('then Garmin, intervals.icu, rides, age and a guess, in that order', () => {
    expect(resolveHrZones({ ...base, garmin: { lthr: 165 }, intervals: { lthr: 160 } }).source).toBe('garmin')
    expect(resolveHrZones({ ...base, intervals: { lthr: 160 } }).source).toBe('intervals')
    expect(resolveHrZones({ ...base, seen: { maxHr: 192, rides: 2 }, birthYear: 1990 })).toMatchObject({ source: 'learned', maxHr: 192 })
    expect(resolveHrZones({ ...base, seen: { maxHr: 192, rides: 1 }, birthYear: 1990 }).source).toBe('age')
    expect(resolveHrZones(base)).toMatchObject({ source: 'guess', maxHr: 185, lthr: 165 })
  })
  it('estimates max heart rate from age with Tanaka', () => {
    // 36 in 2026: 208 − 25.2
    expect(tanakaMaxHr(1990, NOW)).toBe(183)
    expect(resolveHrZones({ ...base, birthYear: 1990 })).toMatchObject({ source: 'age', maxHr: 183, lthr: 163 })
    expect(tanakaMaxHr(2024, NOW)).toBeNull()
  })
  it('never lets the LTHR sit under 85 % of a max the strap has seen twice', () => {
    expect(resolveHrZones({ ...base, set: { lthr: 120 }, seen: { maxHr: 190, rides: 2 } })).toMatchObject({ lthr: 162, floored: true })
    expect(resolveHrZones({ ...base, set: { lthr: 120 }, seen: { maxHr: 190, rides: 1 } }).lthr).toBe(120)
  })
  it('applies a change that pays less at once, and one that pays more only every 30 days', () => {
    const first = nextPayZones(null, { lthr: 170, maxHr: null, source: 'set' }, NOW)
    expect(first.lthr).toBe(170)
    const higher = nextPayZones(first, { lthr: 175, maxHr: null, source: 'set' }, NOW + DAY)
    expect(higher.lthr).toBe(175)
    const lower = nextPayZones(higher, { lthr: 160, maxHr: null, source: 'set' }, NOW + 2 * DAY)
    expect(lower).toMatchObject({ lthr: 160, loweredAt: NOW + 2 * DAY })
    const again = nextPayZones(lower, { lthr: 150, maxHr: null, source: 'set' }, NOW + 10 * DAY)
    expect(again).toBe(lower)
    const later = nextPayZones(lower, { lthr: 150, maxHr: null, source: 'set' }, NOW + 2 * DAY + LOWER_EVERY_MS)
    expect(later.lthr).toBe(150)
  })
  it('keeps the same object when nothing changed, and reads pinned zones back', () => {
    const z = nextPayZones(null, { lthr: 170, maxHr: 190, source: 'set' }, NOW)
    expect(nextPayZones(z, { lthr: 170, maxHr: 190, source: 'set' }, NOW + DAY)).toBe(z)
    expect(readPayZones(JSON.parse(JSON.stringify(z)))).toEqual(z)
    expect(readPayZones({ lthr: 10, source: 'set', at: 1 })).toBeNull()
  })
  it('finds the highest 10-second heart rate, spikes left out', () => {
    const hr = [...fill(30, 150), ...fill(10, 180), 240, ...fill(20, 150)]
    expect(maxHeld10s(hr)).toBe(180)
    expect(maxHeld10s(fill(5, 150))).toBeNull()
  })
})

describe('earning', () => {
  const ride = (hr: number[], power: number[], cadence = fill(hr.length, 90)) => ({ hr, power, cadence, length: hr.length })
  it('pays a ride by heart rate against Friel zones', () => {
    // LTHR 170: 130 is Z1 (< 81 %), 160 Z4 (94–99 %)
    const e = earnedOfRide(ride([...fill(60, 130), ...fill(60, 160)], fill(120, 200)), { lthr: 170, ftpW: 250 })
    expect(e.zoneS).toEqual([60, 0, 0, 60, 0, 0, 0])
    expect(e.basis).toBe('hr')
  })
  it('fills strap drop-outs with power, and seconds with neither at Zone 2', () => {
    const e = earnedOfRide(ride([...fill(10, 150), ...fill(10, Number.NaN), ...fill(10, Number.NaN)], [...fill(20, 300), ...fill(10, Number.NaN)]), { lthr: 170, ftpW: 250 })
    // 150/170 = 88 % → Z2; 300 W at FTP 250 = 120 % → Z5; then Zone 2
    expect(e.zoneS).toEqual([0, 20, 0, 0, 10, 0, 0])
    expect(e.basis).toBe('mixed')
  })
  it('pays a cadence-locked wrist strap by power', () => {
    const n = LOCK_S + 10
    const s = ride(fill(n, 91), fill(n, 150), fill(n, 90))
    expect(cadenceLocked(s).filter(Boolean).length).toBe(n)
    const e = earnedOfRide(s, { lthr: 170, ftpW: 250 })
    // 150 W at FTP 250 = 60 % → Z2
    expect(e.zoneS[1]).toBe(n)
    expect(e.lockedS).toBe(n)
  })
  it('doesn’t call a short spell near the cadence a lock', () => {
    const s = ride(fill(120, 91), fill(120, 150), fill(120, 90))
    expect(cadenceLocked(s).some(Boolean)).toBe(false)
  })
  it('maps intervals.icu’s zones onto the rider’s', () => {
    const icu = readIcuZones({ s: [600, 1200, 0, 0, 0, 0, 0], bpm: [130, 150, 160, 170, 175, 180, 200] })!
    const e = earnedOfSummary({ movingS: 1800, group: 'run', avgHr: 140, icuZones: icu }, { lthr: 170, ftpW: null })
    // middles 113 (Z1) and 140 (Z2)
    expect(e.zoneS).toEqual([600, 1200, 0, 0, 0, 0, 0])
    expect(e.basis).toBe('zones')
  })
  it('pays an average-only workout at the average’s zone, and nothing-known at Zone 2', () => {
    expect(earnedOfSummary({ movingS: 600, group: 'swim', avgHr: 150 }, { lthr: 170, ftpW: null }).zoneS).toEqual([0, 600, 0, 0, 0, 0, 0])
    expect(earnedOfSummary({ movingS: 600, group: 'other', avgHr: null }, { lthr: 170, ftpW: null })).toEqual({ zoneS: [0, 600, 0, 0, 0, 0, 0], basis: 'z2' })
    expect(earnedOfSummary({ movingS: 600, group: 'ride', avgHr: null, watts: 240 }, { lthr: 170, ftpW: 250 })).toMatchObject({ basis: 'avg-power', zoneS: [0, 0, 0, 600, 0, 0, 0] })
  })
  it('lifts the LTHR for runs without their own zones', () => {
    expect(lthrForWorkout({ group: 'run', icuLthr: null }, 170, 'age')).toBe(175)
    expect(lthrForWorkout({ group: 'run', icuLthr: 178 }, 170, 'intervals')).toBe(178)
    expect(lthrForWorkout({ group: 'run', icuLthr: 178 }, 170, 'set')).toBe(175)
    expect(lthrForWorkout({ group: 'swim', icuLthr: null }, 170, 'set')).toBe(170)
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
  it('reads the threshold and max heart rate a Garmin writes, and nothing from anyone else', async () => {
    const { garminHrNumbers } = await import('../fit/import')
    expect(garminHrNumbers({ file_ids: [{ manufacturer: 'garmin' }], zones_target: { threshold_heart_rate: 171, max_heart_rate: 193 } })).toEqual({ lthr: 171, maxHr: 193 })
    expect(garminHrNumbers({ file_ids: [{ manufacturer: 'garmin' }], time_in_zone: [{ max_heart_rate: 190 }] })).toEqual({ lthr: null, maxHr: 190 })
    expect(garminHrNumbers({ file_ids: [{ manufacturer: 'wahoo_fitness' }], zones_target: { threshold_heart_rate: 171 } })).toBeNull()
    expect(garminHrNumbers({ file_ids: [{ manufacturer: 'garmin' }], zones_target: { threshold_heart_rate: 20 } })).toBeNull()
  })
})
