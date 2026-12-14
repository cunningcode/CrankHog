import { describe, expect, it } from 'vitest'
import { doubled, doublingsFor, scale2x } from './smooth'
import { Pen } from './pen'

const rows = (g: { w: number; h: number; cells: Uint16Array }): string[] =>
  Array.from({ length: g.h }, (_, y) => Array.from(g.cells.subarray(y * g.w, (y + 1) * g.w), (c) => (c ? String.fromCharCode(c) : '.')).join(''))

describe('pixel art smoothed as it grows', () => {
  it('doubles by Scale2x: a diagonal joins up smoothly rather than as a staircase of blocks', () => {
    expect(rows(doubled(['x.', '.x'], 1))).toEqual(['xx..', 'xxx.', '.xxx', '..xx'])
    // a block's corners round off; its middle stays solid
    expect(rows(scale2x(doubled(['xx', 'xx'], 0)))).toEqual(['.xx.', 'xxxx', 'xxxx', '.xx.'])
    expect(rows(doubled(['.x.', 'xxx', '.x.'], 1))).toEqual(['..xx..', '.xxxx.', 'xxxxxx', 'xxxxxx', '.xxxx.', '..xx..'])
  })

  it('doubles just enough to reach a size, and keeps what it made', () => {
    expect([1, 1.06, 2, 2.12, 4, 8, 16, 40].map(doublingsFor)).toEqual([0, 1, 1, 2, 2, 3, 4, 4])
    const art = ['ab', 'ba']
    expect(doubled(art, 2)).toBe(doubled(art, 2))
  })

  it('fills the box the blocky picture would, at any size, and mirrors the same way', () => {
    const art = ['aab', 'abb', '.b.']
    const pal = { a: '#ff0000', b: '#0000ff' }
    const box = (smooth: boolean, k: number, flip = false) => {
      const pen = new Pen({ x0: 0, x1: 64, y0: 0, y1: 64 })
      pen.reset()
      pen.world()
      pen.art(art, pal, 20, 30, 1, 3, flip, k, smooth)
      return pen.drawn.front
    }
    for (const flip of [false, true]) {
      const blocky = box(false, 4, flip)
      const smooth = box(true, 4, flip)
      expect([smooth.x0, smooth.x1, smooth.y0, smooth.y1]).toEqual([blocky.x0, blocky.x1, blocky.y0, blocky.y1])
    }
    // a size that isn't whole is smoothed whatever's asked, and lands about where it should
    const odd = box(false, 2.5)
    expect(odd.x0).toBe(Math.round(20 - 2.5))
    expect(odd.y1).toBe(30 - 1)
  })
})
