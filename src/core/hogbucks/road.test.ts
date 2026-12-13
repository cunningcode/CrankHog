import { describe, expect, it } from 'vitest'
import { hasBlockedWords } from '../community/filter'
import { SHOP } from './shop'
import {
  anyPack,
  courseSummits,
  finishedWork,
  GENERIC_SIGNS,
  NO_PACKS,
  NO_ROAD_CHOICE,
  packsOfItem,
  readRoadChoice,
  ROAD_PACK_IDS,
  roadPackOn,
  roadPacks,
  signNames,
  SIGN_CHARS_MAX,
  withRoadPack,
  type StepSeen,
} from './road'

const NOW = Date.UTC(2026, 11, 13)
const ownAll = ROAD_PACK_IDS.map((item) => ({ item, uses: 0, until: null }))

describe('Your road: which packs are on', () => {
  it('names every road shelf item, and nothing else', () => {
    expect([...ROAD_PACK_IDS].sort()).toEqual(SHOP.filter((i) => i.shelf === 'road').map((i) => i.id).sort())
    for (const id of ROAD_PACK_IDS) expect(SHOP.find((i) => i.id === id)?.kind).toBe('keep')
  })

  it('reads whatever kv holds, keeping only the packs it knows', () => {
    expect(readRoadChoice(undefined)).toEqual(NO_ROAD_CHOICE)
    expect(readRoadChoice('nonsense')).toEqual(NO_ROAD_CHOICE)
    expect(readRoadChoice({ weather: 'road-snow', on: ['road-moon', 'road-moon', 'road-rain', 'road-flying-pigs', 3] })).toEqual({ weather: 'road-snow', on: ['road-moon'] })
    expect(readRoadChoice({ weather: 'road-moon', on: null })).toEqual({ weather: null, on: [] })
  })

  it('keeps one weather at a time, and any of the rest', () => {
    let c = withRoadPack(NO_ROAD_CHOICE, 'road-snow', true)
    c = withRoadPack(c, 'road-rain', true)
    expect(c.weather).toBe('road-rain')
    expect(roadPackOn(c, 'road-snow')).toBe(false)
    // turning off a weather that isn't on leaves the one that is
    expect(withRoadPack(c, 'road-snow', false).weather).toBe('road-rain')
    expect(withRoadPack(c, 'road-rain', false).weather).toBeNull()
    c = withRoadPack(withRoadPack(withRoadPack(c, 'road-moon', true), 'road-crowd', true), 'road-moon', true)
    expect(c.on).toEqual(['road-crowd', 'road-moon'])
    expect(withRoadPack(c, 'road-moon', false).on).toEqual(['road-crowd'])
    expect(withRoadPack(c, 'kit-googly', true)).toBe(c)
  })

  it('applies a pack only while it is on and owned', () => {
    const c = { weather: 'road-fog', on: ['road-sunset', 'road-fireworks'] }
    expect(roadPacks(c, [], NOW)).toEqual(NO_PACKS)
    expect(roadPacks(c, [{ item: 'road-sunset', uses: 0, until: null }], NOW)).toEqual({ ...NO_PACKS, sunset: true })
    expect(roadPacks(c, ownAll, NOW)).toEqual({ ...NO_PACKS, weather: 'fog', sunset: true, fireworks: true })
    // owned but off draws nothing
    expect(anyPack(roadPacks(NO_ROAD_CHOICE, ownAll, NOW))).toBe(false)
  })

  it('previews each item as its pack alone', () => {
    expect(packsOfItem('road-sandstorm')).toEqual({ ...NO_PACKS, weather: 'sandstorm' })
    expect(packsOfItem('road-meteors')).toEqual({ ...NO_PACKS, weather: 'meteors' })
    expect(packsOfItem('road-mariachi')).toEqual({ ...NO_PACKS, mariachi: true })
    for (const id of ROAD_PACK_IDS) expect(anyPack(packsOfItem(id)), id).toBe(true)
  })
})

describe('the crowd’s signs', () => {
  it('holds up friends’ first names in the road font’s capitals, accents dropped, cut short', () => {
    expect(signNames(['Émile Zola', 'jax', 'Ray Fitz', 'Ray Charles', 'Bartholomew Smith'], () => false)).toEqual(['EMILE', 'JAX', 'RAY', 'BARTHOLOM'])
    expect('BARTHOLOM'.length).toBe(SIGN_CHARS_MAX)
  })

  it('leaves off names the word filter refuses, the default Rider and anything it can’t draw', () => {
    const blocked = (s: string) => /bad/i.test(s)
    expect(signNames(['Badger', 'Rider', '张伟', 'Megatron'], blocked)).toEqual(['MEGATRON'])
    // the real filter, too
    expect(signNames(['Jo'], hasBlockedWords)).toEqual(['JO'])
  })

  it('says generic things with no friends to name', () => {
    expect(signNames([], () => false)).toEqual([...GENERIC_SIGNS])
    expect(signNames(['Rider', '张伟'], () => false)).toEqual([...GENERIC_SIGNS])
    for (const s of GENERIC_SIGNS) expect(s).toMatch(/^[A-Z ]+$/)
  })
})

describe('fireworks: a work interval finished', () => {
  const step = (index: number | null, remainingS: number | null, hard: boolean, rev = 0): StepSeen => ({ index, rev, remainingS, hard })
  it('bursts when a hard step runs out into an easy one, or the workout ends', () => {
    expect(finishedWork(step(3, 0.4, true), step(4, 60, false), false)).toBe(true)
    expect(finishedWork(step(9, 1, true), step(null, null, false), false)).toBe(true)
  })
  it('never for an easy step, a skip, an edit, going back, or hard into hard (over-unders burst at the end of the set)', () => {
    expect(finishedWork(step(3, 0.4, false), step(4, 60, true), true)).toBe(false)
    expect(finishedWork(step(3, 40, true), step(4, 60, false), false)).toBe(false)
    expect(finishedWork(step(3, 0.4, true, 0), step(4, 60, false, 1), false)).toBe(false)
    expect(finishedWork(step(3, 0.4, true), step(2, 60, false), false)).toBe(false)
    expect(finishedWork(step(3, 0.4, true), step(4, 60, true), true)).toBe(false)
    expect(finishedWork(null, step(4, 60, false), false)).toBe(false)
    expect(finishedWork(step(3, 0.4, true), step(3, 0.2, true), true)).toBe(false)
  })
})

describe('a course’s summits', () => {
  const profile = (eles: number[], every = 50) => eles.map((ele, i) => ({ distM: i * every, ele }))
  it('finds where a climb tops out, ignoring dips on the way up and bumps too small to count', () => {
    // up 40 m with a 3 m dip on the way, down 30, a 4 m bump, up 20, down to the end
    const p = profile([100, 110, 120, 117, 130, 140, 125, 110, 114, 110, 120, 130, 120, 100])
    expect(courseSummits(p)).toEqual([250, 550])
  })
  it('counts a finish at the top', () => {
    expect(courseSummits(profile([0, 10, 20, 30]))).toEqual([150])
    expect(courseSummits(profile([0, 5, 10, 9]))).toEqual([])
    expect(courseSummits([])).toEqual([])
  })
})
