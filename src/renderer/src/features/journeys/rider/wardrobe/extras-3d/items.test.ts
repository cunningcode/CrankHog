import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { CATALOG, carriesBikeKit, EXTRA_SLOTS, resolveLook, SHOP_COSTUMES, type BikeLook } from '@core/wardrobe'
import { extraIds, freeBuilt, type Kx, type Ride3D } from './frame'
import { COSTUME_ITEMS } from './costumes'
import { ITEMS } from './items'
import { crPoint, retaper, taper } from './kit'
import { jawDropped, RIDERS } from './riders'

// A 2D context that takes any drawing (happy-dom has none), for the items painted on canvases.
const anything: ProxyHandler<object> = {
  get: (_t, key) => (key === 'canvas' ? document.createElement('canvas') : typeof key === 'string' && /^create/.test(key) ? () => ({ addColorStop: () => undefined }) : () => undefined),
  set: () => true,
}
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, anything) as unknown as CanvasRenderingContext2D)
})

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
/** What a rider gives an item to build on, without the model: frames, the bike's points and two wheels. */
function kx(ride: Partial<Ride3D> = {}): Kx {
  const scene = new THREE.Group()
  const wheels = [new THREE.Group(), new THREE.Group()]
  wheels[0]!.position.set(0, 0.34, -0.5)
  wheels[1]!.position.set(0, 0.34, 0.5)
  const bike = new THREE.Group()
  bike.add(...wheels)
  const helmet = new THREE.Group()
  return {
    rig: {} as Kx['rig'],
    scene,
    head: new THREE.Group(),
    back: new THREE.Group(),
    pelvis: new THREE.Group(),
    hand: new THREE.Group(),
    handL: new THREE.Group(),
    bike,
    eyes: v(0.033, 0.03, 0.08),
    helmTop: 0.105,
    helmet,
    bikeFrame: 'road',
    backZ: -0.12,
    saddle: v(0, 0.9, -0.2),
    bar: v(0, 0.98, 0.42),
    rear: wheels[0]!.position.clone(),
    front: wheels[1]!.position.clone(),
    wheels,
    wheelSpots: wheels.map((obj) => ({ at: obj.position.clone(), r: 0.336, obj })),
    trailShift: 0,
    ride: { speedMps: 8, effort: 0.7, gradePct: 0, moving: true, still: false, ...ride },
    toRider: (obj, p) => scene.worldToLocal(obj.localToWorld(p)),
    onRoad: (p) => p,
  }
}

const extras = CATALOG.filter((i) => (EXTRA_SLOTS as readonly string[]).includes(i.slot) && !i.id.endsWith('.none'))

/** Every number of a model's shape is one (one check a model, not one a number: a pet has a hundred thousand). */
function finite(a: ArrayLike<number>): boolean {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false
  return true
}

describe('the extras in 3D', () => {
  it('has a model for every extra on the minutes ladder, and nothing else', () => {
    expect(Object.keys(ITEMS).sort()).toEqual(extras.map((i) => i.id).sort())
  })

  it('wears only what a look has in the extra slots', () => {
    expect(extraIds(resolveLook({}, '#1e59cd'))).toEqual([])
    expect(extraIds(resolveLook({ hat: 'hat.crown', pet: 'pet.dragon', jersey: 'jersey.tux' }, '#1e59cd'))).toEqual(['hat.crown', 'pet.dragon'])
  })

  it('builds every model onto the rider, and moves it on in any ride without breaking', () => {
    for (const item of extras) {
      const k = kx()
      const built = ITEMS[item.id]!.build(k)
      // the afterimages are the rider drawn again (Extras3D.drawPasses), with nothing of their own
      expect(built.objs.length > 0 || built.ghosts === true, item.id).toBe(true)
      for (const o of built.objs) expect(o.parent, item.id).not.toBeNull()
      built.show?.()
      for (const ride of [{}, { effort: 1.3, gradePct: 6 }, { moving: false, speedMps: 0, effort: 0 }, { preview: true }]) {
        Object.assign(k.ride, ride)
        for (const t of [0, 0.4, 2.7]) built.update?.(t, 1 / 30)
      }
      built.hide?.()
      for (const o of built.objs)
        o.traverse((x) => {
          const m = x as THREE.Mesh
          if (m.geometry) {
            const pos = m.geometry.getAttribute('position')
            if (pos) expect(finite(pos.array), `${item.id} ${x.name || x.type}`).toBe(true)
          }
        })
    }
    // the pets take a few seconds between them to sculpt
  }, 60_000)

  it('breathes the dragon’s fire over FTP, and the elder’s on a climb', () => {
    const fireOf = (id: string, ride: Partial<Ride3D>) => {
      const k = kx(ride)
      const built = ITEMS[id]!.build(k)
      built.update?.(0.5, 1 / 30)
      let fire: THREE.Object3D | undefined
      built.objs[0]!.traverse((o) => (fire ??= o.name === 'fire' ? o : undefined))
      return fire?.visible
    }
    expect(fireOf('pet.dragon', { effort: 1.1 })).toBe(true)
    expect(fireOf('pet.dragon', { effort: 0.8 })).toBe(false)
    expect(fireOf('pet.elder', { gradePct: 4 })).toBe(true)
    expect(fireOf('pet.elder', { gradePct: 1 })).toBe(false)
  })
})

describe("the shop's costumes in 3D", () => {
  it('wears each costume’s props, and its headgear only with no hat from the hat slot', () => {
    for (const c of SHOP_COSTUMES) {
      expect(COSTUME_ITEMS[`jersey.${c}`], c).toBeDefined()
      expect(extraIds(resolveLook({ jersey: `jersey.${c}` }, '#1e59cd')), c).toContain(`jersey.${c}`)
      expect(extraIds(resolveLook({ jersey: `jersey.${c}`, hat: 'hat.crown' }, '#1e59cd')).filter((id) => id.endsWith('.hat')), c).toEqual([])
    }
    expect(extraIds(resolveLook({ jersey: 'jersey.jester' }, '#1e59cd'))).toEqual(['jersey.jester', 'jersey.jester.hat'])
    expect(extraIds(resolveLook({ jersey: 'jersey.jester', hat: 'hat.crown' }, '#1e59cd'))).toEqual(['hat.crown', 'jersey.jester'])
  })

  it('builds every costume’s props onto the rider, and moves them on in any ride without breaking', () => {
    for (const id of Object.keys(COSTUME_ITEMS)) {
      const k = kx()
      const built = COSTUME_ITEMS[id]!.build(k)
      expect(built.objs.length, id).toBeGreaterThan(0)
      for (const o of built.objs) expect(o.parent, id).not.toBeNull()
      // never on the group that follows the rider: the avatar moves it to stand the pet beside them
      for (const o of built.objs) expect(o.parent, id).not.toBe(k.scene)
      for (const ride of [{}, { effort: 1.3, overFtp: true }, { moving: false, speedMps: 0, effort: 0 }, { preview: true }, { still: true }]) {
        Object.assign(k.ride, ride)
        for (const t of [0, 0.4, 2.7]) built.update?.(t, 1 / 30)
      }
      for (const o of built.objs)
        o.traverse((x) => {
          const m = x as THREE.Mesh
          const pos = m.geometry?.getAttribute('position')
          if (pos) expect(finite(pos.array), `${id} ${x.name || x.type}`).toBe(true)
        })
    }
  })

  it('carries the briefcase and the whisk only on a bike built for them, on its frame', () => {
    const bb = v(0, 0.27, 0)
    for (const b of CATALOG.filter((i) => i.slot === 'bike')) {
      const frame = (b.look as BikeLook).frame
      for (const id of ['jersey.suit', 'jersey.chef']) {
        const k = { ...kx(), bikeFrame: frame }
        const onBike = COSTUME_ITEMS[id]!.build(k).objs.filter((o) => o.parent === k.bike)
        expect(onBike.length > 0, `${id} on ${frame}`).toBe(carriesBikeKit(frame))
        if (!onBike.length) continue
        const box = new THREE.Box3()
        for (const o of onBike) box.expandByObject(o)
        // the rack stands on the back axle; the cage sits on the down tube, from the bottom bracket up to the head tube
        if (id === 'jersey.suit') expect(Math.abs(box.min.y - k.rear.y), frame).toBeLessThan(0.02)
        else expect(box.distanceToPoint(bb.clone().lerp(k.bar.clone().add(v(0, -0.18, -0.05)), 0.45)), frame).toBeLessThan(0.07)
      }
    }
  })

  it('drips the hot dog’s mustard over FTP only', () => {
    const drops = (ride: Partial<Ride3D>) => {
      const k = kx({ preview: false, ...ride })
      const built = COSTUME_ITEMS['jersey.hotdog']!.build(k)
      built.update?.(0.5, 1 / 30)
      return built.objs.filter((o) => o.visible && (o as THREE.Mesh).geometry instanceof THREE.SphereGeometry).length
    }
    // the three drops show over FTP (the bun, a sphere too, always shows)
    expect(drops({ effort: 1.1, overFtp: true }) - drops({ effort: 0.8, overFtp: false })).toBe(3)
  })
})

describe('the tubes (tails, horns, hair)', () => {
  /** A tube three's own way: points evenly along the curve, Frenet frames, all made afresh. */
  function threeTube(pts: THREE.Vector3[], segs: number, radial: number, rf: (u: number) => number): number[] {
    const curve = new THREE.CatmullRomCurve3(pts)
    const frames = curve.computeFrenetFrames(segs, false)
    const out: number[] = []
    for (let i = 0; i <= segs; i++) {
      const p = curve.getPointAt(i / segs)
      const n = frames.normals[i]!
      const b = frames.binormals[i]!
      const r = rf(i / segs)
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2
        out.push(p.x + r * (Math.cos(a) * n.x + Math.sin(a) * b.x), p.y + r * (Math.cos(a) * n.y + Math.sin(a) * b.y), p.z + r * (Math.cos(a) * n.z + Math.sin(a) * b.z))
      }
    }
    return out
  }

  it('puts every point where three would, frame after frame, without its garbage', () => {
    const pts = [v(0, 0.1, -1.7), v(0, 0.18, -1.2), v(0, 0.05, -0.75), v(0, 0, -0.35), v(0, 0, 0), v(0, 0.06, 0.3), v(0, 0.3, 0.52), v(0, 0.58, 0.66), v(0, 0.72, 0.8)]
    const base = pts.map((q) => q.clone())
    const rf = (u: number) => 0.02 + 0.2 * Math.sin(u * Math.PI)
    const g = taper(pts, 0, 0, { radial: 8, segs: 40, rf })
    const curve = new THREE.CatmullRomCurve3(pts)
    for (const t of [0, 0.7, 1.9, 3.3]) {
      // the tail wags
      for (let i = 0; i < 4; i++) pts[i]!.set(base[i]!.x + Math.sin(t * 1.3 - i * 0.9) * 0.12 * (4 - i), base[i]!.y + Math.sin(t * 0.9 - i) * 0.05 * (4 - i), base[i]!.z)
      retaper(g, pts)
      const want = threeTube(pts, 40, 8, rf)
      const got = g.getAttribute('position').array
      for (let i = 0; i < want.length; i++) expect(got[i]).toBeCloseTo(want[i]!, 5)
      for (const u of [0, 0.13, 0.5, 0.99, 1]) expect(crPoint(pts, u, v()).distanceTo(curve.getPoint(u))).toBeLessThan(1e-12)
    }
  })
})

describe('the lightning trail', () => {
  it('keeps its bolts lit and its light steady, reshaping under twice a second', () => {
    const k = kx()
    const built = ITEMS['trail.lightning']!.build(k)
    const group = built.objs.find((o) => !(o instanceof THREE.Light))!
    const light = built.objs.find((o) => o instanceof THREE.Light) as THREE.PointLight
    let shapes = 0
    let last = ''
    for (let f = 0; f <= 600; f++) {
      built.update?.(f / 60, 1 / 60)
      expect(group.children.length).toBeGreaterThan(0)
      expect(light.intensity).toBe(3)
      const shape = (group.children[0] as THREE.Mesh).position.toArray().join()
      if (shape !== last) shapes++
      last = shape
    }
    // ten seconds: no more than 2 shapes a second (and the first)
    expect(shapes).toBeLessThanOrEqual(21)
  })

  it('frees both its materials when it goes, with a bolt up or before its first', () => {
    for (const moved of [false, true]) {
      const built = ITEMS['trail.lightning']!.build(kx())
      if (moved) built.update?.(0.3, 1 / 60)
      const freed = new Set<THREE.Material>()
      const spy = vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) {
        freed.add(this)
      })
      try {
        freeBuilt(built)
      } finally {
        spy.mockRestore()
      }
      expect([...freed].filter((m) => m.blending === THREE.AdditiveBlending), `moved: ${moved}`).toHaveLength(2)
    }
  })
})

describe('the trails', () => {
  it('lay every point on the road behind the rider, as it ran', () => {
    // a road 100 m up from where the trails are laid: every last point of every trail goes there
    const up = (p: THREE.Vector3) => p.setY(p.y + 100)
    for (const id of Object.keys(ITEMS).filter((i) => i.startsWith('trail.'))) {
      const built = ITEMS[id]!.build({ ...kx(), onRoad: up })
      built.update?.(0.5, 1 / 30)
      const box = new THREE.Box3()
      for (const o of built.objs) if (!(o instanceof THREE.Light)) box.expandByObject(o, true)
      // (the afterimages are the rider drawn again, Extras3D.drawPasses, with nothing of their own)
      if (id !== 'trail.afterimage') expect(box.min.y, id).toBeGreaterThan(99)
    }
  })
})

describe("the shop's riders in 3D", () => {
  it('wears a rider’s pieces with its jersey, and no other jersey has any', () => {
    expect(extraIds(resolveLook({ jersey: 'jersey.skeleton', hat: 'hat.duck' }, '#1e59cd'))).toEqual(['hat.duck', 'jersey.skeleton'])
    expect(Object.keys(RIDERS).sort()).toEqual(['jersey.clav', 'jersey.hog-rider', 'jersey.skeleton'])
    for (const id of Object.keys(RIDERS)) expect(CATALOG.find((i) => i.id === id)?.slot, id).toBe('jersey')
  })

  it('builds every rider’s pieces onto the head, and moves them on in any ride without breaking', () => {
    for (const id of Object.keys(RIDERS)) {
      const k = kx()
      const built = RIDERS[id]!.build(k)
      expect(built.objs.length, id).toBeGreaterThan(0)
      for (const o of built.objs) expect(o.parent, id).not.toBeNull()
      built.show?.()
      for (const ride of [{}, { moving: false, speedMps: 0 }, { preview: true }, { still: true }]) {
        Object.assign(k.ride, ride)
        for (const t of [0, 0.4, 2.7]) built.update?.(t, 1 / 30)
      }
      built.hide?.()
      freeBuilt(built)
    }
  })

  it('gives the hog trotters on both hands, a head on the head frame, a round body and a tail', () => {
    const k = kx()
    const built = RIDERS['jersey.hog-rider']!.build(k)
    for (const f of [k.hand, k.handL, k.head, k.back, k.pelvis]) expect(f.children.length).toBeGreaterThan(0)
    freeBuilt(built)
    for (const f of [k.hand, k.handL, k.head, k.back, k.pelvis]) expect(f.children.length).toBe(0)
  })

  it('takes the helmet off under the secret rider’s photo head, and puts it back when it comes off', () => {
    const k = kx()
    const built = RIDERS['jersey.clav']!.build(k)
    built.show?.()
    expect(k.helmet!.visible).toBe(false)
    built.hide?.()
    expect(k.helmet!.visible).toBe(true)
  })

  it('rattles the skeleton’s jaw now and then while riding, on a loop off the bike, never held still', () => {
    const times = Array.from({ length: 400 }, (_, i) => i / 20)
    const dropped = (ride: Parameters<typeof jawDropped>[1]) => times.filter((t) => jawDropped(t, ride)).length
    const riding = dropped({ still: false, moving: true })
    expect(riding).toBeGreaterThan(0)
    expect(riding).toBeLessThan(times.length / 4)
    expect(dropped({ still: false, moving: false, preview: true })).toBeGreaterThan(riding)
    expect(dropped({ still: true, moving: true })).toBe(0)
    expect(dropped({ still: false, moving: false })).toBe(0)
  })
})

describe('the foam finger', () => {
  /** A rig that only says where the right shoulder is and writes down where the arm is sent. */
  function fakeRig() {
    const reached: { side: string; target: THREE.Vector3; tip: THREE.Vector3 }[] = []
    const rig = {
      posed: (fn: () => void) => fn(),
      bone: () => ({ getWorldPosition: (out: THREE.Vector3) => out.set(-0.2, 1.3, 0) }),
      reach: (_limb: string, side: string, target: THREE.Vector3, _hint: THREE.Vector3, tip: THREE.Vector3) => reached.push({ side, target: target.clone(), tip: tip.clone() }),
    }
    return { rig: rig as unknown as Kx['rig'], reached }
  }

  it('holds the right arm up off the bars every frame, waving it now and then, and still under Reduce Motion', () => {
    for (const still of [false, true]) {
      const { rig, reached } = fakeRig()
      const k = { ...kx({ still }), rig }
      const built = ITEMS['bits.foam-finger']!.build(k)
      for (let t = 0; t < 10; t += 0.1) built.pose?.(t)
      expect(reached.length).toBeGreaterThan(90)
      for (const r of reached) {
        expect(r.side).toBe('r')
        expect(r.target.y).toBeGreaterThan(1.6)
        expect(r.tip.y).toBeGreaterThan(r.target.y)
      }
      const across = new Set(reached.map((r) => r.target.x.toFixed(3)))
      expect(across.size > 1, `still ${still}`).toBe(!still)
    }
  })
})
