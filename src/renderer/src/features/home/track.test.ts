import { describe, expect, it } from 'vitest'
import { coachFeetAt, CX1, CX2, CY, INFIELD_R, lanePoint } from './track'

describe('lanePoint', () => {
  it('goes all the way round the lane and back to the start', () => {
    const a = lanePoint(0, 150)
    const b = lanePoint(1, 150)
    expect(b.x).toBeCloseTo(a.x)
    expect(b.y).toBeCloseTo(a.y)
    expect(a).toEqual({ x: 384, y: 362 })
  })

  it('stays on the lane', () => {
    for (let t = 0; t < 1; t += 0.037) {
      const p = lanePoint(t, 150)
      const dx = p.x < 384 ? p.x - 384 : p.x > 640 ? p.x - 640 : 0
      expect(Math.hypot(dx, p.y - 512)).toBeCloseTo(150, 5)
    }
  })

  it('races anticlockwise: just after the start it is on the left end, not the right', () => {
    expect(lanePoint(0.05, 150).x).toBeLessThan(384)
  })
})

describe('where the coach stands on the infield', () => {
  const STANDS = 150

  it('keeps them on the blue, head and all, wherever they roam', () => {
    for (let x = -1; x <= 1; x += 0.1)
      for (let y = 0; y <= 1; y += 0.1) {
        const feet = coachFeetAt({ x, y }, STANDS)
        // how deep the infield is where they stand: all of it on the straights, less round the bends
        const beyond = Math.max(0, Math.abs(feet.x - (CX1 + CX2) / 2) - (CX2 - CX1) / 2)
        const half = Math.sqrt(INFIELD_R ** 2 - beyond ** 2)
        expect(feet.y).toBeLessThanOrEqual(CY + half)
        expect(feet.y - STANDS).toBeGreaterThanOrEqual(CY - half - 1e-9)
      }
  })

  it('goes up and down the infield as well as across it', () => {
    const back = coachFeetAt({ x: 0, y: 0 }, STANDS)
    const front = coachFeetAt({ x: 0, y: 1 }, STANDS)
    expect(front.y - back.y).toBeGreaterThan(30)
    expect(coachFeetAt({ x: 1, y: 0.5 }, STANDS).x - coachFeetAt({ x: -1, y: 0.5 }, STANDS).x).toBeGreaterThan(250)
  })
})
