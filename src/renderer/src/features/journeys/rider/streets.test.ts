import { describe, expect, it } from 'vitest'
import { clearOfRoad, streetKind, townGround } from './streets'

// metres for degrees, and the journey's road along x = 0
const off = (x: number) => Math.abs(x)
const metres = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1])

describe('clearOfRoad', () => {
  it("leaves out the map's own copy of the journey's road", () => {
    expect(clearOfRoad([[3, 0], [4, 100], [2, 300]], off, metres)).toEqual([])
  })

  it('cuts a street that crosses into its two sides, each reaching the road', () => {
    const cut = clearOfRoad([[-60, 5], [60, 5]], off, metres)
    expect(cut).toHaveLength(2)
    expect(cut[0]![0]).toEqual([-60, 5])
    expect(Math.abs(cut[0]!.at(-1)![0])).toBeLessThanOrEqual(6)
    expect(Math.abs(cut[1]![0]![0])).toBeLessThanOrEqual(6)
    expect(cut[1]!.at(-1)).toEqual([60, 5])
  })

  it('lets go of a scrap that wanders off and back between bends', () => {
    expect(clearOfRoad([[4, 0], [8, 10], [8, 40], [4, 50]], off, metres)).toEqual([])
  })
})

describe('streets on the ground', () => {
  it('takes roads and paths, never rails, bridges or tunnels', () => {
    expect(streetKind({ class: 'minor' })).toEqual([5, true])
    expect(streetKind({ class: 'path' })?.[1]).toBe(false)
    expect(streetKind({ class: 'rail' })).toBeNull()
    expect(streetKind({ class: 'minor', brunnel: 'bridge' })).toBeNull()
  })

  it('puts gardens under the streets', () => {
    const g = townGround([{ widthM: 5, paved: true, line: [[0, 0], [1, 1]] }], [[[0, 0], [1, 0], [1, 1], [0, 0]]])
    expect(g.features.map((f) => f.properties.kind)).toEqual(['garden', 'street'])
  })
})
