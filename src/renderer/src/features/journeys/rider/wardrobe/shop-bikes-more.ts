import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BRAND } from '@core/pixel-road/palettes'
import type { BikeLook } from '@core/wardrobe'
import { kit, type ShopRig, type ShopWheel } from './shop-bikes'
import { soft } from './extras-3d/kit'

// The Hogbucks shop's second shelf in 3D, built the way shop-bikes.ts builds
// the first (a fit that seats the rider, then the bike built round them): an
// office chair on five castors whose gas lift bobs with each push of the
// feet, a ride-on mower with pedals in its footwell, a hoverboard whose rider
// pedals thin air over an underglow and a shimmer of heat haze, a bathtub on
// wheels full of foam with a rubber duck bobbing on its rim, and a rickshaw
// with Sir Loin waving from under its hood. The mower's stripe, the tub's
// bubbles and the rocket bike are extras-3d/bike-fx.ts; the horse and the war
// hog are shop-mounts.ts. Nothing here scales a bone, and nothing moves under
// Reduce Motion. What moves every frame uses scratch values, never new ones.

const { v, deg, TAU, tube, curve, boxAt, std, hipToReach, bbToReach, wheel, cranks, hoodOn, pedalPair, reachOut, ANKLE_DOWN, ANKLE_AHEAD, UPRIGHT, ROAD_SEATED, SEAT_ANGLE } = kit
type V3 = THREE.Vector3

const rounded = (w: number, h: number, d: number, r: number, m: THREE.Material, at: V3): THREE.Mesh => {
  const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m)
  o.position.copy(at)
  return o
}
const flat = (color: string, rough = 0.8) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true })

// ---------------- the office chair ----------------

/** How far the gas lift sinks at the push of each foot, m. */
const CHAIR_BOB = 0.014

const chair: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, 0.58, -0.04)
    // the feet push the road away in turn: planted ahead and pulled back under the seat, then lifted forward again
    const fwd = Math.min(0.56, 0.62 * leg)
    return {
      hip,
      standHips: null,
      seated: { pelvis: 4, spine: [2, 2, 2], neck: -4, head: -4 },
      standing: { pelvis: 4, spine: [2, 2, 2], neck: -4, head: -4 },
      bb: v(0, 0.06, 0.34),
      crank: 0.2,
      q: 0.14,
      knee: v(0.08, 0.45, 1),
      footPitch: 0,
      hands: 'bars',
      // on the armrests
      grip: (_sh, sx) => v(sx * 0.26, 0.7, 0.08),
      foot: (angle, sx, out) => {
        const u = ((angle % TAU) + TAU) % TAU
        if (u < Math.PI) {
          out.set(sx * 0.14, 0.004, fwd - (fwd - 0.12) * (u / Math.PI))
          return 0
        }
        const s = (u - Math.PI) / Math.PI
        out.set(sx * 0.14, 0.004 + 0.1 * Math.sin(Math.PI * s), 0.12 + (fwd - 0.12) * s)
        return -10 * Math.sin(Math.PI * s)
      },
    }
  },
  build: ({ look, mats }) => {
    const g = new THREE.Group()
    const fabric = std(look.bike.colour, 0.85, 0)
    const chrome = new THREE.MeshStandardMaterial({ color: look.bike.trim, roughness: 0.25, metalness: 0.6 })
    const black = std(look.bike.spokes ?? '#1b1d22', 0.6, 0.1)
    // the star base and the gas lift's sleeve stay on the road; the seat, its back and arms ride the piston
    const base = new THREE.Group()
    const seat = new THREE.Group()
    g.add(base, seat)
    const hub = v(0, 0.11, 0)
    const castorWheels: ShopWheel[] = []
    const ends: { z: number; w: ShopWheel }[] = []
    for (let i = 0; i < 5; i++) {
      // one leg straight back, the rest round from it
      const a = Math.PI + (i * TAU) / 5
      const tip = v(Math.sin(a) * 0.3, 0.085, Math.cos(a) * 0.3)
      base.add(tube(hub, tip, 0.022, chrome, 0.016))
      const fork = new THREE.Group()
      fork.position.copy(tip)
      fork.add(boxAt(0.05, 0.04, 0.03, black, v(0, -0.02, 0)))
      const w = wheel(0.032, { fat: 0.012, n: 0, tyre: black, rim: black, hub: chrome })
      w.position.set(0, -0.053, -0.012)
      fork.add(w)
      base.add(fork)
      ends.push({ z: tip.z, w: { obj: w, r: 0.032, direct: false } })
    }
    base.add(tube(hub.clone().setY(0.08), v(0, 0.34, 0), 0.03, mats.black))
    // rear first, then the front, then the rest: whatever hangs on a wheel finds one at each end
    ends.sort((p, q) => p.z - q.z)
    castorWheels.push(ends[0]!.w, ends[ends.length - 1]!.w, ...ends.slice(1, -1).map((e) => e.w))
    seat.add(tube(v(0, 0.3, 0), v(0, 0.43, 0), 0.019, chrome))
    seat.add(rounded(0.5, 0.075, 0.47, 0.03, fabric, v(0, 0.455, 0.01)))
    seat.add(boxAt(0.18, 0.03, 0.18, black, v(0, 0.41, 0)))
    // the back on its bar, leaning back a touch
    seat.add(tube(v(0, 0.42, -0.18), v(0, 0.62, -0.29), 0.018, black))
    const back = rounded(0.46, 0.56, 0.08, 0.035, fabric, v(0, 0.86, -0.3))
    back.rotation.x = -0.12
    seat.add(back)
    // the armrests
    for (const sx of [-1, 1]) {
      seat.add(tube(v(sx * 0.24, 0.47, -0.02), v(sx * 0.26, 0.66, 0.0), 0.012, black))
      seat.add(rounded(0.065, 0.035, 0.26, 0.012, black, v(sx * 0.26, 0.675, 0.04)))
    }
    // pedals nobody pedals: the rig puts them where the feet push
    const pedals = pedalPair(mats.black)
    for (const p of pedals) p.visible = false
    g.add(...pedals)
    return {
      group: g,
      wheels: castorWheels,
      cranks: [],
      pedals,
      contacts: [-0.3, 0.3],
      saddle: v(0, 0.495, 0),
      bar: v(0, 0.69, 0.16),
      handRest: v(0, 1.12, -0.33),
      petSeat: null,
      shadow: { z: 0, length: 0.85, width: 0.85 },
      update: (_dt, s) => {
        // the seat sinks a little at the push of each foot, and the base stays on the road
        const bob = s.still ? 0 : CHAIR_BOB * (0.5 - 0.5 * Math.cos(2 * s.crank))
        base.position.y = bob
        return -bob
      },
    }
  },
}

// ---------------- the ride-on mower ----------------

const mower: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, 0.72, -0.36)
    const crank = 0.13
    const bb = bbToReach(hip, v(0, -0.36, 1), crank, 0.95 * leg, ANKLE_AHEAD)
    return {
      hip,
      standHips: null,
      seated: { pelvis: -6, spine: [3, 3, 2], neck: 2, head: 0 },
      standing: { pelvis: -6, spine: [3, 3, 2], neck: 2, head: 0 },
      bb,
      crank,
      q: 0.11,
      knee: v(0.14, 1, 0.35),
      footPitch: -42,
      hands: 'bars',
      // both hands on the steering wheel
      grip: (_sh, sx) => v(sx * 0.14, 0.95, 0.06),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const green = std(look.bike.colour, 0.4, 0.15)
    const yellow = std(look.bike.trim, 0.45, 0.05)
    const dark = std('#2a2f3c', 0.7, 0.1)
    const seatM = std('#1b1d22', 0.75, 0)
    const tyre = new THREE.MeshStandardMaterial({ color: '#171a20', roughness: 0.9 })
    // the hood over the engine, its yellow stripe, grille and headlamps
    add(rounded(0.62, 0.32, 0.56, 0.08, green, v(0, 0.47, 0.6)))
    for (const sx of [-1, 1]) add(boxAt(0.012, 0.035, 0.46, yellow, v(sx * 0.311, 0.5, 0.6)))
    add(boxAt(0.44, 0.16, 0.02, dark, v(0, 0.46, 0.885)))
    for (const sx of [-1, 1]) add(new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), new THREE.MeshBasicMaterial({ color: '#fff4c8' })).translateX(sx * 0.19).translateY(0.56).translateZ(0.882))
    // the floor under the feet, the seat on its post with yellow piping, its high back, the fenders over the back wheels
    add(boxAt(0.6, 0.04, 0.72, dark, v(0, 0.3, 0.02)))
    add(tube(v(0, 0.3, -0.36), v(0, 0.58, -0.36), 0.03, dark))
    add(rounded(0.44, 0.08, 0.38, 0.03, seatM, v(0, 0.62, -0.38)))
    add(boxAt(0.45, 0.012, 0.39, yellow, v(0, 0.66, -0.38)))
    const back = rounded(0.42, 0.38, 0.07, 0.03, seatM, v(0, 0.86, -0.58))
    back.rotation.x = -0.18
    add(back)
    const rear = -0.42
    const front = 0.62
    for (const sx of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 24, 1, true, Math.PI * 0.95, Math.PI * 0.85), green)
      ;(f.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
      f.rotation.z = Math.PI / 2
      f.position.set(sx * 0.36, 0.24, rear)
      add(f)
    }
    // the cutting deck slung low between the wheels, its chute out of the right-hand side
    add(rounded(1.0, 0.12, 0.6, 0.04, std('#2f5a2c', 0.6, 0.2), v(0, 0.13, 0.14)))
    const chute = boxAt(0.14, 0.08, 0.2, dark, v(-0.56, 0.12, 0.16))
    chute.rotation.z = 0.35
    add(chute)
    // the steering column up out of the hood, and the wheel
    const wheelAt = v(0, 0.95, 0.06)
    add(tube(v(0, 0.6, 0.36), wheelAt.clone().add(v(0, -0.02, 0.03)), 0.022, dark))
    const steer = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.016, 8, 32), seatM)
    steer.position.copy(wheelAt)
    steer.rotation.x = -Math.PI / 2 + deg(38)
    add(steer)
    add(tube(wheelAt.clone().setX(-0.15), wheelAt.clone().setX(0.15), 0.008, seatM))
    // fat lawn tyres on yellow wheels
    const wheels: ShopWheel[] = []
    const make = (r: number, sx: number, z: number) => {
      const w = wheel(r, { fat: r * 0.3, tyre, plastic: { disc: yellow, cap: yellow, spokes: 0 } })
      w.position.set(sx * (r > 0.2 ? 0.37 : 0.3), r, z)
      add(w)
      return { obj: w, r, direct: false }
    }
    const rl = make(0.24, 1, rear)
    const fl = make(0.15, 1, front)
    const rr = make(0.24, -1, rear)
    const fr = make(0.15, -1, front)
    wheels.push(rl, fl, rr, fr)
    for (const z of [rear, front]) add(tube(v(-0.33, z === rear ? 0.24 : 0.15, z), v(0.33, z === rear ? 0.24 : 0.15, z), 0.015, dark))
    // the pedals in the footwell, on a crank on a bracket off the hood
    const bb = fit.bb
    add(tube(bb.clone().setX(-0.07), bb.clone().setX(0.07), 0.02, dark), tube(bb, v(0, 0.45, 0.33), 0.016, dark))
    const crank = cranks(fit.crank, { arm: mats.black, ring: mats.metal }, 0.07, 0.09)
    crank.position.copy(bb)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    return {
      group: g,
      wheels,
      cranks: [crank],
      pedals,
      contacts: [rear, front],
      saddle: v(0, 0.66, -0.38),
      bar: hoods[0]!.clone().add(hoods[1]!).multiplyScalar(0.5),
      handRest: v(0, 1.07, -0.62),
      petSeat: null,
      shadow: { z: 0.1, length: 1.65, width: 1.05 },
      update: () => 0,
    }
  },
}

// ---------------- the hoverboard ----------------

/** A stadium (a rectangle with round ends) `len` long and `w` wide, centred, for the deck and its glow. */
function stadium(len: number, w: number): THREE.Shape {
  const r = w / 2
  const h = len / 2 - r
  const s = new THREE.Shape()
  s.moveTo(-r, -h)
  s.lineTo(-r, h)
  s.absarc(0, h, r, Math.PI, 0, true)
  s.lineTo(r, -h)
  s.absarc(0, -h, r, 0, Math.PI, true)
  return s
}
/** The hoverboard's height off the road, and how far it bobs, m. */
const HOVER = { deck: 0.32, bob: 0.03 }

const hover: ShopRig = {
  fit: ({ leg }) => {
    // the legs pump round a crank that isn't there, as high over the deck as a road bike's are over the road
    const bb = v(0, 0.62, 0.02)
    const crank = 0.165
    const up = v(0, Math.sin(SEAT_ANGLE), -Math.cos(SEAT_ANGLE))
    return {
      hip: hipToReach(bb, up, crank, 0.965 * leg, ANKLE_DOWN),
      standHips: null,
      seated: ROAD_SEATED,
      standing: ROAD_SEATED,
      bb,
      crank,
      q: 0.11,
      knee: v(0.08, 0.1, 1),
      footPitch: 0,
      hands: 'bars',
      grip: reachOut(v(0, -0.78, 0.63), 0.92, 0.22),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const board = new THREE.Group()
    add(board)
    const deckM = new THREE.MeshStandardMaterial({ color: look.bike.colour, roughness: 0.35, metalness: 0.1 })
    const glow = new THREE.MeshBasicMaterial({ color: look.bike.trim })
    const post = std(look.bike.spokes ?? '#2a2f3c', 0.5, 0.3)
    // the deck: a stadium of board, grip on top, a strip of glow round its underside
    const deckGeo = new THREE.ExtrudeGeometry(stadium(1.26, 0.36), { depth: 0.04, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 16 })
    deckGeo.rotateX(-Math.PI / 2)
    const deck = new THREE.Mesh(deckGeo, deckM)
    deck.position.y = HOVER.deck
    board.add(deck)
    board.add(boxAt(0.26, 0.006, 0.92, std('#2a2f3c', 0.9, 0), v(0, HOVER.deck + 0.046, 0)))
    const rim = new THREE.Mesh(new THREE.ShapeGeometry(stadium(1.3, 0.4), 16), glow)
    rim.rotation.x = Math.PI / 2
    rim.position.y = HOVER.deck - 0.012
    board.add(rim)
    // two hover pads underneath, glowing where they push on nothing
    for (const z of [-0.38, 0.38]) {
      board.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.035, 24), std('#2a2f3c', 0.5, 0.4)).translateY(HOVER.deck - 0.03).translateZ(z))
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.085, 24), glow)
      pad.rotation.x = Math.PI / 2
      pad.position.set(0, HOVER.deck - 0.049, z)
      board.add(pad)
    }
    // the seat post and the T-bar up off the deck
    const saddle = fit.hip.clone().add(v(0, -0.1, -0.06))
    board.add(tube(v(0, HOVER.deck + 0.04, -0.2), saddle.clone().add(v(0, -0.02, 0)), 0.016, post))
    board.add(boxAt(0.13, 0.04, 0.26, mats.black, saddle.clone().add(v(0, 0, 0.02))))
    const bar = hoods[0]!.clone().add(hoods[1]!).multiplyScalar(0.5)
    board.add(tube(v(0, HOVER.deck + 0.04, 0.5), bar.clone().add(v(0, -0.02, 0.02)), 0.018, post))
    board.add(tube(hoodOn(hoods, -1).clone().add(v(-0.02, 0, 0)), hoodOn(hoods, 1).clone().add(v(0.02, 0, 0)), 0.014, mats.black))
    for (const h of hoods) board.add(tube(h.clone().add(v(-Math.sign(h.x) * 0.03, 0, 0)), h.clone().add(v(Math.sign(h.x) * 0.06, 0, 0)), 0.02, mats.black))
    // the underglow on the road under it, which doesn't bob with it, and a shimmer of heat haze between them
    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 1.7),
      new THREE.MeshBasicMaterial({ color: look.bike.trim, map: soft(), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    pool.rotation.x = -Math.PI / 2
    pool.position.y = 0.012
    const haze: THREE.Sprite[] = []
    const hazeM = new THREE.SpriteMaterial({ map: soft(), color: '#fff3dc', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false })
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(hazeM.clone())
      s.scale.setScalar(0.22)
      haze.push(s)
    }
    const under = new THREE.Group()
    under.add(pool, ...haze)
    add(under)
    // pedals nobody has: the rig puts them where the feet go round
    const pedals = pedalPair(mats.black)
    for (const p of pedals) p.visible = false
    add(...pedals)
    let clock = 0
    const layHaze = () => {
      haze.forEach((s, i) => {
        const age = (clock * 0.55 + i / haze.length) % 1
        const z = (i % 2 ? 0.38 : -0.38) + Math.sin(clock * 2.3 + i * 1.7) * 0.06
        s.position.set(Math.sin(clock * 1.7 + i) * 0.08, 0.03 + age * (HOVER.deck - 0.08), z)
        ;(s.material as THREE.SpriteMaterial).opacity = 0.16 * Math.sin(Math.PI * age)
        s.scale.setScalar(0.18 + age * 0.12)
      })
    }
    layHaze()
    return {
      group: g,
      wheels: [],
      cranks: [],
      pedals,
      contacts: [-0.6, 0.6],
      saddle: saddle.clone().add(v(0, 0.02, 0.02)),
      bar,
      handRest: saddle.clone().add(v(0, 0.07, 0.03)),
      petSeat: null,
      shadow: { z: 0, length: 1.3, width: 0.5 },
      update: (dt, s) => {
        if (s.still) return 0
        clock += dt
        // it floats up and down, the rider and all; the glow on the road stays where it is, brighter as it comes down
        const lift = HOVER.bob * Math.sin(clock * 2.2)
        under.position.y = -lift
        ;(pool.material as THREE.MeshBasicMaterial).opacity = 0.5 - lift * 3
        layHaze()
        return lift
      },
    }
  },
}

// ---------------- the bathtub on wheels ----------------

const tub: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, 0.42, -0.3)
    const crank = 0.12
    const bb = bbToReach(hip, v(0, 0.42, 1), crank, 0.92 * leg, ANKLE_AHEAD)
    // sat up in the bath, leaning back a little against its end, the foam up to the chest
    const pose = { pelvis: -12, spine: [0, 0, 0] as const, neck: 8, head: 6 }
    return {
      hip,
      standHips: null,
      seated: pose,
      standing: pose,
      bb,
      crank,
      q: 0.12,
      knee: v(0.14, 1, 0.2),
      footPitch: -62,
      hands: 'bars',
      // on the rim
      grip: (_sh, sx) => v(sx * 0.36, 0.74, -0.1),
    }
  },
  build: ({ look, fit, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const enamel = new THREE.MeshStandardMaterial({ color: look.bike.colour, roughness: 0.22, metalness: 0.05, side: THREE.DoubleSide })
    const gold = new THREE.MeshStandardMaterial({ color: look.bike.trim, roughness: 0.3, metalness: 0.6 })
    const chrome = new THREE.MeshStandardMaterial({ color: look.bike.spokes ?? '#c9ccd1', roughness: 0.22, metalness: 0.6 })
    const RIM = 0.72
    const RX = 0.38
    const RZ = 0.82
    // the bowl, its rolled rim
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 16, 0, TAU, Math.PI / 2, Math.PI / 2), enamel)
    bowl.scale.set(RX, 0.42, RZ)
    bowl.position.y = RIM
    add(bowl)
    const ring: V3[] = []
    for (let i = 0; i < 48; i++) ring.push(v(Math.cos((i / 48) * TAU) * RX, RIM, Math.sin((i / 48) * TAU) * RZ))
    add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring, true), 96, 0.03, 8, true), enamel))
    // the foam: a white surface just under the rim, heaped with bubbles that heave a little
    const surf = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({ color: '#f6fbff', roughness: 0.95 }))
    surf.rotation.x = -Math.PI / 2
    surf.scale.set(RX * 0.96, RZ * 0.96, 1)
    surf.position.y = RIM - 0.07
    add(surf)
    const N = 64
    const foam = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, emissive: '#cfe6f7', emissiveIntensity: 0.15 }), N)
    const spots: { x: number; z: number; r: number; p: number }[] = []
    for (let i = 0; i < N; i++) {
      // round the edge and heaped round the rider's middle
      const a = (i / N) * TAU * 3.1
      const k = i % 3 === 0 ? 0.25 + ((i * 37) % 10) / 30 : 0.7 + ((i * 53) % 10) / 40
      spots.push({ x: Math.cos(a) * RX * k, z: Math.sin(a) * RZ * k * 0.92, r: 0.05 + ((i * 29) % 7) / 110, p: i * 1.37 })
    }
    const mtx = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const pos = v()
    const scl = v()
    const heave = (t: number) => {
      spots.forEach((s, i) => {
        mtx.compose(pos.set(s.x, RIM - 0.07 + s.r * 0.5 + Math.sin(t * 1.3 + s.p) * 0.006, s.z), q, scl.setScalar(s.r))
        foam.setMatrixAt(i, mtx)
      })
      foam.instanceMatrix.needsUpdate = true
    }
    heave(0)
    add(foam)
    // claw feet in gold, little wheels under them
    const wheels: ShopWheel[] = []
    const feet: [number, number][] = [
      [1, -0.58],
      [1, 0.58],
      [-1, -0.58],
      [-1, 0.58],
    ]
    for (const [sx, z] of feet) {
      // where the bowl's underside is over the foot, then a short gold leg down to a lion's paw on the axle
      const y = RIM - 0.42 * Math.sqrt(Math.max(0, 1 - (z / RZ) ** 2 - (0.2 / RX) ** 2))
      add(tube(v(sx * 0.2, y + 0.04, z), v(sx * 0.27, 0.2, z), 0.03, gold, 0.045))
      add(new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), gold).translateX(sx * 0.27).translateY(0.19).translateZ(z))
      const w = wheel(0.13, { fat: 0.025, n: 12, spokes: look.bike.spokes ?? '#c9ccd1', rim: chrome, hub: chrome })
      w.position.set(sx * 0.33, 0.13, z)
      add(w)
      wheels.push({ obj: w, r: 0.13, direct: false })
    }
    // the taps at the back end
    add(tube(v(0, RIM, -0.84), v(0, RIM + 0.12, -0.84), 0.016, chrome), tube(v(0, RIM + 0.12, -0.84), v(0, RIM + 0.1, -0.74), 0.014, chrome))
    for (const sx of [-1, 1]) add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 12), chrome).translateX(sx * 0.09).translateY(RIM + 0.05).translateZ(-0.82))
    // the crank on a bar bolted across the tub, the legs up out of the foam to it
    const bb = fit.bb
    add(tube(v(-RX - 0.02, RIM + 0.02, bb.z), v(RX + 0.02, RIM + 0.02, bb.z), 0.016, chrome), tube(v(0, RIM + 0.02, bb.z), bb, 0.016, chrome))
    const crank = cranks(fit.crank, { arm: chrome, ring: chrome }, null, 0.1)
    crank.position.copy(bb)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    // the rubber duck on the rim at the back
    const duck = new THREE.Group()
    const duckY = std('#ffd23a', 0.35, 0)
    duck.add(new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), duckY).translateY(0.04))
    duck.children[0]!.scale.set(1, 0.8, 1.25)
    duck.add(new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), duckY).translateY(0.09).translateZ(0.035))
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.035, 8), std('#ec7a1c', 0.4, 0))
    beak.rotation.x = Math.PI / 2
    beak.position.set(0, 0.085, 0.078)
    duck.add(beak)
    for (const sx of [-1, 1]) duck.add(new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 6), std('#1b1d22')).translateX(sx * 0.018).translateY(0.1).translateZ(0.062))
    const duckAt = v(0.24, RIM + 0.02, -0.6)
    duck.position.copy(duckAt)
    duck.rotation.y = 0.5
    add(duck)
    let clock = 0
    return {
      group: g,
      wheels,
      cranks: [crank],
      pedals,
      contacts: [-0.58, 0.58],
      saddle: fit.hip.clone().add(v(0, -0.08, 0)),
      bar: v(0, RIM + 0.02, bb.z),
      handRest: v(0, RIM + 0.06, -0.8),
      petSeat: null,
      shadow: { z: 0, length: 1.85, width: 0.95 },
      update: (dt, s) => {
        if (s.still) return 0
        clock += dt
        // the duck bobs and rocks on the rim, harder over the bumps of riding; the foam heaves
        const k = s.moving || s.preview ? 1 : 0.35
        duck.position.y = duckAt.y + Math.abs(Math.sin(clock * 3.1)) * 0.02 * k
        duck.rotation.z = Math.sin(clock * 2.3) * 0.22 * k
        duck.rotation.x = Math.sin(clock * 1.7) * 0.1 * k
        heave(clock)
        return 0
      },
    }
  },
}

// ---------------- the rickshaw, with Sir Loin in the back ----------------

/**
 * Sir Loin, from the approved mockups (hogbucks-mockup/scene3d/hog.ts): the brand's hog in his own colours only (Hog,
 * Hog Shade, Tusk), a cap in the accent with the track's red and white stripes, a monocle; sat down, his legs out in
 * front. The only pink thing. Also the hitchhiker of a watcher's dare (moments-3d.ts, dares-3d.ts), sat on the rack.
 */
export function sirLoin(): { root: THREE.Group; wave: THREE.Group; rest: THREE.Group } {
  const skin = flat(BRAND.hog)
  const shade = flat(BRAND.hogShade)
  const ink = std(BRAND.night, 0.4, 0)
  const root = new THREE.Group()
  const body = new THREE.Group()
  body.position.y = 0.28
  root.add(body)
  const ico = (r: number, m: THREE.Material, at: [number, number, number], s: [number, number, number], d = 2) => {
    const o = new THREE.Mesh(new THREE.IcosahedronGeometry(r, d), m)
    o.position.set(...at)
    o.scale.set(...s)
    return o
  }
  body.add(ico(1, skin, [0, 0.2, 0], [0.24, 0.27, 0.22]))
  const head = new THREE.Group()
  head.position.set(0, 0.52, 0.02)
  head.add(ico(1, skin, [0, 0, 0], [0.2, 0.18, 0.18]))
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 14), shade)
  snout.rotation.x = Math.PI / 2
  snout.position.set(0, -0.03, 0.19)
  head.add(snout)
  for (const sx of [-1, 1]) {
    head.add(ico(0.014, ink, [sx * 0.028, -0.03, 0.227], [1, 1.3, 0.5], 1))
    head.add(ico(0.022, ink, [sx * 0.08, 0.05, 0.155], [1, 1.2, 0.6], 1))
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 3), shade)
    ear.position.set(sx * 0.12, 0.15, -0.02)
    ear.rotation.set(-0.3, 0, -sx * 0.5)
    ear.scale.set(1, 1, 0.45)
    head.add(ear)
    head.add(curve([v(sx * 0.1, -0.08, 0.13), v(sx * 0.13, -0.03, 0.15), v(sx * 0.14, 0.02, 0.13)], 0.012, std(BRAND.tusk, 0.4, 0), 8))
  }
  // the cap in the accent, its peak, the red and white stripes; the monocle and its cord
  const cap = new THREE.Group()
  const blue = std(BRAND.azure, 0.6, 0)
  cap.add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 8, 0, TAU, 0, Math.PI * 0.45), blue))
  const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.015, 16, 1, false, -Math.PI / 2, Math.PI), blue)
  peak.position.set(0, 0.03, 0.13)
  peak.rotation.x = 0.15
  peak.scale.set(1, 1, 1.1)
  cap.add(peak)
  for (const [c, y] of [
    [BRAND.sprinter, 0.07],
    ['#f4f4f0', 0.1],
  ] as const) {
    const s = new THREE.Mesh(new THREE.TorusGeometry(0.17 - y * 0.25, 0.012, 6, 20), std(c, 0.6, 0))
    s.position.y = y
    s.rotation.x = Math.PI / 2
    cap.add(s)
  }
  cap.position.set(0, 0.07, -0.01)
  cap.rotation.set(-0.1, 0.25, 0)
  head.add(cap)
  head.add(new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.006, 6, 16), std('#f4f1e6', 0.3, 0.45)).translateX(-0.08).translateY(0.05).translateZ(0.172))
  head.add(curve([v(-0.08, 0.016, 0.17), v(-0.1, -0.1, 0.16), v(-0.12, -0.2, 0.1)], 0.003, ink, 8))
  body.add(head)
  // the arms: one waving at the crowds, one along the cab's side
  const arm = (sx: number) => {
    const a = new THREE.Group()
    a.position.set(sx * 0.21, 0.33, 0.02)
    a.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 4, 8), skin).translateY(-0.1))
    a.add(ico(0.055, shade, [0, -0.2, 0], [1, 0.8, 1], 1))
    body.add(a)
    return a
  }
  const wave = arm(1)
  const rest = arm(-1)
  rest.rotation.set(-0.5, 0, -0.35)
  // sat down: the legs out in front
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group()
    leg.position.set(sx * 0.1, 0.05, 0)
    leg.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.12, 4, 8), skin).translateY(-0.1))
    leg.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.05, 8), std('#2b2522', 0.6, 0)).translateY(-0.2).translateZ(0.01))
    leg.rotation.x = -1.35
    body.add(leg)
  }
  return { root, wave, rest }
}

const rickshaw: ShopRig = {
  fit: ({ leg }) => {
    const bb = v(0, 0.27, 0)
    const crank = 0.17
    return {
      hip: hipToReach(bb, v(0, Math.sin(deg(70)), -Math.cos(deg(70))), crank, 0.955 * leg, ANKLE_DOWN),
      standHips: null,
      seated: UPRIGHT,
      standing: UPRIGHT,
      bb,
      crank,
      q: 0.11,
      knee: v(0.1, 0.1, 1),
      footPitch: 0,
      hands: 'bars',
      grip: reachOut(v(0, -0.8, 0.6), 0.86, 0.28),
    }
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => g.add(...o)
    const R = 0.33
    const bb = fit.bb
    const body = std(look.bike.colour, 0.45, 0.1)
    const trim = std('#f2c230', 0.4, 0.3)
    const canvas = new THREE.MeshStandardMaterial({ color: look.bike.trim, roughness: 0.9, side: THREE.DoubleSide })
    // the puller's bike: seat tube, top tube, down tube, head tube, fork and the front wheel
    const front = v(0, R, 0.66)
    const htTop = v(0, 0.8, 0.46)
    const htBot = v(0, 0.66, 0.5)
    const stTop = bb.clone().add(v(0, 0.5, -0.18))
    const saddle = fit.hip.clone().add(v(0, -0.1, -0.05))
    add(tube(bb, stTop, 0.019, mats.frame), tube(stTop, htTop, 0.018, mats.frame), tube(bb, htBot, 0.021, mats.frame), tube(htTop.clone().add(v(0, 0.03, -0.01)), htBot, 0.024, mats.frame))
    add(tube(stTop, saddle.clone().add(v(0, -0.03, 0)), 0.013, mats.metal))
    add(boxAt(0.2, 0.05, 0.24, std('#5a3a1e', 0.7, 0), saddle.clone().add(v(0, 0.01, 0.02))))
    for (const sx of [-1, 1]) add(tube(htBot.clone().setX(sx * 0.04), front.clone().setX(sx * 0.055), 0.014, mats.frame))
    // the bars, swept back to the grips
    const clamp = v(0, hoods[0]!.y + 0.02, hoods[0]!.z + 0.18)
    add(tube(htTop, clamp, 0.016, mats.metal))
    for (const sx of [-1, 1]) {
      const h = hoodOn(hoods, sx)
      add(curve([clamp.clone(), v(sx * 0.14, clamp.y + 0.03, clamp.z + 0.02), v(sx * 0.27, h.y + 0.02, h.z + 0.09), h.clone().add(v(0, 0, 0.02))], 0.012, mats.metal, 24))
      add(tube(h.clone().add(v(0, 0, 0.05)), h.clone().add(v(sx * 0.01, -0.005, -0.06)), 0.017, mats.black))
    }
    const fw = wheel(R, { fat: 0.02, n: 28, rim: mats.metal })
    fw.position.copy(front)
    add(fw)
    // the frame back under the cab to its axle, the chain down to it, and the two back wheels
    const axle = v(0, R, -1.0)
    add(tube(bb, v(0, 0.42, -0.6), 0.02, mats.frame))
    for (const sx of [-1, 1]) add(tube(v(0, 0.42, -0.6), v(sx * 0.32, 0.42, -0.66), 0.018, mats.frame), tube(v(sx * 0.32, 0.42, -0.66), axle.clone().setX(sx * 0.42), 0.018, mats.frame))
    add(tube(axle.clone().setX(-0.5), axle.clone().setX(0.5), 0.016, mats.metal))
    add(tube(bb.clone().setX(-0.075), axle.clone().setX(-0.075), 0.005, mats.black))
    const backs: ShopWheel[] = []
    for (const sx of [1, -1]) {
      const w = wheel(R, { fat: 0.02, n: 28, rim: mats.metal })
      w.position.copy(axle).setX(sx * 0.52)
      add(w)
      backs.push({ obj: w, r: R, direct: false })
    }
    // the cab: the footboard, the bench in its box, a cushion, the back, the arms, a gold line round it
    add(boxAt(0.72, 0.03, 0.3, std('#2a2f3c', 0.8, 0.1), v(0, 0.42, -0.66)))
    add(boxAt(0.84, 0.32, 0.46, body, v(0, 0.58, -1.0)))
    add(boxAt(0.86, 0.02, 0.48, trim, v(0, 0.745, -1.0)))
    add(rounded(0.78, 0.07, 0.42, 0.025, std('#7a2a1e', 0.85, 0), v(0, 0.78, -1.0)))
    add(boxAt(0.84, 0.44, 0.06, body, v(0, 0.98, -1.25)))
    for (const sx of [-1, 1]) add(boxAt(0.05, 0.2, 0.44, body, v(sx * 0.42, 0.86, -1.0)))
    // the hood over him, open to the front: canvas on a frame of bows
    const C = v(0, 1.06, -1.04)
    const HR = 0.53
    const arc = (x: number, a0: number, a1: number, n = 14): V3[] => {
      const out: V3[] = []
      for (let i = 0; i <= n; i++) {
        const a = a0 + ((a1 - a0) * i) / n
        out.push(v(x, C.y + Math.sin(a) * HR, C.z + Math.cos(a) * HR))
      }
      return out
    }
    const A0 = deg(205)
    const A1 = deg(68)
    const hoodGeo = new THREE.BufferGeometry()
    const left = arc(-0.45, A0, A1, 16)
    const right = arc(0.45, A0, A1, 16)
    const verts: number[] = []
    for (let i = 0; i < left.length; i++) verts.push(left[i]!.x, left[i]!.y, left[i]!.z, right[i]!.x, right[i]!.y, right[i]!.z)
    const idx: number[] = []
    for (let i = 0; i < left.length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    hoodGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    hoodGeo.setIndex(idx)
    hoodGeo.computeVertexNormals()
    add(new THREE.Mesh(hoodGeo, canvas))
    for (const x of [-0.46, 0, 0.46]) add(curve(arc(x, A0, A1), 0.012, mats.black, 24))
    for (const sx of [-1, 1]) add(tube(left[0]!.clone().setX(sx * 0.45), v(sx * 0.42, 0.9, -1.2), 0.012, mats.black))
    // Sir Loin, sat on the bench, waving
    const hog = sirLoin()
    hog.root.scale.setScalar(0.92)
    hog.root.position.set(0, 0.56, -1.0)
    add(hog.root)
    const crank = cranks(fit.crank, { arm: mats.metal, ring: mats.metal }, 0.09, 0.09)
    crank.position.copy(bb)
    const pedals = pedalPair(mats.black)
    add(crank, ...pedals)
    let clock = 0
    let up = 0
    const resting = { x: -0.4, z: 0.3 }
    hog.wave.rotation.set(resting.x, 0, resting.z)
    return {
      group: g,
      wheels: [backs[0]!, { obj: fw, r: R, direct: false }, backs[1]!],
      cranks: [crank],
      pedals,
      contacts: [axle.z, front.z],
      saddle: saddle.clone().add(v(0, 0.035, 0.02)),
      bar: clamp,
      handRest: saddle.clone().add(v(0, 0.08, 0.03)),
      petSeat: null,
      shadow: { z: -0.2, length: 2.25, width: 1.3 },
      update: (dt, s) => {
        // his arm up and waving while it rolls (and on show), at rest at a stop; held as it is under Reduce Motion
        if (s.still) return 0
        clock += dt
        up += ((s.moving || s.preview ? 1 : 0) - up) * Math.min(1, dt * 3)
        hog.wave.rotation.z = resting.z + (2.35 - resting.z + Math.sin(clock * 5.5) * 0.32) * up
        hog.wave.rotation.x = resting.x * (1 - up) - 0.25 * up
        return 0
      },
    }
  },
}


/** The second shelf's bikes the rig seats the rider on its own way (the horse and the war hog are shop-mounts.ts). */
export const MORE_SHOP_RIGS: Readonly<Partial<Record<BikeLook['frame'], ShopRig>>> = { chair, mower, hover, tub, rickshaw }
