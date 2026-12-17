import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BORDER_COUNTRIES, BORDER_REGIONS, COURSE_START, placesRidden, type Border } from './countries'

const DATA = join(__dirname, '../../renderer/src/journeys/data')
const courses = readdirSync(DATA)
  .filter((f) => f.endsWith('.json') && f !== 'index.json')
  .map((f) => JSON.parse(readFileSync(join(DATA, f), 'utf8')) as { id: string; milestones: { m: number; name: string; kind: string }[] })
const borders = new Map(courses.map((c) => [c.id, c.milestones.filter((m) => m.kind === 'border').map((m) => ({ atM: m.m, name: m.name }))]))
const bordersOf = (id: string): Border[] | null => borders.get(id) ?? null

describe('placesRidden', () => {
  it('knows where every shipped course starts', () => {
    expect(courses.map((c) => c.id).filter((id) => !COURSE_START[id])).toEqual([])
  })

  it('counts the start once ridden, and each border once past it', () => {
    const danube = borders.get('danube')!
    const intoSlovakia = danube.find((b) => b.name === 'Slovakia')!.atM
    const p = placesRidden([{ courseId: 'danube', progressM: intoSlovakia + 1 }], bordersOf)
    expect(p.countries.map((c) => c.name)).toEqual(['Germany', 'Austria', 'Slovakia'])
    expect(placesRidden([{ courseId: 'danube', progressM: 0 }], bordersOf).countries).toEqual([])
  })

  it('keeps states and nations apart from countries, under the country they are in', () => {
    const p = placesRidden(
      [
        { courseId: 'lejog', progressM: 2e9 },
        { courseId: 'route-66', progressM: 2e9 },
        { courseId: 'golden-gate', progressM: 5000 },
      ],
      bordersOf,
    )
    expect(p.countries.map((c) => c.name)).toEqual(['United Kingdom', 'United States'])
    expect(p.regions.find((r) => r.name === 'Scotland')?.country).toBe('United Kingdom')
    expect(p.regions.find((r) => r.name === 'California')?.via).toEqual(['route-66', 'golden-gate'])
  })

  it('leaves out routes it knows nothing about', () => {
    expect(placesRidden([{ courseId: 'route:abc', progressM: 5000 }], bordersOf)).toEqual({ countries: [], regions: [] })
  })

  it('reads every border in the shipped data as exactly one of a country or a region', () => {
    const named = [...borders.values()].flat().map((b) => b.name)
    expect(named.filter((n) => BORDER_COUNTRIES.has(n) === BORDER_REGIONS.has(n))).toEqual([])
    expect(named.filter((n) => BORDER_COUNTRIES.has(n)).sort()).toEqual(['Austria', 'Hungary', 'Italy', 'Slovakia'])
  })
})
