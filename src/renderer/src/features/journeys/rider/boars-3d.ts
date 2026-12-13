// The Hogbucks boar chases in 3D (core/hogbucks/boars.ts, drawn from the moments, core/hogbucks/moments.ts): the
// Pixel Road's (core/pixel-road/boar-moments.ts) beat for beat, on the rider's road behind them.
//
// Through the warning a hedge on the verge to the rider's right rustles, leaves dropping, and two eyes glint in its
// dark (on from a second in and held, never blinking); the rider rides by it, and as it falls in behind them the boar
// crashes out in a spray of leaves, its name tag over it. Then it gallops after them in their lane, as far back as
// the chase's track says: a low-poly boar from primitives on the war hog's skeleton (wardrobe/shop-mounts.ts Quad),
// a procedural rotary gallop with its ears flapping and its body bobbing, a puff of steam from its snout and dust
// from its hooves on every stride, red eyes under RED_SHARE (latched by the track, never a flicker), and a lunge
// with its jaw snapping under LUNGE_SHARE. A piglet is small and round with pale stripes and no tusks yet; the wild
// boar is brown; a razorback is bigger and grey with a bristly mohawk ridge and a scar; the Hogfather is about twice
// the wild boar's size, with gold rings on his tusks and a tiny crown, and the ground shakes a little on every other
// stride (`shake`, never under Reduce Motion). A stampede is three or four boars at once, staggered back and a little
// across the lane; a bigger sibling, a step bigger and a shade darker, brings the boar it came for trotting behind.
//
// Caught: the lunge, the headbutt on the back wheel (the rider's wobble is the rig's), coins hopping out of the back
// pocket onto the road, and the boar trotting off past the rider on their right with one in its mouth, smug.
// Escaped: it runs out of steam, skids round sideways, sits panting with its tongue out and steaming, then flops on
// its back with its legs in the air, left behind. A bacon decoy: a rasher (crisp red-brown with a cream stripe of
// fat, never pink) flies off the road onto the verge, and the boar coming veers off after it and away with it.
//
// Brown, dark brown and grey only, in the Pixel Road's colours (boar-art.ts): a boar is never pink, which is Sir
// Loin's alone. The boars run behind the rider in their lane and their tags slide aside as they close, so nothing
// covers the rider, the coach (on the rider's left) or the numbers. The chase camera sits 5 to 7 m behind the rider
// and sees the road from about 2.5 m behind them, so the whole gap plays in that strip (SPAN_M): at the start's gap
// the boar's head and tag are at the bottom of the picture, and it comes up into full view as it closes.
//
// Under Reduce Motion each beat is one still picture: the gallop held on one pose, the boar's place stepped at most
// once a second, the catch the boar at the back wheel with a coin in its mouth, the escape the boar on its back; no
// shake, no particles. Nothing is made per frame: scratch vectors and preallocated particle buffers.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BURST_MS, LUNGE_SHARE, RUSTLE_MS, tagText, type BoarSize } from '@core/hogbucks/boars'
import type { Moment, MomentKind, Phase } from '@core/hogbucks/moments'
import { BOAR_PALETTE, INK } from '@core/pixel-road/boar-art'
import { hex, mix, toHex } from '@core/pixel-road/color'
import { BRAND } from '@core/pixel-road/palettes'
import { disposeTree } from './dispose'
import type { RiderRig } from './rider-rig'
import { canvasTex, hash, mat, mesh, Particles, rod, sphere, TAU } from './wardrobe/extras-3d/kit'
import { kit } from './wardrobe/shop-bikes'
import { ico, Quad } from './wardrobe/shop-mounts'
import { clamp01, Coins, pocket, smooth, v, window01, type MomentsFrame, type Prop, type Road } from './moments-kit'

type V3 = THREE.Vector3

const S1 = v()
const S2 = v()
const S3 = v()

/** How far behind the back wheel's back edge a boar's snout is at the closest (the gap's share 0), m. */
export const GAP_NEAR_M = 0.4
/**
 * How much further back it is at the start's gap (share 1), m: the strip of road the chase camera sees behind the
 * rider (it sits 5 to 7 m back, its picture's bottom edge on the road about 2.5 m behind them).
 */
export const SPAN_M = 2.1
/** The Hogfather's ground shake, m: a jolt this big for SHAKE_S on every other stride (never under Reduce Motion). */
export const SHAKE_M = 0.02
const SHAKE_S = 0.07
/** The back wheel's radius, m, and where it touches the road when no rider is drawn. */
const WHEEL_R = 0.34
const REAR_CONTACT = -0.5
/** The verge on the rider's right, m across (they ride 1 m right of the middle, the road's edge 1.5 m to their right). */
const VERGE_X = -2.1
/** Where the hedge is as the boar bursts out, m behind the back wheel. */
const HEDGE_BACK_M = 0.9
/** How far ahead of the rider the hedge is at most as the warning starts, m: they ride by it. */
const HEDGE_AHEAD_M = 14
/** A stampede's boars behind its lead: each a share of the length of the one ahead back, and across the lane, m. */
const HERD_GAP = 0.62
const HERD_X: readonly number[] = [0, -0.34, 0.26, -0.14]
/** Where an escaped boar turns to as it skids, radians (side on to the camera behind). */
const SKID_YAW = -1.25
/** How fast an escaped boar falls behind, m/s (slowly, so its beats can be seen). */
const DRIFT_MPS = 0.45
/** A name tag's height, m; it slides this far aside (to the rider's right, away from the coach) as the boar closes. */
const TAG_H = 0.16
const TAG_ASIDE_M = 0.75
/**
 * As a boar closes in it runs off the rider's back right quarter rather than straight behind (m across, the wild boar's;
 * bigger boars further): from behind and above, the chase camera looks over a boar straight behind at the rider, and
 * nothing may cover the rider. None until it's within 60 % of the start's gap; all of it at the back wheel.
 */
const QUARTER_M = 0.42
const quarterX = (share: number, s: number): number => -QUARTER_M * (s / SIZE_M.wild) * smooth(1 - clamp01(share) / 0.6)
/** Leaves, as the Pixel Road's falling leaves (core/pixel-road/dare-props.ts LEAVES). */
const LEAF: readonly string[] = ['#5fa83a', '#d98a2a', '#c9b23a', '#7cbf4a', '#a8662a']

const frac = (x: number) => x - Math.floor(x)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3

// ---- the boars ----

/** A boar's colours by size: the Pixel Road's own (boar-art.ts BOAR_PALETTE), so the two views agree. */
const KITS = BOAR_PALETTE

/** A boar's size, m to one of the skeleton's units (the Pixel Road's sizes, the wild boar about 0.6 m at the shoulder). */
const SIZE_M: Readonly<Record<BoarSize, number>> = { piglet: 0.43, wild: 0.66, razorback: 0.8, hogfather: 1.2 }
/** Strides a second at a gallop: short legs quicker, the Hogfather slower and heavier. */
const STRIDE_HZ: Readonly<Record<BoarSize, number>> = { piglet: 3, wild: 2.4, razorback: 2.2, hogfather: 1.8 }
/** A sibling is a step bigger (the Hogfather's only a little: he's twice the size already) and a shade darker. */
const SIBLING_SCALE = 1.22
const NIGHT = hex(BRAND.night)
const darker = (c: string) => toHex(mix(hex(c), NIGHT, 0.18))
/** The neck's rest pitch, as the war hog's (nose a little down). */
const NECK_REST = 0.18
/** How high the middle of its body rests on its back, its units: on its bristles and ears. */
const FLOP_REST = 0.44

const flat = (c: string) => mat(c, { rough: 0.9, flat: true })

type Mode = 'run' | 'lunge' | 'leap' | 'butt' | 'stand' | 'skid' | 'sit' | 'flop' | 'trot'

/** The size a moment's boar is drawn at when it carries none (the moments lab, an older database). */
const sizeOfKind = (k: MomentKind): BoarSize => (k === 'piglet' ? 'piglet' : k === 'razorback' ? 'razorback' : k === 'hogfather' ? 'hogfather' : 'wild')

/** A thin tube along points on a body's skin, for the piglet's stripes. */
function along(pts: V3[], r: number): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 5)
}

/** A rasher of bacon, wavy, a crisp red-brown with its fat in a cream stripe and dark crisp edges: never pink. */
function rasherModel(): THREE.Group {
  const g = new THREE.Group()
  const L = 0.24
  const strip = (w: number, z: number, colour: string) => {
    const geo = new THREE.BoxGeometry(L, 0.008, w, 16, 1, 1)
    const pos = geo.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + Math.sin(pos.getX(i) * 30 + z * 18) * 0.012)
    geo.computeVertexNormals()
    g.add(mesh(geo, mat(colour, { rough: 0.7 }), [0, 0, z]))
  }
  strip(0.012, -0.033, INK.baconDark)
  strip(0.022, -0.016, INK.bacon)
  strip(0.014, 0.002, INK.baconFat)
  strip(0.022, 0.02, INK.bacon)
  strip(0.01, 0.036, INK.baconDark)
  return g
}

/**
 * One boar, low-poly from primitives on the war hog's four-legged skeleton: a deep chest and a hump over the
 * shoulders, the rump, a paler belly, bristles down the spine, a heavy wedge of a head with little eyes, triangle
 * ears, tusks up from the jaw, and the curly tail. Its root stands on the road at its snout's tip, facing +Z (`yaw`
 * turns it); `pose` lays it in one of the beats' poses, scaling only its own root by its size.
 */
class Boar {
  readonly root = new THREE.Group()
  private readonly tilt = new THREE.Group()
  private readonly q: Quad
  private readonly jaw = new THREE.Group()
  private readonly tongue: THREE.Mesh
  private readonly angry = new THREE.Group()
  private readonly lids = new THREE.Group()
  private readonly glow: Particles
  private readonly coin: THREE.Mesh | null
  private readonly rasher: THREE.Group | null
  /** The front of the mouth, for its steam. */
  private readonly mouth = new THREE.Object3D()
  /** Metres to one of its own units. */
  readonly s: number
  /** Strides a second at a gallop. */
  readonly hz: number
  /** Snout to tail, m. */
  readonly length: number
  /** From the middle of its body to the snout's tip, m. */
  readonly snoutM: number
  /** The same, its units, and where things are in its tilt's frame (its snout's tip on the road at the origin). */
  private readonly snout: number
  private readonly bodyY: number
  private readonly hipY: number
  private readonly frontZ: number
  private readonly rearZ: number
  /** The top of its back, its units: the name tag goes over it. */
  private readonly topY: number
  /** How high the middle of its body rests on its back, its units (a mohawk holds it up a little). */
  private readonly flopRest: number
  private top = 0
  private lastU = -1
  /** Where it stands (its snout's tip on the road, the follow frame, m) and which way it faces. */
  x = 0
  z = 0
  yaw = 0

  /** `big`: a sibling. `carries`: what it may hold in its mouth (a coin after a catch, a decoy's rasher). */
  constructor(size: BoarSize, big: boolean, carries: 'coin' | 'rasher' | null = null) {
    const k0 = KITS[size]
    const pig = size === 'piglet'
    const ridge = size === 'razorback' || size === 'hogfather'
    this.s = SIZE_M[size] * (big ? (size === 'hogfather' ? 1.1 : SIBLING_SCALE) : 1)
    this.hz = STRIDE_HZ[size]
    const hide = flat(big ? darker(k0.body) : k0.body)
    const dark = flat(big ? darker(k0.shade) : k0.shade)
    const belly = flat(big ? darker(k0.hi) : k0.hi)
    const bristle = mat(k0.mane, { rough: 1, flat: true })
    const hoof = mat(k0.hoof, { rough: 0.6 })
    const snoutM = mat(k0.snout, { rough: 0.7 })
    const ivory = mat(k0.tusk, { rough: 0.45 })
    const eye = mat(INK.eye, { rough: 0.25 })
    // a piglet's body shorter and rounder, its legs shorter, its head bigger for it and its snout short
    const zs = pig ? 0.8 : 1
    const bodyY = pig ? 0.52 : 0.58
    const hipY = bodyY - 0.1
    this.bodyY = bodyY
    this.hipY = hipY
    const q = new Quad(bodyY, NECK_REST, pig ? 0.07 : 0.055)
    this.q = q
    const len: [number, number] = pig ? [0.2, 0.17] : [0.23, 0.2]
    const lr: [number, number] = pig ? [0.07, 0.04] : [0.075, 0.042]
    q.addLeg([0.15, hipY, 0.31 * zs], 0.45, 1, len, lr, hide, hoof)
    q.addLeg([-0.15, hipY, 0.31 * zs], 0.55, 1, len, lr, hide, hoof)
    q.addLeg([0.15, hipY, -0.36 * zs], 0.1, 1, len, lr, hide, hoof)
    q.addLeg([-0.15, hipY, -0.36 * zs], 0.0, 1, len, lr, hide, hoof)
    q.body.add(
      ico(hide, [0, 0.03, 0.2 * zs], [0.27, pig ? 0.29 : 0.31, 0.4 * zs], 2),
      ico(dark, [0, 0.22, 0.15 * zs], [0.21, pig ? 0.1 : 0.15, 0.3 * zs]),
      ico(hide, [0, -0.01, -0.28 * zs], [0.25, 0.27, 0.36 * zs], 2),
      ico(belly, [0, -0.17, 0.05 * zs], [0.2, 0.12, 0.45 * zs]),
    )
    // the bristles down the spine, one mesh; a razorback's (and the Hogfather's) a tall mohawk ridge
    const parts: THREE.BufferGeometry[] = []
    const n = pig ? 12 : 22
    for (let i = 0; i < n; i++) {
      const z = lerp(-0.6, 0.48, i / (n - 1))
      let h = ridge ? 0.075 * (i % 2 === 0 ? 2.8 : 1.3) * (z > -0.2 ? 1 : 0.6) : 0.09 * (0.7 + 0.6 * Math.abs(Math.sin(i * 2.3)))
      if (pig) h *= 0.5
      const c = new THREE.ConeGeometry(ridge ? 0.024 : 0.03, h, 4)
      c.translate(0, h / 2, 0)
      c.rotateX(-0.7)
      c.translate(0, z > 0 ? 0.36 - z * z * 0.5 : 0.25 - (z + 0.28) * (z + 0.28) * 0.8, z * zs)
      parts.push(c)
    }
    q.body.add(new THREE.Mesh(mergeGeometries(parts), bristle))
    for (const p of parts) p.dispose()
    // a piglet's pale stripes along its flanks, on its skin
    if (k0.stripe) {
      const ell: readonly (readonly number[])[] = [
        [0.03, 0.2 * zs, 0.27, 0.29, 0.4 * zs],
        [-0.01, -0.28 * zs, 0.25, 0.27, 0.36 * zs],
      ]
      const skin = (y: number, z: number) => {
        let x = 0
        for (const [cy, cz, rx, ry, rz] of ell) x = Math.max(x, rx! * Math.sqrt(Math.max(0, 1 - ((y - cy!) / ry!) ** 2 - ((z - cz!) / rz!) ** 2)))
        return x + 0.006
      }
      const tubes: THREE.BufferGeometry[] = []
      for (const sx of [-1, 1])
        for (const y of [0.11, 0.0, -0.11]) {
          const pts: V3[] = []
          for (let i = 0; i <= 10; i++) {
            const z = lerp(-0.4, 0.36, i / 10) * zs
            pts.push(v(sx * skin(y, z), y, z))
          }
          tubes.push(along(pts, 0.016))
        }
      q.body.add(new THREE.Mesh(mergeGeometries(tubes), flat(k0.stripe)))
      for (const t of tubes) t.dispose()
    }
    // the head: a heavy wedge to a flat snout, little eyes, triangle ears, tusks up from the jaw (a piglet's none yet)
    const neckZ = pig ? 0.42 : 0.52
    const hs = pig ? 1.3 : 1.14
    const front = pig ? 0.34 : 0.45
    const snoutLen = pig ? 0.2 : 0.32
    q.neck.position.set(0, 0.09, neckZ)
    q.head.scale.setScalar(hs)
    q.head.add(ico(hide, [0, 0, 0.06], [0.19, 0.2, 0.22]))
    q.head.add(mesh(new THREE.CylinderGeometry(0.075, 0.15, snoutLen, 8), hide, [0, -0.05, front - 0.02 - snoutLen / 2], [Math.PI / 2 + 0.12, 0, 0]))
    q.head.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.035, 12), snoutM, [0, -0.07, front - 0.02], [Math.PI / 2 + 0.12, 0, 0]))
    // the inside of its mouth, seen when the jaw drops
    q.head.add(mesh(new THREE.BoxGeometry(0.1, 0.03, front - 0.2), mat(INK.mouth, { rough: 0.8 }), [0, -0.09, front / 2 + 0.03]))
    const red = mat(INK.red, { emissive: INK.red, ei: 1.3, rough: 0.4 })
    for (const sx of [-1, 1]) {
      q.head.add(sphere(0.016, eye, [sx * 0.03, -0.068, front], undefined, 6))
      q.head.add(sphere(0.034, eye, [sx * 0.12, 0.07, 0.13], undefined, 10))
      // red eyes and an angry brow over each (shown when close)
      this.angry.add(sphere(0.04, red, [sx * 0.124, 0.07, 0.135], undefined, 10))
      this.angry.add(mesh(new THREE.BoxGeometry(0.1, 0.024, 0.04), eye, [sx * 0.118, 0.128, 0.15], [0, 0, sx * 0.45]))
      // half-shut lids, smug, for the trot off with the coin
      this.lids.add(mesh(new THREE.SphereGeometry(0.037, 10, 6, 0, TAU, 0, Math.PI / 2), dark, [sx * 0.12, 0.07, 0.13], [0.45, 0, 0]))
      const ear = new THREE.Group()
      ear.position.set(sx * 0.12, 0.15, -0.04)
      const eg = new THREE.ConeGeometry(pig ? 0.075 : 0.065, pig ? 0.15 : 0.17, 3)
      eg.translate(0, 0.08, 0)
      eg.scale(1, 1, 0.4)
      const em = new THREE.Mesh(eg, dark)
      em.rotation.z = -sx * 0.5
      ear.add(em)
      q.head.add(ear)
      q.ears.push(ear)
      if (!pig) {
        const dz = front - 0.45
        const tusk = [v(sx * 0.055, -0.11, 0.36 + dz), v(sx * 0.085, -0.05, 0.39 + dz), v(sx * 0.11, 0.01, 0.36 + dz), v(sx * 0.105, 0.045, 0.31 + dz)]
        q.head.add(kit.curve(tusk, 0.02, ivory, 12))
        // the Hogfather's gold rings round his tusks
        if (size === 'hogfather') {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.008, 6, 14), mat(INK.gold, { metal: 0.45, rough: 0.3, emissive: INK.goldDark, ei: 0.35 }))
          ring.position.lerpVectors(tusk[0]!, tusk[1]!, 0.55)
          ring.quaternion.setFromUnitVectors(v(0, 0, 1), S1.subVectors(tusk[1]!, tusk[0]!).normalize())
          q.head.add(ring)
        }
      }
      // the razorback's scar, across the eye
      if (size === 'razorback') q.head.add(rod(v(sx * 0.158, 0.15, 0.08), v(sx * 0.152, -0.01, 0.25), 0.009, flat(INK.scar)))
    }
    q.head.add(this.angry, this.lids)
    this.angry.visible = this.lids.visible = false
    // the glow of the red eyes, which reads at the edges of the head from the camera behind
    this.glow = new Particles(2, true)
    for (let i = 0; i < 2; i++) this.glow.set(i, (i ? 1 : -1) * 0.13, 0.07, 0.14, INK.red, 0.85, 0.05 + 0.06 * this.s)
    this.glow.done()
    this.glow.obj.visible = false
    q.head.add(this.glow.obj)
    // the Hogfather's tiny crown, worn at an angle
    if (size === 'hogfather') {
      const gold = mat(INK.gold, { metal: 0.45, rough: 0.3, emissive: INK.goldDark, ei: 0.35 })
      const crown = new THREE.Group()
      crown.add(mesh(new THREE.CylinderGeometry(0.062, 0.056, 0.045, 10, 1, true), mat(INK.gold, { metal: 0.45, rough: 0.3, emissive: INK.goldDark, ei: 0.35, side: THREE.DoubleSide })))
      crown.add(mesh(new THREE.TorusGeometry(0.057, 0.007, 4, 16), mat(INK.goldDark, { metal: 0.4, rough: 0.35 }), [0, -0.022, 0], [Math.PI / 2, 0, 0]))
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU
        crown.add(mesh(new THREE.ConeGeometry(0.014, 0.04, 4), gold, [Math.cos(a) * 0.058, 0.04, Math.sin(a) * 0.058]))
      }
      crown.position.set(0, 0.215, 0.02)
      crown.rotation.z = 0.18
      q.head.add(crown)
    }
    // the jaw, hinged under the head: it drops for the lunge and the panting; a coin or a rasher held in it
    this.jaw.position.set(0, -0.1, 0.13)
    const jawLen = pig ? 0.18 : 0.26
    this.jaw.add(mesh(new THREE.BoxGeometry(0.12, 0.05, jawLen), dark, [0, -0.02, jawLen / 2 - 0.01]))
    this.tongue = mesh(new THREE.BoxGeometry(0.06, 0.012, 0.13), mat(INK.tongue, { rough: 0.6 }), [0.025, 0.012, jawLen - 0.02], [0.95, 0, 0])
    this.tongue.geometry.translate(0, 0, 0.06)
    this.jaw.add(this.tongue)
    // (held at the size the road's coins and rasher are, whatever its own)
    this.coin = carries === 'coin' ? new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.008, 16), mat('#f2c230', { metal: 0.45, rough: 0.3, emissive: '#7a5410', ei: 0.6 })) : null
    if (this.coin) {
      this.coin.position.set(0, 0.03, jawLen - 0.01)
      this.coin.rotation.z = Math.PI / 2
      this.coin.scale.setScalar(1.25 / (this.s * hs))
      this.coin.visible = false
      this.jaw.add(this.coin)
    }
    this.rasher = carries === 'rasher' ? rasherModel() : null
    if (this.rasher) {
      this.rasher.position.set(0.05, 0.02, jawLen - 0.02)
      this.rasher.rotation.set(0.3, 1.2, 0.2)
      this.rasher.scale.setScalar(1.3 / (this.s * hs))
      this.rasher.visible = false
      this.jaw.add(this.rasher)
    }
    this.tongue.visible = false
    this.mouth.position.set(0, 0, jawLen)
    this.jaw.add(this.mouth)
    q.head.add(this.jaw)
    // the curly tail
    q.tail.position.set(0, 0.1, -0.62 * zs)
    const tp: V3[] = []
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * TAU * 1.4
      tp.push(v(Math.sin(a) * 0.045, 0.02 + Math.cos(a) * 0.045 - 0.045 + i * 0.006, -i * 0.012))
    }
    q.tail.add(kit.curve(tp, pig ? 0.014 : 0.016, hide, 30))
    // its frame: the root at the snout's tip on the road, the tilt for the poses, the skeleton behind
    this.snout = neckZ + hs * (front * Math.cos(NECK_REST) - 0.07 * Math.sin(NECK_REST))
    this.frontZ = 0.31 * zs - this.snout
    this.rearZ = -0.36 * zs - this.snout
    this.topY = bodyY + 0.42
    this.flopRest = FLOP_REST + (ridge ? 0.06 : 0)
    this.snoutM = this.snout * this.s
    this.length = (this.snout + 0.62 * zs + 0.12) * this.s
    q.root.position.z = -this.snout
    this.tilt.add(q.root)
    this.root.add(this.tilt)
    this.root.scale.setScalar(this.s)
  }

  /** Stands it with its snout's tip at (x, z) on the road, facing `yaw` (0: up the road, after the rider). */
  place(x: number, z: number, yaw = 0, y = 0): void {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.root.position.set(x, y, z)
    this.root.rotation.y = yaw
  }

  /** Stands it with the middle of its body at (x, z), facing `yaw`: it turns about its middle. */
  placeMid(x: number, z: number, yaw: number): void {
    this.place(x + Math.sin(yaw) * this.snoutM, z + Math.cos(yaw) * this.snoutM, yaw)
  }

  /** A point in its own frame (its units, the snout's tip at the origin), in the follow frame, m (the poses' tilt left out). */
  at(px: number, py: number, pz: number, out: V3): V3 {
    const c = Math.cos(this.yaw)
    const sn = Math.sin(this.yaw)
    const s = this.s
    return out.set(this.root.position.x + (px * c + pz * sn) * s, this.root.position.y + py * s, this.root.position.z + (-px * sn + pz * c) * s)
  }

  /** Where its name tag hangs, over its back, m. */
  tagAt(out: V3): V3 {
    return this.at(0, this.top, -0.45, out).setY(this.root.position.y + this.top * this.s + 0.2)
  }

  /** Where its hind hooves are (`side` -1 or 1), m. */
  hoofAt(side: number, out: V3): V3 {
    return this.at(side * 0.15, 0.03, this.rearZ, out)
  }

  /** Where the front of its mouth is, m in `road`'s follow frame (its whole pose in). */
  mouthAt(road: Road, out: V3): V3 {
    this.root.updateMatrixWorld(true)
    return road.follow.worldToLocal(this.mouth.getWorldPosition(out))
  }

  eyes(red: boolean, smug: boolean): void {
    this.angry.visible = this.glow.obj.visible = red
    this.lids.visible = smug && !red
  }

  hold(coin: boolean, rasher: boolean): void {
    if (this.coin) this.coin.visible = coin
    if (this.rasher) this.rasher.visible = rasher
  }

  /** Pitches the body by `a` (nose down for more) about (y, z) in its tilt's frame, let down by `drop`. */
  private pitch(a: number, py: number, pz: number, drop = 0): void {
    const c = Math.cos(a)
    const s = Math.sin(a)
    this.tilt.rotation.x = a
    this.tilt.position.y = py - (py * c - pz * s) - drop
    this.tilt.position.z = pz - (py * s + pz * c)
  }

  /** How far a sit pitched by `a` lets the body down so its front hooves are on the road (its legs straight down). */
  private sitDrop(a: number): number {
    return this.hipY * Math.cos(a) - (this.frontZ - this.rearZ) * Math.sin(a) - this.hipY
  }

  /**
   * Lays it in a pose `t` s into its own clock, `dt` s on: a gallop (`run`), the `lunge` with its jaw snapping, a
   * `leap` out of the hedge (`k` its pitch), the headbutt (`butt`), standing (`stand`, `k` how far its head dips), the
   * `skid`, sitting (`sit`, `k` how far down), on its back (`flop`, `k` how far rolled), or the smug `trot`. Held still,
   * a gallop is one pose and nothing moves with the clock. True when a hoof came down this frame (a stride's turn came
   * round), for the steam, the dust and the Hogfather's shake.
   */
  pose(mode: Mode, t: number, dt: number, still: boolean, k = 0): boolean {
    const q = this.q
    const going = mode === 'run' || mode === 'lunge' || mode === 'leap' || mode === 'trot'
    const u = still ? 0.3 : frac(t * (mode === 'trot' ? this.hz * 0.62 : this.hz))
    // (held still, the gallop is in at once, so the picture is the same every frame)
    q.pose(u, going, still ? 1 : dt, still)
    const tilt = this.tilt
    tilt.rotation.set(0, 0, 0)
    tilt.position.set(0, 0, 0)
    q.head.rotation.set(0, 0, 0)
    q.tail.rotation.set(0, 0, 0)
    this.jaw.rotation.x = 0.03
    this.tongue.visible = false
    this.top = this.topY
    const legs = q.legs
    switch (mode) {
      case 'lunge':
        // jaw open and snapping, its weight forward over its front hooves
        this.jaw.rotation.x = 0.55 + (still ? 0 : 0.22 * Math.sin(t * TAU * 3))
        q.head.rotation.x = -0.08
        this.pitch(0.09, 0, this.frontZ)
        break
      case 'leap':
        for (let i = 0; i < 4; i++) {
          legs[i]!.hip.rotation.x = i < 2 ? -0.75 : 0.8
          legs[i]!.knee.rotation.x = 0.25
        }
        this.pitch(k, this.bodyY, -this.snout)
        break
      case 'butt':
        // head down into the back wheel, its hind legs pushing
        q.head.rotation.x = 0.5
        for (let i = 0; i < 4; i++) legs[i]!.hip.rotation.x = i < 2 ? -0.1 : 0.38
        this.pitch(0.12, 0, this.frontZ)
        break
      case 'stand':
        q.head.rotation.x = 0.6 * k
        break
      case 'skid':
        // front hooves braced out ahead, sitting back on its haunches
        for (let i = 0; i < 4; i++) {
          legs[i]!.hip.rotation.x = i < 2 ? -0.6 : -0.32
          legs[i]!.knee.rotation.x = 0.1
        }
        q.head.rotation.x = -0.15
        this.pitch(-0.14, 0, this.rearZ)
        break
      case 'sit': {
        // rump down, front legs straight, tongue out, panting
        const a = -0.5 * k
        this.pitch(a, 0, this.rearZ, this.sitDrop(a))
        for (let i = 0; i < 4; i++) {
          legs[i]!.hip.rotation.x = i < 2 ? -a : -0.9 * k
          legs[i]!.knee.rotation.x = i < 2 ? 0 : 2.7 * k
        }
        q.head.rotation.x = -0.12 * k
        this.jaw.rotation.x = 0.3 + (still ? 0 : 0.1 * Math.sin(t * TAU * 2.5))
        this.tongue.visible = k > 0.5
        this.top = this.topY + 0.12 * k
        break
      }
      case 'flop': {
        // from sitting over onto its back, legs kicking in the air, tongue lolling
        const a = -0.5 * (1 - k)
        this.pitch(a, 0, this.rearZ, this.sitDrop(a))
        const r = k * Math.PI * 0.9
        tilt.rotation.z = r
        tilt.position.x += this.bodyY * Math.sin(r)
        tilt.position.y += this.bodyY - this.bodyY * Math.cos(r) - k * (this.bodyY - this.flopRest)
        for (let i = 0; i < 4; i++) {
          legs[i]!.hip.rotation.x = still ? (i % 2 ? 0.35 : -0.25) : Math.sin(t * TAU * 2 + i * 1.7) * 0.45 * k
          legs[i]!.knee.rotation.x = 0.6 + (still ? 0 : 0.3 * Math.sin(t * TAU * 2 + i))
        }
        q.head.rotation.x = -0.3 * k
        this.jaw.rotation.x = 0.35
        this.tongue.visible = true
        break
      }
      case 'trot':
        q.tail.rotation.y = still ? 0.35 : Math.sin(t * 9) * 0.5
        break
      default:
        break
    }
    let step = false
    if (going && !still) {
      step = this.lastU >= 0 && u < this.lastU
      this.lastU = u
    } else this.lastU = -1
    return step
  }

  dispose(): void {
    this.root.removeFromParent()
    disposeTree(this.root)
  }
}

// ---- what's round the boars ----

/** Particles with their own motion (dust, steam, leaves, sparks): emitted, then fading as they live (dares-3d's Burst). */
class Puffs {
  readonly p: Particles
  private readonly pos: Float32Array
  private readonly vel: Float32Array
  private readonly life: Float32Array
  private readonly len: Float32Array
  private readonly size: Float32Array
  private readonly col: string[]
  private next = 0
  private live = false
  constructor(
    parent: THREE.Object3D,
    readonly n: number,
    additive: boolean,
    private readonly gravity: number,
    private readonly grow = 0,
  ) {
    this.p = new Particles(n, additive)
    this.pos = new Float32Array(n * 3)
    this.vel = new Float32Array(n * 3)
    this.life = new Float32Array(n)
    this.len = new Float32Array(n).fill(1)
    this.size = new Float32Array(n)
    this.col = new Array<string>(n).fill('#ffffff')
    parent.add(this.p.obj)
    this.live = true
    this.clear()
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, colour: string): void {
    const i = this.next
    this.next = (this.next + 1) % this.n
    this.pos[i * 3] = x
    this.pos[i * 3 + 1] = y
    this.pos[i * 3 + 2] = z
    this.vel[i * 3] = vx
    this.vel[i * 3 + 1] = vy
    this.vel[i * 3 + 2] = vz
    this.life[i] = life
    this.len[i] = life
    this.size[i] = size
    this.col[i] = colour
    this.live = true
  }
  /** Moves everything on by `dt`, the road going by under them at `back` m/s, and draws them; held still, none. */
  step(dt: number, back: number, still: boolean): void {
    if (still) return this.clear()
    let alive = 0
    for (let i = 0; i < this.n; i++) {
      const life = this.life[i]!
      if (life <= 0) {
        this.p.set(i, 0, 0, 0, '#ffffff', 0, 0)
        continue
      }
      alive++
      this.life[i] = life - dt
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! + this.gravity * dt
      this.pos[i * 3] = this.pos[i * 3]! + this.vel[i * 3]! * dt
      this.pos[i * 3 + 1] = Math.max(0.01, this.pos[i * 3 + 1]! + this.vel[i * 3 + 1]! * dt)
      this.pos[i * 3 + 2] = this.pos[i * 3 + 2]! + (this.vel[i * 3 + 2]! - back) * dt
      const k = life / this.len[i]!
      this.p.set(i, this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!, this.col[i]!, Math.min(1, k * 1.5) * 0.8, this.size[i]! * (1 + this.grow * (1 - k)))
    }
    this.p.obj.visible = alive > 0
    this.p.done()
    this.live = alive > 0
  }
  clear(): void {
    if (!this.live) return
    this.life.fill(0)
    for (let i = 0; i < this.n; i++) this.p.set(i, 0, 0, 0, '#ffffff', 0, 0)
    this.p.obj.visible = false
    this.p.done()
    this.live = false
  }
  dispose(): void {
    this.p.obj.removeFromParent()
    disposeTree(this.p.obj)
  }
}

/** A boar's name in capitals on a dark plate, edged, facing back to the camera behind the rider (the collector's sign's way). */
class Tag {
  readonly mesh: THREE.Mesh
  constructor(parent: THREE.Object3D, text: string) {
    const cw = Math.max(160, Math.min(720, 52 + text.length * 34))
    const ch = 80
    const tex = canvasTex(cw, ch, (g) => {
      g.fillStyle = INK.tagEdge
      g.fillRect(0, 0, cw, ch)
      g.fillStyle = INK.tag
      g.fillRect(5, 5, cw - 10, ch - 10)
      let px = 48
      g.font = `900 ${px}px "Saira", "Arial Black", sans-serif`
      const w = (g.measureText(text) as TextMetrics | undefined)?.width ?? 0
      if (w > cw - 28) {
        px = Math.floor((px * (cw - 28)) / w)
        g.font = `900 ${px}px "Saira", "Arial Black", sans-serif`
      }
      g.fillStyle = INK.tagText
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(text, cw / 2, ch / 2 + 3)
    })
    this.mesh = mesh(new THREE.PlaneGeometry((TAG_H * cw) / ch, TAG_H), new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, depthWrite: false }))
    this.mesh.rotation.y = Math.PI
    this.mesh.renderOrder = 3
    this.mesh.visible = false
    parent.add(this.mesh)
  }
  /** Over `b`; slid aside to the rider's right as a boar in their lane closes on the back wheel, so it never covers them. */
  over(b: Boar, rear: number): void {
    const at = b.tagAt(S3)
    const lane = Math.abs(at.x) < 0.8 ? 1 : 0
    const near = lane * clamp01((at.z - (rear - 2.3)) / 1.1)
    this.mesh.position.set(at.x - TAG_ASIDE_M * smooth(near), at.y, at.z)
    this.mesh.visible = true
  }
  hide(): void {
    this.mesh.visible = false
  }
  dispose(): void {
    this.mesh.removeFromParent()
    disposeTree(this.mesh)
  }
}

/** The hedge a boar bursts out of: round clumps of leaves on the verge, a dark hollow toward the road with two eyes in it. */
class Hedge {
  readonly g = new THREE.Group()
  private readonly clumps: THREE.Mesh[] = []
  private readonly base: Float32Array
  private readonly eyes = new THREE.Group()
  private readonly glint: Particles
  constructor(parent: THREE.Object3D, seed: number) {
    const leaf = flat(INK.hedge)
    const light = flat(INK.hedgeLight)
    const n = 9
    this.base = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1)
      const r = 0.3 + hash(seed, i + 20) * 0.14
      // (the middle ones further back and lower, for the hollow the eyes are in)
      const mid = Math.abs(u - 0.5) < 0.15
      const x = -0.12 + (hash(seed, i) - 0.5) * 0.2 - (mid ? 0.2 : 0)
      const y = r * 0.85 + (i % 3 === 1 ? 0.18 : 0) + (mid ? 0.22 : 0)
      const z = (u - 0.5) * 1.5
      const o = ico(i % 3 === 2 ? light : leaf, [x, y, z], [r * 0.9, r, r], 1)
      this.base[i * 3] = x
      this.base[i * 3 + 1] = y
      this.base[i * 3 + 2] = z
      this.clumps.push(o)
      this.g.add(o)
    }
    this.g.add(ico(flat(INK.hedgeDark), [0.2, 0.3, 0], [0.12, 0.17, 0.26], 1))
    const eye = mat(INK.redHot, { emissive: INK.redHot, ei: 1.1 })
    const shine = mat(INK.glint, { emissive: INK.glint, ei: 1 })
    for (const sx of [-1, 1]) this.eyes.add(sphere(0.026, eye, [0.31, 0.34, sx * 0.07], undefined, 8), sphere(0.01, shine, [0.335, 0.355, sx * 0.07 + 0.008], undefined, 6))
    this.glint = new Particles(2, true)
    for (let i = 0; i < 2; i++) this.glint.set(i, 0.33, 0.34, (i ? 1 : -1) * 0.07, INK.redHot, 0.7, 0.09)
    this.glint.done()
    this.eyes.add(this.glint.obj)
    this.g.add(this.eyes)
    this.g.visible = false
    parent.add(this.g)
  }
  /** On the verge at `z` (m along the rider's road), rustling `t` s in (null: still), its eyes glinting or not. */
  show(z: number, t: number | null, eyes: boolean): void {
    this.g.visible = true
    this.g.position.set(VERGE_X, 0, z)
    for (let i = 0; i < this.clumps.length; i++) {
      const c = this.clumps[i]!
      const b = i * 3
      if (t === null) c.position.set(this.base[b]!, this.base[b + 1]!, this.base[b + 2]!)
      else c.position.set(this.base[b]! + Math.sin(t * 19 + i * 1.7) * 0.035, this.base[b + 1]! + Math.abs(Math.sin(t * 23 + i)) * 0.025, this.base[b + 2]! + Math.sin(t * 17 + i * 2.1) * 0.035)
    }
    this.eyes.visible = eyes
  }
  hide(): void {
    this.g.visible = false
  }
  dispose(): void {
    this.g.removeFromParent()
    disposeTree(this.g)
  }
}

// ---- where things are on the road ----

let rearRig: RiderRig | null = null
let rearAt = -Infinity
let rearZ = REAR_CONTACT - WHEEL_R
/** The back wheel's back edge, m along the rider's road (read off the rig once a second: its getter makes an array). */
function rearEdge(f: MomentsFrame): number {
  if (!f.rider) return REAR_CONTACT - WHEEL_R
  if (f.rider !== rearRig || f.now - rearAt > 1000 || f.now < rearAt) {
    rearRig = f.rider
    rearAt = f.now
    rearZ = f.rider.contacts[0] - WHEEL_R
  }
  return rearZ
}

/** Where a boar's snout is for a gap's share (0 at the back wheel, 1 the start's gap): a bigger boar a little further. */
const snoutZ = (rear: number, share: number, s: number) => rear - GAP_NEAR_M - Math.max(0, s - SIZE_M.wild) * 0.5 - clamp01(share) * SPAN_M

/** A number from a moment's id: the same id always rustles the same way. */
function seedOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return (h >>> 0) % 100_000
}

/** A puff of dust at each of a boar's hind hooves, kicked back and up. */
function kick(dust: Puffs, b: Boar, big: number): void {
  for (let side = -1; side <= 1; side += 2) {
    b.hoofAt(side, S1)
    dust.emit(S1.x, S1.y, S1.z, side * 0.15, 0.35 + 0.1 * big, -0.5, 0.75, (0.09 + 0.12 * b.s) * big, INK.dust)
  }
}

/** A puff of steam from a boar's snout, breathed out ahead and up. */
function breathe(steam: Puffs, b: Boar, road: Road): void {
  b.mouthAt(road, S1)
  steam.emit(S1.x, S1.y, S1.z, Math.sin(b.yaw) * 0.5, 0.25, Math.cos(b.yaw) * 0.5, 0.6, 0.035 + 0.05 * b.s, INK.steam)
}

// ---- the chases ----

/**
 * A chase: the hedge through the warning, the burst out of it at its end, then the gallop after the rider, as far
 * back as the moment's track says. A stampede's boars staggered; a sibling's smaller boar trotting along behind.
 */
class ChaseProp implements Prop {
  private readonly boars: Boar[] = []
  private readonly xs: number[] = []
  private readonly backs: number[] = []
  private readonly offs: number[] = []
  private readonly landed: Uint8Array
  private readonly tag: Tag | null
  private readonly hedge: Hedge
  private readonly dust: Puffs
  private readonly steam: Puffs
  private readonly leaves: Puffs
  private readonly big: boolean
  private readonly seed: number
  private burst = false
  private leafAt = -1
  /** How far the Hogfather shakes the ground this frame, m. */
  shake = 0
  constructor(
    private readonly road: Road,
    m: Moment,
    private readonly list: ChaseProp[],
  ) {
    const herd = m.herd && m.herd.length > 0 ? m.herd : null
    const lead = herd ? herd[0] : m.boar
    if (herd) {
      let back = 0
      for (let i = 0; i < herd.length; i++) {
        const b = new Boar(herd[i]!.size, !!herd[i]!.of)
        this.add(b, HERD_X[i] ?? 0, back, i * 0.29)
        back += b.length * HERD_GAP
      }
    } else {
      const t = m.boar
      const b = new Boar(t?.size ?? sizeOfKind(m.kind), !!t?.of)
      this.add(b, 0, 0, 0)
      // a sibling brings the boar it came for along behind (its own size and colour, out of step)
      if (t?.of) this.add(new Boar(t.size, false), -0.3, b.length * 0.85, 0.5)
    }
    this.landed = new Uint8Array(this.boars.length)
    this.tag = lead ? new Tag(road.follow, tagText(lead)) : null
    this.big = m.kind === 'hogfather' || m.boar?.size === 'hogfather'
    this.seed = seedOf(m.id)
    this.hedge = new Hedge(road.follow, this.seed)
    this.dust = new Puffs(road.follow, 64, false, 0.25, 1.8)
    this.steam = new Puffs(road.follow, 32, false, 0.4, 1.6)
    this.leaves = new Puffs(road.follow, 40, false, -2.2)
    list.push(this)
  }

  private add(b: Boar, x: number, back: number, off: number): void {
    b.root.visible = false
    this.road.follow.add(b.root)
    this.boars.push(b)
    this.xs.push(x)
    this.backs.push(back)
    this.offs.push(off)
  }

  update(p: Phase, f: MomentsFrame, m: Moment): void {
    const rear = rearEdge(f)
    this.shake = 0
    if (p.phase === 'warn') this.warn(p, f, rear)
    else this.chase(p, f, m, rear)
    this.dust.step(f.dt, f.speedMps * 0.7, f.still)
    this.steam.step(f.dt, f.speedMps * 0.45, f.still)
    this.leaves.step(f.dt, f.speedMps, f.still)
  }

  /** The hedge rustling and the eyes in it; at the end, the boars bursting out of it into the lane. */
  private warn(p: Phase, f: MomentsFrame, rear: number): void {
    const e = p.t * 1000
    const out = e >= RUSTLE_MS
    const lead = this.boars[0]!
    // left on the verge as the rider rides by: just behind them as the boar bursts out (held there under Reduce Motion)
    const hz = rear - HEDGE_BACK_M + (f.still ? 0 : Math.min(HEDGE_AHEAD_M, (f.speedMps * (RUSTLE_MS - e)) / 1000))
    // rustling and dropping leaves until it bursts; the eyes on from a second in and held, out with the burst
    this.hedge.show(hz, f.still || out ? null : p.t, (f.still || e > 1000) && !out)
    if (!f.still && !out) {
      const k = Math.floor(e / 140)
      if (k !== this.leafAt) {
        this.leafAt = k
        const u = hash(this.seed, k)
        this.leaves.emit(VERGE_X + (u - 0.5) * 0.5, 0.75 + u * 0.3, hz + (hash(k, this.seed) - 0.5) * 1.3, (u - 0.5) * 0.3, 0.2, 0, 1.2, 0.05, LEAF[k % LEAF.length]!)
      }
    }
    if (!out) {
      for (let i = 0; i < this.boars.length; i++) this.boars[i]!.root.visible = false
      this.tag?.hide()
      return
    }
    // the burst: out of the hedge in a leap, down into the lane, leaves flying, a puff of dust as each lands
    if (!this.burst && !f.still) {
      this.burst = true
      for (let i = 0; i < 18; i++) {
        const a = hash(this.seed + 1, i)
        this.leaves.emit(VERGE_X + 0.3, 0.4 + a * 0.5, hz + (hash(i, this.seed + 2) - 0.5) * 1.2, 1 + a * 2.2, 1.2 + hash(i, 5) * 2, (hash(i, 6) - 0.5) * 1.6, 1.3, 0.055, LEAF[i % LEAF.length]!)
      }
    }
    const u = f.still ? 1 : clamp01((e - RUSTLE_MS) / BURST_MS)
    const land = snoutZ(rear, 1, lead.s)
    for (let i = this.boars.length - 1; i >= 0; i--) {
      const b = this.boars[i]!
      const k = f.still ? 1 : clamp01(u * 1.2 - i * 0.12)
      b.root.visible = k > 0
      if (k <= 0) continue
      const kx = easeOut(k)
      const x = lerp(VERGE_X + 0.3, this.xs[i]!, kx)
      const z = lerp(hz, land - this.backs[i]!, kx)
      const hop = f.still ? 0 : Math.sin(k * Math.PI) * 0.45 * Math.max(0.6, b.s)
      b.place(x, z, (1 - kx) * 1.1, hop)
      if (k >= 1) b.pose('run', p.t + this.offs[i]!, f.dt, f.still)
      else b.pose('leap', p.t, f.dt, f.still, -0.35 * Math.cos(k * Math.PI))
      b.eyes(false, false)
      if (k > 0.85 && !this.landed[i] && !f.still) {
        this.landed[i] = 1
        kick(this.dust, b, 1.4)
      }
    }
    this.tag?.over(lead, rear)
  }

  /** The gallop after the rider: where the track says (stepped once a second under Reduce Motion), red eyes when close. */
  private chase(p: Phase, f: MomentsFrame, m: Moment, rear: number): void {
    this.hedge.hide()
    const at = f.still ? Math.floor(f.now / 1000) * 1000 : f.now
    const share = m.track ? m.track.shareAt(at) : 1
    const red = m.track ? m.track.redAt(at) : false
    const lead = this.boars[0]!
    const z0 = snoutZ(rear, share, lead.s)
    for (let i = 0; i < this.boars.length; i++) {
      const b = this.boars[i]!
      const back = this.backs[i]!
      const lunge = !f.still && share + back / SPAN_M < LUNGE_SHARE
      b.root.visible = true
      b.place(this.xs[i]! + quarterX(share + back / SPAN_M, b.s), z0 - back)
      const step = b.pose(lunge ? 'lunge' : 'run', p.t + this.offs[i]!, f.dt, f.still)
      b.eyes(red && i === 0, false)
      if (step) {
        kick(this.dust, b, 1)
        breathe(this.steam, b, this.road)
      }
    }
    this.tag?.over(lead, rear)
    // the Hogfather's strides shake the ground: a moment on every other one, about once a second
    if (this.big && !f.still) {
      const n = p.t * lead.hz
      const k = Math.floor(n)
      this.shake = k % 2 === 0 && (n - k) / lead.hz < SHAKE_S ? SHAKE_M : 0
    }
  }

  dispose(): void {
    for (const b of this.boars) b.dispose()
    this.tag?.dispose()
    this.hedge.dispose()
    this.dust.dispose()
    this.steam.dispose()
    this.leaves.dispose()
    const i = this.list.indexOf(this)
    if (i >= 0) this.list.splice(i, 1)
  }
}

// ---- how it ended ----

/** Escaped: out of steam, it skids round sideways, sits panting with its tongue out and steaming, then flops on its back. */
class EscapedProp implements Prop {
  private readonly boars: Boar[] = []
  private readonly xs: number[] = []
  private readonly backs: number[] = []
  private readonly tag: Tag | null
  private readonly dust: Puffs
  private readonly steam: Puffs
  private puffAt = -1
  private dustAt = -1
  /** How far back it was as the chase ended, the gap's share (read once: the track may be filled again later). */
  private share: number | null = null
  constructor(
    private readonly road: Road,
    m: Moment,
  ) {
    const lead = m.herd?.[0] ?? m.boar
    const n = m.herd && m.herd.length > 0 ? m.herd.length : 1
    let back = 0
    for (let i = 0; i < n; i++) {
      const t = m.herd && m.herd.length > 0 ? m.herd[i] : m.boar
      const b = new Boar(t?.size ?? 'wild', !!t?.of)
      road.follow.add(b.root)
      this.boars.push(b)
      this.xs.push(HERD_X[i] ?? 0)
      this.backs.push(back)
      back += b.length * HERD_GAP
    }
    this.tag = lead ? new Tag(road.follow, tagText(lead)) : null
    this.dust = new Puffs(road.follow, 40, false, 0.25, 1.8)
    this.steam = new Puffs(road.follow, 12, false, 0.4, 1.6)
  }

  update(p: Phase, f: MomentsFrame, m: Moment): void {
    const rear = rearEdge(f)
    const lead = this.boars[0]!
    // from where it was as the chase ended (kept on the road the camera sees), left behind slowly
    this.share ??= Math.min(0.7, m.track ? m.track.shareAt(m.at) : 0.6)
    const from = snoutZ(rear, this.share, lead.s)
    const z = from - (f.still ? 0 : ((f.now - m.at) / 1000) * DRIFT_MPS)
    // the skid's dust, a puff from each boar's hooves every 60 ms
    const dustK = p.phase === 'skid' ? Math.floor(p.t / 0.06) : -1
    const puff = dustK >= 0 && dustK !== this.dustAt
    this.dustAt = dustK
    for (let i = 0; i < this.boars.length; i++) {
      const b = this.boars[i]!
      const mid = z - this.backs[i]! - b.snoutM
      b.eyes(false, false)
      if (f.still) {
        // one picture: on its back in the road
        b.placeMid(this.xs[i]!, mid, SKID_YAW)
        b.pose('flop', 0, f.dt, true, 1)
      } else if (p.phase === 'skid') {
        b.placeMid(this.xs[i]!, mid, SKID_YAW * smooth(p.u))
        b.pose('skid', p.t, f.dt, false)
        if (puff) kick(this.dust, b, 1.3 * (1 - p.u * 0.6))
      } else if (p.phase === 'pant') {
        b.placeMid(this.xs[i]!, mid, SKID_YAW)
        b.pose('sit', p.t, f.dt, false, smooth(p.t / 0.25))
        // panting steam, twice a second or so
        const k = Math.floor(p.t * 2.5)
        if (i === 0 && k !== this.puffAt) {
          this.puffAt = k
          breathe(this.steam, b, this.road)
        }
      } else {
        b.placeMid(this.xs[i]!, mid, SKID_YAW)
        b.pose('flop', p.t, f.dt, false, smooth(p.t / 0.4))
      }
    }
    if (this.tag) {
      if (f.still || p.phase !== 'flop') this.tag.over(lead, rear)
      else this.tag.hide()
    }
    this.dust.step(f.dt, f.speedMps * 0.7, f.still)
    this.steam.step(f.dt, f.speedMps * 0.45, f.still)
  }

  dispose(): void {
    for (const b of this.boars) b.dispose()
    this.tag?.dispose()
    this.dust.dispose()
    this.steam.dispose()
  }
}

/** Caught: the lunge, the headbutt on the back wheel, coins spilling onto the road, and the trot off with one. */
class CaughtProp implements Prop {
  private readonly boar: Boar
  private readonly tag: Tag | null
  private readonly coins: Coins
  private readonly spark: Puffs
  private readonly dust: Puffs
  private sparked = false
  constructor(
    private readonly road: Road,
    m: Moment,
  ) {
    const lead = m.herd?.[0] ?? m.boar
    this.boar = new Boar(lead?.size ?? 'wild', !!lead?.of, 'coin')
    road.follow.add(this.boar.root)
    this.tag = lead ? new Tag(road.follow, tagText(lead)) : null
    this.coins = new Coins(road.world, 6)
    this.spark = new Puffs(road.follow, 10, true, 0, 0.6)
    this.dust = new Puffs(road.follow, 24, false, 0.25, 1.8)
  }

  update(p: Phase, f: MomentsFrame): void {
    const rear = rearEdge(f)
    const b = this.boar
    const contact = rear - 0.03
    // at the back wheel's quarter, never straight behind it (quarterX): the rider stays in view
    const qx = quarterX(0, b.s)
    if (f.still) {
      // one picture: at the back wheel, pleased with itself, a coin in its mouth
      b.place(qx, contact - 0.05)
      b.pose('trot', 0, f.dt, true)
      b.eyes(false, true)
      b.hold(true, false)
      this.coins.hide()
      this.tag?.over(b, rear)
    } else if (p.phase === 'lunge') {
      b.place(qx, lerp(snoutZ(rear, LUNGE_SHARE * 0.6, b.s), contact, p.u * p.u))
      b.pose('lunge', p.t, f.dt, false)
      b.eyes(true, false)
      b.hold(false, false)
      this.coins.hide()
      this.tag?.over(b, rear)
    } else if (p.phase === 'butt') {
      // into the back wheel and off it again, a little star of impact
      b.place(qx, contact + Math.sin(Math.PI * clamp01(p.t / 0.16)) * 0.05 - 0.08 * smooth((p.t - 0.16) / 0.25))
      b.pose('butt', p.t, f.dt, false)
      b.eyes(true, false)
      b.hold(false, false)
      this.coins.hide()
      if (!this.sparked) {
        this.sparked = true
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU
          this.spark.emit(0, 0.34, rear + 0.02, Math.cos(a) * 1.1, Math.sin(a) * 1.1, -0.2, 0.3, 0.07, i % 2 ? INK.glint : INK.gold)
        }
      }
      this.tag?.over(b, rear)
    } else if (p.phase === 'spill') {
      // coins hop out of the back pocket onto the road beside it; it dips its head and picks one up
      b.place(qx, contact - 0.1)
      b.pose('stand', p.t, f.dt, false, window01(p.u, 0.32, 0.68, 0.1))
      b.eyes(false, false)
      b.hold(p.u > 0.55, false)
      const from = f.rider ? pocket(f.rider, S1) : this.road.follow.localToWorld(S1.set(0, 1.0, rear + 0.35))
      const to = this.road.follow.localToWorld(S2.set(0.22, 0.03, rear - 0.25))
      this.coins.update(p.u, p.len, from, to, false)
      this.tag?.over(b, rear)
    } else {
      // the trot: past the rider on their right and off up the road, smug, tail wagging, the coin
      const k = smooth(p.u / 0.35)
      b.place(qx - (1 + qx) * k, contact - 0.1 + 9 * p.u * p.u, -0.5 * (1 - k) * Math.min(1, p.u * 8))
      if (b.pose('trot', p.t, f.dt, false)) kick(this.dust, b, 0.7)
      b.eyes(false, true)
      b.hold(true, false)
      this.coins.hide()
      this.tag?.hide()
    }
    this.spark.step(f.dt, 0, f.still)
    this.dust.step(f.dt, f.speedMps * 0.7, f.still)
  }

  dispose(): void {
    this.boar.dispose()
    this.tag?.dispose()
    this.coins.dispose()
    this.spark.dispose()
    this.dust.dispose()
  }
}

/** A bacon decoy: the rasher flies off the road onto the verge, the boar coming veers off after it, and away with it. */
class DecoyProp implements Prop {
  private readonly boar: Boar
  private readonly tag: Tag | null
  private readonly rasher: THREE.Group
  private readonly dust: Puffs
  constructor(
    private readonly road: Road,
    m: Moment,
  ) {
    this.boar = new Boar(m.boar?.size ?? 'wild', !!m.boar?.of, 'rasher')
    road.follow.add(this.boar.root)
    this.tag = m.boar ? new Tag(road.follow, tagText(m.boar)) : null
    this.rasher = rasherModel()
    this.rasher.scale.setScalar(1.5)
    road.follow.add(this.rasher)
    this.dust = new Puffs(road.follow, 24, false, 0.25, 1.8)
  }

  update(p: Phase, f: MomentsFrame): void {
    const rear = rearEdge(f)
    const b = this.boar
    // where it lands: on the verge to the rider's right, a little behind them
    const lx = VERGE_X + 0.25
    const lz = rear - 1.0
    const r = this.rasher
    if (f.still) {
      r.visible = true
      r.position.set(lx, 0.02, lz)
      r.rotation.set(0, 0.4, 0)
      b.root.visible = true
      b.place(lx + 0.14, lz - 0.05, -Math.PI / 2)
      b.pose('stand', 0, f.dt, true, 1)
      b.eyes(false, false)
      b.hold(false, false)
      this.tag?.over(b, rear)
    } else if (p.phase === 'toss') {
      // out of the back pocket in an arc, turning over
      const from = f.rider ? this.road.follow.worldToLocal(pocket(f.rider, S1)) : S1.set(0, 1.0, rear + 0.35)
      const u = p.u
      r.visible = true
      r.position.set(lerp(from.x, lx, u), lerp(from.y, 0.02, u) + Math.sin(u * Math.PI) * 0.9, lerp(from.z, lz, u))
      r.rotation.set(u * 9, 0.4 + u * 3, u * 4)
      b.root.visible = false
      this.tag?.hide()
    } else if (p.phase === 'veer') {
      r.visible = true
      r.position.set(lx, 0.02, lz)
      r.rotation.set(0, 0.4, 0)
      // up the lane from behind, then off the road after it, slowing to a trot as it gets there
      const u = p.u
      const turn = smooth((u - 0.3) / 0.5)
      b.root.visible = true
      b.place(lerp(0, lx + 0.14, smooth((u - 0.35) / 0.45)), lerp(snoutZ(rear, 1, b.s), lz, smooth(Math.min(1, u * 1.25))), (-Math.PI / 2) * turn)
      if (b.pose(u > 0.85 ? 'trot' : 'run', p.t, f.dt, false)) kick(this.dust, b, 1)
      b.eyes(false, false)
      b.hold(false, false)
      this.tag?.over(b, rear)
    } else {
      // gone: away into the trees with it in its mouth
      r.visible = false
      const yaw = -Math.PI / 2 - 0.7
      const d = p.u * 2.2
      b.root.visible = true
      b.place(lx + 0.14 + Math.sin(yaw) * d, lz + Math.cos(yaw) * d, yaw)
      b.pose('trot', p.t, f.dt, false)
      b.eyes(false, false)
      b.hold(false, true)
      this.tag?.hide()
    }
    this.dust.step(f.dt, f.speedMps * 0.7, f.still)
  }

  dispose(): void {
    this.boar.dispose()
    this.tag?.dispose()
    this.rasher.removeFromParent()
    disposeTree(this.rasher)
    this.dust.dispose()
  }
}

/** The boar chases on the 3D road: a prop for each chase, its end and a bacon decoy (`make`), and the Hogfather's shake. */
export class BoarProps {
  private readonly chases: ChaseProp[] = []
  constructor(private readonly road: Road) {}

  /** How far the Hogfather's strides shake the ground this frame, m (0 under Reduce Motion, and for every other boar). */
  get shake(): number {
    let s = 0
    for (let i = 0; i < this.chases.length; i++) s = Math.max(s, this.chases[i]!.shake)
    return s
  }

  /** A boar moment's props, or null for anything else. */
  make(m: Moment): Prop | null {
    switch (m.kind) {
      case 'piglet':
      case 'wildboar':
      case 'razorback':
      case 'hogfather':
      case 'stampede':
        return new ChaseProp(this.road, m, this.chases)
      case 'escaped':
        return new EscapedProp(this.road, m)
      case 'caught':
        return new CaughtProp(this.road, m)
      case 'decoy':
        return new DecoyProp(this.road, m)
      default:
        return null
    }
  }

  /** (The props themselves are freed by whoever made them, as they end.) */
  dispose(): void {
    this.chases.length = 0
  }
}
