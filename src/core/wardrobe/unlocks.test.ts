import { describe, expect, it } from 'vitest'
import { computeUnlocks, newlyUnlocked, wornOutfit, type UnlockInput, type UnlockRide } from './unlocks'
import { CATALOG } from './catalog'
import { DEFAULT_OUTFIT } from './outfit'

const DAY = 86_400_000
const T0 = Date.UTC(2026, 0, 5, 9) // a Monday morning
let n = 0
const ride = (over: Partial<UnlockRide> = {}): UnlockRide => ({
  id: `r${n++}`,
  startedAt: T0,
  movingS: 3600,
  distanceM: 30_000,
  climbM: 200,
  kind: 'free',
  simulated: false,
  utcOffsetMin: 0,
  ...over,
})
const input = (over: Partial<UnlockInput> = {}): UnlockInput => ({ rides: [], achievements: new Set(), journeysFinished: 0, secrets: [], ...over })
const free = CATALOG.filter((i) => i.unlock.kind === 'free').map((i) => i.id)

describe('computeUnlocks', () => {
  it('opens the Hoarfrost kit with a real ride of the mission to its end, and never a simulated one', () => {
    const kit = ['helmet.hoarfrost', 'jersey.hoarfrost', 'pants.hoarfrost', 'bike.hoarfrost']
    const none = computeUnlocks(input({ rides: [ride()] }))
    for (const id of kit) expect(none.unlocked.has(id)).toBe(false)
    expect(none.progress['helmet.hoarfrost']).toBeUndefined()
    const sim = computeUnlocks(input({ rides: [ride({ mission: 'hoarfrost', simulated: true })] }))
    expect(sim.unlocked.has('bike.hoarfrost')).toBe(false)
    const done = computeUnlocks(input({ rides: [ride({ mission: 'hoarfrost' })] }))
    for (const id of kit) expect(done.unlocked.has(id)).toBe(true)
  })

  it('opens only the free items for a new rider', () => {
    expect([...computeUnlocks(input()).unlocked].sort()).toEqual([...free].sort())
  })

  it('counts rides, hours and distance, and never a simulated ride', () => {
    const one = computeUnlocks(input({ rides: [ride()] }))
    expect(one.unlocked.has('jersey.plain-red')).toBe(true) // first ride
    expect(one.unlocked.has('pants.plain-grey')).toBe(true)
    expect(one.unlocked.has('jersey.plain-blue')).toBe(false) // 3 rides
    const sims = computeUnlocks(input({ rides: [ride({ simulated: true }), ride({ simulated: true }), ride({ simulated: true })] }))
    expect(sims.unlocked.has('jersey.plain-red')).toBe(false)
    const long = computeUnlocks(input({ rides: Array.from({ length: 5 }, (_, i) => ride({ startedAt: T0 + i * DAY })) }))
    expect(long.unlocked.has('jersey.plain-green')).toBe(true) // 5 h
    expect(long.unlocked.has('jersey.plain-yellow')).toBe(true) // 100 km (150 km)
    expect(long.unlocked.has('jersey.plain-orange')).toBe(false) // 250 km
  })

  it('reports progress toward a locked item, and none once it is open', () => {
    const u = computeUnlocks(input({ rides: [ride(), ride()] }))
    expect(u.progress['jersey.plain-blue']).toEqual({ value: 2, target: 3 })
    expect(u.progress['helmet.aero']).toEqual({ value: 2, target: 100 })
    expect(u.progress['jersey.plain-red']).toBeUndefined()
  })

  it('opens achievement items when every named achievement is earned', () => {
    expect(computeUnlocks(input({ achievements: new Set(['ftp-test']) })).unlocked.has('helmet.leather')).toBe(true)
    expect(computeUnlocks(input({ achievements: new Set(['early-bird']) })).unlocked.has('pants.knickers')).toBe(false)
    expect(computeUnlocks(input({ achievements: new Set(['early-bird', 'night-owl']) })).unlocked.has('pants.knickers')).toBe(true)
  })

  it('meets a monthly goal only within one calendar month, in the rider’s own time', () => {
    // 8,849 m: five rides of 1,800 m in January
    const jan = Array.from({ length: 5 }, (_, i) => ride({ startedAt: T0 + i * DAY, climbM: 1800 }))
    expect(computeUnlocks(input({ rides: jan })).unlocked.has('jersey.dots')).toBe(true)
    // split across the turn of the month, it isn't met
    const split = [...jan.slice(0, 3), ...jan.slice(3).map((r) => ({ ...r, startedAt: Date.UTC(2026, 1, 3, 9) }))]
    expect(computeUnlocks(input({ rides: split })).unlocked.has('jersey.dots')).toBe(false)
    // 20 h in a month
    const hours = Array.from({ length: 10 }, (_, i) => ride({ startedAt: T0 + i * DAY, movingS: 7200 }))
    expect(computeUnlocks(input({ rides: hours })).unlocked.has('jersey.lanes')).toBe(true)
    // a ride late on 31 January in UTC is 1 February 8 hours east
    const late = ride({ startedAt: Date.UTC(2026, 0, 31, 20), utcOffsetMin: 480, climbM: 5000 })
    const feb = ride({ startedAt: Date.UTC(2026, 1, 2, 1), utcOffsetMin: 480, climbM: 4000 })
    expect(computeUnlocks(input({ rides: [late, feb] })).unlocked.has('helmet.climber')).toBe(true)
    expect(computeUnlocks(input({ rides: [{ ...late, utcOffsetMin: 0 }, { ...feb, utcOffsetMin: 0 }] })).unlocked.has('helmet.climber')).toBe(false)
  })

  it('opens the solo challenges', () => {
    expect(computeUnlocks(input({ journeysFinished: 1 })).unlocked.has('bike.track')).toBe(true)
    expect(computeUnlocks(input({ rides: [ride({ kind: 'workout', movingS: 7200 })] })).unlocked.has('bike.tt')).toBe(true)
    expect(computeUnlocks(input({ rides: [ride({ kind: 'free', movingS: 9000 })] })).unlocked.has('bike.tt')).toBe(false)
    expect(computeUnlocks(input({ rides: [ride({ climbM: 2000 })] })).unlocked.has('bike.gravel')).toBe(true)
    const week = Array.from({ length: 7 }, (_, i) => ride({ startedAt: T0 + i * DAY }))
    expect(computeUnlocks(input({ rides: week })).unlocked.has('pants.warmers')).toBe(true)
    const gap = week.map((r, i) => (i === 6 ? { ...r, startedAt: T0 + 8 * DAY } : r))
    expect(computeUnlocks(input({ rides: gap })).progress['pants.warmers']).toEqual({ value: 6, target: 7 })
  })

  it('opens items for climbing in total and journeys finished, and says how far along they are', () => {
    const climb = (m: number) => ({ id: `c${m}`, startedAt: Date.UTC(2026, 0, 5, 9), movingS: 3600, distanceM: 20_000, climbM: m, kind: 'free', simulated: false, utcOffsetMin: 0 })
    const some = computeUnlocks({ rides: [climb(4000), climb(5000), { ...climb(9000), simulated: true }], achievements: new Set(), journeysFinished: 4, secrets: [] })
    expect(some.unlocked.has('bike.mtb')).toBe(false)
    expect(some.progress['bike.mtb']).toEqual({ value: 9000, target: 10_000 })
    expect(some.progress['jersey.checker']).toEqual({ value: 4, target: 5 })
    const all = computeUnlocks({ rides: [climb(4000), climb(6000)], achievements: new Set(), journeysFinished: 10, secrets: [] })
    expect(all.unlocked.has('bike.mtb')).toBe(true)
    expect(all.unlocked.has('jersey.checker')).toBe(true)
    expect(all.unlocked.has('bike.track-gold')).toBe(true)
  })

  it('opens the whole Roman set with the secret, and nothing else', () => {
    const u = computeUnlocks(input({ secrets: ['spqr'] }))
    for (const id of ['helmet.crested', 'jersey.cuirass', 'pants.greaves', 'bike.chariot', 'back.shield']) expect(u.unlocked.has(id)).toBe(true)
    expect(u.unlocked.size).toBe(free.length + 5)
    expect(computeUnlocks(input()).unlocked.has('bike.chariot')).toBe(false)
  })
})

describe('wornOutfit', () => {
  it('wears what is chosen when it is open', () => {
    const unlocked = computeUnlocks(input({ secrets: ['spqr'] })).unlocked
    expect(wornOutfit({ ...DEFAULT_OUTFIT, bike: 'bike.chariot' }, unlocked).bike).toBe('bike.chariot')
  })

  it('falls back to the default for anything locked, unknown or in the wrong slot', () => {
    const unlocked = computeUnlocks(input()).unlocked
    expect(wornOutfit({ helmet: 'helmet.crested', jersey: 'jersey.gone', pants: 'helmet.aero', bike: 'bike.steel' }, unlocked)).toEqual({ ...DEFAULT_OUTFIT, bike: 'bike.steel' })
  })
})

describe('newlyUnlocked', () => {
  it('lists what a ride opened, in catalogue order', () => {
    const before = computeUnlocks(input({ rides: [ride(), ride()] }))
    const after = computeUnlocks(input({ rides: [ride(), ride(), ride()] }))
    expect(newlyUnlocked(before, after)).toEqual(['jersey.plain-blue', 'pants.plain-white'])
  })
})
