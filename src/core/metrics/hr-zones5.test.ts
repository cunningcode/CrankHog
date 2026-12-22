import { describe, expect, it } from 'vitest'
import * as hogbucks from '../hogbucks/zones'
import {
  HR_ZONE_NAMES,
  hrZoneLabel,
  hrZoneNow,
  hrZoneRangeWords,
  hrZoneRanges,
  hrZoneSeconds,
  readHrZones,
  resolveHrZones,
  ZONE_SOURCE_WORDS,
  zoneBottoms, zoneOptions,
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

  it('come from the best source, as Hogbucks’ do: intervals.icu beats a max set, which beats the age', () => {
    expect(resolveHrZones({ setMax: 190, intervalsMax: 200, birthYear: 1980, now: NOW })).toMatchObject({ source: 'intervals', maxHr: 200 })
    const z = resolveHrZones({ setMax: 190, birthYear: 1980, now: NOW })
    expect(z).toEqual({ maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set' })
    expect(resolveHrZones({ now: NOW })).toMatchObject({ maxHr: 185, source: 'guess' })
  })
})

describe('a WHOOP’s max heart rate', () => {
  it('comes after a Garmin’s and before a typed max, which the rider can put first', () => {
    const worn = { whoopMax: 193, setMax: 180, intervalsMax: 170, birthYear: 1980, now: NOW }
    expect(resolveHrZones(worn)).toEqual({ maxHr: 193, bottoms: zoneBottoms(193), source: 'whoop' })
    expect(resolveHrZones({ ...worn, garmin: { maxHr: 186 } })).toMatchObject({ source: 'garmin', maxHr: 186 })
    expect(resolveHrZones({ ...worn, setMaxFirst: true })).toMatchObject({ source: 'set', maxHr: 180 })
    // one that can’t be a max is no source
    expect(resolveHrZones({ ...worn, whoopMax: 60 })).toMatchObject({ source: 'intervals', maxHr: 170 })
    expect(readHrZones(resolveHrZones(worn))).toMatchObject({ source: 'whoop' })
  })
})

describe('overruling the rider’s Garmin (Ray: “garmin first, but you can overrule”)', () => {
  const edges = { maxHr: 199, bottoms: [102, 120, 140, 164, 180] }
  it('puts Garmin first until the rider overrules it with a max of their own', () => {
    expect(resolveHrZones({ garmin: edges, setMax: 190, now: NOW })).toMatchObject({ source: 'garmin', own: true, maxHr: 199 })
    expect(resolveHrZones({ garmin: { maxHr: 186 }, setMax: 190, now: NOW })).toMatchObject({ source: 'garmin', maxHr: 186 })
    // overruled: the rider's max, by Garmin's percentages, over the watch's own edges or its max alone
    expect(resolveHrZones({ garmin: edges, setMax: 190, setMaxFirst: true, now: NOW })).toEqual({ maxHr: 190, bottoms: zoneBottoms(190), source: 'set' })
    expect(resolveHrZones({ garmin: { maxHr: 186 }, setMax: 190, setMaxFirst: true, now: NOW })).toEqual({ maxHr: 190, bottoms: zoneBottoms(190), source: 'set' })
  })

  it('goes back to Garmin with no max to overrule it with, and still never sits under what the strap has seen', () => {
    expect(resolveHrZones({ garmin: edges, setMax: null, setMaxFirst: true, now: NOW })).toMatchObject({ source: 'garmin', own: true })
    expect(resolveHrZones({ garmin: edges, setMax: 90, setMaxFirst: true, now: NOW })).toMatchObject({ source: 'garmin', own: true })
    expect(resolveHrZones({ garmin: edges, setMax: 180, setMaxFirst: true, seen: { maxHr: 188, rides: 2 }, now: NOW })).toEqual({
      maxHr: 188,
      bottoms: zoneBottoms(188),
      source: 'set',
      floored: true,
    })
  })
})

describe('picking a source in Settings', () => {
  const all = { garmin: { maxHr: 199 }, whoopMax: 193, intervalsMax: 195, setMax: 188, birthYear: 1990, now: NOW }
  it('lists what the rider has, best first, and goes by the one picked', () => {
    expect(zoneOptions(all).map((z) => z.source)).toEqual(['garmin', 'whoop', 'intervals', 'set', 'age'])
    for (const source of ['garmin', 'whoop', 'intervals', 'set', 'age'] as const) expect(resolveHrZones({ ...all, choice: source }).source).toBe(source)
    expect(zoneOptions({ now: NOW })).toEqual([])
  })
  it('falls back to the best while the one picked has nothing to give', () => {
    expect(resolveHrZones({ ...all, whoopMax: null, choice: 'whoop' }).source).toBe('garmin')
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

  it('gives the ride screen the zone a heart rate is in, and nothing without a reading or zones', () => {
    const ray = [102, 120, 140, 164, 180]
    expect([90, 119, 120, 139, 140, 163, 164, 179, 180, 205].map((bpm) => hrZoneNow(bpm, ray))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
    expect(hrZoneNow(null, ray)).toBeNull()
    expect(hrZoneNow(0, ray)).toBeNull()
    expect(hrZoneNow(Number.NaN, ray)).toBeNull()
    expect(hrZoneNow(150, null)).toBeNull()
    expect(hrZoneNow(150, [140, 120, 100, 90, 80])).toBeNull()
  })

  it('says each zone’s heart rates in words: Zone 1 as everything under Zone 2, the top zone open', () => {
    const ray = [102, 120, 140, 164, 180]
    expect([0, 1, 2, 3, 4].map((z) => hrZoneRangeWords(z, ray))).toEqual(['under 120 bpm', '120–139 bpm', '140–163 bpm', '164–179 bpm', '180+ bpm'])
    expect(hrZoneRangeWords(5, ray)).toBeNull()
    expect(hrZoneRangeWords(2, null)).toBeNull()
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
