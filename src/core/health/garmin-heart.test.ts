import { describe, expect, it } from 'vitest'
import { maxHrPeaks, steadyRestingHr, watchZones } from './garmin-heart'

const NOW = Date.UTC(2026, 11, 12, 9)
const DAY = 86_400_000
const days = (bpm: number[]) => bpm.map((restingHr, i) => ({ day: `2026-12-${String(12 - i).padStart(2, '0')}`, restingHr }))
const act = (id: string, daysAgo: number, maxHr: number | null) => ({ id, startedAt: NOW - daysAgo * DAY, maxHr })

describe('steadyRestingHr', () => {
  it('is the middle of the newest seven days measured, not last night', () => {
    // newest first: last night's 58 (a late night out) is outvoted by the week
    expect(steadyRestingHr(days([58, 47, 48, 46, 47, 49, 48, 60, 61]))).toEqual({ day: '2026-12-12', bpm: 48, days: 7 })
  })

  it('leaves out days the watch wasn’t worn, and needs five days at least', () => {
    expect(steadyRestingHr(days([0, 47, 0, 48, 46, 0, 50, 49]))).toEqual({ day: '2026-12-11', bpm: 48, days: 5 })
    expect(steadyRestingHr(days([47, 0, 48, 0, 46, 50]))).toBeNull()
    expect(steadyRestingHr([])).toBeNull()
  })

  it('rounds the middle of an even count, and never takes a number the field wouldn’t', () => {
    expect(steadyRestingHr(days([47, 48, 49, 50, 51, 200]))).toEqual({ day: '2026-12-12', bpm: 49, days: 5 })
    expect(steadyRestingHr(days([46, 47, 48, 49, 50, 51]))).toEqual({ day: '2026-12-12', bpm: 49, days: 6 })
  })
})

describe('maxHrPeaks', () => {
  it('takes the highest an activity saw when another comes within 10 bpm, highest first', () => {
    const peaks = maxHrPeaks([act('a', 3, 181), act('b', 10, 186), act('c', 40, 177), act('d', 2, null), act('walk', 4, 104)], NOW)
    expect(peaks.map((p) => [p.id, p.maxHr])).toEqual([
      ['b', 186],
      ['a', 181],
      ['c', 177],
    ])
  })

  it('throws out spikes: over 220, or more than 10 over the next-highest, from the top down', () => {
    expect(maxHrPeaks([act('spike', 1, 205), act('a', 3, 186), act('b', 5, 184)], NOW).map((p) => p.id)).toEqual(['a', 'b'])
    expect(maxHrPeaks([act('silly', 1, 226), act('a', 3, 219), act('b', 5, 212)], NOW).map((p) => p.id)).toEqual(['a', 'b'])
    expect(maxHrPeaks([act('s1', 1, 214), act('s2', 2, 200), act('a', 3, 186), act('b', 5, 184)], NOW).map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('needs a second activity to believe the first, and reads only the last 90 days', () => {
    expect(maxHrPeaks([act('only', 1, 186)], NOW)).toEqual([])
    expect(maxHrPeaks([act('spike', 1, 214), act('a', 3, 186)], NOW)).toEqual([])
    expect(maxHrPeaks([act('a', 1, 186), act('old', 91, 185)], NOW)).toEqual([])
    expect(maxHrPeaks([act('a', 1, 186), act('b', 89, 185)], NOW).map((p) => p.id)).toEqual(['a', 'b'])
  })
})

describe('watchZones', () => {
  it('starts each zone a beat over the last one’s end, and Zone 5 ends at the max', () => {
    expect(watchZones([97, 116, 136, 155, 175, 194])).toEqual({ bottoms: [98, 117, 137, 156, 176], maxHr: 194 })
    expect(watchZones([97, 116, 136, 155, 175])).toEqual({ bottoms: [98, 117, 137, 156, 176], maxHr: null })
    // 255 is FIT's "none"
    expect(watchZones([97, 116, 136, 155, 175, 255])?.maxHr).toBeNull()
  })
  it('is null for anything that isn’t five rising zones', () => {
    for (const tops of [[], [97, 116, 136], [97, 116, 116, 155, 175, 194], [97, null, 136, 155, 175, 194]]) expect(watchZones(tops)).toBeNull()
  })
})
