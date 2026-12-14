import { describe, expect, it } from 'vitest'
import type { RideSummary } from '@core/ride/types'
import { newlyUnlocked } from '@core/wardrobe'
import { freshUnlocks } from './store'
import { finishingRide, unlockInput, unlocksOf, type UnlockData } from './unlock-data'

/**
 * A morning, 9 am in the machine's own time zone, which the unlock rules read the hour in (unlock-data.ts offsetAt): never
 * an early bird's (3 to 6 am) or a night owl's (9 pm on), wherever the tests run. A fixed UTC hour is one of those
 * somewhere (09:00 UTC is 4 am in New York).
 */
const morning = (day: number) => new Date(2026, 0, day, 9).getTime()

const ride = (id: string, over: Partial<RideSummary> = {}): RideSummary =>
  ({
    id,
    startedAt: morning(5),
    endedAt: morning(5) + 3_600_000,
    movingS: 3600,
    distanceM: 30_000,
    elevationGainM: 300,
    kj: 700,
    tss: 60,
    kind: 'free',
    simulated: false,
    mmp: [],
    ...over,
  }) as RideSummary

const data = (rides: RideSummary[], over: Partial<UnlockData> = {}): UnlockData => ({ rides, ftp: [], weightKg: 75, journeysFinishedBy: [], secrets: [], ...over })

describe('the wardrobe’s unlock data', () => {
  it('maps rides with their distance, climb and kind, and leaves simulated ones to the rules', () => {
    const input = unlockInput(data([ride('a', { simulated: true }), ride('b', { kind: 'workout' })]))
    expect(input.rides.map((r) => [r.id, r.kind, r.simulated, r.climbM])).toEqual([
      ['a', 'free', true, 300],
      ['b', 'workout', false, 300],
    ])
  })

  it('earns achievement unlocks from the rides', () => {
    const test = ride('t', { kind: 'ftp-test' })
    expect(unlockInput(data([test])).achievements.has('ftp-test')).toBe(true)
    expect(unlocksOf(data([test])).unlocked.has('helmet.leather')).toBe(true)
  })

  it('says what one ride unlocked, by taking it back out', () => {
    const d = data([ride('a'), ride('b'), ride('c')])
    // the third ride opens the third-ride colours, and the jeans (three rides in a week)
    expect(newlyUnlocked(unlocksOf(d, 'c'), unlocksOf(d))).toEqual(['jersey.plain-blue', 'pants.jeans', 'pants.plain-white'])
  })

  it('lists the FTP a ride set and the journey it finished on that ride, and only there', () => {
    const test = ride('t', { kind: 'ftp-test', startedAt: morning(6) })
    const d = data([ride('a'), ride('b'), test], {
      ftp: [
        { date: Date.UTC(2025, 11, 1), ftpW: 250 },
        { date: test.startedAt, ftpW: 320, rideId: 't' },
      ],
      journeysFinishedBy: ['b'],
    })
    // 320 W at 75 kg is 4.27 W/kg: the visor came with the test that set it
    expect(newlyUnlocked(unlocksOf(d, 't'), unlocksOf(d))).toEqual(expect.arrayContaining(['helmet.leather', 'helmet.visor']))
    // the Track bike came with the ride that finished the journey
    expect(newlyUnlocked(unlocksOf(d, 'b'), unlocksOf(d))).toContain('bike.track')
    expect(newlyUnlocked(unlocksOf(d, 'a'), unlocksOf(d))).not.toContain('bike.track')
    expect(newlyUnlocked(unlocksOf(d, 'a'), unlocksOf(d))).not.toContain('helmet.visor')
    // a journey whose finishing ride isn't known stays finished whichever ride is taken out
    expect(unlocksOf({ ...d, journeysFinishedBy: [null] }, 'b').unlocked.has('bike.track')).toBe(true)
  })

  it('finds the ride that took a journey to its end', () => {
    const rides = [
      { rideId: 'a', at: 10, fromM: 0, toM: 600 },
      { rideId: 'b', at: 20, fromM: 600, toM: 999.5 },
      { rideId: 'c', at: 30, fromM: 0, toM: 1000 },
    ]
    expect(finishingRide({ lengthM: 1000, finishedAt: 20, rides })).toBe('b')
    expect(finishingRide({ lengthM: 1000, finishedAt: 10, rides: rides.slice(0, 1) })).toBe('a')
    expect(finishingRide({ lengthM: 1000, finishedAt: 5, rides: [] })).toBeNull()
  })

  it('counts as fresh only earned items the rider has not seen, never the free ones', () => {
    const u = unlocksOf(data([ride('a')]))
    // an hour's ride: the first rung of the minutes ladder too
    expect(freshUnlocks(u, [])).toEqual(['jersey.plain-red', 'pants.plain-grey', 'bits.streamers', 'trail.dust'])
    expect(freshUnlocks(u, ['jersey.plain-red', 'trail.dust'])).toEqual(['pants.plain-grey', 'bits.streamers'])
  })
})
