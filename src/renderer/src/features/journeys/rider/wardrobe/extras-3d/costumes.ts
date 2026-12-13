import * as THREE from 'three'
import { carriesBikeKit, COSTUME_INK } from '@core/wardrobe'
import type { Item3, Kx } from './frame'
import { back, box, canvasTex, head, lay, mat, mesh, onBike, retaper, rod, sphere, strapAcross, taper, TAU, v, type V3 } from './kit'

// The Hogbucks shop's costumes in 3D: the costume's paint is the kit shader's
// (costume-paints.ts); these are its props, hung on the rider's frames like the
// minutes ladder's extras (the head, the spine, the pelvis and the bike), never
// on the group that follows the rider, which the avatar moves to stand the pet
// beside it. Each costume is `jersey.<costume>` (on the body and the bike) and,
// for its headgear, `jersey.<costume>.hat`, worn only with no hat from the hat
// slot (core/wardrobe costumeHat). What streams in the wind streams straight
// back from the rider, worked out in its own frame each time it moves.

const K = COSTUME_INK
const pelvis = (k: Kx, ...o: THREE.Object3D[]): THREE.Object3D[] => {
  k.pelvis.add(...o)
  return o
}

const _q = new THREE.Quaternion()
/** A world direction in `frame`'s own axes. */
function inFrame(frame: THREE.Object3D, d: V3, out: V3): V3 {
  frame.updateWorldMatrix(true, false)
  frame.getWorldQuaternion(_q)
  return out.copy(d).applyQuaternion(_q.invert())
}
const DOWN = v(0, -1, 0)
/** Straight back from the rider and level, in world space: the way the wind blows past them. */
function behind(k: Kx, out: V3): V3 {
  const root = (k.rig as { root?: THREE.Object3D }).root
  if (!root) return out.set(0, 0, -1)
  root.getWorldDirection(out)
  out.y = 0
  return out.lengthSq() > 1e-6 ? out.normalize().negate() : out.set(0, 0, -1)
}
/**
 * How much lower the collar sits on this body than on the male's, m, in the spine's frame (the female body's neck is
 * 3.5 cm lower): what's hung round the neck moves down with it.
 */
const collarDrop = (k: Kx): number => ((k.rig as { sex?: string }).sex === 'female' ? 0.035 : 0)
/** Whether what streams in the wind streams now: rolling (on the Wardrobe's still, rolling too); stopped, it hangs. */
const streams = (k: Kx): boolean => k.ride.speedMps > 0.5
/** Where the cranks are, for what bobs with the pedals (a rig without them, on the clock). */
const crankOf = (k: Kx, t: number): number => {
  const a = (k.rig as { crankAngle?: number }).crankAngle
  return typeof a === 'number' ? a : t * 9.4
}

/** A strip laid along points, `w(u)` wide across each point's `sides`, its geometry made once and laid again as it moves. */
function ribbon(n: number, m: THREE.Material): { mesh: THREE.Mesh; lay: (pts: readonly V3[], sides: readonly V3[], w: (u: number) => number) => void } {
  const g = new THREE.BufferGeometry()
  const pos = new Float32Array((n + 1) * 2 * 3)
  const uv = new Float32Array((n + 1) * 2 * 2)
  const idx: number[] = []
  for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  for (let i = 0; i <= n; i++) uv.set([0, i / n, 1, i / n], i * 4)
  g.setIndex(idx)
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  const o = new THREE.Mesh(g, m)
  o.frustumCulled = false
  const a = v()
  return {
    mesh: o,
    lay(pts, sides, w) {
      for (let i = 0; i <= n; i++) {
        const p = pts[i]!
        const half = w(i / n) / 2
        a.copy(sides[i]!).multiplyScalar(half)
        const j = i * 6
        pos[j] = p.x - a.x
        pos[j + 1] = p.y - a.y
        pos[j + 2] = p.z - a.z
        pos[j + 3] = p.x + a.x
        pos[j + 4] = p.y + a.y
        pos[j + 5] = p.z + a.z
      }
      g.getAttribute('position').needsUpdate = true
      g.computeVertexNormals()
      g.computeBoundingSphere()
    },
  }
}

/** A dome (a half sphere) out of a frame's surface along -Z: a bun or a peel on the back. */
const dome = (m: THREE.Material, at: [number, number, number], s: [number, number, number]): THREE.Mesh =>
  mesh(new THREE.SphereGeometry(1, 20, 12, 0, TAU, 0, Math.PI / 2), m, at, [-Math.PI / 2, 0, 0], s)

/** A rack over the back wheel (the briefcase's). */
function rack(k: Kx, m: THREE.Material): { parts: THREE.Object3D[]; top: number } {
  const top = k.rear.y + 0.36
  const parts: THREE.Object3D[] = []
  for (const sx of [-1, 1]) {
    parts.push(rod(v(sx * 0.07, k.rear.y, k.rear.z), v(sx * 0.07, top, k.rear.z + 0.04), 0.007, m))
    parts.push(rod(v(sx * 0.07, top, k.rear.z - 0.14), v(sx * 0.07, top, k.rear.z + 0.24), 0.007, m))
    parts.push(rod(v(sx * 0.07, top, k.rear.z + 0.24), v(sx * 0.03, k.saddle.y - 0.12, k.saddle.z - 0.05), 0.006, m))
  }
  for (const z of [-0.1, 0.05, 0.2]) parts.push(rod(v(-0.07, top, k.rear.z + z), v(0.07, top, k.rear.z + z), 0.006, m))
  return { parts, top }
}

export const COSTUME_ITEMS: Record<string, Item3> = {
  // ---- tourist: the camera round the neck and the bum bag; the bucket hat ----
  'jersey.tourist': { build(k) {
    const drop = collarDrop(k)
    const cam = new THREE.Group()
    cam.add(box(0.085, 0.055, 0.045, mat(K.tourist.camera, { rough: 0.5 })))
    cam.add(mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.032, 16), mat(K.tourist.lens, { metal: 0.4, rough: 0.3 }), [0.012, -0.002, 0.036], [Math.PI / 2, 0, 0]))
    cam.add(box(0.03, 0.012, 0.03, mat(K.tourist.silver, { metal: 0.6, rough: 0.3 }), [-0.022, 0.033, 0]))
    cam.position.set(0, -0.02 - drop, 0.16)
    const strap = new THREE.Mesh(taper([v(-0.035, 0.005, 0.155), v(-0.07, 0.17, 0.09), v(-0.075, 0.25, 0.0), v(0, 0.28, -0.06), v(0.075, 0.25, 0.0), v(0.07, 0.17, 0.09), v(0.035, 0.005, 0.155)], 0.004, 0.004, { radial: 4, segs: 40 }), mat(K.tourist.strap, { rough: 0.8 }))
    strap.position.y = -drop
    const bag = new THREE.Group()
    bag.add(mesh(new THREE.CapsuleGeometry(0.045, 0.13, 6, 12), mat(K.tourist.bag, { rough: 0.6 }), undefined, [0, 0, Math.PI / 2], [1, 1, 0.75]))
    bag.add(box(0.15, 0.007, 0.007, mat(K.tourist.bagD), [0, 0.016, 0.034]))
    bag.position.set(0, 0.05, 0.14)
    const belt = mesh(new THREE.TorusGeometry(0.16, 0.007, 6, 32), mat(K.tourist.strap, { rough: 0.8 }), [0, 0.03, 0.0], [Math.PI / 2, 0, 0], [1, 0.82, 1])
    return {
      objs: [...back(k, cam, strap), ...pelvis(k, bag, belt)],
      // the camera swings a little with each pedal stroke
      update(t) {
        cam.rotation.x = k.ride.still ? 0 : Math.sin(crankOf(k, t)) * 0.12
      },
    }
  } },
  'jersey.tourist.hat': { build(k) {
    const g = new THREE.Group()
    const hat = mat(K.tourist.hat, { rough: 0.95 })
    g.add(mesh(new THREE.CylinderGeometry(0.112, 0.136, 0.085, 28), hat, [0, 0.04, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.137, 0.137, 0.022, 28), mat(K.tourist.band, { rough: 0.8 }), [0, 0.012, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.136, 0.2, 0.05, 32, 1, true), mat(K.tourist.hat, { rough: 0.95, side: THREE.DoubleSide }), [0, -0.022, 0]))
    g.position.set(0, k.helmTop - 0.075, -0.005)
    return { objs: head(k, g) }
  } },

  // ---- farmer: the pitchfork strapped on the back; the straw hat ----
  'jersey.farmer': { build(k) {
    const g = new THREE.Group()
    const steel = mat(K.farmer.tine, { metal: 0.7, rough: 0.35 })
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.66, 10), mat(K.farmer.wood, { rough: 0.8 }), [0, 0.33, 0]))
    g.add(box(0.15, 0.014, 0.014, steel, [0, 0.66, 0]))
    for (const x of [-0.065, 0, 0.065]) g.add(mesh(new THREE.ConeGeometry(0.007, 0.18, 6), steel, [x, 0.75, 0]))
    // up the back and out from it, so it stands up behind the head as the rider leans
    const z = k.backZ - 0.05
    lay(g, v(0.15, -0.32, z), v(-0.17, 0.42, z - 0.3))
    return { objs: back(k, g, strapAcross(k)) }
  } },
  'jersey.farmer.hat': { build(k) {
    const g = new THREE.Group()
    const straw = mat(K.farmer.straw, { rough: 1 })
    g.add(mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.012, 40), straw, [0, 0, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.124, 0.09, 28), straw, [0, 0.05, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.126, 0.126, 0.024, 28), mat(K.farmer.band, { rough: 0.7 }), [0, 0.018, 0]))
    g.position.set(0, k.helmTop - 0.07, 0)
    g.rotation.x = -0.06
    return { objs: head(k, g) }
  } },

  // ---- business casual: the tie flapping over the shoulder, the briefcase on a rack ----
  'jersey.suit': { build(k) {
    const N = 12
    const tex = canvasTex(32, 128, (c) => {
      c.fillStyle = K.suit.tie
      c.fillRect(0, 0, 32, 128)
      c.fillStyle = K.suit.stripe
      for (let y = -32; y < 160; y += 24) {
        c.beginPath()
        c.moveTo(0, y)
        c.lineTo(32, y - 16)
        c.lineTo(32, y - 12)
        c.lineTo(0, y + 4)
        c.fill()
      }
    })
    const tie = ribbon(N, mat('#ffffff', { map: tex, side: THREE.DoubleSide, rough: 0.6 }))
    const knot = sphere(0.016, mat(K.suit.tieD, { rough: 0.6 }), [0, 0.19 - collarDrop(k), 0.11], [1, 0.9, 0.7], 10)
    const pts = Array.from({ length: N + 1 }, () => v())
    const dir = v()
    const down = v()
    // scratch, laid again every frame without making garbage
    const sides = Array.from({ length: N + 1 }, () => v())
    const across = v()
    const along = v()
    /** Narrow at the knot, widening down the blade to its point. */
    const blade = (u: number): number => (u > 0.93 ? 0.05 * (1 - (u - 0.93) / 0.07) + 0.006 : 0.022 + u * 0.03)
    const drop = collarDrop(k)
    const KNOT = v(0, 0.19 - drop, 0.105)
    // round the front of the neck and over the top of the shoulder, clear of the body
    const NECK = v(0.075, 0.235 - drop, 0.09)
    const SHOULDER = v(0.09, 0.31 - drop, -0.03)
    const OUT = v(0, 0.3, -1).normalize()
    const lie = (t: number) => {
      const wind = streams(k)
      inFrame(k.back, wind ? behind(k, dir) : DOWN, dir)
      inFrame(k.back, DOWN, down)
      const a = k.ride.still ? 0 : Math.min(1.5, Math.max(0.5, k.ride.speedMps / 7))
      for (let i = 0; i <= N; i++) {
        const u = i / N
        const p = pts[i]!
        if (!wind) {
          // hanging down the shirt from the knot
          p.copy(KNOT).addScaledVector(down, u * 0.42)
          p.z += 0.012
          continue
        }
        // over the shoulder from the knot, then straight back on the wind, lifting off the back, flapping
        if (u <= 0.15) p.copy(KNOT).lerp(NECK, u / 0.15)
        else if (u <= 0.3) p.copy(NECK).lerp(SHOULDER, (u - 0.15) / 0.15)
        else {
          const s = (u - 0.3) / 0.7
          p.copy(SHOULDER).addScaledVector(dir, s * 0.34).addScaledVector(OUT, s * 0.08)
          p.x += Math.sin(t * 9 - s * 5) * 0.025 * s * a
          p.addScaledVector(down, -Math.sin(t * 7 - s * 4) * 0.03 * s * a)
        }
      }
      // the blade turns as it flaps, so it shows from the side and from behind
      for (let i = 0; i <= N; i++) {
        const u = i / N
        along.copy(pts[Math.min(N, i + 1)]!).sub(pts[Math.max(0, i - 1)]!).normalize()
        across.set(1, 0, 0).cross(along).normalize()
        const turn = wind ? 0.9 + Math.sin(t * 6 - u * 4) * 0.5 * a : 0
        sides[i]!.set(Math.cos(turn), 0, 0).addScaledVector(across, Math.sin(turn)).normalize()
      }
      tie.lay(pts, sides, blade)
    }
    lie(0)
    const objs = back(k, tie.mesh, knot)
    // the rack and the briefcase, on a bike built with a place for them
    if (!carriesBikeKit(k.bikeFrame)) return { objs, update: lie }
    const r = rack(k, mat(K.suit.rack, { metal: 0.7, rough: 0.35 }))
    const bc = new THREE.Group()
    bc.add(box(0.09, 0.2, 0.34, mat(K.suit.case, { rough: 0.55 })))
    bc.add(box(0.092, 0.02, 0.342, mat(K.suit.caseD, { rough: 0.6 }), [0, -0.09, 0]))
    bc.add(mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 14, Math.PI), mat(K.suit.caseD, { rough: 0.6 }), [0, 0.1, 0], [0, Math.PI / 2, 0]))
    for (const z of [-0.1, 0.1]) for (const sx of [-1, 1]) bc.add(box(0.004, 0.02, 0.025, mat(K.suit.clasp, { metal: 0.8, rough: 0.25 }), [sx * 0.047, 0.07, z]))
    bc.position.set(0, r.top + 0.11, k.rear.z + 0.05)
    return { objs: [...objs, ...onBike(k, ...r.parts, bc)], update: lie }
  } },

  // ---- banana: the peel's curve on the back; its neck and stalk out of the helmet ----
  'jersey.banana': { build(k) {
    const peel = mat(K.banana.peel, { rough: 0.55 })
    const hump = dome(peel, [0, 0.03, k.backZ + 0.015], [0.15, 0.065, 0.26])
    const tip = sphere(0.026, mat(K.banana.tip, { rough: 0.7 }), [0, -0.23, k.backZ - 0.005], [1, 1.3, 1], 10)
    return { objs: back(k, hump, tip) }
  } },
  'jersey.banana.hat': { build(k) {
    const t0 = k.helmTop
    const neck = new THREE.Mesh(taper([v(0, t0 - 0.03, 0), v(0, t0 + 0.05, -0.012), v(0, t0 + 0.11, -0.045)], 0.05, 0.03, { radial: 10 }), mat(K.banana.peel, { rough: 0.55 }))
    const stalk = new THREE.Mesh(taper([v(0, t0 + 0.105, -0.043), v(0, t0 + 0.16, -0.07), v(0, t0 + 0.2, -0.11)], 0.02, 0.016, { radial: 8 }), mat(K.banana.stalk, { rough: 0.8 }))
    const end = mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 8), mat(K.banana.stalkD, { rough: 0.9 }), [0, t0 + 0.205, -0.115], [-0.8, 0, 0])
    return { objs: head(k, neck, stalk, end) }
  } },

  // ---- hot dog: the bun round the back, the sausage's ends out of it, mustard that drips over FTP ----
  'jersey.hotdog': { build(k) {
    const z = k.backZ
    const bun = dome(mat(K.hotdog.bun, { rough: 0.85 }), [0, 0.0, z + 0.06], [0.24, 0.11, 0.3])
    const sausage = mat(K.hotdog.sausage, { rough: 0.45 })
    const topEnd = mesh(new THREE.CapsuleGeometry(0.065, 0.1, 6, 14), sausage, [0, 0.3, z - 0.0])
    const lowEnd = mesh(new THREE.CapsuleGeometry(0.06, 0.08, 6, 14), sausage, [0, -0.3, z + 0.0])
    const squig: V3[] = []
    for (let i = 0; i <= 10; i++) squig.push(v(Math.sin(i * 1.6) * 0.035, 0.24 + i * 0.014, z - 0.06))
    const mustard = mat(K.hotdog.mustard, { rough: 0.4 })
    const zig = new THREE.Mesh(taper(squig, 0.008, 0.008, { radial: 5, segs: 40 }), mustard)
    // the drips: from the squiggle down the front of the chest, falling
    const DROP_X = [-0.03, 0.02, 0.045]
    const DROP_Y = [0.1, 0.02, -0.06]
    const drops = DROP_X.map((x) => sphere(0.012, mustard, [x, 0, 0.15], [1, 1.3, 1], 8))
    const fall = v()
    return {
      objs: back(k, bun, topEnd, lowEnd, zig, ...drops),
      update(t) {
        const r = k.ride
        const on = r.preview || (r.overFtp ?? r.effort >= 1)
        inFrame(k.back, DOWN, fall)
        drops.forEach((d, i) => {
          d.visible = on
          if (!on) return
          const age = r.still ? 0.35 : (t * 0.7 + i * 0.37) % 1
          d.position.set(DROP_X[i]!, DROP_Y[i]!, 0.15).addScaledVector(fall, age * 0.32)
          d.scale.set(1, 1 + age * 0.6, 1)
        })
      },
    }
  } },

  // ---- inflatable dinosaur: the tail, the spines, the tiny flapping arms; the head as a hood ----
  'jersey.dino': { build(k) {
    const green = mat(K.dino.green, { rough: 0.45 })
    const tailPts = [v(0, 0.06, -0.1), v(0, 0.0, -0.35), v(0, -0.1, -0.62), v(0, -0.22, -0.86)]
    const tailGeo = taper(tailPts, 0.1, 0.015, { radial: 12, segs: 24, arc: 40 })
    const tail = new THREE.Mesh(tailGeo, green)
    const spines = [-0.2, -0.05, 0.1, 0.25].map((y) => mesh(new THREE.ConeGeometry(0.03, 0.07, 6), mat(K.dino.greenD, { rough: 0.5 }), [0, y, k.backZ - 0.03], [-Math.PI / 2, 0, 0]))
    const arms = [-1, 1].map((sx) => {
      const a = new THREE.Group()
      a.add(mesh(new THREE.CapsuleGeometry(0.02, 0.06, 4, 8), green, [0, 0, 0.045], [Math.PI / 2, 0, 0]))
      for (const cx of [-0.01, 0.01]) a.add(mesh(new THREE.ConeGeometry(0.005, 0.02, 5), mat(K.dino.claw), [cx, -0.01, 0.09], [Math.PI / 2 + 0.6, 0, 0]))
      a.position.set(sx * 0.08, 0.0, 0.12)
      return a
    })
    return {
      objs: [...pelvis(k, tail), ...back(k, ...spines, ...arms)],
      update(t) {
        const still = k.ride.still
        const sw = still ? 0 : Math.sin(t * 2.2) * 0.07
        tailPts[2]!.x = sw * 0.6
        tailPts[3]!.x = sw * 1.4
        retaper(tailGeo, tailPts)
        arms.forEach((a, i) => (a.rotation.x = still ? 0.3 : 0.3 + Math.sin(t * 12 + i * 1.7) * 0.6))
      },
    }
  } },
  'jersey.dino.hat': { build(k) {
    const g = new THREE.Group()
    const green = mat(K.dino.green, { rough: 0.45 })
    g.add(sphere(0.175, green, [0, 0.07, -0.02], [1, 0.72, 1.08], 20))
    g.add(sphere(0.12, green, [0, 0.07, 0.15], [0.95, 0.55, 1.2], 16))
    const white = mat(K.dino.teeth, { rough: 0.4 })
    for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.009, 0.026, 5), white, [sx * (0.075 - i * 0.004), 0.035, 0.12 + i * 0.035], [Math.PI, 0, 0]))
    for (const sx of [-1, 1]) {
      g.add(sphere(0.022, mat(K.dino.eye, { rough: 0.3 }), [sx * 0.09, 0.15, 0.1], undefined, 10))
      g.add(sphere(0.011, mat(K.dino.pupil), [sx * 0.1, 0.152, 0.119], undefined, 8))
      g.add(sphere(0.008, mat(K.dino.greenD), [sx * 0.03, 0.1, 0.285], undefined, 6))
    }
    return { objs: head(k, g) }
  } },

  // ---- astronaut: the backpack and its tether; the helmet with its gold visor ----
  'jersey.astro': { build(k) {
    const z = k.backZ
    const pack = new THREE.Group()
    pack.add(box(0.32, 0.4, 0.13, mat(K.astro.suit, { rough: 0.5 })))
    pack.add(box(0.26, 0.08, 0.02, mat(K.astro.suitD, { rough: 0.5 }), [0, 0.1, -0.07]))
    pack.add(box(0.2, 0.012, 0.022, mat(K.astro.seam), [0, -0.05, -0.068]))
    pack.add(sphere(0.012, mat(K.astro.light, { emissive: K.astro.light, ei: 1.2 }), [0.1, -0.12, -0.07], undefined, 8))
    pack.position.set(0, -0.01, z - 0.065)
    // the tether: out of the backpack's foot, trailing back while rolling, hanging when stopped
    const N = 8
    const pts = Array.from({ length: N + 1 }, () => v())
    const ROOT = v(0.06, -0.2, z - 0.12)
    const geo = taper(pts.map((_, i) => v(0, -i * 0.1, 0)), 0.009, 0.009, { radial: 5, segs: 40, arc: 40 })
    const cord = new THREE.Mesh(geo, mat(K.astro.tether, { rough: 0.6 }))
    const clip = sphere(0.016, mat(K.astro.seam, { metal: 0.5, rough: 0.4 }), [0, 0, 0], undefined, 8)
    const dir = v()
    const down = v()
    const lie = (t: number) => {
      const wind = streams(k)
      inFrame(k.back, behind(k, dir), dir)
      inFrame(k.back, DOWN, down)
      for (let i = 0; i <= N; i++) {
        const u = i / N
        const p = pts[i]!.copy(ROOT)
        if (wind) {
          p.addScaledVector(dir, u * 1.3).addScaledVector(down, Math.sin(u * Math.PI) * 0.12 + u * 0.1)
          if (!k.ride.still) p.x += Math.sin(t * 1.6 - u * 4) * 0.06 * u
        } else p.addScaledVector(down, u * 0.55).addScaledVector(dir, Math.sin(u * Math.PI) * 0.12)
      }
      retaper(geo, pts)
      clip.position.copy(pts[N]!)
    }
    lie(0)
    return { objs: back(k, pack, cord, clip), update: lie }
  } },
  'jersey.astro.hat': { build(k) {
    const g = new THREE.Group()
    g.add(sphere(0.178, mat(K.astro.suit, { rough: 0.35 }), [0, 0.035, -0.008], undefined, 28))
    g.add(mesh(new THREE.SphereGeometry(0.181, 28, 14, Math.PI / 2 - 0.8, 1.6, Math.PI * 0.3, Math.PI * 0.36), mat(K.astro.visor, { metal: 0.45, rough: 0.2, emissive: '#3a2a00', ei: 0.4 }), [0, 0.035, -0.008]))
    g.add(mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 28), mat(K.astro.seam, { rough: 0.5 }), [0, -0.13, -0.01], [Math.PI / 2, 0, 0]))
    return { objs: head(k, g) }
  } },

  // ---- jester: the collar's points with bells; the cap with three points and their bells ----
  'jersey.jester': { build(k) {
    const g = new THREE.Group()
    g.position.y = -collarDrop(k)
    const bells: THREE.Mesh[] = []
    const bell = mat(K.jester.bell, { metal: 0.6, rough: 0.3 })
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU
      const c = v(Math.sin(a) * 0.12, 0.19, Math.cos(a) * 0.1 + 0.0)
      const pt = mesh(new THREE.ConeGeometry(0.03, 0.08, 4), mat(i % 2 ? K.jester.gold : K.jester.red, { rough: 0.6 }), [c.x * 1.1, c.y - 0.03, c.z * 1.1], [Math.PI - 0.5 * Math.cos(a), 0, 0.5 * Math.sin(a)])
      const b = sphere(0.013, bell, [c.x * 1.3, c.y - 0.075, c.z * 1.3], undefined, 8)
      bells.push(b)
      g.add(pt, b)
    }
    const base = bells.map((b) => b.position.y)
    return {
      objs: back(k, g),
      update(t) {
        const cr = crankOf(k, t)
        bells.forEach((b, i) => (b.position.y = base[i]! + (k.ride.still ? 0 : Math.sin(cr + i * 0.8) * 0.008)))
      },
    }
  } },
  'jersey.jester.hat': { build(k) {
    const g = new THREE.Group()
    const t0 = k.helmTop
    g.add(mesh(new THREE.SphereGeometry(0.14, 24, 10, 0, Math.PI, 0, Math.PI * 0.6), mat(K.jester.red, { rough: 0.6, side: THREE.DoubleSide }), [0, 0.0, -0.005], undefined, [1.04, 1, 1.18]))
    g.add(mesh(new THREE.SphereGeometry(0.14, 24, 10, Math.PI, Math.PI, 0, Math.PI * 0.6), mat(K.jester.gold, { rough: 0.6, side: THREE.DoubleSide }), [0, 0.0, -0.005], undefined, [1.04, 1, 1.18]))
    const bell = mat(K.jester.bell, { metal: 0.6, rough: 0.3 })
    const points: { geo: THREE.BufferGeometry; pts: V3[]; tip: V3; ball: THREE.Mesh }[] = []
    const spec: [V3, V3, V3, string][] = [
      [v(-0.08, t0 - 0.02, 0), v(-0.2, t0 + 0.02, 0), v(-0.23, t0 - 0.08, 0.02), K.jester.gold],
      [v(0.08, t0 - 0.02, 0), v(0.2, t0 + 0.02, 0), v(0.23, t0 - 0.08, 0.02), K.jester.gold],
      [v(0, t0, -0.04), v(0, t0 + 0.16, -0.09), v(0, t0 + 0.12, -0.2), K.jester.red],
    ]
    for (const [a, b, c, col] of spec) {
      const pts = [a, b, c.clone()]
      const geo = taper(pts, 0.04, 0.012, { radial: 10, segs: 16, arc: 24 })
      const ball = sphere(0.024, bell, undefined, undefined, 10)
      ball.position.copy(c)
      points.push({ geo, pts, tip: c, ball })
      g.add(new THREE.Mesh(geo, mat(col, { rough: 0.6 })), ball)
    }
    return {
      objs: head(k, g),
      // the bells bob with the pedal stroke
      update(t) {
        const cr = crankOf(k, t)
        points.forEach((p, i) => {
          const bob = k.ride.still ? 0 : Math.sin(cr + i * 2.1) * 0.02
          p.pts[2]!.set(p.tip.x, p.tip.y + bob, p.tip.z)
          retaper(p.geo, p.pts)
          p.ball.position.set(p.tip.x, p.tip.y + bob - 0.012, p.tip.z)
        })
      },
    }
  } },

  // ---- hog costume: the curly tail; the hood with ears and a snout (brown, never pink) ----
  'jersey.hogsuit': { build(k) {
    const pts: V3[] = []
    for (let i = 0; i <= 24; i++) {
      const u = i / 24
      const a = u * Math.PI * 3.2
      const r = 0.035 * (1 - u * 0.45)
      pts.push(v(Math.cos(a) * r, Math.sin(a) * r + 0.02, -0.13 - u * 0.07))
    }
    const tail = new THREE.Mesh(taper(pts, 0.013, 0.008, { radial: 6, segs: 60 }), mat(K.hogsuit.brownD, { rough: 0.7 }))
    return { objs: pelvis(k, tail) }
  } },
  'jersey.hogsuit.hat': { build(k) {
    const g = new THREE.Group()
    const brown = mat(K.hogsuit.brown, { rough: 0.8 })
    g.add(mesh(new THREE.SphereGeometry(0.15, 24, 12, 0, TAU, 0, Math.PI * 0.6), brown, [0, -0.005, 0], undefined, [1, 0.92, 1.1]))
    for (const sx of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.045, 0.1, 4), mat(K.hogsuit.brownD, { rough: 0.8 }), [sx * 0.085, k.helmTop + 0.02, 0.04], [0.9, 0, -sx * 0.5], [1, 1, 0.35]))
    const snout = mat(K.hogsuit.snout, { rough: 0.7 })
    g.add(mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.06, 18), snout, [0, 0.09, 0.165], [Math.PI / 2, 0, 0]))
    for (const sx of [-1, 1]) {
      g.add(sphere(0.008, mat(K.hogsuit.nostril), [sx * 0.015, 0.09, 0.196], [1, 1.4, 0.5], 6))
      g.add(sphere(0.009, mat(K.hogsuit.nostril), [sx * 0.055, 0.13, 0.13], undefined, 6))
    }
    return { objs: head(k, g) }
  } },

  // ---- chef: the whisk in the bottle cage, on a bike that has one; the tall pleated hat (the apron is painted) ----
  'jersey.chef': { build(k) {
    if (!carriesBikeKit(k.bikeFrame)) return { objs: [] }
    const bb = v(0, 0.27, 0)
    const ht = k.bar.clone().add(v(0, -0.18, -0.05))
    const along = ht.clone().sub(bb).normalize()
    const up = v(0, 1, 0).sub(along.clone().multiplyScalar(along.y)).normalize()
    const at = (s: number, o: number) => bb.clone().lerp(ht, s).addScaledVector(up, o)
    const cage = mat(K.chef.cage, { rough: 0.5 })
    const parts: THREE.Object3D[] = [rod(at(0.3, 0.025), at(0.62, 0.025), 0.004, cage), rod(at(0.3, 0.06), at(0.55, 0.06), 0.004, cage)]
    const w = new THREE.Group()
    w.add(mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.13, 10), mat(K.chef.handle, { rough: 0.5 }), [0, 0.065, 0]))
    const wire = mat(K.chef.whisk, { metal: 0.8, rough: 0.25 })
    for (let i = 0; i < 4; i++) w.add(mesh(new THREE.TorusGeometry(1, 0.08, 4, 20), wire, [0, 0.21, 0], [0, (i * Math.PI) / 4, 0], [0.035, 0.085, 0.035]))
    lay(w, at(0.32, 0.045), at(1, 0.16))
    parts.push(w)
    return { objs: onBike(k, ...parts) }
  } },
  'jersey.chef.hat': { build(k) {
    const g = new THREE.Group()
    // pleated, flaring out to a puffed top, on a band round the helmet
    const white = mat(K.chef.white, { rough: 0.95 })
    const body = new THREE.CylinderGeometry(0.12, 0.1, 0.19, 48, 1, true)
    const pos = body.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getZ(i), pos.getX(i))
      const s = 1 + 0.035 * Math.cos(a * 18)
      pos.setXYZ(i, pos.getX(i) * s, pos.getY(i), pos.getZ(i) * s)
    }
    body.computeVertexNormals()
    g.add(mesh(body, mat(K.chef.white, { rough: 0.95, side: THREE.DoubleSide }), [0, 0.14, 0]))
    g.add(sphere(0.135, white, [0, 0.24, 0], [1, 0.48, 1], 24))
    g.add(mesh(new THREE.CylinderGeometry(0.135, 0.137, 0.06, 32), white, [0, 0.03, 0]))
    g.position.set(0, k.helmTop - 0.07, -0.01)
    return { objs: head(k, g) }
  } },

  // ---- lifeguard: the whistle on its lanyard, zinc on the nose ----
  'jersey.lifeguard': { build(k) {
    const g = new THREE.Group()
    g.add(mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.045, 12), mat(K.lifeguard.whistle, { metal: 0.8, rough: 0.25 }), [0, 0, 0], [0, 0, Math.PI / 2]))
    g.add(box(0.03, 0.012, 0.016, mat(K.lifeguard.whistle, { metal: 0.8, rough: 0.25 }), [0.03, 0.004, 0]))
    const drop = collarDrop(k)
    g.position.set(0, -drop, 0.15)
    const cord = new THREE.Mesh(taper([v(0, 0.012, 0.15), v(-0.06, 0.15, 0.115), v(-0.075, 0.25, 0.02), v(0, 0.28, -0.05), v(0.075, 0.25, 0.02), v(0.06, 0.15, 0.115), v(0, 0.012, 0.15)], 0.004, 0.004, { radial: 4, segs: 40 }), mat(K.lifeguard.cord, { rough: 0.7 }))
    cord.position.y = -drop
    const e = k.eyes
    const zinc = sphere(0.02, mat(K.lifeguard.zinc, { rough: 0.9 }), [0, e.y - 0.022, e.z + 0.024], [1.2, 0.9, 0.7], 10)
    return {
      objs: [...back(k, g, cord), ...head(k, zinc)],
      update(t) {
        g.rotation.x = k.ride.still ? 0 : Math.sin(crankOf(k, t)) * 0.15
      },
    }
  } },
}
