import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { carriesBaguette, HOP, previewHop, type BikeLook, type Look } from '@core/wardrobe'
import { barClamp, barCurve, buildWheel } from './bikes'

// The Hogbucks shop's bikes in 3D (core/hogbucks/shop.ts; how each is ridden
// is core/wardrobe/bike-kinds.ts). The rig asks each where to seat the rider
// (`fit`: the hips, how they hold themself, the cranks, which way the knees
// bend, where the hands go), poses the body there, then asks it to build the
// bike around them (`build`) and, every frame, to move what it moves besides
// the wheels and cranks (the BMX's hop, the basket's bounce, the flag, the
// trolley's shimmying castor). Bike space as the rig's: metres, Y up, facing
// +Z, the road at y 0. The gold-plated bike is the road bike in gold (the
// rig builds it, with `goldMaterial`). Nothing here scales a bone: a
// different seat is the rig's rotations and the hips put somewhere else.

type V3 = THREE.Vector3
const v = (x = 0, y = 0, z = 0): V3 => new THREE.Vector3(x, y, z)
const UP = v(0, 1, 0)
const TAU = Math.PI * 2
const deg = (d: number) => (d * Math.PI) / 180

/** How the rider holds themself, degrees (the rig's seated pose, by bone). */
export interface Posture {
  pelvis: number
  spine: readonly [number, number, number]
  neck: number
  head: number
}

export interface ShopFit {
  /** Where the hips go, seated. */
  hip: V3
  /** How far the hips move out of the saddle (null on a bike nobody stands on). */
  standHips: V3 | null
  seated: Posture
  standing: Posture
  /** The cranks the rider's feet are on: their axle and length; `q` is half the distance between the pedals. */
  bb: V3
  crank: number
  q: number
  /** Which way the knees bend (bike space; x is mirrored for the left leg). */
  knee: V3
  /** The feet tipped this much further than on a road bike's pedals, degrees (toes up for pedals out in front). */
  footPitch: number
  /** Hands on the bars, or out to the sides for balance. */
  hands: 'bars' | 'balance'
  /** Where a hand goes on side `sx` from its shoulder (bike space, the rider seated), an arm `arm` long. */
  grip: (shoulder: V3, sx: number, arm: number) => V3
  /** The body swaying from side to side with the cranks, and the bike rolling under it, degrees (the unicycle). */
  sway?: number
  roll?: number
  /** The road bike's fit and hoods, worked out by the rig (the tandem's captain). */
  road?: true
  /**
   * Where a foot is at crank angle `angle` on side `sx`, when it doesn't go round a crank (the office chair's feet
   * pushing the road away, a foot in a stirrup): written into `out` (bike space, where the pedal would be), returning
   * how far the foot is tipped, degrees.
   */
  foot?: (angle: number, sx: number, out: V3) => number
}

/** How the ride is going, for what a bike does with it. */
export interface ShopState {
  /** The cranks' angle, radians from the top. */
  crank: number
  speedMps: number
  gradePct: number
  /** Rolling. */
  moving: boolean
  /** Reduce Motion: nothing here moves. */
  still: boolean
  /** Off the bike (the avatar): what a bike does, on a loop. */
  preview: boolean
}

export interface ShopWheel {
  obj: THREE.Group
  r: number
  /** Turned by the cranks, once round each stroke, rather than by the road. */
  direct: boolean
}

export interface ShopBuilt {
  group: THREE.Group
  /** Rear then front (the unicycle's one wheel twice, so whatever hangs on a wheel finds it). */
  wheels: ShopWheel[]
  /** Turned to the crank angle every frame. */
  cranks: THREE.Object3D[]
  /** The rider's pedals, right then left (the rig places them). */
  pedals: THREE.Mesh[]
  /** Where the tyres touch the road, m along the bike, rear then front: for setting it down on the ground. */
  contacts: [number, number]
  saddle: V3
  bar: V3
  /** Where a standing rider's hand rests on it, parked beside the avatar. */
  handRest: V3
  /** Where a pet rides (the tandem's back seat, the cruiser's basket), with the size it's carried at as `scale`. */
  petSeat: THREE.Object3D | null
  shadow: { z: number; length: number; width: number }
  /** Moves what the bike moves; returns how far the whole rider is off the road (the BMX's hop), m. */
  update: (dt: number, s: ShopState) => number
}

export interface BuildInput {
  look: Look
  fit: ShopFit
  /** Where the hands are, right then left (bike space). */
  hoods: V3[]
  mats: { frame: THREE.Material; black: THREE.Material; rim: THREE.Material; metal: THREE.Material }
}

export interface ShopRig {
  fit: (body: { leg: number; arm: number }) => ShopFit
  build: (c: BuildInput) => ShopBuilt
}

// ---------------- what the bikes are built with ----------------

function tube(a: V3, b: V3, r: number, m: THREE.Material, r2 = r, seg = 12): THREE.Mesh {
  const d = b.clone().sub(a)
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, d.length(), seg), m)
  o.position.copy(a).addScaledVector(d, 0.5)
  o.quaternion.setFromUnitVectors(UP, d.normalize())
  return o
}
/** A cylinder's geometry from a to b, for merging. */
function tubeGeo(a: V3, b: V3, r: number, seg = 6): THREE.BufferGeometry {
  const d = b.clone().sub(a)
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()))
  g.translate(a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2)
  return g
}
function curve(pts: V3[], r: number, m: THREE.Material, segs = 32): THREE.Mesh {
  return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, r, 10), m)
}
function boxAt(w: number, h: number, d: number, m: THREE.Material, at: V3): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
  o.position.copy(at)
  return o
}
const std = (color: string, rough = 0.45, metal = 0.1) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })
/** Shiny moulded plastic, the Big Wheel's. */
const plastic = (color: string) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12 })

/**
 * Where the hips go so the leg reaches the far end of the stroke with a little bend left in it: from the cranks' axle
 * along `dir`, an ankle offset `ankle` from the pedal at that far end, the leg `reach` long.
 */
function hipToReach(bb: V3, dir: V3, crank: number, reach: number, ankle: V3): V3 {
  const d = dir.clone().normalize()
  const w = d.clone().multiplyScalar(crank).sub(ankle)
  const wd = w.dot(d)
  return bb.clone().addScaledVector(d, -wd + Math.sqrt(Math.max(0, wd * wd - w.lengthSq() + reach * reach)))
}
/** The cranks' axle out in front of the hips along `dir`, so the far pedal is `reach` away (feet-first bikes). */
function bbToReach(hip: V3, dir: V3, crank: number, reach: number, ankle: V3): V3 {
  const d = dir.clone().normalize()
  // |d (t + crank) + ankle| = reach
  const ad = ankle.dot(d)
  const s = -ad + Math.sqrt(Math.max(0, ad * ad - ankle.lengthSq() + reach * reach))
  return hip.clone().addScaledVector(d, s - crank)
}

/** The ankle over the pedal at the bottom of the stroke (as the rig has it), and at the far end of a feet-first stroke, toes up. */
const ANKLE_DOWN = v(0, 0.075, -0.07)
const ANKLE_AHEAD = v(0, -0.085, -0.09)

/** A wheel: tyre `fat` thick, a rim and `n` spokes, or a moulded plastic one; an optional whitewall. */
function wheel(r: number, o: { fat?: number; n?: number; spokes?: string; tyre?: THREE.Material; rim?: THREE.Material; hub?: THREE.Material; wall?: string; plastic?: { disc: THREE.Material; cap: THREE.Material; spokes: number } }): THREE.Group {
  const w = new THREE.Group()
  const fat = o.fat ?? 0.013
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(r - fat, fat, 10, 48), o.tyre ?? std('#141518', 0.8, 0))
  tyre.rotation.y = Math.PI / 2
  w.add(tyre)
  if (o.wall) {
    const wallM = std(o.wall, 0.6, 0)
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r - fat * 1.25, fat * 0.35, 6, 48), wallM)
      ring.rotation.y = Math.PI / 2
      ring.position.x = sx * fat * 0.62
      w.add(ring)
    }
  }
  if (o.plastic) {
    // a moulded wheel: a disc each side, thick spokes and a hubcap
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r - fat * 1.6, r - fat * 1.6, fat * 1.2, 32), o.plastic.disc)
    disc.rotation.z = Math.PI / 2
    w.add(disc)
    for (let i = 0; i < o.plastic.spokes; i++) {
      const a = (i / o.plastic.spokes) * TAU
      const s = new THREE.Mesh(new THREE.BoxGeometry(fat * 1.6, 0.03, r - fat * 2), o.plastic.disc)
      s.position.set(0, Math.cos(a) * (r - fat * 2) * 0.5, Math.sin(a) * (r - fat * 2) * 0.5)
      s.rotation.x = -a
      w.add(s)
    }
    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.28, r * 0.32, 0.03, 20), o.plastic.cap)
      cap.rotation.z = Math.PI / 2
      cap.position.x = sx * fat * 0.75
      w.add(cap)
    }
    return w
  }
  const rimR = r - fat * 1.8
  const rim = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.006, 6, 48), o.rim ?? std('#25272c', 0.45, 0.3))
  rim.rotation.y = Math.PI / 2
  w.add(rim)
  const spokes: number[] = []
  const n = o.n ?? 20
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU
    spokes.push(i % 2 ? 0.025 : -0.025, 0, 0, 0, Math.cos(t) * rimR, Math.sin(t) * rimR)
  }
  const sg = new THREE.BufferGeometry()
  sg.setAttribute('position', new THREE.Float32BufferAttribute(spokes, 3))
  w.add(new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: o.spokes ?? '#c8cbd0' })))
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 12), o.hub ?? std('#b9bcc2', 0.3, 0.45))
  hub.rotation.z = Math.PI / 2
  w.add(hub)
  return w
}

/** A crankset at the origin: arms each side (the right one on top at angle 0, as the rig turns them), and a chainring if asked. */
function cranks(len: number, m: { arm: THREE.Material; ring: THREE.Material }, ring: number | null, half = 0.09): THREE.Group {
  const g = new THREE.Group()
  if (ring) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(ring, 0.006, 6, 40), m.ring)
    r.rotation.y = Math.PI / 2
    r.position.x = -half + 0.015
    g.add(r)
  }
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, len, 0.026), m.arm)
    arm.position.set(sx * half, sx < 0 ? len / 2 : -len / 2, 0)
    g.add(arm)
  }
  return g
}
/** The hand's place on side `sx` (the rig hands them over left then right, by the shoulders). */
const hoodOn = (hoods: V3[], sx: number): V3 => hoods.find((h) => Math.sign(h.x) === sx) ?? hoods[0]!
const pedalPair = (m: THREE.Material) => [0, 1].map(() => new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.014, 0.065), m))

/** A frame for a pet to ride on: its scale is how big it's carried. */
function seatFor(at: V3, scale: number): THREE.Object3D {
  const o = new THREE.Group()
  o.position.copy(at)
  o.userData.scale = scale
  return o
}

/** The gold the gold-plated bike is made of: polished, under a light of its own so it never reads as brown or black. */
export function goldMaterial(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.16, envMap: goldEnvironment(), envMapIntensity: 1.35 })
}

/** A small painted sky to reflect: bright overhead, a warm horizon, the ground darker, a sun and a soft window of light. */
function goldEnvironment(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const g = c.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, 128)
  sky.addColorStop(0, '#ffffff')
  sky.addColorStop(0.35, '#dfeeff')
  sky.addColorStop(0.5, '#ffe9bf')
  sky.addColorStop(0.56, '#b49a6a')
  sky.addColorStop(1, '#6a5a40')
  g.fillStyle = sky
  g.fillRect(0, 0, 256, 128)
  const sun = g.createRadialGradient(70, 30, 2, 70, 30, 30)
  sun.addColorStop(0, 'rgba(255,255,255,1)')
  sun.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = sun
  g.fillRect(30, 0, 80, 70)
  g.fillStyle = 'rgba(255,255,255,0.8)'
  g.fillRect(170, 22, 40, 26)
  const t = new THREE.CanvasTexture(c)
  t.mapping = THREE.EquirectangularReflectionMapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// the road bike's geometry, as the rig builds it (the tandem's captain sits on one)
const WHEEL_R = 0.336
const ROAD_BB = v(0, 0.27, 0)
const SEAT_ANGLE = deg(73.5)
const HEAD_ANGLE = deg(73)

const ROAD_SEATED: Posture = { pelvis: 34, spine: [10, 8, 6], neck: -28, head: -27 }
const ROAD_STANDING: Posture = { pelvis: 38, spine: [8, 6, 4], neck: -26, head: -27 }
const UPRIGHT: Posture = { pelvis: 12, spine: [4, 3, 3], neck: -10, head: -9 }

/** The hands from the shoulders: along `dir`, `share` of the arm out, `half` from the middle. */
const reachOut =
  (dir: V3, share: number, half: number) =>
  (sh: V3, sx: number, arm: number): V3 => {
    const h = sh.clone().addScaledVector(dir.clone().normalize(), share * arm)
    h.x = sx * half
    return h
  }

// ---------------- the bikes ----------------

const penny: ShopRig = {
  fit: ({ leg }) => {
    const bb = v(0, 0.62, 0.12)
    const crank = 0.13
    return {
      hip: hipToReach(bb, v(0, 1, -0.1), crank, 0.965 * leg, ANKLE_DOWN),
      standHips: null,
      seated: { pelvis: 16, spine: [5, 4, 3], neck: -14, head: -12 },
      standing: UPRIGHT,
      bb,
      crank,
      q: 0.1,
      knee: v(0.05, 0.1, 1),
      footPitch: 0,
      hands: 'bars',
      grip: reachOut(v(0, -0.85, 0.52), 0.9, 0.25),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const R = 0.62
    const hub = fit.bb
    const shine = std(look.bike.trim, 0.25, 0.45)
    // the big wheel, turned by the pedals on its hub, and the little one behind
    const big = wheel(R, { n: 40, spokes: look.bike.spokes ?? '#c9ccd1', rim: mats.black })
    big.position.copy(hub)
    const rearAt = v(0, 0.17, -0.94)
    const small = wheel(0.17, { n: 14, spokes: look.bike.spokes ?? '#c9ccd1', rim: mats.black })
    small.position.copy(rearAt)
    g.add(big, small)
    // the fork up from the hub to the head, over the top of the wheel
    const head = v(0, 2 * R + 0.05, hub.z - 0.04)
    for (const sx of [-1, 1]) g.add(tube(hub.clone().setX(sx * 0.06), head.clone().setX(sx * 0.035), 0.013, mats.frame, 0.016))
    g.add(tube(head.clone().add(v(0, -0.02, 0)), head.clone().add(v(0, 0.05, 0)), 0.024, shine))
    // the backbone, from the head over the saddle and down behind the big wheel to the little one
    const saddle = fit.hip.clone().add(v(0, -0.1, -0.05))
    const bonePts = [head.clone(), v(0, saddle.y - 0.035, saddle.z), v(0, saddle.y - 0.14, -0.42), v(0, 0.72, -0.78), v(0, 0.3, -0.92), rearAt.clone().add(v(0, 0.035, 0))]
    const bone = new THREE.CatmullRomCurve3(bonePts)
    g.add(new THREE.Mesh(new THREE.TubeGeometry(bone, 48, 0.02, 10), mats.frame))
    for (const sx of [-1, 1]) g.add(tube(rearAt.clone().add(v(0, 0.06, 0)), rearAt.clone().setX(sx * 0.03), 0.008, mats.frame))
    // the mounting step on the backbone
    const step = bone.getPointAt(0.78)
    g.add(tube(step.clone().setX(-0.01), step.clone().setX(0.07), 0.01, shine))
    // a leather saddle on its spring, on the backbone over the hub
    const seat = boxAt(0.13, 0.045, 0.22, std('#5a3a1e', 0.7, 0), saddle.clone().add(v(0, 0.005, 0.02)))
    g.add(seat)
    g.add(tube(saddle.clone().add(v(0, -0.02, -0.06)), v(0, saddle.y - 0.05, saddle.z - 0.12), 0.006, shine))
    // the moustache bars from the head, out and curling back down to the grips
    const stem = head.clone().add(v(0, 0.05, 0.02))
    for (const sx of [-1, 1]) {
      const hood = hoodOn(hoods, sx)
      g.add(curve([stem.clone(), v(sx * 0.12, stem.y + 0.03, stem.z + 0.03), v(sx * 0.22, (stem.y + hood.y) / 2 + 0.03, hood.z + 0.05), hood.clone().add(v(0, 0.01, 0.03))], 0.011, shine, 20))
      g.add(tube(hood.clone().add(v(0, 0.01, 0.06)), hood.clone().add(v(0, -0.01, -0.03)), 0.016, mats.black))
    }
    const crank = cranks(fit.crank, { arm: shine, ring: shine }, null, 0.085)
    crank.position.copy(hub)
    const pedals = pedalPair(mats.black)
    g.add(crank, ...pedals)
    return {
      group: g,
      wheels: [
        { obj: small, r: 0.17, direct: false },
        { obj: big, r: R, direct: true },
      ],
      cranks: [crank],
      pedals,
      contacts: [rearAt.z, hub.z],
      saddle: saddle.clone().add(v(0, 0.03, 0)),
      bar: stem,
      handRest: bone.getPointAt(0.42),
      petSeat: null,
      shadow: { z: (rearAt.z + hub.z) / 2, length: 1.7, width: 0.55 },
      update: () => 0,
    }
  },
}

/** The road bike's seat direction and saddle top, as the rig works them out. */
const seatDir = v(0, Math.sin(SEAT_ANGLE), -Math.cos(SEAT_ANGLE))

const tandem: ShopRig = {
  // the captain rides a road bike's front half, fitted as one
  fit: () => ({
    hip: v(),
    standHips: v(0, 0.1, 0.17),
    seated: ROAD_SEATED,
    standing: ROAD_STANDING,
    bb: ROAD_BB.clone(),
    crank: 0.1725,
    q: 0.11,
    knee: v(0.08, 0.1, 1),
    footPitch: 0,
    hands: 'bars',
    grip: (sh) => sh,
    road: true,
  }),
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const bb = ROAD_BB
    const bar = barClamp('road', hoods[0]!.clone().add(hoods[1]!).multiplyScalar(0.5))
    const htTop = bar.clone().add(v(0, -0.035, -0.1))
    const steer = v(0, -Math.sin(HEAD_ANGLE), Math.cos(HEAD_ANGLE))
    const htBot = htTop.clone().addScaledVector(steer, 0.15)
    const front = htTop
      .clone()
      .addScaledVector(steer, (htTop.y - WHEEL_R) / Math.sin(HEAD_ANGLE))
      .add(v(0, 0, 0.045))
    const hip = fit.hip
    const stTop = bb.clone().addScaledVector(seatDir, Math.min(0.52, hip.distanceTo(bb) - 0.2))
    const saddle = hip.clone().add(v(0, -0.1, -0.065))
    // the stoker's half behind: their cranks, seat tube and saddle at the captain's height, the rear wheel
    const bb2 = v(0, 0.27, -0.66)
    const stTop2 = bb2.clone().addScaledVector(seatDir, stTop.distanceTo(bb))
    const saddle2 = saddle.clone().add(v(0, 0, bb2.z - bb.z))
    const rear = v(0, WHEEL_R, -1.07)
    add(
      tube(bb, stTop, 0.017, mats.frame),
      tube(stTop, htTop.clone().addScaledVector(steer, 0.025), 0.016, mats.frame),
      tube(bb, htBot, 0.021, mats.frame, 0.019),
      tube(htTop.clone().addScaledVector(steer, -0.01), htBot.clone().addScaledVector(steer, 0.01), 0.022, mats.frame),
      tube(bb2, stTop2, 0.017, mats.frame),
      tube(stTop2, stTop, 0.016, mats.frame),
      tube(stTop2, bb, 0.016, mats.frame),
      tube(bb2, bb, 0.019, mats.frame),
      tube(stTop, saddle.clone().add(v(0, -0.02, 0)), 0.0135, mats.black),
      tube(stTop2, saddle2.clone().add(v(0, -0.02, 0)), 0.0135, mats.black),
    )
    for (const sx of [-1, 1]) {
      add(tube(bb2.clone().setX(sx * 0.04), rear.clone().setX(sx * 0.065), 0.011, mats.frame))
      add(tube(stTop2.clone().addScaledVector(seatDir, -0.03).setX(sx * 0.025), rear.clone().setX(sx * 0.065), 0.009, mats.frame))
      add(tube(htBot.clone().setX(sx * 0.035), front.clone().setX(sx * 0.05), 0.011, mats.frame, 0.016))
    }
    for (const s of [saddle, saddle2]) add(boxAt(0.13, 0.035, 0.27, mats.black, s.clone().add(v(0, -0.005, 0.025))))
    // the captain's drops; the stoker's bars on a stem back off the captain's seat post
    add(tube(htTop, bar, 0.016, mats.black), tube(bar.clone().setX(-0.2), bar.clone().setX(0.2), 0.012, mats.black))
    for (const sx of [-1, 1]) {
      add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(barCurve('road', sx, bar)), 24, 0.012, 8), mats.black))
      const hood = boxAt(0.03, 0.05, 0.07, mats.black, v(sx * 0.2, bar.y + 0.02, bar.z + 0.075))
      add(hood)
    }
    const post = stTop.clone().addScaledVector(seatDir, 0.1)
    const sBar = post.clone().add(v(0, 0.02, -0.12))
    add(tube(post, sBar, 0.012, mats.black), tube(sBar.clone().setX(-0.2), sBar.clone().setX(0.2), 0.011, mats.black))
    for (const sx of [-1, 1]) add(tube(sBar.clone().setX(sx * 0.2), sBar.clone().add(v(sx * 0.21, -0.05, -0.08)), 0.012, mats.black))
    // wheels
    const rw = buildWheel(look.bike, true, WHEEL_R, mats)
    rw.position.copy(rear)
    const fw = buildWheel(look.bike, false, WHEEL_R, mats)
    fw.position.copy(front)
    add(rw, fw)
    // both cranksets turn together, the timing chain between them on the left
    const c1 = cranks(fit.crank, { arm: mats.black, ring: mats.metal }, 0.1, 0.09)
    c1.position.copy(bb)
    const c2 = cranks(fit.crank, { arm: mats.black, ring: mats.metal }, 0.08, 0.09)
    c2.position.copy(bb2)
    for (const c of [c1, c2]) {
      const timing = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.005, 6, 32), mats.metal)
      timing.rotation.y = Math.PI / 2
      timing.position.x = 0.075
      c.add(timing)
    }
    for (const dy of [0.08, -0.08]) add(tube(bb2.clone().add(v(0.075, dy, 0)), bb.clone().add(v(0.075, dy, 0)), 0.004, mats.black))
    const pedals = pedalPair(mats.black)
    const stoker = pedalPair(mats.black)
    add(c1, c2, ...pedals, ...stoker)
    const seat2 = seatFor(saddle2.clone().add(v(0, 0.015, 0.0)), 0.8)
    add(seat2)
    return {
      group: g,
      wheels: [
        { obj: rw, r: WHEEL_R, direct: false },
        { obj: fw, r: WHEEL_R, direct: false },
      ],
      cranks: [c1, c2],
      pedals,
      contacts: [rear.z, front.z],
      saddle: saddle.clone().add(v(0, 0.0175, 0.025)),
      bar,
      handRest: saddle2.clone().add(v(0, 0.07, 0.03)),
      petSeat: seat2,
      shadow: { z: (rear.z + front.z) / 2, length: 2.4, width: 0.75 },
      update: (_dt, s) => {
        // the stoker's pedals, in step with the captain's, nobody's feet on them
        stoker.forEach((p, i) => {
          const a = s.crank + (i ? Math.PI : 0)
          p.position.set((i ? 1 : -1) * 0.11, bb2.y + fit.crank * Math.cos(a), bb2.z + fit.crank * Math.sin(a))
        })
        return 0
      },
    }
  },
}

const bmx: ShopRig = {
  fit: ({ leg }) => {
    const bb = v(0, 0.3, 0)
    const crank = 0.175
    const dir = v(0, Math.sin(deg(71)), -Math.cos(deg(71)))
    const hip = hipToReach(bb, dir, crank, 0.8 * leg, ANKLE_DOWN)
    const up = hipToReach(bb, v(0, 1, 0.18), crank, 0.94 * leg, ANKLE_DOWN)
    return {
      hip,
      standHips: up.sub(hip),
      seated: { pelvis: 36, spine: [12, 10, 8], neck: -34, head: -30 },
      standing: { pelvis: 40, spine: [8, 6, 4], neck: -28, head: -27 },
      bb,
      crank,
      q: 0.11,
      knee: v(0.3, 0.3, 1),
      footPitch: 0,
      hands: 'bars',
      grip: reachOut(v(0, -0.5, 0.86), 0.76, 0.3),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const R = 0.255
    const bb = fit.bb
    const rear = v(0, R, -0.37)
    const htTop = v(0, 0.62, 0.33)
    const htBot = v(0, 0.5, 0.37)
    const front = v(0, R, 0.47)
    const stTop = bb.clone().add(v(0, 0.3, -0.1))
    const saddle = fit.hip.clone().add(v(0, -0.1, -0.06))
    const pad = std(look.bike.trim, 0.6, 0)
    add(
      tube(bb, stTop, 0.02, mats.frame),
      tube(stTop.clone().add(v(0, 0.02, 0.02)), htTop, 0.02, mats.frame),
      tube(bb, htBot, 0.022, mats.frame),
      tube(htTop.clone().add(v(0, 0.03, -0.01)), htBot, 0.024, mats.frame),
      tube(stTop, saddle.clone().add(v(0, -0.02, 0)), 0.013, mats.metal),
    )
    for (const sx of [-1, 1]) {
      add(tube(bb.clone().setX(sx * 0.04), rear.clone().setX(sx * 0.06), 0.013, mats.frame))
      add(tube(stTop.clone().setX(sx * 0.02), rear.clone().setX(sx * 0.06), 0.011, mats.frame))
      add(tube(htBot.clone().setX(sx * 0.035), front.clone().setX(sx * 0.05), 0.014, mats.frame))
    }
    add(boxAt(0.12, 0.04, 0.22, mats.black, saddle.clone().add(v(0, -0.005, 0.02))))
    // the tall riser bars up from the stem to the grips, their crossbar, and the pad on it
    const clamp = htTop.clone().add(v(0, 0.05, 0.02))
    add(tube(htTop, clamp, 0.02, mats.black), tube(clamp.clone().setX(-0.09), clamp.clone().setX(0.09), 0.013, mats.metal))
    const tops: V3[] = []
    for (const sx of [-1, 1]) {
      const h = hoodOn(hoods, sx)
      const top = v(sx * 0.22, h.y - 0.005, h.z + 0.01)
      tops.push(top)
      add(tube(clamp.clone().setX(sx * 0.09), top, 0.011, mats.metal))
      add(tube(top.clone().setX(sx * 0.2), top.clone().setX(sx * 0.37), 0.017, mats.black))
    }
    const cross = clamp.clone().lerp(tops[0]!.clone().setX(0), 0.6)
    const crossHalf = 0.09 + (0.22 - 0.09) * 0.6
    add(tube(cross.clone().setX(-crossHalf), cross.clone().setX(crossHalf), 0.009, mats.metal))
    add(boxAt(0.2, 0.045, 0.045, pad, cross))
    // the wheels, each in a frame of its own that squashes on landing; chrome pegs on the axles
    const squash: THREE.Group[] = []
    const wheels: ShopWheel[] = []
    for (const at of [rear, front]) {
      const s = new THREE.Group()
      s.position.copy(at)
      const w = wheel(R, { fat: 0.024, n: 36, spokes: look.bike.spokes ?? '#c9ccd1', rim: mats.metal })
      s.add(w)
      for (const sx of [-1, 1]) {
        const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.1, 14), mats.metal)
        peg.rotation.z = Math.PI / 2
        peg.position.set(sx * 0.1, at.y, at.z)
        add(peg)
      }
      squash.push(s)
      wheels.push({ obj: w, r: R, direct: false })
      add(s)
    }
    const crank = cranks(fit.crank, { arm: mats.metal, ring: mats.metal }, 0.07, 0.09)
    crank.position.copy(bb)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    // the hop: up at the top of a climb (or every few seconds off the bike), and the tyres squashing as it lands
    let climbedAt = -Infinity
    let lastGrade = 0
    let clock = 0
    let hopAt = -Infinity
    let landAt = -Infinity
    return {
      group: g,
      wheels,
      cranks: [crank],
      pedals,
      contacts: [rear.z, front.z],
      saddle: saddle.clone().add(v(0, 0.02, 0.02)),
      bar: cross,
      handRest: saddle.clone().add(v(0, 0.07, 0.03)),
      petSeat: null,
      shadow: { z: (rear.z + front.z) / 2, length: 1.4, width: 0.55 },
      update: (dt, s) => {
        clock += dt
        let lift = 0
        if (s.still) {
          hopAt = -Infinity
        } else if (s.preview) {
          lift = previewHop(clock) * 0.2
          const was = previewHop(clock - dt)
          if (was > 0 && lift === 0) landAt = clock
        } else {
          if (s.gradePct >= HOP.climbPct) climbedAt = clock
          // over the top of a climb, moving: hop
          if (s.moving && lastGrade > 0.3 && s.gradePct <= 0.3 && clock - climbedAt < 8 && clock - hopAt > HOP.airS + 0.5) hopAt = clock
          const u = (clock - hopAt) / HOP.airS
          if (u >= 0 && u < 1) lift = Math.sin(Math.PI * u) * 0.2
          else if (u >= 1 && u < 1 + dt / HOP.airS + 1e-6) landAt = clock
        }
        lastGrade = s.gradePct
        // squashed for a quarter of a second after landing, the axle coming down as the tyre bulges
        const since = clock - landAt
        const q = !s.still && since >= 0 && since < 0.25 ? 0.16 * Math.sin((Math.PI * since) / 0.25) : 0
        for (const sq of squash) {
          sq.scale.set(1 + q * 0.3, 1 - q, 1 + q * 0.5)
          sq.position.y = R * (1 - q)
        }
        return lift
      },
    }
  },
}

const cruiser: ShopRig = {
  fit: ({ leg }) => {
    const bb = v(0, 0.27, 0)
    const crank = 0.17
    return {
      hip: hipToReach(bb, v(0, Math.sin(deg(68)), -Math.cos(deg(68))), crank, 0.955 * leg, ANKLE_DOWN),
      standHips: null,
      seated: UPRIGHT,
      standing: UPRIGHT,
      bb,
      crank,
      q: 0.11,
      knee: v(0.1, 0.1, 1),
      footPitch: 0,
      hands: 'bars',
      grip: reachOut(v(0, -0.82, 0.55), 0.86, 0.29),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const R = 0.335
    const bb = fit.bb
    const cream = std(look.bike.trim, 0.45, 0.05)
    const rear = v(0, R, -0.5)
    const front = v(0, R, 0.66)
    const htTop = v(0, 0.78, 0.44)
    const htBot = v(0, 0.64, 0.48)
    const stTop = bb.clone().add(v(0, 0.5, -0.2))
    const saddle = fit.hip.clone().add(v(0, -0.1, -0.06))
    // the cantilever frame: two tubes swooping from the head down past the cranks to the rear axle
    add(curve([htTop.clone(), v(0, 0.64, 0.2), v(0, 0.47, -0.06), v(0, 0.42, -0.28), rear.clone().add(v(0, 0.02, 0))], 0.019, mats.frame, 40))
    add(curve([htBot.clone(), v(0, 0.44, 0.26), v(0, 0.31, 0.08), bb.clone()], 0.021, mats.frame, 32))
    add(tube(bb, stTop, 0.018, mats.frame), tube(htTop.clone().add(v(0, 0.03, -0.01)), htBot.clone().add(v(0, -0.02, 0.01)), 0.024, mats.frame))
    add(tube(stTop, saddle.clone().add(v(0, -0.03, 0)), 0.013, mats.metal))
    for (const sx of [-1, 1]) {
      add(tube(bb.clone().setX(sx * 0.04), rear.clone().setX(sx * 0.07), 0.011, mats.frame))
      add(tube(stTop.clone().setX(sx * 0.025), rear.clone().setX(sx * 0.07), 0.01, mats.frame))
      add(tube(htBot.clone().setX(sx * 0.04), front.clone().setX(sx * 0.055), 0.013, mats.frame))
    }
    // cream fenders over the balloon tyres
    for (const at of [rear, front]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.03, 0.07, 32, 1, true, Math.PI * 0.08, Math.PI * 0.7), cream)
      ;(f.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
      f.rotation.z = Math.PI / 2
      f.rotation.x = at === rear ? 0.25 : -0.3
      f.position.copy(at)
      add(f)
    }
    // a wide sprung saddle; the tall stem and the bars sweeping right back to the grips
    add(boxAt(0.22, 0.05, 0.22, std('#5a3a1e', 0.7, 0), saddle.clone().add(v(0, 0.01, 0.02))))
    for (const sx of [-1, 1]) add(new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.005, 6, 12), mats.metal).translateX(sx * 0.07).translateY(saddle.y - 0.03).translateZ(saddle.z - 0.06))
    const clamp = v(0, hoods[0]!.y + 0.02, hoods[0]!.z + 0.2)
    add(tube(htTop, clamp, 0.016, mats.metal))
    for (const sx of [-1, 1]) {
      const h = hoodOn(hoods, sx)
      add(curve([clamp.clone(), v(sx * 0.14, clamp.y + 0.03, clamp.z + 0.02), v(sx * 0.27, h.y + 0.02, h.z + 0.09), h.clone().add(v(0, 0, 0.02))], 0.012, mats.metal, 24))
      add(tube(h.clone().add(v(0, 0, 0.05)), h.clone().add(v(sx * 0.01, -0.005, -0.06)), 0.017, std('#f4ead2', 0.6, 0)))
    }
    // the wheels, whitewalls and all
    const wheels: ShopWheel[] = []
    for (const at of [rear, front]) {
      const w = wheel(R, { fat: 0.03, n: 28, spokes: look.bike.spokes ?? '#c8cbd0', rim: mats.metal, wall: look.bike.trim })
      w.position.copy(at)
      add(w)
      wheels.push({ obj: w, r: R, direct: false })
    }
    // the wicker basket on the front, bouncing on the bumps, with the pet in it or a baguette
    const basket = new THREE.Group()
    const bAt = htTop.clone().add(v(0, -0.02, 0.21))
    basket.position.copy(bAt)
    const wicker = std('#b98a4e', 0.85, 0)
    const weave = std('#8a6236', 0.9, 0)
    const W = 0.34
    const H = 0.2
    const D = 0.26
    basket.add(boxAt(W, 0.012, D, wicker, v(0, -H / 2, 0)))
    for (const [w, d, x, z] of [
      [W, 0.012, 0, -D / 2],
      [W, 0.012, 0, D / 2],
      [0.012, D, -W / 2, 0],
      [0.012, D, W / 2, 0],
    ] as const) {
      basket.add(boxAt(w, H, d, wicker, v(x, 0, z)))
      for (let i = 0; i < 3; i++) basket.add(boxAt(w + 0.004, 0.012, d + 0.004, weave, v(x, -H / 2 + 0.05 + i * 0.06, z)))
    }
    for (const z of [-D / 2, D / 2]) basket.add(tube(v(-W / 2, H / 2, z), v(W / 2, H / 2, z), 0.01, weave))
    for (const x of [-W / 2, W / 2]) basket.add(tube(v(x, H / 2, -D / 2), v(x, H / 2, D / 2), 0.01, weave))
    if (carriesBaguette(look)) {
      const bread = std('#d9a44a', 0.8, 0)
      const loaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.46, 6, 14), bread)
      loaf.position.set(0.04, 0.08, -0.02)
      loaf.rotation.set(-0.5, 0, 0.3)
      basket.add(loaf)
      const score = std('#a8702e', 0.85, 0)
      for (let i = 0; i < 4; i++) {
        const cut = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.01), score)
        cut.position.set(0, -0.15 + i * 0.1, 0.031)
        cut.rotation.z = 0.5
        loaf.add(cut)
      }
    }
    // the pet sits up on a cushion in it, its head over the rim
    const seat = seatFor(v(0, -H / 2 + 0.07, -0.05), 0.55)
    basket.add(seat)
    add(basket, tube(htTop, bAt.clone().add(v(0, -H / 2, -D / 2)), 0.01, mats.metal))
    for (const sx of [-1, 1]) add(tube(front.clone().setX(sx * 0.055), bAt.clone().add(v(sx * 0.1, -H / 2, 0.05)), 0.007, mats.metal))
    const crank = cranks(fit.crank, { arm: mats.metal, ring: mats.metal }, 0.09, 0.09)
    crank.position.copy(bb)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    // the basket's bounce: a kick at each bump (one every 8 to 14 m), sprung back down
    let rolled = 0
    let next = 6
    let y = 0
    let vy = 0
    return {
      group: g,
      wheels,
      cranks: [crank],
      pedals,
      contacts: [rear.z, front.z],
      saddle: saddle.clone().add(v(0, 0.035, 0.02)),
      bar: clamp,
      handRest: saddle.clone().add(v(0, 0.08, 0.03)),
      petSeat: seat,
      shadow: { z: (rear.z + front.z) / 2, length: 1.95, width: 0.7 },
      update: (dt, s) => {
        if (s.still) {
          y = vy = 0
        } else {
          rolled += s.preview ? 4 * dt : s.moving ? s.speedMps * dt : 0
          if (rolled > next) {
            next = rolled + 8 + ((Math.sin(rolled * 12.9898) * 43758.5453) % 1 + 1) * 3
            vy += 0.55
          }
          // in small steps, so a slow frame never throws it
          const n = Math.ceil(dt / 0.02)
          for (let i = 0; i < n; i++) {
            vy += (-y * 260 - vy * 9) * (dt / n)
            y += vy * (dt / n)
          }
        }
        basket.position.y = bAt.y + y
        basket.rotation.x = -y * 1.5
        return 0
      },
    }
  },
}

const recumbent: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, 0.5, -0.14)
    const crank = 0.155
    const bb = bbToReach(hip, v(0, 0.2, 1), crank, 0.965 * leg, ANKLE_AHEAD)
    return {
      hip,
      standHips: null,
      seated: { pelvis: -44, spine: [-4, -3, -2], neck: 34, head: 20 },
      standing: { pelvis: -44, spine: [-4, -3, -2], neck: 34, head: 20 },
      bb,
      crank,
      q: 0.11,
      knee: v(0.12, 1, 0.1),
      footPitch: -72,
      hands: 'bars',
      grip: reachOut(v(0, -0.3, 1), 0.82, 0.17),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const bb = fit.bb
    const hip = fit.hip
    const rear = v(0, 0.33, -0.66)
    const front = v(0, 0.22, Math.min(bb.z - 0.22, 0.6))
    const mesh = new THREE.MeshStandardMaterial({ color: '#2a2f3c', roughness: 0.85, metalness: 0, side: THREE.DoubleSide })
    // the long boom from under the seat out to the cranks, the fork down to the little front wheel, the rear triangle
    const under = v(0, 0.34, -0.12)
    add(tube(under.clone().add(v(0, 0, -0.2)), bb, 0.022, mats.frame))
    const boomFrom = under.clone().add(v(0, 0, -0.2))
    const forkTop = boomFrom.clone().lerp(bb, (front.z - boomFrom.z) / (bb.z - boomFrom.z))
    for (const sx of [-1, 1]) add(tube(forkTop.clone().setX(sx * 0.03), front.clone().setX(sx * 0.045), 0.012, mats.frame))
    const back = v(0, hip.y + 0.42, hip.z - 0.38)
    for (const sx of [-1, 1]) {
      add(tube(under.clone().add(v(sx * 0.03, 0, -0.2)), rear.clone().setX(sx * 0.065), 0.012, mats.frame))
      add(tube(back.clone().add(v(sx * 0.12, -0.12, 0.05)), rear.clone().setX(sx * 0.065), 0.01, mats.frame))
    }
    // the mesh seat: a pan and a back laid right back, each a frame of tube with the mesh across it
    const pan = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.34), mesh)
    pan.rotation.x = -Math.PI / 2 + 0.12
    pan.position.copy(hip).add(v(0, -0.1, 0.02))
    const seatBack = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.56), mesh)
    const backMid = hip.clone().lerp(back, 0.5).add(v(0, -0.06, -0.03))
    seatBack.position.copy(backMid)
    seatBack.lookAt(backMid.clone().add(v(0, Math.sin(deg(44)), Math.cos(deg(44)))))
    add(pan, seatBack)
    const edge = (pts: V3[]) => add(curve(pts, 0.009, mats.frame, 24))
    for (const sx of [-1, 1]) edge([hip.clone().add(v(sx * 0.16, -0.1, 0.18)), hip.clone().add(v(sx * 0.17, -0.11, -0.12)), back.clone().add(v(sx * 0.16, -0.1, 0.04)), back.clone().add(v(sx * 0.12, 0.04, -0.03))])
    edge([back.clone().add(v(-0.12, 0.04, -0.03)), back.clone().add(v(0, 0.07, -0.05)), back.clone().add(v(0.12, 0.04, -0.03))])
    add(tube(under.clone(), pan.position.clone().add(v(0, -0.02, 0)), 0.014, mats.frame))
    // the tiller: a riser off the boom up to the bar the hands are on
    const bar = hoods[0]!.clone().add(hoods[1]!).multiplyScalar(0.5)
    const foot = under.clone().lerp(bb, 0.45)
    add(tube(foot, bar.clone().add(v(0, -0.02, 0.04)), 0.014, mats.black))
    add(tube(hoods[0]!.clone().add(v(-0.03, 0, 0)), hoods[1]!.clone().add(v(0.03, 0, 0)), 0.013, mats.black))
    // the wheels: a big one behind the seat, a little one under the boom
    const rw = wheel(0.33, { n: 28, rim: mats.rim })
    rw.position.copy(rear)
    const fw = wheel(0.22, { n: 20, rim: mats.rim })
    fw.position.copy(front)
    add(rw, fw)
    // the chain from the cranks all the way back
    for (const dy of [0.07, -0.07]) add(tube(bb.clone().add(v(-0.075, dy, 0)), rear.clone().add(v(-0.075, dy * 0.6, 0)), 0.004, mats.black))
    const crank = cranks(fit.crank, { arm: mats.black, ring: mats.metal }, 0.1, 0.09)
    crank.position.copy(bb)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    // the flag on its pole behind the seat: it hangs at a stop and whips harder the faster the wind of riding
    const poleFoot = back.clone().add(v(0.1, -0.05, -0.08))
    const poleTop = v(0.12, 1.95, poleFoot.z - 0.08)
    add(tube(poleFoot, poleTop, 0.005, std('#e8ecf0', 0.4, 0.2)))
    const flagM = new THREE.MeshStandardMaterial({ color: look.bike.trim, roughness: 0.7, side: THREE.DoubleSide })
    const fg = new THREE.BufferGeometry()
    const COLS = 7
    const FW = 0.3
    const FH = 0.17
    const pos = new Float32Array(COLS * 2 * 3)
    const idx: number[] = []
    for (let i = 0; i < COLS - 1; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    fg.setIndex(idx)
    const positions = new THREE.BufferAttribute(pos, 3)
    fg.setAttribute('position', positions)
    const flag = new THREE.Mesh(fg, flagM)
    flag.position.copy(poleTop)
    add(flag)
    let clock = 0
    let wind = 0
    const lay = (t: number, still: boolean) => {
      // a pennant: along the flag (u, back from the pole) the cloth narrows to a point; at a stop it hangs down the pole
      for (let i = 0; i < COLS; i++) {
        const u = i / (COLS - 1)
        const half = (FH / 2) * (1 - u)
        const wave = still ? 0 : Math.sin(t * (4 + 10 * wind) - u * 6) * u * (0.015 + 0.06 * wind)
        const out = FW * u
        // streaming back (-z) with the wind, hanging down (-y) without
        const z = -out * (0.25 + 0.75 * wind)
        const mid = -FH / 2 - out * (1 - wind) * 0.95
        // written straight into the buffer: this runs every frame
        const k = i * 6
        pos[k] = pos[k + 3] = wave
        pos[k + 1] = mid + half
        pos[k + 4] = mid - half
        pos[k + 2] = pos[k + 5] = z
      }
      positions.needsUpdate = true
      fg.computeVertexNormals()
      fg.computeBoundingSphere()
    }
    lay(0, true)
    return {
      group: g,
      wheels: [
        { obj: rw, r: 0.33, direct: false },
        { obj: fw, r: 0.22, direct: false },
      ],
      cranks: [crank],
      pedals,
      contacts: [rear.z, front.z],
      saddle: pan.position.clone().add(v(0, 0.02, 0)),
      bar,
      // on the back wheel, so parked beside a rider the flag stands clear of their head
      handRest: rear.clone().add(v(0, 0.37, -0.04)),
      petSeat: null,
      shadow: { z: (rear.z + front.z) / 2, length: 2.1, width: 0.65 },
      update: (dt, s) => {
        if (s.still) {
          wind = 0
          lay(0, true)
          return 0
        }
        clock += dt
        const want = s.preview ? 0.85 : Math.min(1, s.speedMps / 9)
        wind += (want - wind) * Math.min(1, dt * 2)
        lay(clock, false)
        return 0
      },
    }
  },
}

const unicycle: ShopRig = {
  fit: ({ leg }) => {
    const bb = v(0, 0.3, 0)
    const crank = 0.125
    return {
      hip: hipToReach(bb, v(0, 1, 0), crank, 0.965 * leg, ANKLE_DOWN),
      standHips: null,
      seated: { pelvis: 6, spine: [2, 2, 1], neck: -5, head: -4 },
      standing: { pelvis: 6, spine: [2, 2, 1], neck: -5, head: -4 },
      bb,
      crank,
      q: 0.1,
      knee: v(0.06, 0.1, 1),
      footPitch: 0,
      hands: 'balance',
      grip: (sh, sx) => sh.clone().add(v(sx * 0.58, -0.1, 0.06)),
      sway: 5,
      roll: 3,
    }
  },
  build: ({ look, fit, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const R = 0.3
    const hub = fit.bb
    const w = wheel(R, { fat: 0.02, n: 36, rim: mats.rim, spokes: look.bike.spokes ?? '#c8cbd0' })
    w.position.copy(hub)
    add(w)
    // the fork's two legs from the hub up to the crown, the post up to the saddle
    const crown = v(0, hub.y + R + 0.08, 0)
    for (const sx of [-1, 1]) add(tube(hub.clone().setX(sx * 0.06), crown.clone().setX(sx * 0.05), 0.012, mats.frame, 0.014))
    add(boxAt(0.13, 0.03, 0.05, mats.frame, crown))
    const saddle = fit.hip.clone().add(v(0, -0.1, -0.01))
    add(tube(crown, saddle.clone().add(v(0, -0.03, 0)), 0.014, mats.metal))
    add(boxAt(0.12, 0.06, 0.27, mats.black, saddle.clone().add(v(0, 0.005, 0))))
    add(boxAt(0.04, 0.04, 0.05, mats.black, saddle.clone().add(v(0, 0.035, 0.12))))
    const crank = cranks(fit.crank, { arm: mats.metal, ring: mats.metal }, null, 0.08)
    crank.position.copy(hub)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    return {
      group: g,
      wheels: [
        { obj: w, r: R, direct: true },
        { obj: w, r: R, direct: true },
      ],
      cranks: [crank],
      pedals,
      // one tyre: set down on the ground a hand either side of where it touches
      contacts: [-0.15, 0.15],
      saddle: saddle.clone().add(v(0, 0.035, 0)),
      bar: saddle.clone().add(v(0, 0.05, 0.13)),
      handRest: saddle.clone().add(v(0, 0.07, 0.1)),
      petSeat: null,
      shadow: { z: 0, length: 0.75, width: 0.45 },
      update: () => 0,
    }
  },
}

const cart: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, 0.62, -0.2)
    const crank = 0.15
    const bb = bbToReach(hip, v(0, 0.24, 1), crank, 0.95 * leg, ANKLE_AHEAD)
    return {
      hip,
      standHips: null,
      seated: { pelvis: -14, spine: [0, 0, 0], neck: 8, head: 4 },
      standing: { pelvis: -14, spine: [0, 0, 0], neck: 8, head: 4 },
      bb,
      crank,
      q: 0.1,
      knee: v(0.15, 1, 0.1),
      footPitch: -65,
      hands: 'bars',
      // on the basket's side rails, a little ahead of the hips
      grip: (_sh, sx) => v(sx * 0.255, 0.98, -0.02),
    }
  },
  build: ({ look, fit, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    // chrome, its metal held down so it reads as bright steel and never as black where nothing is there to reflect
    const chrome = new THREE.MeshStandardMaterial({ color: look.bike.colour, roughness: 0.28, metalness: 0.45 })
    const red = std(look.bike.trim, 0.4, 0)
    const black = std(look.bike.spokes ?? '#1b1d22', 0.7, 0)
    // the wire basket: wider and taller at the back, its floor up off the base
    const X = 0.27
    const back = { z: -0.45, top: 1.0, bottom: 0.5 }
    const fore = { z: 0.42, top: 0.96, bottom: 0.56 }
    const at = (side: number, u: number, h: number): V3 => {
      const z = back.z + (fore.z - back.z) * u
      const top = back.top + (fore.top - back.top) * u
      const bottom = back.bottom + (fore.bottom - back.bottom) * u
      return v(side * X * (1 - 0.12 * (1 - h)), bottom + (top - bottom) * h, z)
    }
    const wires: THREE.BufferGeometry[] = []
    const rails: THREE.BufferGeometry[] = []
    for (const s of [-1, 1]) {
      for (let i = 0; i <= 18; i++) wires.push(tubeGeo(at(s, i / 18, 0), at(s, i / 18, 1), 0.0035))
      for (const h of [0, 0.5]) wires.push(tubeGeo(at(s, 0, h), at(s, 1, h), 0.0035))
      rails.push(tubeGeo(at(s, 0, 1), at(s, 1, 1), 0.008))
    }
    for (const u of [0, 1]) {
      for (let i = 0; i <= 12; i++) {
        const k = i / 12
        wires.push(tubeGeo(at(-1, u, 0).lerp(at(1, u, 0), k), at(-1, u, 1).lerp(at(1, u, 1), k), 0.0035))
      }
      rails.push(tubeGeo(at(-1, u, 1), at(1, u, 1), 0.008))
    }
    for (let i = 0; i <= 12; i++) {
      const k = i / 12
      wires.push(tubeGeo(at(-1, 0, 0).lerp(at(1, 0, 0), k), at(-1, 1, 0).lerp(at(1, 1, 0), k), 0.0035))
    }
    const wireGeo = mergeGeometries(wires)
    const railGeo = mergeGeometries(rails)
    for (const geo of [...wires, ...rails]) geo.dispose()
    add(new THREE.Mesh(wireGeo, chrome), new THREE.Mesh(railGeo, chrome))
    // the base under it on two struts, the castors, and the handle with its red grip at the back
    const castorAt = (sx: number, z: number) => v(sx * 0.21, 0.06, z)
    const rearZ = -0.38
    const frontZ = 0.34
    for (const sx of [-1, 1]) {
      add(tube(v(sx * 0.21, 0.15, rearZ - 0.04), v(sx * 0.21, 0.15, frontZ + 0.04), 0.012, chrome))
      add(tube(v(sx * 0.21, 0.15, rearZ), at(sx, 0, 0).setX(sx * 0.23), 0.01, chrome))
      add(tube(v(sx * 0.21, 0.15, frontZ), at(sx, 0.9, 0).setX(sx * 0.23), 0.01, chrome))
    }
    add(tube(v(-0.21, 0.15, rearZ), v(0.21, 0.15, rearZ), 0.01, chrome), tube(v(-0.21, 0.15, frontZ), v(0.21, 0.15, frontZ), 0.01, chrome))
    const handle = v(0, back.top + 0.06, back.z - 0.1)
    for (const sx of [-1, 1]) add(tube(at(sx, 0, 1), handle.clone().setX(sx * 0.25), 0.009, chrome))
    add(tube(handle.clone().setX(-0.26), handle.clone().setX(0.26), 0.017, red))
    // castors: a fork and a black wheel each, the front right one on a swivel that won't sit still
    const castorWheels: ShopWheel[] = []
    let wonky: THREE.Group | null = null
    for (const [sx, z] of [
      [-1, rearZ],
      [1, rearZ],
      [-1, frontZ],
      [1, frontZ],
    ] as const) {
      const swivel = new THREE.Group()
      swivel.position.copy(castorAt(sx, z)).setY(0.15)
      for (const px of [-1, 1]) swivel.add(boxAt(0.004, 0.09, 0.03, chrome, v(px * 0.022, -0.05, -0.012)))
      const cw = wheel(0.06, { fat: 0.016, n: 0, tyre: black, rim: black, hub: chrome })
      cw.position.set(0, -0.09, -0.02)
      swivel.add(cw)
      add(swivel)
      castorWheels.push({ obj: cw, r: 0.06, direct: false })
      if (sx === 1 && z === frontZ) wonky = swivel
    }
    // the bodged drive: a crank on a pair of steel straps clamped to the front of the basket, a chain down to the castor
    const bb = fit.bb
    const strapFrom = [at(0, 1, 0.72), at(0, 1, 0.2)]
    for (const f of strapFrom) for (const sx of [-1, 1]) add(tube(f.clone().setX(sx * 0.08), bb.clone().setX(sx * 0.05), 0.009, std('#9aa3ad', 0.5, 0.3)))
    add(tube(bb.clone().setX(-0.07), bb.clone().setX(0.07), 0.02, std('#9aa3ad', 0.5, 0.3)))
    const crank = cranks(fit.crank, { arm: mats.black, ring: mats.metal }, 0.09, 0.09)
    crank.position.copy(bb)
    add(tube(bb.clone().add(v(-0.075, 0, 0)), castorAt(-1, frontZ).add(v(0.03, -0.0, -0.02)), 0.004, mats.black))
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    let clock = 0
    return {
      group: g,
      // the back castors, then the front: two pairs, but whatever hangs on a wheel wants one at each end
      wheels: [castorWheels[0]!, castorWheels[2]!, castorWheels[1]!, castorWheels[3]!],
      cranks: [crank],
      pedals,
      contacts: [rearZ - 0.02, frontZ - 0.02],
      saddle: fit.hip.clone().add(v(0, -0.06, 0)),
      bar: at(0, 1, 1),
      handRest: handle.clone(),
      petSeat: null,
      shadow: { z: (rearZ + frontZ) / 2, length: 1.4, width: 0.85 },
      update: (dt, s) => {
        clock += dt
        // the squeaky front castor shimmies from side to side while it rolls
        if (wonky) wonky.rotation.y = s.still || !(s.moving || s.preview) ? 0 : Math.sin(clock * 21) * 0.35 + Math.sin(clock * 7.3) * 0.12
        return 0
      },
    }
  },
}

const bigwheel: ShopRig = {
  fit: () => {
    const bb = v(0, 0.28, 0.42)
    return {
      hip: v(0, 0.25, -0.16),
      standHips: null,
      seated: { pelvis: -18, spine: [2, 2, 2], neck: 12, head: 10 },
      standing: { pelvis: -18, spine: [2, 2, 2], neck: 12, head: 10 },
      bb,
      crank: 0.1,
      q: 0.13,
      knee: v(0.4, 1, 0.15),
      footPitch: -55,
      hands: 'bars',
      grip: (_sh, sx) => v(sx * 0.3, 0.6, 0.2),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const red = plastic(look.bike.colour)
    const yellow = plastic(look.bike.trim)
    const blue = plastic(look.bike.spokes ?? '#2456c9')
    const tyreM = new THREE.MeshPhysicalMaterial({ color: '#1b1d22', roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.3 })
    const hub = fit.bb
    const R = 0.28
    // the big front wheel: a fat black plastic tyre on a blue moulded wheel with a yellow hubcap, the pedals on its hub
    const fw = wheel(R, { fat: 0.045, tyre: tyreM, plastic: { disc: blue, cap: yellow, spokes: 5 } })
    fw.position.copy(hub)
    add(fw)
    // the fork, a red plastic blade each side up to the head, and the low wide bars
    const head = v(0, 0.6, 0.32)
    for (const sx of [-1, 1]) add(tube(hub.clone().setX(sx * 0.075), head.clone().setX(sx * 0.05), 0.022, red, 0.026))
    add(boxAt(0.14, 0.06, 0.08, red, head))
    const bar = hoods[0]!.clone().add(hoods[1]!).multiplyScalar(0.5)
    add(tube(head, bar.clone().add(v(0, 0, -0.02)), 0.018, red))
    add(tube(hoods[0]!.clone().add(v(-0.02, 0, 0)), hoods[1]!.clone().add(v(0.02, 0, 0)), 0.016, red))
    for (const h of hoods) add(tube(h.clone().add(v(-Math.sign(h.x) * 0.02, 0, 0)), h.clone().add(v(Math.sign(h.x) * 0.06, 0, 0)), 0.024, blue))
    // the long low body back from the head, under the seat to the back axle: a moulded shape, extruded across
    const side = new THREE.Shape()
    side.moveTo(0.36, 0.56)
    side.bezierCurveTo(0.3, 0.46, 0.2, 0.2, 0.05, 0.14)
    side.lineTo(-0.5, 0.08)
    side.lineTo(-0.56, 0.14)
    side.lineTo(-0.5, 0.2)
    side.bezierCurveTo(-0.2, 0.22, 0.12, 0.28, 0.26, 0.6)
    side.closePath()
    const bodyGeo = new THREE.ExtrudeGeometry(side, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 16 })
    bodyGeo.translate(0, 0, -0.1)
    const body = new THREE.Mesh(bodyGeo, red)
    // the shape's x is along the bike and its z across: turn it so x runs along +Z
    body.rotation.y = -Math.PI / 2
    add(body)
    // the bucket seat, yellow, its back leaning back
    const seat = new THREE.Shape()
    seat.moveTo(-0.32, 0.12)
    seat.lineTo(0.0, 0.12)
    seat.lineTo(0.02, 0.17)
    seat.lineTo(-0.26, 0.17)
    seat.lineTo(-0.36, 0.5)
    seat.lineTo(-0.41, 0.49)
    seat.closePath()
    const seatGeo = new THREE.ExtrudeGeometry(seat, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 })
    seatGeo.translate(0, 0, -0.15)
    const seatM = new THREE.Mesh(seatGeo, yellow)
    seatM.rotation.y = -Math.PI / 2
    add(seatM)
    // the two little back wheels on their axle
    const rear = v(0, 0.1, -0.5)
    add(tube(rear.clone().setX(-0.27), rear.clone().setX(0.27), 0.012, mats.metal))
    const backs: ShopWheel[] = []
    for (const sx of [-1, 1]) {
      const w = wheel(0.1, { fat: 0.03, tyre: tyreM, plastic: { disc: tyreM, cap: yellow, spokes: 0 } })
      w.position.copy(rear).setX(sx * 0.25)
      add(w)
      backs.push({ obj: w, r: 0.1, direct: false })
    }
    const crank = cranks(fit.crank, { arm: red, ring: red }, null, 0.11)
    crank.position.copy(hub)
    const pedals = pedalPair(blue)
    add(crank, ...pedals)
    return {
      group: g,
      wheels: [backs[0]!, { obj: fw, r: R, direct: true }, backs[1]!],
      cranks: [crank],
      pedals,
      contacts: [rear.z, hub.z],
      saddle: v(0, 0.19, -0.16),
      bar,
      handRest: hoods[0]!.clone(),
      petSeat: null,
      shadow: { z: (rear.z + hub.z) / 2, length: 1.45, width: 0.8 },
      update: () => 0,
    }
  },
}

/** The shop bikes the rig seats the rider on its own way (the gold-plated one is the road bike, in gold). */
export const SHOP_RIGS: Readonly<Partial<Record<BikeLook['frame'], ShopRig>>> = { penny, tandem, bmx, cruiser, recumbent, unicycle, cart, bigwheel }

/** What the second shelf's bikes are built and seated with (shop-bikes-more.ts, shop-mounts.ts). */
export const kit = { v, deg, TAU, UP, tube, tubeGeo, curve, boxAt, std, plastic, hipToReach, bbToReach, wheel, cranks, seatFor, hoodOn, pedalPair, reachOut, ANKLE_DOWN, ANKLE_AHEAD, UPRIGHT, ROAD_SEATED, ROAD_STANDING, ROAD_BB, SEAT_ANGLE }
