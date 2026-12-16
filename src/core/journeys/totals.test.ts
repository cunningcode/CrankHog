import { describe, expect, it } from 'vitest'
import { calendarDays, journeyTotals } from './progress'
import { journeyHighlights, journeyStats, stretchName, type JourneyRideNumbers } from './totals'

const DAY = 86_400_000
const ride = (id: string, o: Partial<JourneyRideNumbers> = {}): JourneyRideNumbers => ({ id, movingS: 3600, elevationGainM: 500, kj: 650, tss: 60, avgPower: 180, avgHr: 140, ...o })
const journey = {
  rides: [
    { rideId: 'a', at: 10 * DAY + 1000, fromM: 0, toM: 40_000 },
    { rideId: 'b', at: 12 * DAY + 5000, fromM: 40_000, toM: 100_000 },
    { rideId: 'c', at: 13 * DAY, fromM: 100_000, toM: 130_000 },
  ],
}

describe('journeyStats', () => {
  it('adds up the rides that moved the journey', () => {
    const s = journeyStats(journey, [ride('a'), ride('b', { movingS: 7200, kj: 1300, tss: 110, avgPower: 200, avgHr: 150, elevationGainM: 900 }), ride('c'), ride('other')])
    expect(s).toMatchObject({ rides: 3, ridesFound: 3, distanceM: 130_000, movingS: 14_400, climbM: 1900, kj: 2600, tss: 230, days: 4 })
    // time-weighted: an hour at 180, two at 200, an hour at 180
    expect(s.avgPower).toBe(190)
    expect(s.avgHr).toBe(145)
  })

  it('counts a deleted ride for its road only', () => {
    const s = journeyStats(journey, [ride('a'), ride('c')])
    expect(s).toMatchObject({ rides: 3, ridesFound: 2, distanceM: 130_000, movingS: 7200, kj: 1300 })
  })

  it('leaves out what no ride knows', () => {
    const s = journeyStats(journey, [ride('a', { elevationGainM: null, tss: null, avgPower: null, avgHr: null })])
    expect(s).toMatchObject({ climbM: null, tss: null, avgPower: null, avgHr: null })
  })

  it('has nothing for a journey not yet ridden', () => {
    expect(journeyStats({ rides: [] }, [])).toMatchObject({ rides: 0, movingS: 0, days: 0, firstAt: null, avgPower: null })
  })
})

describe('journeyHighlights and stretchName', () => {
  const course = {
    start: 'Paris',
    end: 'Rome',
    lengthM: 200_000,
    milestones: [
      { atM: 30_000, name: 'Fontainebleau', kind: 'place' },
      { atM: 90_000, name: 'Italy', kind: 'border' },
      { atM: 95_000, name: 'Mont Cenis', kind: 'summit' },
      { atM: 150_000, name: 'Florence', kind: 'place' },
    ],
  }

  it('names a point by the place it last passed', () => {
    expect(stretchName(course, 0)).toBe('Paris')
    expect(stretchName(course, 40_000)).toBe('Fontainebleau')
    expect(stretchName(course, 92_000)).toBe('Fontainebleau')
    expect(stretchName(course, 100_000)).toBe('Mont Cenis')
    expect(stretchName(course, 200_000)).toBe('Rome')
  })

  it('finds the longest, hilliest and fastest days and what was reached', () => {
    const h = journeyHighlights({ ...journey, progressM: 130_000 }, [ride('a', { elevationGainM: 1200 }), ride('b', { movingS: 7200 }), ride('c', { movingS: 900 })], course.milestones)
    expect(h.longest).toEqual({ day: 2, m: 60_000 })
    expect(h.climbiest).toEqual({ day: 1, m: 1200 })
    // 30 km in 15 minutes
    expect(h.fastest?.day).toBe(3)
    expect(h).toMatchObject({ places: 1, summits: 1, borders: ['Italy'] })
  })
})

describe('the review round', () => {
  const HOUR = 3_600_000
  const monday = Date.UTC(2026, 11, 14)
  // a rider in California: their days start at 08:00 UTC
  const california = (t: number) => Math.floor((t - 8 * HOUR) / DAY)
  const utc = (t: number) => Math.floor(t / DAY)

  it('counts calendar days, not 24-hour spans', () => {
    expect(calendarDays([monday + 18 * HOUR, monday + DAY + 8 * HOUR], utc)).toBe(2)
    expect(calendarDays([monday + 10 * HOUR], utc)).toBe(1)
    expect(calendarDays([], utc)).toBe(0)
  })

  it('on the rider’s own clock: a Californian’s 10:00 and 17:00 rides are one day', () => {
    const tenAm = monday + 18 * HOUR
    const fivePm = monday + DAY + 1 * HOUR
    expect(calendarDays([tenAm, fivePm], california)).toBe(1)
    expect(calendarDays([tenAm, fivePm], utc)).toBe(2)
  })

  it('the finish card and the journey page agree on days', () => {
    const j = { ...journey, id: 'j', courseId: 'c', name: 'J', kind: 'grand' as const, lengthM: 200_000, progressM: 130_000, createdAt: 0, updatedAt: 0, finishedAt: null }
    for (const dayOf of [utc, california]) expect(journeyTotals(j, dayOf).days).toBe(journeyStats(j, [], dayOf).days)
  })

  it('averages speed over the rides still in History only', () => {
    const three = {
      rides: [
        { rideId: 'a', at: 1, fromM: 0, toM: 40_000 },
        { rideId: 'b', at: 2, fromM: 40_000, toM: 80_000 },
        { rideId: 'c', at: 3, fromM: 80_000, toM: 120_000 },
      ],
    }
    const s = journeyStats(three, [ride('a'), ride('c')])
    expect(s.distanceM).toBe(120_000)
    expect(s.foundDistanceM).toBe(80_000)
    // 80 km in 2 h: 40 km/h, not 60
    expect((s.foundDistanceM / s.movingS) * 3.6).toBe(40)
  })

  it('takes TSS per ride over the rides that have it', () => {
    const s = journeyStats(journey, [ride('a', { tss: 100 }), ride('b', { tss: null }), ride('c', { tss: 50 })])
    expect(s).toMatchObject({ tss: 150, tssRides: 2 })
  })

  it('takes a map of the rides built once', () => {
    const map = new Map([ride('a'), ride('b')].map((r) => [r.id, r]))
    expect(journeyStats(journey, map).ridesFound).toBe(2)
  })
})
