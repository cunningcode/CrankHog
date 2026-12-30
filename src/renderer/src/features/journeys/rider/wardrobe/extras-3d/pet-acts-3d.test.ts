import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CATALOG, PET_HATS } from '@core/wardrobe'
import type { Kx } from './frame'
import { ITEMS } from './items'
import { petHat3d, PetActs3D } from './pet-acts-3d'
import { TOSS } from '@core/pixel-road/extras'

// The pets shelf in 3D: a hat on every pet's head, and its tricks moving it in groups put round it.
const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

const v = () => new THREE.Vector3()
function kx(): Kx {
  const scene = new THREE.Group()
  return {
    rig: {} as Kx['rig'],
    scene,
    head: new THREE.Group(),
    back: new THREE.Group(),
    pelvis: new THREE.Group(),
    hand: new THREE.Group(),
    handL: new THREE.Group(),
    bike: new THREE.Group(),
    eyes: new THREE.Vector3(0.033, 0.03, 0.08),
    helmTop: 0.105,
    helmet: new THREE.Group(),
    bikeFrame: 'road',
    backZ: -0.12,
    saddle: v(),
    bar: v(),
    rear: v(),
    front: v(),
    wheels: [],
    wheelSpots: [],
    trailShift: 0,
    ride: { speedMps: 8, effort: 0.8, gradePct: 0, moving: true, still: false, preview: false },
    toRider: (obj, p) => scene.worldToLocal(obj.localToWorld(p)),
    onRoad: (p) => p,
  }
}
const PETS = CATALOG.filter((i) => i.slot === 'pet' && i.id !== 'pet.none').map((i) => i.id)

describe('pets in 3D', () => {
  it('each say where their head is, under their own model', { timeout: 60_000 }, () => {
    for (const id of PETS) {
      const k = kx()
      const b = ITEMS[id]!.build(k)
      expect(b.head, id).toBeTruthy()
      let under = false
      b.head!.obj.traverseAncestors((o) => (under ||= o === b.objs[0]))
      expect(under || b.head!.obj === b.objs[0], id).toBe(true)
    }
  })

  it('wear a hat on the head, and take it off again', () => {
    for (const hat of PET_HATS.map((h) => h.id)) expect(petHat3d(hat).children.length, hat).toBeGreaterThan(0)
    const k = kx()
    const b = ITEMS['pet.dog']!.build(k)
    const acts = new PetActs3D(k.scene)
    acts.wear('pet.dog', b.objs[0]!, b.head!, 'crown', false)
    const before = b.head!.obj.children.length
    acts.wear('pet.dog', b.objs[0]!, b.head!, 'top', false)
    expect(b.head!.obj.children.length).toBe(before)
    acts.wear('pet.dog', b.objs[0]!, b.head!, undefined, false)
    expect(b.head!.obj.children.length).toBe(before - 1)
    acts.dispose()
    // the pet is back where it was built
    expect(b.objs[0]!.parent).toBe(k.scene)
  })

  it('do a trick round their middle and come back to where their own animation puts them', () => {
    const k = kx()
    const b = ITEMS['pet.dog']!.build(k)
    const acts = new PetActs3D(k.scene)
    acts.wear('pet.dog', b.objs[0]!, b.head!, 'crown', false)
    const at = () => b.objs[0]!.getWorldPosition(new THREE.Vector3())
    b.update?.(1, 0.016)
    acts.apply(null, false, b.head!)
    const rest = at()
    acts.apply({ kind: 'flip', s: 0.8 }, false, b.head!)
    expect(at().y).toBeGreaterThan(rest.y + 0.2)
    acts.apply({ kind: 'fetch', s: 1.4 }, false, b.head!)
    expect(at().z).toBeLessThan(rest.z - 0.5)
    acts.apply(null, false, b.head!)
    expect(at().distanceTo(rest)).toBeLessThan(1e-6)
    // under Reduce Motion nothing moves
    acts.apply({ kind: 'flip', s: 0.8 }, true, b.head!)
    expect(at().distanceTo(rest)).toBeLessThan(1e-6)
    // a howl's word, and nothing else, shows still
    const shown = () => acts.props.children.filter((o) => o.visible).length
    acts.apply({ kind: 'howl', s: 1 }, true, b.head!)
    expect(shown()).toBe(1)
    acts.apply(null, true, b.head!)
    expect(shown()).toBe(0)
    acts.dispose()
  })

  it('catch a tossed treat, swell up past their size and burp back down to a treat bigger, still under Reduce Motion', () => {
    const k = kx()
    const b = ITEMS['pet.goose']!.build(k)
    const acts = new PetActs3D(k.scene)
    acts.wear('pet.goose', b.objs[0]!, b.head!, undefined, false, 10)
    const scale = () => b.objs[0]!.getWorldScale(new THREE.Vector3()).x
    const at = () => b.objs[0]!.getWorldPosition(new THREE.Vector3())
    b.update?.(1, 0.016)
    acts.apply(null, false, b.head!)
    const grown = scale()
    const rest = at()
    acts.apply({ kind: 'toss', s: TOSS.catch }, false, b.head!)
    expect(at().y).toBeGreaterThan(rest.y + 0.5)
    acts.apply({ kind: 'toss', s: TOSS.burp - 0.1 }, false, b.head!)
    expect(scale()).toBeGreaterThan(grown * 1.5)
    acts.apply({ kind: 'toss', s: TOSS.swell - 0.05 }, false, b.head!)
    // the size before this treat until the burp, then the new one
    expect(scale()).toBeLessThan(grown)
    acts.apply({ kind: 'toss', s: TOSS.settle + 0.5 }, false, b.head!)
    expect(scale()).toBeCloseTo(grown)
    const shown = () => acts.props.children.filter((o) => o.visible).length
    acts.apply({ kind: 'toss', s: TOSS.burp - 0.1 }, true, b.head!)
    expect(scale()).toBeCloseTo(grown)
    // the biscuit at its feet and the BURP
    expect(shown()).toBe(2)
    acts.dispose()
  })

  it('leave a pet riding on a bike’s seat where it sits, hat and all', () => {
    const k = kx()
    const b = ITEMS['pet.dog']!.build(k)
    const seat = new THREE.Group()
    seat.add(b.objs[0]!)
    const acts = new PetActs3D(k.scene)
    acts.wear('pet.dog', b.objs[0]!, b.head!, 'party', true)
    expect(b.objs[0]!.parent).toBe(seat)
    acts.apply({ kind: 'flip', s: 0.8 }, false, b.head!)
    expect(b.objs[0]!.position.y).toBe(0)
    acts.dispose()
  })
})
