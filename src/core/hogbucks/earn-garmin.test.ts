// Hogbucks for a Garmin activity, by the second at each heart rate (Ray, 2026-12-13: "can we also bring in the exact
// time in each HR zone? should help with easy calculation of hogbucks earned for the activity").
import { describe, expect, it } from 'vitest'
import { earnedOfHrHist, earnedOfSummary } from './earn'
import { GARMIN_DETAILS_WAIT_MS, readMemory, workoutsToPay } from './plan'
import { zoneBottoms } from './zones'

// Garmin's five zones from a max of 190: they start at 95, 114, 133, 152 and 171 bpm
const ZONES = { bottoms: zoneBottoms(190), ftpW: null }

describe('earnedOfHrHist', () => {
  it('pays each second in the zone its heart rate is in, where the average would have paid it all in one', () => {
    // half an hour easy at 130, half an hour hard at 172: the average (151) is all Zone 3
    const h = { lo: 130, s: [1800, ...new Array(41).fill(0), 1800] }
    expect(ZONES.bottoms).toEqual([95, 114, 133, 152, 171])
    expect(earnedOfHrHist(h, { movingS: 3600, avgHr: 151 }, ZONES)).toEqual({ zoneS: [0, 1800, 0, 0, 1800], basis: 'hr' })
    expect(earnedOfSummary({ movingS: 3600, group: 'run', avgHr: 151 }, ZONES).zoneS).toEqual([0, 0, 3600, 0, 0])
  })

  it('never pays more seconds than the moving time the database pays against: a stop at a light is scaled out', () => {
    const h = { lo: 140, s: [3000, 600] }
    const e = earnedOfHrHist(h, { movingS: 3000, avgHr: 141 }, ZONES)
    expect(e.zoneS.reduce((a, b) => a + b, 0)).toBe(3000)
    expect(e.zoneS[2]).toBe(3000)
  })

  it('pays time the strap missed at the average’s zone, or Zone 2 without one', () => {
    const h = { lo: 172, s: [600] }
    expect(earnedOfHrHist(h, { movingS: 1800, avgHr: 150 }, ZONES).zoneS).toEqual([0, 0, 1200, 0, 600])
    expect(earnedOfHrHist(h, { movingS: 1800, avgHr: null }, ZONES).zoneS).toEqual([0, 1200, 0, 0, 600])
  })

  it('pays a heart rate under Zone 1 as Zone 1', () => {
    expect(earnedOfHrHist({ lo: 80, s: [600] }, { movingS: 600, avgHr: 80 }, ZONES).zoneS).toEqual([600, 0, 0, 0, 0])
  })
})

describe('waiting for a Garmin activity’s samples', () => {
  const now = Date.UTC(2026, 11, 13, 12)
  const base = { rides: [], startedAt: 0, memory: readMemory(null), synced: () => true, now }
  const garmin = (id: string, endedAgoMs: number, garminExtras?: object) => ({ id, startedAt: now - endedAgoMs - 3_600_000, movingS: 3600, source: 'garmin', ...(garminExtras ? { garmin: garminExtras } : {}) })

  it('pays one with its seconds at each heart rate, or with samples and no heart rate, at once', () => {
    const got = workoutsToPay({ ...base, activities: [garmin('garmin-1', 60_000, { hrHist: { lo: 140, s: [3600] } }), garmin('garmin-2', 60_000, { files: { streams: 1 } })] })
    expect(got.map((c) => c.key)).toEqual(['garmin-1', 'garmin-2'])
  })

  it('waits a while for the samples of one that just ended, then pays it from its summary', () => {
    expect(workoutsToPay({ ...base, activities: [garmin('garmin-3', 60_000)] })).toEqual([])
    expect(workoutsToPay({ ...base, activities: [garmin('garmin-3', GARMIN_DETAILS_WAIT_MS + 1)] }).map((c) => c.key)).toEqual(['garmin-3'])
  })

  it('never holds up an activity from intervals.icu', () => {
    expect(workoutsToPay({ ...base, activities: [{ id: 'icu-1', startedAt: now - 3_700_000, movingS: 3600, source: 'intervals' }] }).map((c) => c.key)).toEqual(['icu-1'])
  })
})
