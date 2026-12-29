import { describe, expect, it } from 'vitest'
import { BADGE_SIZE, rankBadgePixels } from './rank-art'
import { RANKS } from './ranks'

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number]
const apart = (a: string | null, b: string | null) => {
  if (!a || !b) return a !== b
  const [p, q] = [rgb(a), rgb(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 60
}

describe('rank badges', () => {
  const badges = RANKS.map((r) => ({ id: r.id, px: rankBadgePixels(r.id) }))

  it('are each told from every other at a glance, not by a pixel or two', () => {
    for (const a of badges)
      for (const b of badges) {
        if (a.id === b.id) continue
        const differ = a.px.flat().filter((c, i) => apart(c, b.px.flat()[i] ?? null)).length
        expect(differ, `${a.id} and ${b.id}`).toBeGreaterThan(25)
      }
  })

  it('are 16 by 16 and never pink', () => {
    for (const { id, px } of badges) {
      expect(px).toHaveLength(BADGE_SIZE)
      for (const row of px) {
        expect(row).toHaveLength(BADGE_SIZE)
        for (const c of row) {
          if (!c) continue
          const [r, g, b] = rgb(c)
          // pink is red with blue over green; none of the metals, the brick red or the night blue is
          expect(r > 150 && b > g + 10, `${id} ${c}`).toBe(false)
        }
      }
    }
  })
})
