import * as THREE from 'three'
import type * as Loader from 'three/addons/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { resolveLook, type Look, type Outfit } from '@core/wardrobe'
import { RiderRig, type RiderMotion } from '../../rider-rig'
import { SHIELD_REACH, spartanShield } from './shield'

// The Spartan's armour on the road's real rider (rider.glb, read from disk, as the shop bikes' test does): it has to be
// whole on either body, light enough to ride in, and its cape has to hang, stream and hold still when asked.

vi.mock('three/addons/loaders/GLTFLoader.js', async (original) => {
  const real = await original<typeof Loader>()
  const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(path: string): Uint8Array }
  const root = (globalThis as unknown as { process: { cwd(): string } }).process.cwd()
  const bytes = (name: string): ArrayBuffer => {
    const b = fs.readFileSync(`${root}/src/renderer/src/features/journeys/rider/${name}`)
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
  }
  class FromDisk extends real.GLTFLoader {
    override loadAsync(url: string): Promise<Loader.GLTF> {
      return new Promise((done, fail) => this.parse(bytes(String(url).includes('female') ? 'rider-female.glb' : 'rider.glb'), '', done, fail))
    }
  }
  return { ...real, GLTFLoader: FromDisk }
})

beforeAll(() => {
  // the gold's painted sky and the back patch are drawn on canvases; nothing here looks at them
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
})

const ARMOUR: Partial<Outfit> = { helmet: 'helmet.crested', jersey: 'jersey.cuirass', pants: 'pants.greaves' }
async function dressed(o: Partial<Outfit>, sex: 'male' | 'female' = 'male'): Promise<RiderRig> {
  const l = resolveLook(o, '#1e59cd')
  const look: Look = { ...l, body: { ...l.body, sex } }
  return RiderRig.create({ jersey: look.jersey.base, shorts: look.pants.base, skin: look.body.skin, helmet: look.helmet.shell, frame: look.bike.colour }, look)
}
const RIDING: RiderMotion = { cadence: 85, speedMps: 9, standing: false, grip: 'hoods', effort: 0.7 }

const meshes = (o: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = []
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) all.push(m as THREE.Mesh)
  })
  return all
}
const triangles = (o: THREE.Object3D) => meshes(o).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0)
const finite = (o: THREE.Object3D) => meshes(o).every((m) => (m.geometry.getAttribute('position').array as Float32Array).every(Number.isFinite))
const cloth = (rig: RiderRig) => Float32Array.from(rig.cape!.mesh.geometry.getAttribute('position').array)
/** How far back the hem is, on average, m. */
const hem = (rig: RiderRig) => {
  const p = cloth(rig)
  let z = 0
  for (let i = 0; i < 15; i++) z += p[p.length - 1 - i * 3]! / 15
  return z
}

describe('the Spartan’s armour', () => {
  it('is whole, and light enough for a ride, on both bodies', async () => {
    for (const sex of ['male', 'female'] as const) {
      const rig = await dressed(ARMOUR, sex)
      for (let i = 0; i < 5; i++) rig.update(1 / 30, RIDING)
      expect(finite(rig.root), sex).toBe(true)
      expect(triangles(rig.root), sex).toBeLessThan(140_000)
    }
  })

  it('wears each piece alone, with the cape on the breastplate only', async () => {
    expect((await dressed({ jersey: 'jersey.cuirass' })).cape).not.toBeNull()
    expect((await dressed({ pants: 'pants.greaves' })).cape).toBeNull()
    expect((await dressed({ helmet: 'helmet.crested' })).cape).toBeNull()
  })

  it('streams the cape behind at speed', async () => {
    const rig = await dressed(ARMOUR)
    for (let i = 0; i < 60; i++) rig.update(1 / 30, { ...RIDING, speedMps: 0 })
    const slow = hem(rig)
    for (let i = 0; i < 90; i++) rig.update(1 / 30, { ...RIDING, speedMps: 13 })
    expect(hem(rig)).toBeLessThan(slow - 0.05)
  })

  it('still streams the cape on a device that can’t keep up, a step a frame', async () => {
    const moved = async (light: boolean) => {
      const rig = await dressed(ARMOUR)
      for (let i = 0; i < 60; i++) rig.update(1 / 30, { ...RIDING, speedMps: 0 })
      const slow = hem(rig)
      rig.cape!.light = light
      for (let i = 0; i < 3; i++) rig.update(1 / 30, { ...RIDING, speedMps: 13 })
      const soon = slow - hem(rig)
      for (let i = 0; i < 180; i++) rig.update(1 / 30, { ...RIDING, speedMps: 13 })
      expect(finite(rig.root)).toBe(true)
      return { soon, later: slow - hem(rig) }
    }
    const [full, light] = [await moved(false), await moved(true)]
    expect(light.soon).toBeLessThan(full.soon)
    expect(light.later).toBeGreaterThan(0.05)
  })

  it('holds the cape still under Reduce Motion', async () => {
    const rig = await dressed(ARMOUR)
    const still: RiderMotion = { ...RIDING, cadence: 0, speedMps: 0, still: true }
    rig.update(0, still)
    const was = cloth(rig)
    for (let i = 0; i < 10; i++) rig.update(0, still)
    expect(cloth(rig)).toEqual(was)
  })
})

describe('the round shield', () => {
  it('is whole, and wider than the reach the cape goes under', () => {
    const shield = spartanShield()
    expect(finite(shield)).toBe(true)
    const size = new THREE.Box3().setFromObject(shield).getSize(new THREE.Vector3())
    expect(size.x).toBeGreaterThan(0.55)
    expect(size.x).toBeLessThan(0.72)
    expect(size.x / 2).toBeLessThan(SHIELD_REACH)
  })
})
