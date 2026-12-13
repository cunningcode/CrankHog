import { describe, expect, it } from 'vitest'
import * as hogbucks from '../hogbucks/zones'
import {
  HR_ZONE_NAMES,
  hrZoneLabel,
  hrZoneRanges,
  hrZoneSeconds,
  readHrZones,
  resolveHrZones,
  ZONE_SOURCE_WORDS,
  zoneBottoms,
} from './hr-zones5'

const NOW = Date.UTC(2026, 11, 13)

describe('Garmin’s five heart-rate zones', () => {
  it('are the one model: Hogbucks reads the very same functions', () => {
    expect(hogbucks.resolveHrZones).toBe(resolveHrZones)
    expect(hogbucks.zoneBottoms).toBe(zoneBottoms)
    expect(hogbucks.ZONE_SOURCE_WORDS).toBe(ZONE_SOURCE_WORDS)
  })

  it('carry Garmin’s names in sentence case', () => {
    expect(HR_ZONE_NAMES).toEqual(['Warm up', 'Easy', 'Aerobic', 'Threshold', 'Maximum'])
  })

  it('come from the best source, as Hogbucks’ do: a max set beats intervals.icu and the age', () => {
    const z = resolveHrZones({ setMax: 190, intervalsMax: 200, birthYear: 1980, now: NOW })
    expect(z).toEqual({ maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set' })
    expect(resolveHrZones({ now: NOW })).toMatchObject({ maxHr: 185, source: 'guess' })
  })
})

describe('the ride screen’s HR zone field', () => {
  const bottoms = zoneBottoms(190) // 95, 114, 133, 152, 171

  it('names the zone a heart rate is in, each bottom starting its zone', () => {
    expect(hrZoneLabel(100, bottoms)).toBe('Z1 Warm up')
    expect(hrZoneLabel(113, bottoms)).toBe('Z1 Warm up')
    expect(hrZoneLabel(114, bottoms)).toBe('Z2 Easy')
    expect(hrZoneLabel(140, bottoms)).toBe('Z3 Aerobic')
    expect(hrZoneLabel(152, bottoms)).toBe('Z4 Threshold')
    expect(hrZoneLabel(171, bottoms)).toBe('Z5 Maximum')
    expect(hrZoneLabel(205, bottoms)).toBe('Z5 Maximum')
  })

  it('counts a heart rate under Zone 1 as Zone 1, as Hogbucks does', () => {
    expect(hrZoneLabel(70, bottoms)).toBe('Z1 Warm up')
  })

  it('follows a Garmin’s own edges as they are', () => {
    const own = resolveHrZones({ garmin: { maxHr: 186, bottoms: [95, 112, 125, 149, 167] }, now: NOW })
    expect(own.own).toBe(true)
    expect(hrZoneLabel(126, own.bottoms)).toBe('Z3 Aerobic') // Z2 by percentages of 186 (Z3 from 131)
  })

  it('shows nothing without a reading or zones', () => {
    expect(hrZoneLabel(null, bottoms)).toBeNull()
    expect(hrZoneLabel(0, bottoms)).toBeNull() // a strap that lost contact
    expect(hrZoneLabel(Number.NaN, bottoms)).toBeNull()
    expect(hrZoneLabel(140, undefined)).toBeNull()
    expect(hrZoneLabel(140, [100, 90, 120, 130, 140])).toBeNull()
  })
})

describe('time in zones', () => {
  it('counts a second a reading, missing ones nowhere and anything under Zone 1 in Zone 1', () => {
    const hr = [null, 0, Number.NaN, 80, 100, 120, 140, 160, 180, 180]
    expect(hrZoneSeconds(hr, zoneBottoms(190))).toEqual([2, 1, 1, 1, 2])
    expect(hrZoneSeconds(new Float32Array([Number.NaN, 150, 150]), zoneBottoms(190))).toEqual([0, 0, 2, 0, 0])
    expect(hrZoneSeconds([], zoneBottoms(190))).toEqual([0, 0, 0, 0, 0])
  })

  it('gives each zone’s range for a table, the top one open', () => {
    expect(hrZoneRanges(zoneBottoms(190))).toEqual([
      { lo: 95, hi: 113 },
      { lo: 114, hi: 132 },
      { lo: 133, hi: 151 },
      { lo: 152, hi: 170 },
      { lo: 171, hi: null },
    ])
  })
})

describe('reading zones back', () => {
  it('keeps sensible zones and their flags, and refuses the rest', () => {
    expect(readHrZones({ maxHr: 186, bottoms: [95, 112, 125, 149, 167], source: 'garmin', own: true, extra: 1 })).toEqual({ maxHr: 186, bottoms: [95, 112, 125, 149, 167], source: 'garmin', own: true })
    expect(readHrZones({ maxHr: 300, bottoms: [95, 112, 125, 149, 167], source: 'garmin' })).toBeNull()
    expect(readHrZones({ maxHr: 186, bottoms: [95, 112, 125, 149], source: 'garmin' })).toBeNull()
    expect(readHrZones({ maxHr: 186, bottoms: [95, 112, 125, 149, 167], source: 'friel' })).toBeNull()
    expect(readHrZones(null)).toBeNull()
  })
})
