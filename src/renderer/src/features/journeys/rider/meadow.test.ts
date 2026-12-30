import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { inSight, sidesOf, type Sight } from './meadow'

/** A camera 6 m behind the rider and 2.5 m up, with the map's own angle of view, looking the way they go (north, -z), a little to one side. */
const camera = (yaw = 0) => {
  const c = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 2_000)
  c.position.set(Math.sin(yaw) * 6, 2.5, Math.cos(yaw) * 6)
  c.lookAt(0, 1, 0)
  c.updateMatrixWorld()
  return c.projectionMatrix.clone().multiply(c.matrixWorldInverse)
}
const sight = (over: Partial<Sight> = {}): Sight => ({ middle: [0, -21], origin: [0, 0], rider: { x: 0, y: 0, z: 0 }, sides: sidesOf(camera()), ...over })
/** Plants every metre over the near square. */
const spots = new Float32Array(76 * 76 * 4)
for (let i = 0; i < 76 * 76; i++) spots.set([i % 76, Math.floor(i / 76), 1, 0], i * 4)
const out = new Uint32Array(76 * 76)
const wrapped = (v: number, from: number) => ((((v - from) % 76) + 76) % 76) + from

describe('the plants in sight', () => {
  it('has every one that lands in the picture, on the flat and up a bank, now and until it looks again', () => {
    for (const yaw of [0, 0.7, -2.5]) {
      const kept = new Set(out.slice(0, inSight(spots, 76 * 76, false, sight({ sides: sidesOf(camera(yaw)) }), out)))
      for (const turned of [yaw, yaw + 0.03])
        for (let i = 0; i < 76 * 76; i++) {
          const x = wrapped(spots[i * 4]!, -38)
          const z = wrapped(spots[i * 4 + 1]!, -59)
          if (Math.hypot(x, z + 21) > 76 * 0.49) continue
          for (const y of [-0.6 * Math.hypot(x, z), 0, 0.6 * Math.hypot(x, z)]) {
            const p = new THREE.Vector4(x, y, z, 1).applyMatrix4(camera(turned))
            if (p.w > 0.1 && Math.abs(p.x) < p.w) expect(kept.has(i)).toBe(true)
          }
        }
    }
  })

  it('leaves out a good part of the rest', () => {
    expect(inSight(spots, 76 * 76, false, sight(), out) / (76 * 76)).toBeLessThan(0.7)
  })

  it('leaves the ones close by to the near square', () => {
    const wide = new Float32Array([0, 190, 1, 0, 0, 130, 1, 0])
    expect(inSight(wide, 2, true, sight({ middle: [0, -70] }), out)).toBe(1)
    expect(out[0]).toBe(1)
  })
})
