import { describe, expect, it } from 'vitest'
import { pinkJersey } from '../pixel-road/colour-rules'
import { drawFrame, firePhase, FIRE_FRAME_MS, FRAME_FLAME, FRAME_PAD } from './frame-art'

const opaque = (c: number) => c >>> 24 !== 0

describe('the profile frames', () => {
  it('hug the picture without covering it, round or square, in an art just big enough', () => {
    for (const kind of ['gold', 'wood', 'fire'] as const)
      for (const [shape, w, h] of [['round', 40, 40], ['square', 56, 40]] as const) {
        const a = drawFrame(kind, shape, w, h)
        const m = FRAME_PAD + FRAME_FLAME
        expect([a.w, a.h]).toEqual([w + m * 2, h + m * 2])
        // nothing inside the picture
        for (let y = m + 1; y < m + h - 1; y++)
          for (let x = m + 1; x < m + w - 1; x++) {
            const inside = shape === 'square' || Math.hypot(x + 0.5 - a.w / 2, y + 0.5 - a.h / 2) < w / 2 - 0.5
            if (inside) expect(opaque(a.px[y * a.w + x]!), `${kind} ${shape} ${x},${y}`).toBe(false)
          }
        expect(a.px.filter(opaque).length, `${kind} ${shape}`).toBeGreaterThan(w * 2)
        for (const c of a.px) if (opaque(c)) expect(pinkJersey(c), kind).toBe(false)
      }
  })

  it('lets the fire change shape once a second, and holds it still under Reduce Motion', () => {
    expect(drawFrame('fire', 'round', 40, 40, 0).px.join()).not.toBe(drawFrame('fire', 'round', 40, 40, 1).px.join())
    expect(drawFrame('gold', 'round', 40, 40, 0).px.join()).toBe(drawFrame('gold', 'round', 40, 40, 1).px.join())
    expect(FIRE_FRAME_MS).toBeGreaterThanOrEqual(1000)
    expect(firePhase(0, false)).toBe(0)
    expect(firePhase(FIRE_FRAME_MS, false)).toBe(1)
    expect(firePhase(FIRE_FRAME_MS, true)).toBe(0)
  })
})
