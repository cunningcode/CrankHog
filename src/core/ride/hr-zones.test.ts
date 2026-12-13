import { describe, expect, it } from 'vitest'
import { zoneBottoms, type HrZones } from '../metrics/hr-zones5'
import { hrZonesSubtitle, rideHrZones, storedHrZones } from './hr-zones'
import type { RideSummary } from './types'

type Fields = Pick<RideSummary, 'hrZonesS' | 'hrZonesFrom' | 'athlete'>
const ride = (over: Partial<Fields> = {}): Fields => ({ hrZonesS: [], athlete: { ftpW: 250, weightKg: 75 }, ...over })

// ten minutes at each of 100, 140 and 160 bpm
const hr = [...Array<number>(600).fill(100), ...Array<number>(600).fill(140), ...Array<number>(600).fill(160)]
const NOW: HrZones = { maxHr: 200, bottoms: zoneBottoms(200), source: 'learned' } // 100, 120, 140, 160, 180

describe('a ride’s time in heart-rate zones', () => {
  it('is what a ride saved in the five zones counted, whatever its heart rate says now', () => {
    const r = ride({ hrZonesS: [600, 0, 600, 600, 0], hrZonesFrom: 'garmin' })
    expect(rideHrZones(r, hr, NOW)).toEqual({ seconds: [600, 0, 600, 600, 0], from: { kind: 'ride', source: 'garmin' } })
    expect(storedHrZones(r)).toEqual({ seconds: [600, 0, 600, 600, 0], from: { kind: 'ride', source: 'garmin' } })
  })

  it('counts an older ride again from its heart rate by its own max heart rate, never rewriting it', () => {
    // Friel's seven on an LTHR of 165, as rides were saved before
    const r = ride({ hrZonesS: [600, 0, 1200, 0, 0, 0, 0], athlete: { ftpW: 250, weightKg: 75, lthr: 165, maxHr: 190 } })
    // 95, 114, 133, 152, 171 for 190: 100 is Zone 1, 140 Zone 3, 160 Zone 4
    expect(rideHrZones(r, hr, NOW)).toEqual({ seconds: [600, 0, 600, 600, 0], from: { kind: 'max', maxHr: 190 } })
    expect(r.hrZonesS).toEqual([600, 0, 1200, 0, 0, 0, 0])
  })

  it('counts an older ride with no max heart rate of its own by the rider’s zones now', () => {
    const r = ride({ hrZonesS: [600, 0, 1200, 0, 0, 0, 0], athlete: { ftpW: 250, weightKg: 75, lthr: 165 } })
    // 100, 120, 140, 160, 180 for 200: 100 is Zone 1, 140 Zone 3, 160 Zone 4
    expect(rideHrZones(r, hr, NOW)).toEqual({ seconds: [600, 0, 600, 600, 0], from: { kind: 'now', source: 'learned', maxHr: 200 } })
  })

  it('shows Friel’s seven as nothing when there’s no heart rate to count again or no zones to count by', () => {
    const friel = ride({ hrZonesS: [600, 0, 1200, 0, 0, 0, 0], athlete: { ftpW: 250, weightKg: 75, lthr: 165 } })
    expect(rideHrZones(friel, null, NOW)).toBeNull()
    expect(rideHrZones(friel, hr, null)).toBeNull() // a friend's ride: their zones aren't known here
    expect(storedHrZones(friel)).toBeNull()
  })

  it('reads an older ride’s five by percent of its max as Garmin’s percentages when it can’t count again', () => {
    const r = ride({ hrZonesS: [600, 0, 1200, 1200, 0], athlete: { ftpW: 250, weightKg: 75, maxHr: 190 } })
    expect(rideHrZones(r, null, null)).toEqual({ seconds: [600, 0, 1200, 1200, 0], from: { kind: 'max', maxHr: 190 } })
    expect(storedHrZones(r)).toEqual({ seconds: [600, 0, 1200, 1200, 0], from: { kind: 'max', maxHr: 190 } })
    // a friend's ride with heart rate hidden: no max, no seconds
    expect(storedHrZones(ride({ hrZonesS: [] }))).toBeNull()
  })

  it('is nothing without heart rate', () => {
    expect(rideHrZones(ride({ hrZonesS: [0, 0, 0, 0, 0], hrZonesFrom: 'set' }), null, NOW)).toBeNull()
    expect(rideHrZones(ride(), new Float32Array([Number.NaN, Number.NaN]), NOW)).toBeNull()
    expect(rideHrZones(ride(), [], NOW)).toBeNull()
  })

  it('reads a friend’s ride shared by an older build, which may lack fields', () => {
    expect(rideHrZones({ athlete: undefined } as unknown as Fields, hr, null)).toBeNull()
  })

  it('says which zones and where they came from', () => {
    expect(hrZonesSubtitle({ kind: 'ride', source: 'garmin' })).toBe('Five zones by % of max HR · From your Garmin')
    expect(hrZonesSubtitle({ kind: 'ride', source: 'garmin' }, true)).toBe('Five zones by % of max HR')
    expect(hrZonesSubtitle({ kind: 'max', maxHr: 190 })).toBe('Five zones by % of max HR · Max HR at the time: 190 bpm')
    expect(hrZonesSubtitle({ kind: 'now', source: 'set', maxHr: 186 })).toBe('Five zones by % of max HR · Your zones now, max 186 bpm')
  })
})
