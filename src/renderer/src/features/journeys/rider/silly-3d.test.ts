import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { resolveLook } from '@core/wardrobe'

// The shop's statues and named climbs in 3D, beside the road and near the rider only.
const built: { disposed: boolean; root: THREE.Group }[] = []
vi.mock('./rider-rig', () => ({
  RiderRig: {
    create: async () => {
      const root = new THREE.Group()
      root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#1e59cd' })))
      const rig = { root, disposed: false, update: () => undefined, dispose: () => (rig.disposed = true) }
      built.push(rig)
      return rig
    },
  },
}))
const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

const { Silly3D } = await import('./silly-3d')

/** A straight road north along x 0, loaded everywhere but where `missing` says. */
const road = (missing = (_m: number) => false) => ({
  beside: (m: number, side: number, out: THREE.Vector3) => (missing(m) ? null : out.set(side, 0, -m)),
  gradeAt: () => 0,
  summits: [],
  lengthM: 50_000,
})
const look = resolveLook({ bike: 'bike.gold' }, '#1e59cd')

describe('statues and named climbs in 3D', () => {
  it('stand beside the road where they are, near the rider, facing the way it runs', async () => {
    const s = new Silly3D(road())
    const course = { statues: [{ key: 'a', courseM: 300, look, name: 'Ann Able' }, { key: 'far', courseM: 20_000, look, name: 'Far' }], signs: [{ key: 'h', courseM: 500, name: 'Mont Ann' }] }
    const setDown = vi.fn()
    s.update(course, 100, 0, setDown)
    expect(setDown).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    await Promise.resolve()
    const shown = s.placed.children.filter((o) => o.visible)
    expect(shown).toHaveLength(2)
    expect(shown.map((o) => [Math.round(o.position.x * 10) / 10, -o.position.z]).sort()).toEqual([[5.5, 300], [5.5, 500]])
    // the road runs north (-z): they face along it
    for (const o of shown) expect(Math.abs(Math.abs(o.rotation.y) - Math.PI)).toBeLessThan(1e-6)
    // the statue is the rider's rig, cast in bronze
    expect(built).toHaveLength(1)
    built[0]!.root.traverse((o) => (o as THREE.Mesh).isMesh && expect(((o as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()).toBe('9a6a37'))
    // not set down again until the rider is on a way, or the list changes
    s.update(course, 120, 1, setDown)
    expect(setDown).toHaveBeenCalledTimes(1)
    // ridden on past it, the statue goes and its rig is freed
    s.update(course, 5_000, 2, setDown)
    expect(built[0]!.disposed).toBe(true)
    expect(s.placed.children.filter((o) => o.visible)).toHaveLength(0)
    s.dispose()
  })

  it('wait for the ground before standing anything, and try again in a moment', () => {
    let loaded = false
    const s = new Silly3D(road(() => !loaded))
    const course = { statues: [], signs: [{ key: 'h', courseM: 500, name: 'Mont Ann' }] }
    const setDown = vi.fn()
    s.update(course, 100, 0, setDown)
    expect(s.placed.children.filter((o) => o.visible)).toHaveLength(0)
    loaded = true
    s.update(course, 100, 1, setDown)
    expect(setDown).toHaveBeenCalledTimes(1)
    s.update(course, 100, 3.5, setDown)
    expect(setDown).toHaveBeenCalledTimes(2)
    expect(s.placed.children.filter((o) => o.visible)).toHaveLength(1)
    s.dispose()
  })
})
