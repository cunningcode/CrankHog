import { describe, expect, it } from 'vitest'
import { insideParts, roofRects, tentOver, type Pt } from './roof-shapes'

/** A closed ring, turned by `deg` and moved well away from the origin. */
const ring = (pts: Pt[], deg = 0): Pt[] => {
  const a = (deg * Math.PI) / 180
  const r = pts.map(([x, y]): Pt => [x * Math.cos(a) - y * Math.sin(a) + 300, x * Math.sin(a) + y * Math.cos(a) - 200])
  return [...r, r[0]!]
}
const L: Pt[] = [
  [0, 0],
  [20, 0],
  [20, 8],
  [8, 8],
  [8, 18],
  [0, 18],
]
const sizes = (rects: ReturnType<typeof roofRects>) => rects?.map((r) => [Math.round(r.hl * 2), Math.round(r.hw * 2)])

describe('roofRects', () => {
  it('covers a rectangle with one, however it is turned', () => {
    for (const deg of [0, 30, 117]) {
      const r = roofRects([
        {
          rings: [
            ring(
              [
                [0, 0],
                [14, 0],
                [14, 9],
                [0, 9],
              ],
              deg,
            ),
          ],
        },
      ])
      expect(sizes(r)).toEqual([[14, 9]])
    }
  })

  it('covers an L with two, each running to its far wall', () => {
    for (const deg of [0, 41])
      expect(sizes(roofRects([{ rings: [ring(L, deg)] }]))).toEqual([
        [20, 8],
        [18, 8],
      ])
  })

  it('leaves a house with a long wall a few degrees off square to another roof, rather than one hanging past its wall', () => {
    // 7 degrees off over 34 m: a rectangle of the same area reaches 2 m past the wall at one end
    const tapering: Pt[] = [[0, 0], [34, 0], [34, 12], [0, 8]]
    for (const deg of [0, 63]) expect(roofRects([{ rings: [ring(tapering, deg)] }])).toBeNull()
    // half a metre out is how houses are drawn
    expect(sizes(roofRects([{ rings: [ring([[0, 0], [14, 0], [14, 9.5], [0, 8.5]])] }]))).toEqual([[14, 9]])
  })

  it('takes no notice of the hair of a gap where two map tiles meet', () => {
    const west: Pt[] = [[0, 0], [9.97, 0], [9.97, 9], [0, 9]]
    const east: Pt[] = [[10.03, 0], [20, 0], [20, 9], [10.03, 9]]
    const seam = (x: number) => (_r: number, i: number) => i === x
    // turned so the middle of the roof's edges fall in it too
    for (const deg of [0, 20]) {
      const r = roofRects([{ rings: [ring(west, deg)], cut: seam(1) }, { rings: [ring(east, deg)], cut: seam(3) }])
      expect(sizes(r)).toEqual([[20, 9]])
    }
  })

  it('covers a courtyard with its four sides and leaves the yard open', () => {
    const outer = ring([
      [0, 0],
      [30, 0],
      [30, 30],
      [0, 30],
    ])
    const yard = ring([
      [9, 9],
      [21, 9],
      [21, 21],
      [9, 21],
    ])
    const parts = [{ rings: [outer, yard] }]
    const r = roofRects(parts)!
    expect(r).toHaveLength(4)
    expect(insideParts(315, -185, parts)).toBe(false)
    for (const one of r) expect(Math.abs(one.c[0] - 315) + Math.abs(one.c[1] + 185)).toBeGreaterThan(8)
  })

  it('puts the pieces a tile edge cut back together', () => {
    // the L cut at x = 5 (edges 1 of the left piece and 3 of the right are the cut)
    const left = {
      rings: [
        ring([
          [0, 0],
          [5, 0],
          [5, 18],
          [0, 18],
        ]),
      ],
      cut: (_: number, i: number) => i === 1,
    }
    const right = {
      rings: [
        ring([
          [5, 0],
          [20, 0],
          [20, 8],
          [8, 8],
          [8, 18],
          [5, 18],
        ]),
      ],
      cut: (_: number, i: number) => i === 5,
    }
    expect(sizes(roofRects([left, right]))).toEqual([
      [20, 8],
      [18, 8],
    ])
  })

  it('leaves a slanting outline alone', () => {
    expect(
      roofRects([
        {
          rings: [
            ring([
              [0, 0],
              [20, 0],
              [14, 12],
              [2, 9],
            ]),
          ],
        },
      ]),
    ).toBeNull()
  })
})

describe('tentOver', () => {
  it('finds the middle of an outline all its walls can be seen from', () => {
    const t = tentOver(
      ring([
        [0, 0],
        [10, 0],
        [14, 7],
        [5, 13],
        [-3, 7],
      ]),
    )!
    expect(t.reach).toBeGreaterThan(3)
    expect(t.c[0]).toBeGreaterThan(302)
    expect(t.c[0]).toBeLessThan(308)
  })

  it('finds none in a bent one', () => {
    expect(
      tentOver(
        ring([
          [0, 0],
          [30, 0],
          [30, 4],
          [4, 4],
          [4, 30],
          [0, 30],
        ]),
      ),
    ).toBeNull()
  })
})
