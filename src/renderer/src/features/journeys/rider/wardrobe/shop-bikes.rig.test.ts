import * as THREE from 'three'
import type * as Loader from 'three/addons/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { BRAND } from '@core/pixel-road/palettes'
import { canStand, hasWheels, resolveLook, SHOP_FRAMES, type Look, type Outfit } from '@core/wardrobe'
import { RiderRig, type RiderMotion } from '../rider-rig'
import { Extras3D, extraIds } from './extras-3d/frame'
import { ITEMS } from './extras-3d/items'

// The shop's bikes on the road's real rider (rider.glb, read from disk, as the coaches' test does): each seats the
// rider its own way, so the feet have to find its pedals, the hands its bars, and its wheels the road, without a bone
// ever scaled.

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

const look = (frame: string, o: Partial<Outfit> = {}, sex: 'male' | 'female' = 'male'): Look => {
  const l = resolveLook({ bike: `bike.${frame}`, ...o }, '#1e59cd')
  return { ...l, body: { ...l.body, sex } }
}
const kitOf = (l: Look) => ({ jersey: l.jersey.base, shorts: l.pants.base, skin: l.body.skin, helmet: l.helmet.shell, frame: l.bike.colour })
const SEATED: RiderMotion = { cadence: 0, speedMps: 0, standing: false, grip: 'hoods', effort: 0.7 }

interface Insides {
  crank: number
  crankRate: number
  legs: { ball: THREE.Bone; pedal: THREE.Mesh }[]
  arms: { sx: number; hand: THREE.Bone; upper: THREE.Bone; hood: THREE.Vector3 }[]
  wheelR: number[]
  fit: { hands: string } | null
}
const inside = (rig: RiderRig) => rig as unknown as Insides
/** The rig with its cranks held at `angle`, as the Wardrobe's stills hold them. */
function at(rig: RiderRig, angle: number, m: Partial<RiderMotion> = {}): void {
  Object.assign(inside(rig), { crank: angle, crankRate: 0 })
  rig.update(0.001, { ...SEATED, cadence: 0.0001, ...m })
}
const world = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())

const rigs = new Map<string, RiderRig>()
async function rigFor(frame: string, o: Partial<Outfit> = {}, sex: 'male' | 'female' = 'male'): Promise<RiderRig> {
  const key = `${frame}|${JSON.stringify(o)}|${sex}`
  let r = rigs.get(key)
  if (!r) {
    const l = look(frame, o, sex)
    r = await RiderRig.create(kitOf(l), l)
    rigs.set(key, r)
  }
  return r
}

describe('the shop’s bikes in 3D', () => {
  it('puts the feet on the pedals all the way round, on every shop bike and both bodies', async () => {
    for (const sex of ['male', 'female'] as const)
      for (const f of SHOP_FRAMES) {
        const rig = await rigFor(f, {}, sex)
        for (let k = 0; k < 8; k++) {
          at(rig, (k / 8) * Math.PI * 2)
          for (const leg of inside(rig).legs) expect(world(leg.ball).distanceTo(world(leg.pedal)), `${sex} ${f} at ${k}/8`).toBeLessThan(0.05)
        }
      }
  }, 60_000)

  it('puts the hands on the bars, or out for balance on the unicycle, on both bodies', async () => {
    for (const sex of ['male', 'female'] as const)
      for (const f of SHOP_FRAMES) {
        const rig = await rigFor(f, {}, sex)
        at(rig, 1)
        for (const a of inside(rig).arms) {
          const hand = world(a.hand)
          if (f === 'unicycle') {
            // out past the shoulders, at about their height
            expect(Math.abs(hand.x), `${sex} ${f}`).toBeGreaterThan(Math.abs(world(a.upper).x) + 0.3)
            expect(Math.abs(hand.y - world(a.upper).y), `${sex} ${f}`).toBeLessThan(0.25)
          } else expect(hand.distanceTo(a.hood), `${sex} ${f}`).toBeLessThan(0.05)
        }
      }
  }, 60_000)

  it('stands every wheel on the road, rear behind front', async () => {
    for (const f of SHOP_FRAMES) {
      const rig = await rigFor(f)
      at(rig, 0)
      const r = inside(rig).wheelR
      rig.wheelCentres.forEach((c, i) => expect(Math.abs(c.y - (r[i] ?? 0.336)), `${f} wheel ${i}`).toBeLessThan(0.012))
      const [rear, front] = rig.contacts
      expect(rear, f).toBeLessThan(front)
    }
  }, 60_000)

  it('never scales a bone: a new seat is the bones turned and the hips moved', async () => {
    for (const f of SHOP_FRAMES) {
      const rig = await rigFor(f)
      // each bone's scale as the model has it (a hair off 1 in the file), held whatever the bike does
      const was = new Map<THREE.Object3D, THREE.Vector3>()
      rig.model.traverse((o) => {
        if ((o as THREE.Bone).isBone) was.set(o, o.scale.clone())
      })
      for (let k = 0; k < 4; k++) at(rig, k * 1.7, { standing: k % 2 === 1 })
      for (const [o, s] of was) {
        expect(o.scale.distanceTo(s), `${f} ${o.name}`).toBeLessThan(1e-9)
        expect(o.scale.distanceTo(new THREE.Vector3(1, 1, 1)), `${f} ${o.name}`).toBeLessThan(1e-4)
      }
    }
  }, 60_000)

  it('keeps the rider in the seat on the bikes nobody stands on', async () => {
    for (const f of SHOP_FRAMES) {
      const rig = await rigFor(f)
      at(rig, 0)
      const seated = world(rig.bone('pelvis'))
      for (let i = 0; i < 40; i++) rig.update(0.05, { ...SEATED, cadence: 60, standing: true })
      const after = world(rig.bone('pelvis'))
      for (let i = 0; i < 40; i++) rig.update(0.05, { ...SEATED, cadence: 60 })
      if (canStand(f)) expect(after.y - seated.y, f).toBeGreaterThan(0.04)
      else expect(after.distanceTo(seated), f).toBeLessThan(0.03)
    }
  }, 60_000)

  it('turns the penny-farthing’s, the unicycle’s and the Big Wheel’s front wheel with the cranks', async () => {
    for (const f of ['penny', 'unicycle', 'bigwheel']) {
      const rig = await rigFor(f)
      at(rig, 1.234)
      const direct = rig.wheelGroups.filter((w) => Math.abs(w.rotation.x - 1.234) < 1e-6)
      expect(direct.length, f).toBeGreaterThan(0)
    }
  })

  it('hops the BMX on a loop off the bike and at the top of a climb, and never under Reduce Motion', async () => {
    const rig = await rigFor('bmx')
    const highest = (m: Partial<RiderMotion>, grade: (s: number) => number) => {
      let top = 0
      for (let i = 0; i < 160; i++) {
        rig.update(0.025, { ...SEATED, cadence: 80, speedMps: 6, gradePct: grade(i * 0.025), ...m })
        top = Math.max(top, rig.bikeGroup.position.y)
      }
      return top
    }
    expect(highest({ preview: true }, () => 0)).toBeGreaterThan(0.15)
    expect(highest({ still: true, preview: true }, () => 0)).toBe(0)
    expect(highest({}, () => 0)).toBe(0)
    // up a climb for a second and a half, then over the top
    expect(highest({}, (s) => (s < 1.5 ? 6 : -2))).toBeGreaterThan(0.15)
  })

  it('carries the pet on the tandem’s back seat and in the cruiser’s basket', async () => {
    for (const f of ['tandem', 'cruiser']) {
      const rig = await rigFor(f, { pet: 'pet.dog' })
      expect(rig.petSeat, f).not.toBeNull()
      const extras = new Extras3D(rig)
      extras.wear(look(f, { pet: 'pet.dog' }))
      extras.update(0.5, { speedMps: 8, effort: 0.7, gradePct: 0, moving: true, still: false })
      expect(rig.petSeat!.children.length, f).toBe(1)
      extras.dispose()
    }
    expect((await rigFor('bmx')).petSeat).toBeNull()
    // the avatar keeps the pet beside the rider, as its pixel picture does: no seat, and the basket's baguette
    const l = look('cruiser', { pet: 'pet.dog' })
    const avatar = await RiderRig.create(kitOf(l), l, { petAside: true })
    expect(avatar.petSeat).toBeNull()
    avatar.dispose()
  })

  it('makes the gold-plated bike polished gold, under a light of its own', async () => {
    const rig = await rigFor('gold')
    const mats = new Set<THREE.Material>()
    rig.bikeGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) mats.add((o as THREE.Mesh).material as THREE.Material)
    })
    const gold = [...mats].filter((m) => m instanceof THREE.MeshStandardMaterial && m.metalness === 1)
    expect(gold.length).toBeGreaterThan(0)
    for (const m of gold) expect((m as THREE.MeshStandardMaterial).envMap).not.toBeNull()
  })

  it('pushes the office chair along with the feet in turn, on the road half the stroke, the seat sinking at each push', async () => {
    const rig = await rigFor('chair')
    let down = 0
    const sinks = new Set<number>()
    for (let k = 0; k < 16; k++) {
      at(rig, (k / 16) * Math.PI * 2)
      const feet = inside(rig).legs.map((l) => l.pedal.position.y)
      if (feet.some((y) => y < 0.02)) down++
      // one foot planted at a time: never both up together
      expect(Math.min(...feet), `at ${k}/16`).toBeLessThan(0.06)
      sinks.add(Math.round(rig.bikeGroup.position.y * 1000))
    }
    expect(down).toBe(16)
    expect(sinks.size).toBeGreaterThan(2)
    // the castors stay on the road however the seat sinks
    rig.wheelCentres.forEach((c, i) => expect(Math.abs(c.y - (inside(rig).wheelR[i] ?? 0)), `castor ${i}`).toBeLessThan(0.012))
    at(rig, 1, { still: true })
    expect(Math.abs(rig.bikeGroup.position.y)).toBe(0)
  })

  it('gallops the horse and the war hog a stride a turn of the cranks, standing at a stop, the rider riding the bound', async () => {
    for (const f of ['horse', 'warhog']) {
      const rig = await rigFor(f)
      const ride = (n: number, m: Partial<RiderMotion>) => {
        const lifts: number[] = []
        for (let i = 0; i < n; i++) {
          rig.update(0.05, { ...SEATED, cadence: 90, speedMps: 8, ...m })
          lifts.push(rig.bikeGroup.position.y)
        }
        return lifts
      }
      const going = ride(60, {})
      expect(Math.max(...going) - Math.min(...going), f).toBeGreaterThan(0.02)
      // the hooves stay down on the road while the body bounds over them
      let lowest = Infinity
      rig.bikeGroup.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) lowest = Math.min(lowest, new THREE.Box3().setFromObject(o).min.y)
      })
      expect(lowest, f).toBeGreaterThan(-0.06)
      expect(lowest, f).toBeLessThan(0.08)
      // stopped, it stands still; held still, nothing bounds
      const stopped = ride(80, { cadence: 0, speedMps: 0 })
      expect(Math.abs(stopped[79]! - stopped[78]!), f).toBeLessThan(1e-3)
      const still = ride(20, { still: true })
      expect(Math.max(...still.map(Math.abs)), f).toBe(0)
    }
  })

  it('floats the hoverboard over the road, bobbing slowly, and holds it under Reduce Motion', async () => {
    const rig = await rigFor('hover')
    const ys: number[] = []
    for (let i = 0; i < 80; i++) {
      rig.update(0.05, { ...SEATED, cadence: 85, speedMps: 8 })
      ys.push(rig.bikeGroup.position.y)
    }
    expect(Math.max(...ys)).toBeGreaterThan(0.015)
    expect(Math.min(...ys)).toBeLessThan(-0.015)
    expect(rig.wheelGroups.length).toBe(0)
    rig.update(0.05, { ...SEATED, still: true })
    expect(Math.abs(rig.bikeGroup.position.y)).toBe(0)
  })

  it('carries Sir Loin in the rickshaw, the only pink in any shop bike, and the war hog in brown', async () => {
    const pink = (c: THREE.Color) => {
      const hsl = { h: 0, s: 0, l: 0 }
      c.getHSL(hsl)
      return hsl.s > 0.25 && hsl.l > 0.55 && (hsl.h >= 300 / 360 || hsl.h <= 15 / 360)
    }
    const his = new Set([new THREE.Color(BRAND.hog).getHex(), new THREE.Color(BRAND.hogShade).getHex()])
    for (const f of SHOP_FRAMES) {
      const rig = await rigFor(f)
      let hog = false
      rig.bikeGroup.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
        if (!m?.color) return
        if (his.has(m.color.getHex())) hog = true
        else expect(pink(m.color), `${f} ${m.color.getHexString()}`).toBe(false)
      })
      expect(hog, f).toBe(f === 'rickshaw')
    }
  }, 60_000)

  it('puts the wheels extras on each bike’s own wheels at their own size, and none on castors or where there are no wheels', async () => {
    for (const f of ['road', ...SHOP_FRAMES]) {
      const rig = await rigFor(f)
      const extras = new Extras3D(rig)
      const spots = extras.k.wheelSpots
      const sizes = rig.wheelSizes
      const centres = rig.wheelCentres
      for (const sp of spots) {
        const i = rig.wheelGroups.indexOf(sp.obj)
        expect(i, f).toBeGreaterThanOrEqual(0)
        expect(sp.r, f).toBe(sizes[i])
        expect(sp.at.distanceTo(centres[i]!), f).toBeLessThan(1e-6)
        expect(sp.r, f).toBeGreaterThanOrEqual(0.12)
      }
      // each wheel once, every real wheel ringed
      expect(new Set(spots.map((sp) => sp.obj)).size, f).toBe(spots.length)
      expect(spots.length, f).toBe(new Set(rig.wheelGroups.filter((_, i) => sizes[i]! >= 0.12)).size)
      if (!hasWheels(f as Look['bike']['frame'])) expect(spots.length, f).toBe(0)
      // the neon rings sit round those wheels, sized to them
      const built = ITEMS['wheels.neon']!.build(extras.k)
      const rings = built.objs.filter((o) => (o as THREE.Mesh).geometry instanceof THREE.TorusGeometry) as THREE.Mesh<THREE.TorusGeometry>[]
      expect(rings.length, f).toBe(spots.length * 2)
      for (const ring of rings) {
        const sp = spots.find((s) => s.at.distanceTo(ring.position) < 1e-6)
        expect(sp, f).toBeTruthy()
        expect(ring.geometry.parameters.radius, f).toBeCloseTo((0.31 * sp!.r) / 0.336, 6)
      }
      extras.dispose()
    }
  }, 60_000)

  it('burns nothing in or near the rickshaw’s cab in 3D, whatever fire the rider wears, and lays every trail behind it', async () => {
    const rig = await rigFor('rickshaw')
    // the cab, its hood and Sir Loin, in the rider's own frame
    const cab = new THREE.Box3(new THREE.Vector3(-0.65, 0, -1.65), new THREE.Vector3(0.65, 1.8, -0.45))
    const tail = new THREE.Box3().setFromObject(rig.bikeGroup).min.z
    expect(tail).toBeLessThan(-1.4)
    // what's only fire isn't worn on it at all
    expect(extraIds(look('rickshaw', { trail: 'trail.flames', wheels: 'wheels.flames' }))).toEqual([])
    const hot = { speedMps: 8, effort: 1.4, gradePct: 6, moving: true, still: false, overFtp: true }
    /** The live particles under `root` (visible all the way up) inside `box`, in `root`'s frame. */
    const liveIn = (root: THREE.Object3D, box: THREE.Box3) => {
      let n = 0
      const p = new THREE.Vector3()
      root.traverseVisible((o) => {
        const pts = o as THREE.Points
        if (!pts.isPoints) return
        const pos = pts.geometry.getAttribute('position')
        const col = pts.geometry.getAttribute('pcolor')
        for (let i = 0; i < pos.count; i++) if ((!col || col.getW(i) > 0.02) && box.containsPoint(p.fromBufferAttribute(pos, i))) n++
      })
      return n
    }
    for (const id of ['back.jetpack', 'back.greatsword', 'pet.dragon', 'pet.elder', 'pet.phoenix']) {
      const [slot] = id.split('.') as [keyof Outfit]
      const l = look('rickshaw', { [slot]: id })
      const extras = new Extras3D(rig)
      extras.wear(l)
      for (const t of [0.3, 1.1, 2.6]) extras.update(t, hot)
      expect(extras.k.ride.noFire, id).toBe(true)
      expect(liveIn(extras.group, cab), id).toBe(0)
      // the jetpack's exhaust cones are out too
      rig.root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined
        if (m?.blending === THREE.AdditiveBlending && m.color?.getHexString() === 'ffb347') expect(o.visible, id).toBe(false)
      })
      extras.dispose()
    }
    // every trail starts behind the cab, however it streams
    for (const trail of ['trail.dust', 'trail.bubbles', 'trail.rainbow', 'trail.lightning', 'trail.sixseven']) {
      const extras = new Extras3D(rig)
      extras.wear(look('rickshaw', { trail }))
      for (const t of [0.2, 0.9, 1.7, 3.1]) extras.update(t, { ...hot, effort: 0.7, overFtp: false })
      const front = new THREE.Box3()
      const p = new THREE.Vector3()
      const m = new THREE.Matrix4()
      extras.group.traverseVisible((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) {
          const im = o as THREE.InstancedMesh
          for (let i = 0; i < im.count; i++) front.expandByPoint(p.setFromMatrixPosition(im.getMatrixAt(i, m)))
        } else if ((o as THREE.Sprite).isSprite) front.expandByPoint(o.position)
        else if ((o as THREE.Points).isPoints || (o as THREE.Mesh).isMesh) {
          const pos = (o as THREE.Mesh).geometry.getAttribute('position')
          o.updateMatrix()
          for (let i = 0; i < pos.count; i++) front.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(o.matrix))
        }
      })
      expect(front.isEmpty(), trail).toBe(false)
      expect(front.max.z, trail).toBeLessThan(tail)
      extras.dispose()
    }
  }, 60_000)
})
