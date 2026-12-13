import { describe, expect, it } from 'vitest'
import { trendPoints } from './garmin-trends'

describe('trendPoints', () => {
  // the review: a day the watch wasn't worn dipped every chart to 0
  it('leaves out days Garmin didn’t measure, zeros included', () => {
    const days = [
      { day: '2026-12-10', restingHr: 48 },
      { day: '2026-12-11', restingHr: 0 },
      { day: '2026-12-12', restingHr: null },
      { day: '2026-12-13', restingHr: 50 },
    ]
    expect(trendPoints(days, (d) => d.restingHr).map((p) => p[1])).toEqual([48, 50])
  })
})
