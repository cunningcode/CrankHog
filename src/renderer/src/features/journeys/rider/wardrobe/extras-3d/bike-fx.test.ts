import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { resolveLook } from '@core/wardrobe'
import { BIKE_FX } from './bike-fx'
import { extraIds, type Kx, type Ride3D } from './frame'

// The shop bikes' own effects in 3D (bike-fx.ts): the rocket bike's rocket, flame and smoke, the mower's stripe and
// clippings, the bathtub's bubbles.

const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
function kx(ride: Partial<Ride3D> = {}): Kx {
  const scene = new THREE.Group()
  const bike = new THREE.Group()
  scene.add(bike)
  return {
    rig: {} as Kx['rig'],
    scene,
    head: new THREE.Group(),
    back: new THREE.Group(),
    pelvis: new THREE.Group(),
    hand: new THREE.Group(),
    handL: new THREE.Group(),
    bike,
    bikeFrame: 'rocket',
    eyes: v(0.033, 0.03, 0.08),
    helmTop: 0.105,
    helmet: null,
    backZ: -0.12,
    saddle: v(0, 0.9, -0.2),
    bar: v(0, 0.98, 0.42),
    rear: v(0, 0.336, -0.41),
    front: v(0, 0.336, 0.6),
    wheels: [],
    wheelSpots: [],
    trailShift: 0,
    ride: { speedMps: 8, effort: 0.7, gradePct: 0, moving: true, still: false, ...ride },
    toRider: (obj, p) => scene.worldToLocal(obj.localToWorld(p)),
    onRoad: (p) => p,
    look: resolveLook({ bike: 'bike.rocket' }, '#1e59cd'),
  }
}
const visible = (o: THREE.Object3D): boolean => o.visible

describe('the shop bikes’ own effects in 3D', () => {
  it('goes on with the bike that has them, and nothing goes on wheels a mount hasn’t got', () => {
    expect(extraIds(resolveLook({ bike: 'bike.rocket' }, '#1e59cd'))).toEqual(['bike.rocket'])
    expect(extraIds(resolveLook({ bike: 'bike.mower', hat: 'hat.crown' }, '#1e59cd'))).toEqual(['hat.crown', 'bike.mower'])
    expect(extraIds(resolveLook({ bike: 'bike.tub' }, '#1e59cd'))).toEqual(['bike.tub'])
    expect(extraIds(resolveLook({ bike: 'bike.horse', wheels: 'wheels.neon' }, '#1e59cd'))).toEqual([])
    expect(extraIds(resolveLook({ bike: 'bike.road', wheels: 'wheels.neon' }, '#1e59cd'))).toEqual(['wheels.neon'])
    expect(Object.keys(BIKE_FX).sort()).toEqual(['bike.mower', 'bike.rocket', 'bike.tub'])
  })

  it('builds each and moves it on in any ride without breaking', () => {
    for (const id of Object.keys(BIKE_FX)) {
      const k = kx()
      const built = BIKE_FX[id]!.build(k)
      expect(built.objs.length, id).toBeGreaterThan(0)
      for (const ride of [{}, { effort: 1.3, overFtp: true }, { moving: false, speedMps: 0, effort: 0 }, { preview: true }, { still: true }]) {
        Object.assign(k.ride, ride)
        for (const t of [0, 0.4, 2.7]) built.update?.(t, 1 / 30)
      }
      for (const o of built.objs)
        o.traverse((x) => {
          const pos = (x as THREE.Mesh).geometry?.getAttribute('position')
          if (pos) for (let i = 0; i < pos.count * pos.itemSize; i++) expect(Number.isFinite(pos.array[i]), id).toBe(true)
        })
    }
  })

  it('grows the rocket’s flame with the watts, and smokes only over FTP while rolling, never under Reduce Motion', () => {
    const flame = (effort: number) => {
      const k = kx({ effort, overFtp: false })
      const built = BIKE_FX['bike.rocket']!.build(k)
      built.update?.(0.5, 1 / 30)
      const cones = built.objs[0]!.children.filter((c) => (c as THREE.Mesh).material && ((c as THREE.Mesh).material as THREE.Material).blending === THREE.AdditiveBlending)
      return Math.max(...cones.map((c) => c.scale.y))
    }
    expect(flame(1.3)).toBeGreaterThan(flame(0.3) * 2)
    expect(flame(0)).toBeGreaterThan(0)
    const smoke = (ride: Partial<Ride3D>) => {
      const k = kx(ride)
      const built = BIKE_FX['bike.rocket']!.build(k)
      for (let i = 0; i < 60; i++) built.update?.(i / 30, 1 / 30)
      return built.objs.slice(1).some(visible)
    }
    expect(smoke({ effort: 1.2, overFtp: true })).toBe(true)
    // the latch says when: under it, at a stop, or held still, no smoke however hard
    expect(smoke({ effort: 1.5, overFtp: false })).toBe(false)
    expect(smoke({ effort: 1.2, overFtp: true, moving: false })).toBe(false)
    expect(smoke({ effort: 1.2, overFtp: true, still: true })).toBe(false)
  })

  it('lays the mower’s stripe and the tub’s bubbles only while it’s all moving, and none under Reduce Motion', () => {
    for (const id of ['bike.mower', 'bike.tub']) {
      const shows = (ride: Partial<Ride3D>) => {
        const k = kx(ride)
        const built = BIKE_FX[id]!.build(k)
        built.update?.(0.5, 1 / 30)
        return built.objs.some(visible)
      }
      expect(shows({}), id).toBe(true)
      expect(shows({ preview: true }), id).toBe(true)
      expect(shows({ still: true }), id).toBe(false)
    }
    const k = kx({ moving: false, speedMps: 0 })
    const stripe = BIKE_FX['bike.mower']!.build(k)
    stripe.update?.(0.5, 1 / 30)
    expect(stripe.objs.some(visible)).toBe(false)
  })
})
