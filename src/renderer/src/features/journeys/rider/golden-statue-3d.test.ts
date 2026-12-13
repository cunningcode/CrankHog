import { describe, expect, it } from 'vitest'
import type * as THREE from 'three'
import { STATUE_EVERY_M } from '@core/pixel-road/statue'
import { GoldenStatues3D } from './golden-statue-3d'
import type { PacksRoad } from './road-packs-3d'

/** A straight road north along x 0: `side` m to its right is +x. */
const road = (loaded = true): PacksRoad => ({
  beside: (m, side, out) => (loaded ? out.set(side, 0, -m) : null),
  gradeAt: () => 0,
  summits: [],
  lengthM: 20_000,
})
const visible = (s: GoldenStatues3D) => s.placed.children.filter((o) => o.visible)
/** Every colour its materials use. */
const colours = (g: THREE.Object3D): THREE.Color[] => {
  const out: THREE.Color[] = []
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
    if (m?.color) out.push(m.color)
  })
  return out
}

describe('the golden hog statue in 3D', () => {
  it('stands one just ahead of where the ride began, then one every 2 km, well off the road and facing it', () => {
    const s = new GoldenStatues3D(road())
    let set = 0
    s.update(400, 1, 0, () => set++)
    expect(set).toBe(1)
    // the one 120 m on from the start; the one at 2 km is further than it sets down
    const shown = visible(s)
    expect(shown).toHaveLength(1)
    expect(shown[0]!.position.z).toBeCloseTo(-520)
    expect(Math.abs(shown[0]!.position.x)).toBe(10)
    // further on, the 2 km one comes into range, and nothing new is set down until the rider has gone on a bit
    s.update(420, 1, 1, () => set++)
    expect(set).toBe(1)
    s.update(STATUE_EVERY_M - 1_000, 1, 2, () => set++)
    expect(visible(s).some((o) => Math.abs(o.position.z + STATUE_EVERY_M) < 0.01)).toBe(true)
    s.dispose()
  })

  it('waits for the ground, and tries again in a moment', () => {
    const s = new GoldenStatues3D(road(false))
    s.update(500, 1, 0, () => undefined)
    expect(visible(s)).toHaveLength(0)
    s.dispose()
  })

  it('is gold on stone, and never pink', () => {
    const s = new GoldenStatues3D(road())
    const hsl = { h: 0, s: 0, l: 0 }
    let gold = 0
    for (const c of colours(s.placed)) {
      c.getHSL(hsl)
      const h = hsl.h * 360
      expect(hsl.s > 0.25 && hsl.l > 0.55 && (h >= 300 || h <= 15)).toBe(false)
      if (h >= 35 && h <= 55 && hsl.s > 0.5) gold++
    }
    expect(gold).toBeGreaterThan(10)
    s.dispose()
    expect(s.placed.parent).toBeNull()
  })
})
