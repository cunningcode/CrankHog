import { describe, expect, it } from 'vitest'
import { BUILTIN_WORKOUTS } from './builtins'
import { FTP_TESTS } from './ftp-tests'
import { suggestNextWorkout, type SuggestInput } from './suggest'

const base: SuggestInput = { hasFtp: true, daysSinceTest: 10, tsb: 0, lastRpe: 6, hardRidesLast7: 1, hoursSinceLastRide: 24 }
const pick = (over: Partial<SuggestInput>) => suggestNextWorkout({ ...base, ...over }).workoutId

describe('suggestNextWorkout', () => {
  it('follows form, feel and load', () => {
    expect(pick({ hasFtp: false })).toBe('builtin:ramp-test')
    expect(pick({ lastRpe: 10, hoursSinceLastRide: 12 })).toBe('builtin:recovery-spin-30')
    expect(pick({ lastRpe: 10, hoursSinceLastRide: 60 })).toBe('builtin:sweet-spot-3x12') // that was days ago
    expect(pick({ tsb: -30 })).toBe('builtin:recovery-spin-30')
    expect(pick({ daysSinceTest: 50, tsb: -5 })).toBe('builtin:ftp-test-20min')
    expect(pick({ daysSinceTest: 50, tsb: -15 })).toBe('builtin:endurance-60') // too tired to test well
    expect(pick({ hardRidesLast7: 3 })).toBe('builtin:endurance-60')
    expect(pick({ tsb: 8 })).toBe('builtin:vo2max-5x4')
    expect(pick({})).toBe('builtin:sweet-spot-3x12')
  })

  it('never suggests hard work after a bad night', () => {
    for (const over of [{ tsb: 9 }, { hasFtp: false }, { daysSinceTest: 50 }, {}]) {
      expect(pick({ ...over, recovery: 'rest' })).toBe('builtin:recovery-spin-30')
      expect(pick({ ...over, recovery: 'steady' })).toBe('builtin:endurance-60')
      expect(pick({ ...over, recovery: 'ready' })).toBe(pick(over))
    }
    expect(pick({ tsb: -30, recovery: 'steady' })).toBe('builtin:recovery-spin-30')
  })

  // a 12-mile run done, nothing left on the plan, and Home said "Sweet Spot 3×12"
  it('never puts hard work on top of a day’s training already done', () => {
    for (const over of [{}, { tsb: 9 }, { tsb: null }, { hasFtp: false }, { daysSinceTest: 50 }, { recovery: 'ready' as const }]) expect(pick({ ...over, loadToday: 130 })).toBe('builtin:recovery-spin-30')
    // a short warm-up or a stretch isn't the day's training
    expect(pick({ loadToday: 15 })).toBe('builtin:sweet-spot-3x12')
  })

  it('only ever suggests workouts that exist', () => {
    const ids = new Set([...BUILTIN_WORKOUTS, ...FTP_TESTS].map((w) => w.id))
    for (const over of [{ hasFtp: false }, { tsb: -30 }, { daysSinceTest: 50 }, { hardRidesLast7: 4 }, { tsb: 9 }, {}]) expect(ids.has(pick(over))).toBe(true)
  })
})
