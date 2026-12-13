import * as THREE from 'three'
import type { BikeLook } from '@core/wardrobe'
import { kit, type ShopFit, type ShopRig } from './shop-bikes'

// The Hogbucks shop's mounts in 3D: a horse and a war hog the rider sits
// astride instead of a bike, low-poly from primitives on a four-legged
// skeleton with a procedural gallop, after the approved mockups' wild boar
// (hogbucks-mockup/scene3d/hog.ts): legs that swing and fold in a rotary
// gallop, a body that bobs and pitches with it, the head nodding against it.
// A stride for every turn of the cranks; at a stop they stand. The rider's
// feet are in stirrups (the fit's `foot`), the hands on the reins. The horse's
// mane and tail stream in the wind of riding; the war hog is the boar in
// brown (never pink: only Sir Loin is), in armour plates under red banners.
// The legs hang from the mount's root, which stays on the road while the body
// bobs over them; the rider rides the body (the update's lift). Nothing moves
// under Reduce Motion but the stride itself, which is the pedalling; nothing
// here scales a bone, and what moves every frame uses scratch values.

const { v, deg, TAU, UP, tube, curve, boxAt, std } = kit
type V3 = THREE.Vector3

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const flat = (color: string, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true })
export function ico(m: THREE.Material, at: [number, number, number], s: [number, number, number], detail = 1): THREE.Mesh {
  const o = new THREE.Mesh(new THREE.IcosahedronGeometry(1, detail), m)
  o.position.set(...at)
  o.scale.set(...s)
  return o
}

interface Leg {
  hip: THREE.Group
  knee: THREE.Group
  /** Where in the stride it is, a share of a turn. */
  off: number
  /** Which way its lower joint folds: forward for a knee, back for a hock. */
  fold: number
}

/** Four legs, a body and a head on a neck, galloping a stride a turn of the cranks (the mockup's `Quad`). */
export class Quad {
  readonly root = new THREE.Group()
  readonly body = new THREE.Group()
  readonly neck = new THREE.Group()
  readonly head = new THREE.Group()
  readonly tail = new THREE.Group()
  readonly ears: THREE.Object3D[] = []
  readonly legs: Leg[] = []
  /** How much of a gallop it's in, eased: 0 standing, 1 galloping. */
  private going = 0
  constructor(
    readonly bodyY: number,
    private readonly neckRest: number,
    private readonly bounce: number,
  ) {
    this.root.add(this.body)
    this.body.position.y = bodyY
    this.body.add(this.neck)
    this.neck.add(this.head)
    this.body.add(this.tail)
  }
  /** A leg from `at` (on the root, which stays on the road): an upper and a lower bone and a hoof, `len` each. */
  addLeg(at: [number, number, number], off: number, fold: number, len: [number, number], r: [number, number], fur: THREE.Material, hoof: THREE.Material): void {
    const hip = new THREE.Group()
    hip.position.set(...at)
    hip.add(tube(v(0, 0.04, 0), v(0, -len[0], 0), r[0], fur, r[0] * 0.75, 7))
    const knee = new THREE.Group()
    knee.position.set(0, -len[0], 0)
    knee.add(tube(v(0, 0.01, 0), v(0, -len[1], 0), r[1], fur, r[1] * 0.85, 7))
    const h = new THREE.Mesh(new THREE.CylinderGeometry(r[1] * 1.05, r[1] * 1.3, r[1] * 1.4, 7), hoof)
    h.position.y = -len[1] - r[1] * 0.5
    knee.add(h)
    hip.add(knee)
    this.root.add(hip)
    this.legs.push({ hip, knee, off, fold })
  }
  /**
   * Poses it `u` of the way through a stride (0 to 1), `going` or standing, `dt` s on; returns how far the body is up
   * off its rest, m (in the root's own units).
   */
  pose(u: number, going: boolean, dt: number, still: boolean): number {
    this.going += ((going ? 1 : 0) - this.going) * Math.min(1, dt * 4)
    const k = this.going
    const P = u * TAU
    for (const l of this.legs) {
      const th = P + l.off * TAU
      l.hip.rotation.x = 0.6 * k * Math.sin(th)
      l.knee.rotation.x = l.fold * k * Math.max(0, -Math.cos(th)) * 1.1
    }
    // the body bounds and pitches through the stride, the head nods against it (both held under Reduce Motion)
    const bob = still ? 0 : k * this.bounce * (0.5 + 0.5 * Math.sin(P + 1.2))
    this.body.position.y = this.bodyY + bob
    this.body.rotation.x = still ? 0 : k * 0.05 * Math.sin(P)
    this.neck.rotation.x = this.neckRest + (still ? 0 : k * 0.1 * Math.sin(P + 2))
    for (let i = 0; i < this.ears.length; i++) this.ears[i]!.rotation.x = -0.2 - (still ? 0 : k * 0.25 * (0.5 + 0.5 * Math.sin(P - 1 + i * 0.4)))
    return bob
  }
}

/** A rein from a hand to the bit, laid each frame: a unit rod turned and stretched along the way (a mesh, never a bone). */
function rein(m: THREE.Material): { obj: THREE.Mesh; lay: (a: V3, b: V3) => void } {
  const geo = new THREE.CylinderGeometry(0.006, 0.006, 1, 5)
  geo.translate(0, 0.5, 0)
  const obj = new THREE.Mesh(geo, m)
  const d = v()
  return {
    obj,
    lay: (a, b) => {
      d.copy(b).sub(a)
      const len = Math.max(1e-4, d.length())
      obj.position.copy(a)
      obj.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len))
      obj.scale.set(1, len, 1)
    },
  }
}

/** A stirrup iron (a pedal mesh: the rig sets where it is and its tilt): a tread under the ball of the foot, an arch over it. */
function stirrup(m: THREE.Material): THREE.Mesh {
  const tread = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.06), m)
  const arch = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.007, 6, 16, Math.PI), m)
  arch.position.y = 0.006
  tread.add(arch)
  return tread
}

/** How a rider sits a mount: the hips over its saddle, feet in stirrups out round its barrel, hands on the reins. */
function mountFit(o: { hip: V3; stirrupX: number; drop: number; reins: V3 }): ShopFit {
  const seat = { pelvis: 14, spine: [4, 3, 2] as const, neck: -10, head: -8 }
  return {
    hip: o.hip.clone(),
    standHips: null,
    seated: seat,
    standing: seat,
    bb: o.hip.clone().add(v(0, -o.drop, 0.1)),
    crank: 0.01,
    q: o.stirrupX,
    knee: v(1, -0.15, 0.75),
    footPitch: 0,
    hands: 'bars',
    grip: (_sh, sx) => o.reins.clone().setX(sx * 0.1),
    foot: (_angle, sx, out) => {
      out.set(sx * o.stirrupX, o.hip.y - o.drop, o.hip.z + 0.1)
      return 4
    },
  }
}

// ---------------- the horse ----------------

/** The horse's measures, m: the barrel's middle, the saddle's seat on it, how far the body bounds in a stride. */
const HORSE = { bodyY: 1.03, seat: 0.29, bounce: 0.045 }

const horse: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, HORSE.bodyY + HORSE.seat + 0.1, -0.05)
    return mountFit({ hip, stirrupX: 0.3, drop: Math.min(0.66, 0.74 * leg), reins: v(0, hip.y + 0.24, hip.z + 0.42) })
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const q = new Quad(HORSE.bodyY, 0.15, HORSE.bounce)
    g.add(q.root)
    const coat = flat(look.bike.colour)
    const dark = flat(new THREE.Color(look.bike.colour).multiplyScalar(0.7).getStyle())
    const mane = flat(look.bike.trim)
    const hoof = std('#2a2420', 0.6, 0)
    const cream = flat('#f4f1e6')
    const leather = std('#5a3a1e', 0.7, 0)
    const cloth = std(look.bike.spokes ?? '#1f6f8b', 0.85, 0)
    // the legs on the road, galloping a rotary gallop: the near fore last, the knees forward and the hocks back
    const len: [number, number] = [0.42, 0.4]
    q.addLeg([0.13, 0.86, 0.48], 0.45, 1, len, [0.065, 0.035], coat, hoof)
    q.addLeg([-0.13, 0.86, 0.48], 0.55, 1, len, [0.065, 0.035], coat, hoof)
    q.addLeg([0.14, 0.88, -0.5], 0.1, -1, len, [0.075, 0.035], coat, hoof)
    q.addLeg([-0.14, 0.88, -0.5], 0.0, -1, len, [0.075, 0.035], coat, hoof)
    // the barrel, the chest and the quarters
    q.body.add(ico(coat, [0, 0, 0], [0.25, 0.27, 0.6], 2), ico(coat, [0, 0.04, 0.45], [0.24, 0.3, 0.28], 2), ico(coat, [0, 0.04, -0.48], [0.26, 0.28, 0.3], 2))
    // the neck up and forward, the head down to the muzzle: ears, eyes, the blaze, nostrils
    q.neck.position.set(0, 0.16, 0.6)
    q.neck.add(tube(v(0, -0.06, -0.04), v(0, 0.4, 0.3), 0.17, coat, 0.11, 10))
    q.head.position.set(0, 0.42, 0.32)
    q.head.add(ico(coat, [0, 0.02, 0.02], [0.12, 0.13, 0.15]))
    q.head.add(tube(v(0, 0, 0.04), v(0, -0.26, 0.4), 0.11, coat, 0.075, 10))
    q.head.add(tube(v(0, 0.05, 0.17), v(0, -0.22, 0.48), 0.035, cream, 0.03, 6))
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 4), coat)
      ear.position.set(sx * 0.06, 0.15, -0.02)
      q.head.add(ear)
      q.ears.push(ear)
      q.head.add(new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), std('#120c0a', 0.3)).translateX(sx * 0.105).translateY(0.01).translateZ(0.07))
      q.head.add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), dark).translateX(sx * 0.04).translateY(-0.24).translateZ(0.43))
    }
    // the bridle, and the bit the reins run to
    for (const sx of [-1, 1]) q.head.add(tube(v(sx * 0.1, 0.13, 0.02), v(sx * 0.1, -0.17, 0.3), 0.012, leather))
    const bit = new THREE.Object3D()
    bit.position.set(0, -0.19, 0.33)
    q.head.add(bit)
    // the mane along the neck's crest, and the tail: they hang at a stop and stream back in the wind of riding
    // (a dark crest along the top of the neck, the strands from it)
    const crest = (t: number) => v(0, mix(0.06, 0.48, t), mix(-0.18, 0.2, t))
    q.neck.add(curve([crest(-0.05), crest(0.5), crest(1.02)], 0.04, mane, 16))
    const strands: THREE.Group[] = []
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Group()
      s.position.copy(crest(i / 9))
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 4), mane)
      cone.geometry.translate(0, -0.13, 0)
      cone.scale.set(1, 1, 0.4)
      s.add(cone)
      q.neck.add(s)
      strands.push(s)
    }
    const forelock = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.14, 4), mane)
    forelock.position.set(0, 0.1, 0.12)
    forelock.rotation.x = 2.4
    q.head.add(forelock)
    q.tail.position.set(0, 0.16, -0.74)
    const tail: THREE.Group[] = []
    let parent: THREE.Object3D = q.tail
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group()
      if (i) seg.position.y = -0.2
      seg.add(tube(v(0, 0, 0), v(0, -0.21, 0), 0.06 - i * 0.012, mane, 0.045 - i * 0.012, 6))
      parent.add(seg)
      tail.push(seg)
      parent = seg
    }
    // the saddle cloth over the barrel, the saddle on it with its pommel and cantle, the girth round the barrel
    // (a cylinder laid along the body has its arc's middle on top at 180°)
    const clothShell = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.56, 20, 1, true, deg(110), deg(140)), cloth)
    clothShell.rotation.x = Math.PI / 2
    clothShell.position.set(0, 0.0, -0.05)
    ;(clothShell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
    q.body.add(clothShell)
    q.body.add(boxAt(0.28, 0.05, 0.4, leather, v(0, HORSE.seat - 0.02, -0.05)))
    q.body.add(boxAt(0.18, 0.06, 0.06, leather, v(0, HORSE.seat + 0.02, 0.15)), boxAt(0.26, 0.08, 0.05, leather, v(0, HORSE.seat + 0.03, -0.25)))
    const girth = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.018, 6, 28), leather)
    girth.position.z = 0.1
    girth.scale.x = 0.95
    q.body.add(girth)
    // stirrup leathers down from the saddle to the irons (the rig puts the irons where the feet are)
    const at = v()
    for (const sx of [-1, 1]) {
      fit.foot!(0, sx, at)
      q.body.add(tube(v(sx * 0.2, HORSE.seat - 0.03, -0.04), at.clone().add(v(0, 0.06 - HORSE.bodyY, 0)), 0.01, leather))
    }
    const pedals = [stirrup(mats.metal), stirrup(mats.metal)]
    g.add(...pedals)
    // the reins, from the hands to the bit, laid in the root's frame (the hands ride the body's bob, the root doesn't)
    const reins = hoods.map(() => rein(leather))
    q.root.add(...reins.map((r) => r.obj))
    const hand = v()
    const bitAt = v()
    let clock = 0
    return {
      group: g,
      wheels: [],
      cranks: [],
      pedals,
      contacts: [-0.6, 0.6],
      saddle: v(0, HORSE.bodyY + HORSE.seat + 0.01, -0.05),
      bar: v(0, fit.hip.y + 0.24, fit.hip.z + 0.42),
      handRest: v(0, HORSE.bodyY + HORSE.seat + 0.06, -0.05),
      petSeat: null,
      shadow: { z: 0, length: 2.3, width: 0.8 },
      update: (dt, s) => {
        const going = s.moving || s.preview
        const bob = q.pose(s.crank / TAU, going, dt, s.still)
        // the legs stay on the road while the body bounds over them, carrying the rider
        q.root.position.y = -bob
        // the mane and the tail: hanging at a stop, streaming back harder the faster, a flutter in it (held under Reduce Motion)
        const wind = s.preview ? 0.8 : Math.min(1, s.speedMps / 9)
        if (!s.still) clock += dt
        const t = clock
        // (hanging, the strands fall down the side of the neck; streaming, they lie back off the crest)
        strands.forEach((st, i) => {
          st.rotation.x = mix(0, -1.3, wind) + (s.still ? 0 : Math.sin(t * (6 + 8 * wind) + i * 0.8) * 0.14 * wind)
          st.rotation.z = mix(1.05, 0.2, wind) * (i % 2 ? 1 : 0.85)
        })
        tail.forEach((seg, i) => (seg.rotation.x = i ? mix(0, -0.25, wind) + (s.still ? 0 : Math.sin(t * 7 - i) * 0.15 * wind) : mix(0.15, -1.15, wind)))
        // the reins from the hands to the bit, wherever the nod has it
        q.root.updateMatrixWorld(true)
        q.root.worldToLocal(bit.getWorldPosition(bitAt))
        reins.forEach((r, i) => r.lay(hand.copy(hoods[i]!).setY(hoods[i]!.y + bob), bitAt))
        return bob
      },
    }
  },
}

// ---------------- the war hog ----------------

/** The war hog: the mockups' wild boar at this size, a rider's saddle behind its shoulders. */
const HOG = { scale: 1.55, bodyY: 0.58, seat: 0.26, seatZ: -0.12 }

const warhog: ShopRig = {
  fit: ({ leg }) => {
    const hip = v(0, (HOG.bodyY + HOG.seat) * HOG.scale + 0.1, HOG.seatZ * HOG.scale)
    return mountFit({ hip, stirrupX: 0.5, drop: Math.min(0.62, 0.7 * leg), reins: v(0, hip.y + 0.22, hip.z + 0.45) })
  },
  build: ({ look, fit, hoods, mats }) => {
    const g = new THREE.Group()
    const q = new Quad(HOG.bodyY, 0.18, 0.055)
    q.root.scale.setScalar(HOG.scale)
    g.add(q.root)
    // a wild boar's hide, brown (never pink): darker along the spine, paler underneath
    const base = new THREE.Color(look.bike.colour)
    const hide = flat(base.getStyle())
    const dark = flat(base.clone().multiplyScalar(0.62).getStyle())
    const belly = flat(base.clone().lerp(new THREE.Color('#d9c7a0'), 0.3).getStyle())
    const bristleM = flat('#2a1d15', 1)
    const hoof = std('#211a16', 0.6, 0)
    const ivory = std('#efe6cf', 0.45, 0)
    const steel = new THREE.MeshStandardMaterial({ color: look.bike.spokes ?? '#9aa3ad', roughness: 0.32, metalness: 0.6, side: THREE.DoubleSide })
    const brass = std('#c9a227', 0.35, 0.6)
    const banner = new THREE.MeshStandardMaterial({ color: look.bike.trim, roughness: 0.75, side: THREE.DoubleSide })
    const gold = std('#f2c230', 0.35, 0.5)
    const leather = std('#5a3a1e', 0.7, 0)
    const len: [number, number] = [0.23, 0.2]
    q.addLeg([0.15, 0.48, 0.31], 0.45, 1, len, [0.075, 0.042], hide, hoof)
    q.addLeg([-0.15, 0.48, 0.31], 0.55, 1, len, [0.075, 0.042], hide, hoof)
    q.addLeg([0.15, 0.48, -0.36], 0.1, 1, len, [0.075, 0.042], hide, hoof)
    q.addLeg([-0.15, 0.48, -0.36], 0.0, 1, len, [0.075, 0.042], hide, hoof)
    // the body: a deep chest and the hump over the shoulders, the rump, paler underneath; bristles down the spine
    q.body.add(ico(hide, [0, 0.03, 0.2], [0.27, 0.31, 0.4], 2), ico(dark, [0, 0.22, 0.15], [0.21, 0.15, 0.3]), ico(hide, [0, -0.01, -0.28], [0.25, 0.27, 0.36], 2), ico(belly, [0, -0.17, 0.05], [0.2, 0.12, 0.45]))
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < 22; i++) {
      const z = mix(-0.6, 0.48, i / 21)
      const h = 0.09 * (0.7 + 0.6 * Math.abs(Math.sin(i * 2.3)))
      const c = new THREE.ConeGeometry(0.03, h, 4)
      c.translate(0, h / 2, 0)
      c.rotateX(-0.7)
      c.translate(0, z > 0 ? 0.36 - z * z * 0.5 : 0.25 - (z + 0.28) * (z + 0.28) * 0.8, z)
      parts.push(c)
    }
    for (const p of parts) q.body.add(new THREE.Mesh(p, bristleM))
    // the head: a heavy wedge to a flat snout, little eyes, triangle ears, tusks up from the jaw
    q.neck.position.set(0, 0.09, 0.52)
    q.head.scale.setScalar(1.14)
    q.head.add(ico(hide, [0, 0, 0.06], [0.19, 0.2, 0.22]))
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.15, 0.32, 8), hide)
    snout.rotation.x = Math.PI / 2 + 0.12
    snout.position.set(0, -0.05, 0.27)
    q.head.add(snout)
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.035, 12), std('#3a2e29', 0.7))
    disc.rotation.x = Math.PI / 2 + 0.12
    disc.position.set(0, -0.07, 0.43)
    q.head.add(disc)
    for (const sx of [-1, 1]) {
      q.head.add(new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 6), std('#120c0a')).translateX(sx * 0.03).translateY(-0.068).translateZ(0.448))
      q.head.add(new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), std('#120c0a', 0.25)).translateX(sx * 0.12).translateY(0.07).translateZ(0.13))
      const ear = new THREE.Group()
      ear.position.set(sx * 0.12, 0.15, -0.04)
      const eg = new THREE.ConeGeometry(0.065, 0.17, 3)
      eg.translate(0, 0.08, 0)
      eg.scale(1, 1, 0.4)
      const em = new THREE.Mesh(eg, dark)
      em.rotation.z = -sx * 0.5
      ear.add(em)
      q.head.add(ear)
      q.ears.push(ear)
      q.head.add(curve([v(sx * 0.055, -0.11, 0.36), v(sx * 0.085, -0.05, 0.39), v(sx * 0.11, 0.01, 0.36), v(sx * 0.105, 0.045, 0.31)], 0.02, ivory, 12))
    }
    q.head.add(boxAt(0.12, 0.05, 0.26, dark, v(0, -0.12, 0.25)))
    // the curly tail
    q.tail.position.set(0, 0.1, -0.62)
    const tp: V3[] = []
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * TAU * 1.4
      tp.push(v(Math.sin(a) * 0.045, 0.02 + Math.cos(a) * 0.045 - 0.045 + i * 0.006, -i * 0.012))
    }
    q.tail.add(curve(tp, 0.016, hide, 30))
    // the armour: plates over the flanks with brass rivets, a peytral over the chest, a chanfron down the face with a spike
    for (const sx of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.46, 16, 1, true, sx > 0 ? deg(50) : deg(230), deg(80)), steel)
      plate.rotation.x = Math.PI / 2
      plate.position.set(0, 0.0, 0.0)
      q.body.add(plate)
      for (let i = 0; i < 4; i++) {
        const a = (sx > 0 ? deg(50) : deg(230)) + (i % 2 ? deg(78) : deg(2))
        q.body.add(new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), brass).translateX(Math.sin(a) * 0.305).translateY(-Math.cos(a) * 0.305).translateZ(i < 2 ? 0.2 : -0.2))
      }
    }
    const peytral = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16, 1, true, -deg(60), deg(120)), steel)
    peytral.position.set(0, -0.02, 0.28)
    q.body.add(peytral)
    const chanfron = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.36, 12, 1, true, deg(110), deg(140)), steel)
    chanfron.rotation.x = Math.PI / 2 + 0.12
    chanfron.position.set(0, 0.0, 0.2)
    q.head.add(chanfron)
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 6), steel)
    spike.position.set(0, 0.2, 0.06)
    spike.rotation.x = -0.4
    q.head.add(spike)
    // the saddle behind the hump on a red cloth edged in gold, the girth round the barrel
    const sy = HOG.seat
    q.body.add(boxAt(0.42, 0.012, 0.42, banner, v(0, sy - 0.03, HOG.seatZ)), boxAt(0.43, 0.014, 0.02, gold, v(0, sy - 0.03, HOG.seatZ + 0.21)))
    q.body.add(boxAt(0.22, 0.04, 0.3, leather, v(0, sy - 0.005, HOG.seatZ)), boxAt(0.2, 0.06, 0.04, leather, v(0, sy + 0.03, HOG.seatZ - 0.15)))
    const girth = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.014, 6, 28), leather)
    girth.position.z = HOG.seatZ
    q.body.add(girth)
    // two banners on poles behind the saddle, flying in the wind of riding, hanging at a stop
    const flags: { pos: Float32Array; attr: THREE.BufferAttribute; geo: THREE.BufferGeometry }[] = []
    const COLS = 6
    for (const sx of [-1, 1]) {
      const foot = v(sx * 0.12, sy - 0.02, HOG.seatZ - 0.2)
      const top = foot.clone().add(v(0, 0.68, -0.05))
      q.body.add(tube(foot, top, 0.008, std('#7a5230', 0.7)))
      q.body.add(new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), gold).translateX(top.x).translateY(top.y + 0.015).translateZ(top.z))
      const geo = new THREE.BufferGeometry()
      const pos = new Float32Array(COLS * 2 * 3)
      const idx: number[] = []
      for (let i = 0; i < COLS - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
      geo.setIndex(idx)
      const attr = new THREE.BufferAttribute(pos, 3)
      geo.setAttribute('position', attr)
      const m = new THREE.Mesh(geo, banner)
      m.position.copy(top).add(v(0, -0.02, 0))
      m.frustumCulled = false
      q.body.add(m)
      // a gold band down the pole's edge of it
      q.body.add(tube(top.clone().add(v(0, -0.02, 0)), top.clone().add(v(0, -0.2, 0)), 0.01, gold))
      flags.push({ pos, attr, geo })
    }
    const FW = 0.3
    const FH = 0.18
    let clock = 0
    let wind = 0
    const lay = (still: boolean) => {
      for (const f of flags) {
        for (let i = 0; i < COLS; i++) {
          const u = i / (COLS - 1)
          // a swallowtail: the end notched, the cloth narrowing a little toward it
          const half = (FH / 2) * (1 - 0.25 * u)
          const notch = u > 0.8 ? (u - 0.8) * 0.35 : 0
          const wave = still ? 0 : Math.sin(clock * (4 + 9 * wind) - u * 5) * u * (0.02 + 0.05 * wind)
          const out = FW * u
          const z = -out * (0.25 + 0.75 * wind)
          const mid = -FH / 2 - out * (1 - wind) * 0.9
          const k = i * 6
          f.pos[k] = f.pos[k + 3] = wave
          f.pos[k + 1] = mid + half - notch
          f.pos[k + 4] = mid - half + notch
          f.pos[k + 2] = f.pos[k + 5] = z
        }
        f.attr.needsUpdate = true
        f.geo.computeVertexNormals()
      }
    }
    lay(true)
    // stirrup leathers down to the irons; the reins from the hands to the jaw
    const at = v()
    for (const sx of [-1, 1]) {
      fit.foot!(0, sx, at)
      q.body.add(tube(v(sx * 0.13, sy - 0.02, HOG.seatZ), at.clone().multiplyScalar(1 / HOG.scale).add(v(0, 0.04 - HOG.bodyY, 0)), 0.006, leather))
    }
    const pedals = [stirrup(mats.metal), stirrup(mats.metal)]
    g.add(...pedals)
    const bit = new THREE.Object3D()
    bit.position.set(0, -0.11, 0.36)
    q.head.add(bit)
    // (laid in the root's own units, which it scales, and frame: the hands ride the body's bob, the root doesn't)
    const reins = hoods.map(() => rein(leather))
    q.root.add(...reins.map((r) => r.obj))
    const hand = v()
    const bitAt = v()
    const seatY = (HOG.bodyY + HOG.seat) * HOG.scale
    return {
      group: g,
      wheels: [],
      cranks: [],
      pedals,
      contacts: [-0.6, 0.55],
      saddle: v(0, seatY, HOG.seatZ * HOG.scale),
      bar: v(0, fit.hip.y + 0.22, fit.hip.z + 0.45),
      handRest: v(0, seatY + 0.05, HOG.seatZ * HOG.scale),
      petSeat: null,
      shadow: { z: 0, length: 2.0, width: 1.0 },
      update: (dt, s) => {
        const going = s.moving || s.preview
        const bob = q.pose(s.crank / TAU, going, dt, s.still)
        q.root.position.y = -bob * HOG.scale
        if (!s.still) {
          clock += dt
          wind += ((s.preview ? 0.8 : Math.min(1, s.speedMps / 9)) - wind) * Math.min(1, dt * 2)
          lay(false)
        }
        q.root.updateMatrixWorld(true)
        q.root.worldToLocal(bit.getWorldPosition(bitAt))
        reins.forEach((r, i) => r.lay(hand.copy(hoods[i]!).setY(hoods[i]!.y + bob * HOG.scale).multiplyScalar(1 / HOG.scale), bitAt))
        return bob * HOG.scale
      },
    }
  },
}


/** The mounts the rider sits astride (shop-rigs.ts gathers them with the shop's bikes). */
export const MOUNT_RIGS: Readonly<Partial<Record<BikeLook['frame'], ShopRig>>> = { horse, warhog }
