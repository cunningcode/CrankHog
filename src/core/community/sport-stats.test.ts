import { describe, expect, it } from 'vitest'
import { sportStats } from './sport-stats'

const of = (s: Parameters<typeof sportStats>[0]) => sportStats(s, 'imperial', 'mph').map((x) => `${x.label} ${x.value}`)

describe('a feed card’s numbers', () => {
  it('gives a run distance, pace, time and climb', () => {
    expect(of({ sport: 'run', movingS: 6240, distanceM: 19_312, climbM: 61 })).toEqual(['Distance 12 mi', 'Pace 8:40 /mi', 'Time 1h 44m', 'Climb 200 ft'])
  })
  it('gives a swim yards and pace a hundred, never climbing', () => {
    expect(of({ sport: 'swim', movingS: 1800, distanceM: 1371.6, climbM: 5 })).toEqual(['Distance 1,500 yd', 'Pace 2:00 /100 yd', 'Time 30m'])
  })
  it('gives a gym session its time alone, and a hike its distance', () => {
    expect(of({ sport: 'other', movingS: 3600, distanceM: 0, climbM: null })).toEqual(['Time 1h 00m'])
    expect(of({ sport: 'other', movingS: 3600, distanceM: 4828, climbM: null })).toEqual(['Time 1h 00m', 'Distance 3 mi'])
  })
})
