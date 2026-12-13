import { describe, expect, it } from 'vitest'
import { HAZE_MAX_M, HAZE_PUFFS, hazePuff, inRiderCone, type P3 } from './road-packs-haze'

// The 3D fog and sandstorm banks: never between the chase camera and the riders, and few and small enough not to
// draw the same pixels over and over in a full window.

describe('the 3D haze', () => {
  it('never puts a puff in the cone from the camera to the riders, whichever way they face or the camera swings', () => {
    let placed = 0
    for (let heading = 0; heading < 360; heading += 15)
      for (const orbit of [0, 30, -45, 90, 180]) {
        const h = ((heading + orbit) * Math.PI) / 180
        const rider: P3 = { x: 120, y: 30, z: -40 }
        // the chase camera: 5.4 m behind (or wherever the rider has dragged it round to), a couple of metres up
        const cam: P3 = { x: rider.x - Math.sin(h) * 5.2, y: rider.y + 2.5, z: rider.z + Math.cos(h) * 5.2 }
        for (const t of [0, 40, 400]) {
          for (let i = 0; i < HAZE_PUFFS; i++) {
            const at: P3 = { x: 0, y: 0, z: 0 }
            const size = hazePuff(i, cam, rider, heading, t, at)
            if (size === 0) continue
            placed++
            expect(inRiderCone(at, size, cam, rider), `heading ${heading} orbit ${orbit} puff ${i}`).toBe(false)
          }
        }
      }
    // and they are placed, not all thrown away
    expect(placed).toBeGreaterThan(24 * 5 * 3 * HAZE_PUFFS * 0.95)
  })

  it('counts a puff between the camera and the riders as in the way, and one beyond them or behind the camera as not', () => {
    const cam: P3 = { x: 0, y: 2, z: 0 }
    const rider: P3 = { x: 0, y: 0, z: -6 }
    expect(inRiderCone({ x: 0, y: 1, z: -3 }, 2, cam, rider)).toBe(true)
    // reaching in from the side, short of the rider
    expect(inRiderCone({ x: 3, y: 1, z: -8 }, 8, cam, rider)).toBe(true)
    // a big one mostly beyond them: the rider hides what's behind
    expect(inRiderCone({ x: 6, y: 1, z: -14 }, 12, cam, rider)).toBe(false)
    expect(inRiderCone({ x: 0, y: 1, z: -30 }, 12, cam, rider)).toBe(false)
    expect(inRiderCone({ x: 0, y: 1, z: 20 }, 12, cam, rider)).toBe(false)
    expect(inRiderCone({ x: 40, y: 1, z: -8 }, 12, cam, rider)).toBe(false)
  })

  it('keeps the overdraw down: forty puffs at most, none over 15 m across', () => {
    expect(HAZE_PUFFS).toBeLessThanOrEqual(40)
    expect(HAZE_MAX_M).toBeLessThanOrEqual(15)
  })
})
