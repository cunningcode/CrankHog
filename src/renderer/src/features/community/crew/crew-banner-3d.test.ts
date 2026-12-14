import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AvatarClock } from '@core/avatar/animate'
import type * as Avatar3D from '../../avatar/avatar-3d'
import { BANNER_G, BANNER_H, BANNER_W } from '@core/crew-race/scenes'
import { DEFAULT_OUTFIT, petRides, resolveLook, withPetFed, withPetHat, type Look } from '@core/wardrobe'
import { extraIds, needsExtras } from '../../journeys/rider/wardrobe/extras-3d/frame'
import { bannerCamera, bannerWear, createCrewBanner3D, dropItemLights, FOV, onGround, onPlane, petOnly, TALL, TILT, type BannerRider } from './crew-banner-3d'

// For the scene itself: happy-dom has no WebGL and no rider model, so the renderer, the 2D canvases, the rig and the
// figure are stood in for; each rider's build waits until the test lets it finish (or fail).
const rigs = vi.hoisted(() => ({ waiting: [] as { resolve: (rig: unknown) => void; reject: (e: Error) => void }[] }))
vi.mock('three', async (original) => {
  const real = await original<typeof THREE>()
  class WebGLRenderer {
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render() {}
    getDrawingBufferSize(v: InstanceType<typeof real.Vector2>) {
      return v.set(320, 104)
    }
    dispose() {}
    forceContextLoss() {}
  }
  return { ...real, WebGLRenderer }
})
vi.mock('../../avatar/avatar-3d', async (original) => {
  const real = await original<typeof Avatar3D>()
  const THREE = await import('three')
  class Figure {
    face = { set() {} }
    constructor(readonly rig: unknown) {}
  }
  class StandMotion {
    s = { lift: 0 }
    step() {}
  }
  return { ...real, blobTexture: () => new THREE.CanvasTexture(document.createElement('canvas')), kitOf: () => ({}), Figure, StandMotion }
})
vi.mock('../../journeys/rider/rider-rig', async () => {
  const THREE = await import('three')
  return {
    RiderRig: {
      create: () =>
        new Promise((resolve, reject) => {
          rigs.waiting.push({ resolve: () => resolve({ root: new THREE.Group(), bikeGroup: new THREE.Group(), shadow: null, dispose() {} }), reject })
        }),
    },
  }
})

/** The banner's camera as the scene sets it up. */
function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(FOV, BANNER_W / BANNER_H, 0.05, 200)
  const at = bannerCamera(FOV, TILT, BANNER_G / BANNER_H, 0.21, TALL)
  c.position.set(0, at.y, at.z)
  c.rotation.set((-TILT * Math.PI) / 180, 0, 0)
  c.updateMatrixWorld(true)
  return c
}

/** Where a point comes in the picture, as shares of its width and height from the top left. */
function seen(c: THREE.Camera, p: THREE.Vector3): { x: number; y: number } {
  const v = p.clone().project(c)
  return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }
}

describe('the 3D banner’s camera', () => {
  it('stands a rider’s feet on the pixel banner’s ground line and their helmet where the pixel one comes', () => {
    const c = camera()
    expect(seen(c, new THREE.Vector3(0, 0, 0)).y).toBeCloseTo(BANNER_G / BANNER_H, 4)
    expect(seen(c, new THREE.Vector3(0, TALL, 0)).y).toBeCloseTo(0.21, 4)
  })

  it('looks up a touch, so the far horizon is about where the pixel banner’s is', () => {
    const c = camera()
    const far = seen(c, new THREE.Vector3(0, 0, -1e5)).y
    expect(far).toBeGreaterThan(0.55)
    expect(far).toBeLessThan(0.7)
  })

  it('finds the place behind a point of the picture, on an upright plane and on the ground', () => {
    const c = camera()
    for (const [nx, ny, z] of [
      [-0.8, 0.9, -0.9],
      [0.3, -0.2, 0],
      [0.95, 0.1, -36],
    ] as const) {
      const p = onPlane(c, nx, ny, z)
      expect(p.z).toBeCloseTo(z, 6)
      const v = p.clone().project(c)
      expect(v.x).toBeCloseTo(nx, 5)
      expect(v.y).toBeCloseTo(ny, 5)
    }
    const g = onGround(c, 0.2, -0.7)
    expect(g.y).toBeCloseTo(0, 6)
    const v = g.clone().project(c)
    expect(v.x).toBeCloseTo(0.2, 5)
    expect(v.y).toBeCloseTo(-0.7, 5)
  })
})

describe('what a rider wears on the 3D banner', () => {
  it('keeps the hats, faces and backs, and leaves what goes on the bike or the road', () => {
    const look: Look = {
      ...resolveLook(DEFAULT_OUTFIT, '#33a1fd'),
      hat: { kind: 'party' },
      back: { kind: 'baguette' },
      pet: { kind: 'pigeon' },
    } as Look
    expect(extraIds(look)).toEqual(expect.arrayContaining(['hat.party', 'back.baguette', 'pet.pigeon']))
    const worn = bannerWear(look)
    expect(extraIds(worn).sort()).toEqual(['back.baguette', 'hat.party'])
    expect([worn.bits, worn.wheels, worn.trail, worn.pet, worn.aura].every((x) => x.kind === 'none')).toBe(true)
    // the rest of the look as it was
    expect(worn.jersey).toBe(look.jersey)
    expect(worn.helmet).toBe(look.helmet)
  })

  it('builds their pet on its own, hat and treats and all, walking rather than on a bike seat there’s no bike for', () => {
    const look = withPetFed(withPetHat({ ...resolveLook({ ...DEFAULT_OUTFIT, bike: 'bike.tandem', pet: 'pet.dog' }, '#33a1fd'), hat: { kind: 'party' }, mustache: true } as Look, 'crown'), 50)
    expect(petRides(look)).toBe(true)
    const pet = petOnly(look)
    expect(extraIds(pet)).toEqual(['pet.dog'])
    expect(pet.pet).toEqual({ kind: 'dog', hat: 'crown', fed: 50 })
    expect(petRides(pet)).toBe(false)
    expect(pet.mustache).toBeFalsy()
  })

  it('keeps a friend’s marker mustache on, so a crew-mate wearing one has it on the banner too', () => {
    const plain = resolveLook(DEFAULT_OUTFIT, '#33a1fd')
    expect(needsExtras(plain)).toBe(false)
    const worn = bannerWear({ ...plain, mustache: true })
    expect(worn.mustache).toBe(true)
    expect(needsExtras(worn)).toBe(true)
  })
})

describe('the lights a worn item brings', () => {
  it('come out on the banner (they’d light the neighbours), the glowing parts staying', () => {
    // a greatsword's glow on the rider's back frame, and one in the group that follows them
    const rig = new THREE.Group()
    const back = new THREE.Group()
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.01), new THREE.MeshStandardMaterial({ emissive: '#ff7a1a' }))
    const glow = new THREE.PointLight('#ff8a2a', 1.2, 2.5)
    back.add(blade, glow)
    rig.add(back)
    const follows = new THREE.Group()
    follows.add(new THREE.PointLight('#8fe8ff', 1.5, 3))
    expect(dropItemLights(rig, follows)).toBe(2)
    let lights = 0
    for (const root of [rig, follows]) root.traverse((o) => void ((o as THREE.Light).isLight && lights++))
    expect(lights).toBe(0)
    expect(blade.parent).toBe(back)
    // nothing left to take the second time
    expect(dropItemLights(rig, follows)).toBe(0)
  })
})

describe('standing the crew on the 3D banner', () => {
  const flat = { fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }), fillStyle: '' }
  const stand = (id: string, at: number): BannerRider => ({ id, look: resolveLook(DEFAULT_OUTFIT, '#33a1fd'), clock: { pose: () => ({}), playing: () => null, mood: 'ok' } as unknown as AvatarClock, at })
  afterEach(() => {
    rigs.waiting.length = 0
    vi.restoreAllMocks()
  })
  const scene = async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => flat as unknown as CanvasRenderingContext2D)
    return createCrewBanner3D(document.createElement('canvas'), { reduceMotion: true })
  }

  it('waits for builds an earlier call started, rather than taking a crew still loading for one that can’t be built', async () => {
    const s = await scene()
    const crew = [stand('a', 0.2), stand('b', 0.8)]
    const first = s.setRiders(crew)
    // the race comes in while the crew is still being built: the same looks, so nothing new to build
    const second = s.setRiders(crew)
    let settled = false
    void second.then(() => (settled = true), () => (settled = true))
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(false)
    expect(rigs.waiting).toHaveLength(2)
    for (const w of rigs.waiting) w.resolve(null)
    await expect(first).resolves.toBeUndefined()
    await expect(second).resolves.toBeUndefined()
    s.dispose()
  })

  it('says so when nobody in the crew could be built, whichever call is waiting', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const s = await scene()
    const crew = [stand('a', 0.2), stand('b', 0.8)]
    const first = s.setRiders(crew)
    const second = s.setRiders(crew)
    for (const w of rigs.waiting) w.reject(new Error('rider.glb 404'))
    await expect(first).rejects.toThrow(/no rider/)
    await expect(second).rejects.toThrow(/no rider/)
    s.dispose()
  })
})
