import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CATALOG } from '@core/wardrobe'
import type { Kx } from './frame'
import { PET_ITEMS } from './pets'

// A 2D context that takes any drawing (happy-dom has none), for the hides and feathers painted on canvases.
const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

/** All a pet asks of the rider: somewhere to stand, and the ride. */
const kx = (): Kx => ({ scene: new THREE.Group(), ride: { speedMps: 8, effort: 0.7, gradePct: 0, moving: true, still: false }, onRoad: (p: THREE.Vector3) => p }) as unknown as Kx
const ids = Object.keys(PET_ITEMS)

const triangles = (...roots: THREE.Object3D[]): number => {
  let n = 0
  for (const root of roots)
    root.traverse((o) => {
      const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null
      if (g) n += (g.index ? g.index.count : g.getAttribute('position').count) / 3
    })
  return n
}
/** Where every part of it is. */
const pose = (...roots: THREE.Object3D[]): number[] => {
  const out: number[] = []
  for (const root of roots) {
    root.updateMatrixWorld(true)
    root.traverse((o) => void out.push(...o.matrixWorld.elements.map((e) => Math.round(e * 1e4))))
  }
  return out
}

/** The middle of its bones, front to back. */
const middle = (root: THREE.Object3D): number => {
  const at: number[] = []
  root.updateMatrixWorld(true)
  root.traverse((o) => void ((o as THREE.Bone).isBone && at.push(o.getWorldPosition(new THREE.Vector3()).z)))
  return at.reduce((a, b) => a + b, 0) / at.length
}

// sculpting all sixteen takes a few seconds
describe('the pets in 3D', { timeout: 60_000 }, () => {
  it('has a model for every pet in the wardrobe', () => {
    const pets = CATALOG.filter((i) => i.slot === 'pet' && i.id !== 'pet.none').map((i) => i.id)
    expect(ids.sort()).toEqual(pets.sort())
  })

  it('keeps each one light enough to ride with', () => {
    for (const id of ids) expect(triangles(...PET_ITEMS[id]!.build(kx()).objs), id).toBeLessThan(130_000)
  })

  it('moves as the clock says and nothing else, so one held still under Reduce Motion stands still', () => {
    for (const id of ids) {
      const b = PET_ITEMS[id]!.build(kx())
      b.update!(1.3, 0)
      const was = pose(...b.objs)
      b.update!(2.1, 1 / 30)
      expect(pose(...b.objs), id).not.toEqual(was)
      b.update!(1.3, 0)
      expect(pose(...b.objs), id).toEqual(was)
    }
  })

  it('wears its hat on a part of itself', () => {
    for (const id of ids) {
      const b = PET_ITEMS[id]!.build(kx())
      let found = false
      b.objs[0]!.traverse((o) => void (found ||= o === b.head!.obj))
      expect(found, id).toBe(true)
    }
  })

  it('keeps one taken off for the next to wear it, and never gives two riders the same one', () => {
    const item = PET_ITEMS['pet.goose']!
    const a = item.build(kx())
    const b = item.build(kx())
    expect(b.head!.obj).not.toBe(a.head!.obj)
    a.dispose!()
    const c = item.build(kx())
    expect(c.head!.obj).toBe(a.head!.obj)
  })

  it('leaves the ducklings and the other geese to walk on behind the one in front', () => {
    for (const id of ['pet.ducks', 'pet.geese']) {
      const b = PET_ITEMS[id]!.build(kx())
      b.update!(0, 0)
      const [lead, rest] = b.objs
      expect(triangles(rest!), id).toBeGreaterThan(0)
      expect(middle(rest!), id).toBeLessThan(middle(lead!))
      // on a bike's seat the leader stands on the seat itself, not off to one end of it
      expect(Math.abs(middle(lead!) - lead!.position.z), id).toBeLessThan(0.15)
    }
  })
})
