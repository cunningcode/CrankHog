import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import riderFemaleUrl from './rider-female.glb?url'
import riderUrl from './rider.glb?url'
import { canStand, isRider, NO_EXTRAS, type BikeLook, type BodyLook, type Look } from '@core/wardrobe'
import type { Emote } from '@core/avatar/animate'
import { waveLift, waveSwing, type Gesture } from '@core/hogbucks/moments'
import { disposeTree } from './dispose'
import { buildArmour, type Joints } from './wardrobe/armour'
import { TUBE_SCALE, barClamp, barCurve, buildChariot, buildSuspensionFork, buildWheel, dropsGrip, gripHalfWidth, hasDrops, isFlatBar } from './wardrobe/bikes'
import { buildBottle, buildChainring, buildComputer, buildDrivetrain, buildHoods, buildSaddle } from './wardrobe/bike-parts'
import { buildEyewear } from './wardrobe/eyewear'
import { HANG, buildPonytail } from './wardrobe/hair'
import type { Cape } from './wardrobe/spartan/cape'
import { wearSpartan } from './wardrobe/spartan'
import { PROPELLER, buildHelmet } from './wardrobe/helmets'
import { goldMaterial, type Posture, type ShopBuilt, type ShopFit, type ShopRig, type ShopState } from './wardrobe/shop-bikes'
import { SHOP_RIGS } from './wardrobe/shop-rigs'
import { MALE_LANDMARKS, paintFrame, paintLook, shoeColour, wearsShoes, type EyeLine, type Landmarks } from './wardrobe/kit-paint'
import { buildShoe } from './wardrobe/shoes'

// A rider on a road bike, in three.js, for the third-person view and the
// profile's avatar. The body is one of Quaternius' Universal Base Characters
// (CC0), male or female, painted in a kit by bone; the bike is built here,
// around the rider, so it always fits. The rider wears their wardrobe (a
// look); a coach's plain kit is worn as a look too. The legs are solved every
// frame (two-bone IK) so the feet stay on pedals that turn at the rider's
// cadence. Rig space: metres, Y up, facing +Z, ground at y = 0.

/** Where the hands are on the bars. */
export type Grip = 'hoods' | 'drops' | 'tops'

/** What the rider is doing this frame, from the ride. */
export interface RiderMotion {
  /** rpm; null or 0 coasts (the pedals come level). */
  cadence: number | null
  speedMps: number
  /** Out of the saddle. */
  standing: boolean
  grip: Grip
  /** How hard, as a share of FTP: harder rides lower and rocks more. */
  effort: number
  /** The road's grade, % (the BMX hops at the top of a climb). */
  gradePct?: number
  /**
   * Reduce Motion: what a shop bike does besides being ridden (the hop, the basket, the flag) holds still, and a gesture
   * is held still (the hand simply up), never waved or windmilled.
   */
  still?: boolean
  /** Off the bike (the avatar): a shop bike shows what it does on a loop. */
  preview?: boolean
  /**
   * A hand off the bars for a moment a friend watching set off (core/hogbucks/moments.ts riderGesture): a wave, the
   * bottle caught, drunk from and tossed, or both arms windmilling on a banana peel; and the dares': stiff-armed with
   * the shock of a bolt, a flex or a thumbs up at the clouds, swatting at mosquitoes, slumped over the bars after a
   * failed dare, out of the saddle up a wall, tucked into a headwind, straining with Sir Loin on the rack, sitting tall
   * for the paparazzi, sitting up in a tailwind. Posed by turning bones only.
   */
  gesture?: Gesture | null
}

type GestureKind = Gesture['kind']
const GESTURE_KINDS: readonly GestureKind[] = ['wave', 'catch', 'drink', 'toss', 'wobble', 'zapped', 'flex', 'thumbs', 'swat', 'slump', 'stand', 'tuck', 'strain', 'pose', 'situp']
/** The hand that waves (the rider's left, +X), and the one that takes the bottle (their right). */
const WAVE_SX = 1
const BOTTLE_SX = -1
/** How quickly a gesture's arm comes up off the bars, and goes back, per second (eased). */
const GESTURE_ON = 9
const GESTURE_OFF = 6

export interface Kit {
  jersey: string
  shorts: string
  skin: string
  helmet: string
  frame: string
  /** A patch on the jersey's back, like a race number: the coach's monogram in their colours. */
  badge?: { text: string; background: string; color: string }
}

/** How wide the back patch is, m. */
const BADGE_M = 0.17

/** The back patch's picture: a disc in the coach's colour, a light ring, and their initials. */
function badgeTexture({ text, background, color }: NonNullable<Kit['badge']>): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.beginPath()
  g.arc(64, 64, 60, 0, Math.PI * 2)
  g.fillStyle = '#f4f2ec'
  g.fill()
  g.beginPath()
  g.arc(64, 64, 52, 0, Math.PI * 2)
  g.fillStyle = background
  g.fill()
  g.fillStyle = color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  // the app's display face if it's loaded, a condensed sans otherwise; two letters a little smaller than one
  g.font = `700 ${text.length > 1 ? 50 : 62}px Saira, "Arial Narrow", sans-serif`
  g.fillText(text, 64, 68)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

const CRANK = 0.1725
const WHEEL_R = 0.336
const BB = new THREE.Vector3(0, 0.27, 0)
const SEAT_ANGLE = (73.5 * Math.PI) / 180
const HEAD_ANGLE = (73 * Math.PI) / 180
const REAR_AXLE = new THREE.Vector3(0, WHEEL_R, -0.41)
/** Half the distance between the pedals, m. */
const Q_HALF = 0.11
/** Where the ankle sits over the pedal spindle at the bottom of the stroke (for the saddle height). */
const ANKLE_OVER_PEDAL = new THREE.Vector3(0, 0.075, -0.07)
/** The leg's reach at the bottom of the stroke, as a share of its length: a little bend left in the knee. */
const BOTTOM_REACH = 0.965
/** The foot from the ball (over the spindle) back to the ankle, held flat, m. */
const BALL_TO_ANKLE = new THREE.Vector3(0, 0.06, -0.115)
/**
 * Toes down through the stroke (ankling), degrees, at crank angle `a` from the
 * top: a little over the top, near flat pushing down, most coming back up.
 */
const ankleTilt = (a: number) => 14.5 - 5.5 * Math.cos(a) - 11 * Math.sin(a)
const TAU = Math.PI * 2

const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const deg = (d: number) => (d * Math.PI) / 180

type Sex = BodyLook['sex']
const TEMPLATE_URL: Record<Sex, string> = { male: riderUrl, female: riderFemaleUrl }
/** Each body is loaded once and cloned for every rider; a failed load is tried again next time. */
const templates = new Map<Sex, Promise<THREE.Object3D>>()
function loadTemplate(sex: Sex): Promise<THREE.Object3D> {
  let t = templates.get(sex)
  if (!t) {
    t = new GLTFLoader().loadAsync(TEMPLATE_URL[sex]).then((g) => g.scene)
    t.catch(() => templates.delete(sex))
    templates.set(sex, t)
  }
  return t
}

/**
 * Where the eyes are in each body's rest pose, m: either side of the middle, and the front of the face there (from
 * the source pack's own eye meshes, which the repacked bodies leave out).
 */
export const EYES: Record<Sex, EyeLine> = { male: { x: 0.033, y: 1.699, z: 0.084 }, female: { x: 0.033, y: 1.656, z: 0.077 } }

/** The ponytail's tie, below the eyes at the back of the head: low enough to come out under any helmet, m. */
const TIE_BELOW_EYES = 0.03

/** A plain kit as a look: road helmet with a jersey stripe, plain jersey, bibs, the road bike, bare eyes, the default body in the kit's skin. */
export function lookFromKit(kit: Kit): Look {
  return {
    helmet: { shape: 'road', shell: kit.helmet, trim: kit.jersey },
    jersey: { pattern: 'plain', base: kit.jersey, trim: [] },
    pants: { pattern: 'bibs', base: kit.shorts, trim: kit.shorts, socks: '#f1f1ee' },
    bike: { frame: 'road', colour: kit.frame, trim: kit.frame, wheels: 'spoked' },
    eyewear: { shape: 'none', frame: '#1b1d22', lens: '#1b1d22' },
    ...NO_EXTRAS,
    body: { sex: 'male', skin: kit.skin, hair: '#3b2518' },
  }
}

/** What a rig is built for beyond the look. */
export interface RigOptions {
  /**
   * Seen up close, face on (the avatar): a chin strap, and the helmet worn up off the brow so the eyes show (see HELMET_UP).
   */
  closeUp?: boolean
  /**
   * Off the bike with no helmet (a coach standing, features/avatar/coach-3d.ts): a full head of hair, a bald top with a
   * fringe round the back and sides, or no hair at all.
   */
  bareHead?: 'hair' | 'bald' | 'none'
  /**
   * The pet stays beside the rider rather than riding on the bike (the avatar, standing or riding, as its pixel picture
   * has it): no pet seat on the tandem or in the cruiser's basket, which carries its baguette.
   */
  petAside?: boolean
}

/**
 * Worn up off the brow, the helmet sits this much higher, m, and tipped back this far, degrees, so its front edge
 * clears the eyes: up close, and over glasses (on the road it otherwise sits low, as the chase camera has always seen
 * it, and the default look is unchanged). Not the centurion's helm, which has its own eye slot.
 */
const HELMET_UP = { up: 0.012, back: 13 }
/** From the ankle forward to the ball of the foot on the body the shoes were made for (rider.glb), m. */
const ANKLE_TO_BALL = 0.12
/** Helmets with a chin strap, seen up close. */
const STRAPPED: ReadonlySet<Look['helmet']['shape']> = new Set(['road', 'aero', 'visor', 'mtb'])

/** A helmet's straps, from in front of each ear down under the chin, for a face with these eyes (rest pose, rig space). */
function chinStrap(eyes: EyeLine): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.7 })
  for (const sx of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.074, eyes.y + 0.01, eyes.z - 0.085),
      new THREE.Vector3(sx * 0.07, eyes.y - 0.04, eyes.z - 0.07),
      new THREE.Vector3(sx * 0.05, eyes.y - 0.095, eyes.z - 0.045),
      new THREE.Vector3(sx * 0.012, eyes.y - 0.118, eyes.z - 0.03),
    ])
    g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 16, 0.0028, 5), mat))
  }
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.008, 0.01), mat)
  buckle.position.set(0, eyes.y - 0.12, eyes.z - 0.03)
  g.add(buckle)
  return g
}

// ---- small helpers, all in the rig's own space (the rig root sits at identity while it is posed) ----

const _a = new THREE.Vector3()
const _tailWant = new THREE.Vector3()
const _tailInRig = new THREE.Quaternion()
const _tailRig = new THREE.Quaternion()
const _tailParent = new THREE.Quaternion()
const _b = new THREE.Vector3()
const _g1 = new THREE.Vector3()
const _g2 = new THREE.Vector3()
const _g3 = new THREE.Vector3()
const _g4 = new THREE.Vector3()
/** A wave style's hand and fingers (rider-rig gestureArm). */
const _sh = new THREE.Vector3()
const _sf = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _pq = new THREE.Quaternion()

const at = (o: THREE.Object3D, out = new THREE.Vector3()) => o.getWorldPosition(out)
/** Scratch for a shop bike's own foot path (the office chair, the stirrups), every frame. */
const _foot = new THREE.Vector3()
/** Scratch for the unicycle's arms, out for balance every frame. */
const _hand = new THREE.Vector3()
const _off = new THREE.Vector3()
const _hint = new THREE.Vector3()

/** Turns a bone by a rotation given in rig space, about its own origin. */
function turn(bone: THREE.Object3D, r: THREE.Quaternion): void {
  bone.parent!.getWorldQuaternion(_pq)
  const local = _pq.clone().invert().multiply(r).multiply(_pq)
  bone.quaternion.premultiply(local)
  bone.updateMatrixWorld(true)
}

/** Turns a bone so its child lies toward `target`. */
function aim(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3): void {
  const p = at(bone, _a)
  const from = at(child, _b).sub(p).normalize()
  const to = target.clone().sub(p).normalize()
  turn(bone, _q.setFromUnitVectors(from, to))
}

/** The middle joint of a two-bone limb reaching from `root` toward `target`, bent toward `hint`. */
function joint(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, hint: THREE.Vector3): THREE.Vector3 {
  const d = target.clone().sub(root)
  const len = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, d.length()))
  const dir = d.normalize()
  const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len)
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
  const bend = hint
    .clone()
    .sub(dir.clone().multiplyScalar(hint.dot(dir)))
    .normalize()
  return root.clone().addScaledVector(dir, a).addScaledVector(bend, h)
}

function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, r2 = r): THREE.Mesh {
  const d = b.clone().sub(a)
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, d.length(), 12), mat)
  m.position.copy(a).addScaledVector(d, 0.5)
  m.quaternion.setFromUnitVectors(Y, d.normalize())
  return m
}

interface Leg {
  sx: number
  thigh: THREE.Bone
  calf: THREE.Bone
  foot: THREE.Bone
  ball: THREE.Bone
  l1: number
  l2: number
  pedal: THREE.Mesh
}

interface Arm {
  sx: number
  upper: THREE.Bone
  lower: THREE.Bone
  hand: THREE.Bone
  finger: THREE.Bone
  l1: number
  l2: number
  /** Where the hand rests on the hood, in the bike's own frame. */
  hood: THREE.Vector3
}

let blob: THREE.Texture | null = null
/** How dark the soft shadow under a bike is, on its own. */
export const BLOB_OPACITY = 0.55
/** A soft round shadow, drawn once. */
function blobTexture(): THREE.Texture {
  if (blob) return blob
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32)
  grad.addColorStop(0, 'rgba(0,0,0,0.75)')
  grad.addColorStop(0.55, 'rgba(0,0,0,0.35)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  blob = new THREE.CanvasTexture(c)
  return blob
}

/** How the rider holds themself: seated, or out of the saddle (and everything between). */
const SEATED: Posture = { pelvis: 34, spine: [10, 8, 6], neck: -28, head: -27 }
const STANDING: Posture = { pelvis: 38, spine: [8, 6, 4], neck: -26, head: -27 }
/** Out of the saddle, the hips go up and forward over the pedals, m. */
const STAND_HIPS = new THREE.Vector3(0, 0.1, 0.17)
/** How far the bike rocks under a standing rider, and the hips sway with each stroke, degrees. */
const ROCK = 7
const SWAY_EASY = 1.1
const SWAY_HARD = 2.6
const SWAY_STANDING = 4
/** In the drops the back goes flatter; on the tops it comes up, degrees. */
const GRIP_LEAN: Record<Grip, number> = { hoods: 0, drops: 10, tops: -9 }
const GRIPS: Grip[] = ['hoods', 'drops', 'tops']
/** A glance to the side now and then: how far, for how long, and how often, s. */
const GLANCE_DEG = 24
const GLANCE_S = 1.7
const GLANCE_EVERY_S = [7, 15] as const

/** How far a closed hand bends each finger at each joint, radians. */
const FINGERS = { index: 0.6, middle: 0.85, ring: 0.95, pinky: 1, thumb: 0.3 } as const
/** A hand this near the bars holds them, and this far off has let go, m. */
const HOLDS_WITHIN = [0.02, 0.12] as const

const Z = new THREE.Vector3(0, 0, 1)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** How fast the propeller turns, rad/s: idly in a breeze standing still, faster with speed. */
const PROP_IDLE = 2.2
const PROP_PER_MPS = 3.2

/** From the head bone (the top of the neck) to the middle of a worn cut-out head, m: up, and a touch forward. */
const FACE_FROM_HEAD = new THREE.Vector3(0, 0.19, 0.04)

export class RiderRig {
  /** Placed on the road by the layer: origin on the ground under the bottom bracket, facing +Z. */
  readonly root = new THREE.Group()
  private crank = 0
  /** How fast the cranks turn, rad/s, eased toward the cadence so a change doesn't jump. */
  private crankRate = 0
  /** 0 seated .. 1 out of the saddle, eased toward what the layer asks for. */
  private stand = 0
  private effort = 0.7
  /** How much of each grip the hands are in, easing from one to the next. */
  private grip: Record<Grip, number> = { hoods: 1, drops: 0, tops: 0 }
  private bar = new THREE.Vector3()
  /** The bike's frame, for its bars: on bullhorns (track, TT) there are no drops, so the hands stay on the hoods; on a flat bar, on the grips. */
  private frame: BikeLook['frame'] = 'road'
  /** Which body this is. */
  sex: Sex = 'male'
  /** The bike and everything on it (not the shadow): the avatar stands it beside the rider. */
  bikeGroup = new THREE.Group()
  /** The soft shadow under the bike. */
  shadow: THREE.Object3D | null = null
  /** The top of the saddle, in the bike's frame: where a hand rests on a parked bike. */
  readonly saddle = new THREE.Vector3()
  /** The middle of the head, where a helmet goes, and the top of the head, standing as modelled (rig space, m). */
  readonly headCentre = new THREE.Vector3()
  headTop = 0
  private propeller: THREE.Object3D | null = null
  private ponytail: THREE.Object3D | null = null
  /** The way the ponytail hangs (rig space), eased toward where gravity and the wind take it. */
  private readonly hang = HANG.clone()
  private clock = 0
  private glanceAt = GLANCE_EVERY_S[0] + Math.random() * 6
  private glanceSide = 1
  private readonly cranks = new THREE.Group()
  private readonly wheels: THREE.Group[] = []
  private readonly legs: Leg[] = []
  private readonly arms: Arm[] = []
  private readonly rest = new Map<THREE.Bone, THREE.Quaternion>()
  private body!: THREE.Object3D
  private bones!: (n: string) => THREE.Bone
  private helmet: THREE.Object3D | null = null
  /** A cut-out head worn in place of the modelled one (see photo-head.ts), kept where the head is. */
  private face: THREE.Object3D | null = null
  private seatedHip = new THREE.Vector3()
  /**
   * How a shop bike seats the rider (wardrobe/shop-bikes.ts), and what it built; null on the wardrobe's own bikes.
   * Everything below is the road bike's unless a shop bike says otherwise.
   */
  private fit: ShopFit | null = null
  private shop: ShopBuilt | null = null
  private seatedPose: Posture = SEATED
  private standPose: Posture = STANDING
  private standHips = STAND_HIPS
  private stands = true
  private bb = BB
  private crankLen = CRANK
  private qHalf = Q_HALF
  private kneeHint = new THREE.Vector3(0.08, 0.1, 1)
  private footPitch = 0
  /** How far the whole rider is off the road this frame (the BMX's hop), m. */
  private lift = 0
  /** Each wheel's radius, and whether the cranks turn it rather than the road. */
  private wheelR: number[] = []
  private wheelDirect: boolean[] = []
  private shopContacts: [number, number] | null = null
  private handAt: THREE.Vector3 | null = null
  private seatForPet: THREE.Object3D | null = null
  private readonly shopState: ShopState = { crank: 0, speedMps: 0, gradePct: 0, moving: false, still: false, preview: false }
  /** How far into each gesture the arms are (0 on the bars, 1 posed), eased; and each one's latest time. */
  private readonly gw = Object.fromEntries(GESTURE_KINDS.map((k) => [k, 0])) as Record<GestureKind, number>
  private readonly gt = Object.fromEntries(GESTURE_KINDS.map((k) => [k, { t: 0, u: 0 }])) as Record<GestureKind, { t: number; u: number }>
  private gestureStill = false
  /** The wave's style from the shop (core/hogbucks/flair.ts), kept while the arm goes back to the bars. */
  private waveStyle: Emote | null = null
  /** The mouth, in the head bone's own frame (taken in the rest pose): where the bottle goes. */
  private readonly mouthLocal = new THREE.Vector3()
  private readonly fingers: { bone: THREE.Bone; side: 'l' | 'r'; axis: THREE.Vector3; closed: number }[] = []

  private constructor() {}

  /** Where the tyres touch the road, m along the bike from its origin (rear, then front): for setting it down on the ground. */
  get contacts(): [number, number] {
    return this.shopContacts ?? [this.wheels[0]?.position.z ?? REAR_AXLE.z, this.wheels[1]?.position.z ?? -REAR_AXLE.z]
  }

  /** Where a standing rider's hand rests on the bike parked beside them (the saddle, but on a few shop bikes). */
  get handRest(): THREE.Vector3 {
    return this.handAt ?? this.saddle.clone().add(new THREE.Vector3(0, 0.07, 0.03))
  }

  /** Where a pet rides on the bike (the tandem's back seat, the cruiser's basket), or null. */
  get petSeat(): THREE.Object3D | null {
    return this.seatForPet
  }

  /** The wheels' middles, rear then front, in the bike's frame (a wheel's own frame may be inside a castor or a spring). */
  get wheelCentres(): THREE.Vector3[] {
    return this.wheels.map((w) => {
      const p = new THREE.Vector3()
      w.updateWorldMatrix(true, false)
      w.getWorldPosition(p)
      return this.bikeGroup.worldToLocal(p)
    })
  }

  /**
   * A rider in `kit`, wearing `look` if given: the body (sex, skin, hair) then comes from the look, and the kit's colours
   * only give the back patch. Without one, the kit is worn as a plain look on the default body in the kit's skin.
   */
  static async create(kit: Kit, look?: Look, opts: RigOptions = {}): Promise<RiderRig> {
    const wear = look ?? lookFromKit(kit)
    const rig = new RiderRig()
    const sex: Sex = wear.body.sex === 'female' ? 'female' : 'male'
    rig.sex = sex
    const body = cloneSkinned(await loadTemplate(sex))
    rig.body = body
    rig.root.add(body)
    let mesh: THREE.SkinnedMesh | null = null
    body.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh
    })
    if (!mesh) throw new Error('rider model has no skinned mesh')
    const skinned: THREE.SkinnedMesh = mesh
    rig.root.updateMatrixWorld(true)
    const bone = (n: string) => {
      const b = skinned.skeleton.bones.find((x) => x.name === n)
      if (!b) throw new Error(`rider model has no ${n}`)
      return b
    }
    rig.bones = bone
    for (const b of skinned.skeleton.bones) rig.rest.set(b, b.quaternion.clone())
    rig.measureFingers()
    // the mouth, a little under the eyes and at the face's front, kept in the head's frame so it follows every nod
    bone('Head').worldToLocal(rig.mouthLocal.set(0, EYES[sex].y - 0.068, EYES[sex].z + 0.012))

    // painted while the body still stands as modelled; a body other than the male's through its own landmarks
    const top = new THREE.Box3().setFromObject(skinned).max.y
    const y = (n: string) => at(bone(n)).y
    const landmarks: Landmarks = {
      ankle: y('foot_l'),
      knee: y('calf_l'),
      hip: y('thigh_l'),
      waist: y('spine_01'),
      chest: y('spine_03'),
      shoulder: y('upperarm_l'),
      neck: y('neck_01'),
      head: y('Head'),
      top,
      shoulderX: Math.abs(at(bone('upperarm_l')).x),
    }
    const eyes = EYES[sex]
    const bare = opts.bareHead
    // the shop's riders have no hair of their own: a skull, a hog, a photo head (core/wardrobe/riders.ts)
    const hairless = bare === 'none' || isRider(wear.jersey)
    const hair = hairless ? null : { colour: wear.body.hair, eyes, long: sex === 'female', bald: bare === 'bald' }
    const spartan = paintLook(skinned, wear, wear.body.skin, { frame: paintFrame(landmarks), hair, eyes })

    // the shoes, over the feet
    if (wearsShoes(wear))
      for (const s of ['l', 'r'] as const) {
        const [ankle, ball] = [at(bone(`foot_${s}`)), at(bone(`ball_${s}`))]
        const shoe = buildShoe(shoeColour(wear), Math.sign(ankle.x) || 1)
        const long = Math.hypot(ball.x - ankle.x, ball.z - ankle.z)
        shoe.scale.setScalar(long / ANKLE_TO_BALL)
        shoe.position.set(ankle.x, 0, ankle.z + 0.012)
        shoe.rotation.y = Math.atan2(ball.x - ankle.x, ball.z - ankle.z) * 0.8
        rig.root.add(shoe)
        bone(`foot_${s}`).attach(shoe)
      }

    // the helmet, on the head bone while the body still stands as modelled (none on a bare head)
    const head = bone('Head')
    rig.headCentre.set(0, top - 0.098, at(head).z + 0.01)
    rig.headTop = top
    if (!bare) {
      const helmet = buildHelmet(wear.helmet)
      helmet.position.copy(rig.headCentre)
      if ((opts.closeUp || wear.eyewear.shape !== 'none') && wear.helmet.shape !== 'crested') {
        helmet.position.y += HELMET_UP.up
        helmet.rotation.x = -deg(HELMET_UP.back)
        rig.helmetLifted = true
      }
      rig.root.add(helmet)
      head.attach(helmet)
      rig.helmet = helmet
      rig.propeller = helmet.getObjectByName(PROPELLER) ?? null
    }
    if (opts.closeUp && !bare && STRAPPED.has(wear.helmet.shape)) {
      const strap = chinStrap(eyes)
      rig.root.add(strap)
      head.attach(strap)
    }
    // eyewear in front of the eyes
    if (wear.eyewear.shape !== 'none') {
      const glasses = buildEyewear(wear.eyewear)
      glasses.position.set(0, eyes.y, eyes.z)
      rig.root.add(glasses)
      head.attach(glasses)
    }
    // her ponytail, out from under the back of the helmet (none on a bald or hairless head)
    // (nor out of a closed helm)
    if (sex === 'female' && bare !== 'bald' && !hairless && (bare || wear.helmet.shape !== 'crested')) {
      const tie = new THREE.Vector3(0, eyes.y - TIE_BELOW_EYES, 0)
      tie.z = backOfHead(skinned, tie.y) - 0.006
      const tail = buildPonytail(wear.body.hair)
      tail.position.copy(tie)
      rig.root.add(tail)
      head.attach(tail)
      rig.ponytail = tail
    }
    // armour that moves with a bone (greaves, shoulder plates, hems), placed while the body still stands as modelled;
    // on a body other than the male's, at its own joints
    const joints: Joints | undefined =
      paintFrame(landmarks) === null
        ? undefined
        : { knee: at(bone('calf_l')), ankle: at(bone('foot_l')).add(new THREE.Vector3(0, 0.1 - MALE_LANDMARKS.ankle, 0)) }
    if (spartan) rig.cape = wearSpartan(spartan, skinned, rig.root, bone)
    for (const piece of buildArmour(wear, joints)) {
      rig.root.add(piece.mesh)
      bone(piece.bone).attach(piece.mesh)
    }

    // the back patch: on the upper back, a hair off the jersey, found from the body's own shape at that height
    if (kit.badge) {
      const spine = bone('spine_03')
      const centre = at(spine)
      const pos = skinned.geometry.getAttribute('position')
      const v = new THREE.Vector3()
      let back = Infinity
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(skinned.matrixWorld)
        if (Math.abs(v.x - centre.x) < 0.05 && Math.abs(v.y - centre.y) < 0.05) back = Math.min(back, v.z)
      }
      if (Number.isFinite(back)) {
        const patch = new THREE.Mesh(
          new THREE.PlaneGeometry(BADGE_M, BADGE_M),
          new THREE.MeshStandardMaterial({ map: badgeTexture(kit.badge), alphaTest: 0.5, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 }),
        )
        // facing back (the rider faces +Z), a little below the shoulder blades
        patch.position.set(centre.x, centre.y - 0.02, back - 0.012)
        patch.rotation.y = Math.PI
        rig.root.add(patch)
        spine.attach(patch)
      }
    }

    // the rider's own measurements
    const len = (a: string, b: string) => at(bone(a)).distanceTo(at(bone(b)))
    const leg = len('thigh_l', 'calf_l') + len('calf_l', 'foot_l')
    const arm = len('upperarm_l', 'lowerarm_l') + len('lowerarm_l', 'hand_l')

    // the saddle goes where this leg reaches the bottom of the stroke, up the seat tube
    const up = new THREE.Vector3(0, Math.sin(SEAT_ANGLE), -Math.cos(SEAT_ANGLE))
    const a = new THREE.Vector3(0, -CRANK, 0).add(ANKLE_OVER_PEDAL)
    const ua = up.dot(a)
    const reach = BOTTOM_REACH * leg
    rig.seatedHip = BB.clone().addScaledVector(up, ua + Math.sqrt(ua * ua - a.lengthSq() + reach * reach))
    // a shop bike seats the rider its own way: the hips somewhere else, held another way, the cranks elsewhere
    const shopRig = SHOP_RIGS[wear.bike.frame]
    const fit = shopRig?.fit({ leg, arm }) ?? null
    if (fit) {
      if (fit.road) fit.hip = rig.seatedHip.clone()
      else rig.seatedHip = fit.hip.clone()
      rig.fit = fit
      rig.seatedPose = fit.seated
      rig.standPose = fit.standing
      rig.standHips = fit.standHips ?? new THREE.Vector3()
      rig.stands = !!fit.standHips && canStand(wear.bike.frame)
      rig.bb = fit.bb
      rig.crankLen = fit.crank
      rig.qHalf = fit.q
      rig.kneeHint = fit.knee.clone()
      rig.footPitch = fit.footPitch
    }

    // seated, the hands fall a little ahead of and below the shoulders: the bars are built to meet them there
    rig.holdBody(0, 0)
    const flat = isFlatBar(wear.bike.frame)
    for (const s of ['l', 'r'] as const) {
      const sh = at(bone(`upperarm_${s}`))
      const sx = Math.sign(sh.x) || (s === 'l' ? 1 : -1)
      let hood = sh.clone().addScaledVector(new THREE.Vector3(0, -0.78, 0.63).normalize(), 0.93 * arm)
      // a flat bar is held wide, and a little higher and nearer: a mountain bike sits the rider up
      if (flat) hood.add(new THREE.Vector3(0, 0.05, -0.04))
      hood.x = sx * gripHalfWidth(wear.bike.frame)
      if (fit && !fit.road) hood = fit.grip(sh, sx, arm)
      rig.arms.push({
        sx,
        upper: bone(`upperarm_${s}`),
        lower: bone(`lowerarm_${s}`),
        hand: bone(`hand_${s}`),
        finger: bone(`middle_01_${s}`),
        l1: len(`upperarm_${s}`, `lowerarm_${s}`),
        l2: len(`lowerarm_${s}`, `hand_${s}`),
        hood,
      })
    }

    const parts =
      shopRig && fit
        ? rig.buildShopBike(shopRig, fit, opts.petAside ? { ...wear, pet: { kind: 'none' } } : wear, rig.arms.map((a) => a.hood))
        : rig.buildBike(
            wear.bike,
            rig.seatedHip,
            rig.arms.map((a) => a.hood),
          )
    for (const s of ['l', 'r'] as const) {
      const thigh = bone(`thigh_${s}`)
      rig.legs.push({
        sx: Math.sign(at(thigh).x) || (s === 'l' ? 1 : -1),
        thigh,
        calf: bone(`calf_${s}`),
        foot: bone(`foot_${s}`),
        ball: bone(`ball_${s}`),
        l1: len(`thigh_${s}`, `calf_${s}`),
        l2: len(`calf_${s}`, `foot_${s}`),
        pedal: parts.pedals[rig.legs.length]!,
      })
    }
    if (opts.petAside) rig.seatForPet = null
    rig.update(0, { cadence: 0, speedMps: 0, standing: false, grip: 'hoods', effort: 0.7 })
    return rig
  }

  /** Each finger's turn toward the palm, about its own knuckle, and how far a closed hand takes it, radians. */
  private measureFingers(): void {
    for (const s of ['l', 'r'] as const) {
      const bone = this.bones
      const across = at(bone(`index_01_${s}`))
        .sub(at(bone(`pinky_01_${s}`)))
        .normalize()
        .multiplyScalar(s === 'l' ? -1 : 1)
      for (const [finger, closed] of Object.entries(FINGERS))
        for (const k of [1, 2, 3] as const) {
          const b = bone(`${finger}_0${k}_${s}`)
          if (finger === 'thumb' && k === 1) continue
          const axis = across.clone().applyQuaternion(b.parent!.getWorldQuaternion(new THREE.Quaternion()).invert())
          this.fingers.push({ bone: b, side: s, axis, closed: closed * (k === 1 ? 0.75 : 1) })
        }
    }
  }

  /** Closes a hand by `k` (0 open flat as modelled, 1 round a bar). From the rest pose, once a frame. */
  curlHand(side: 'l' | 'r', k: number): void {
    if (k < 0.01) return
    for (const f of this.fingers) if (f.side === side) f.bone.quaternion.premultiply(_q.setFromAxisAngle(f.axis, f.closed * k))
  }

  /** Every bone back as modelled (standing, arms out in a T), the body where it was loaded. */
  toRest(): void {
    for (const [b, q] of this.rest) b.quaternion.copy(q)
    this.body.position.set(0, 0, 0)
    this.root.updateMatrixWorld(true)
  }

  /** The body from the waist up, leaning onto the bars, its hips at the saddle (or above the pedals, standing). */
  private holdBody(stand: number, sway: number, extra: { lean: number; nod: number; yaw: number } = { lean: 0, nod: 0, yaw: 0 }): void {
    const bone = this.bones
    this.toRest()
    const lean = (n: string, d: number) => turn(bone(n), _q.setFromAxisAngle(X, deg(d)))
    const [SEAT, STAND] = [this.seatedPose, this.standPose]
    lean('pelvis', mix(SEAT.pelvis, STAND.pelvis, stand) + extra.lean * 0.4)
    turn(bone('pelvis'), _q.setFromAxisAngle(Z, deg(sway)))
    for (let i = 0; i < 3; i++) lean(`spine_0${i + 1}`, mix(SEAT.spine[i]!, STAND.spine[i]!, stand) + extra.lean * 0.2)
    // the shoulders and head stay steadier than the hips
    turn(bone('spine_03'), _q.setFromAxisAngle(Z, deg(-sway * 0.6)))
    // the lower the back, the further the neck tips up to keep the eyes on the road
    lean('neck_01', mix(SEAT.neck, STAND.neck, stand) - extra.lean * 0.55)
    turn(bone('neck_01'), _q.setFromAxisAngle(Z, deg(-sway * 0.3)))
    lean('Head', mix(SEAT.head, STAND.head, stand) - extra.lean * 0.35 + extra.nod)
    if (extra.yaw) turn(bone('Head'), _q.setFromAxisAngle(Y, deg(extra.yaw)))
    const hips = at(bone('thigh_l'))
      .add(at(bone('thigh_r')))
      .multiplyScalar(0.5)
    const want = this.seatedHip.clone().addScaledVector(this.standHips, stand)
    want.y += this.lift
    this.body.position.add(want.sub(hips))
    this.root.updateMatrixWorld(true)
  }

  private buildBike(look: BikeLook, hip: THREE.Vector3, hoods: THREE.Vector3[]): { pedals: THREE.Mesh[] } {
    const k = TUBE_SCALE[look.frame]
    // the gold-plated bike is the road bike in polished gold, with a light of its own to shine under
    const gold = look.frame === 'gold' ? goldMaterial(look.colour) : null
    const frame =
      gold ??
      new THREE.MeshStandardMaterial({
        color: look.colour,
        roughness: 0.3,
        metalness: 0.25,
      })
    const black = new THREE.MeshStandardMaterial({
      color: '#141518',
      roughness: 0.8,
    })
    const rim =
      gold?.clone() ??
      new THREE.MeshStandardMaterial({
        color: '#25272c',
        roughness: 0.45,
        metalness: 0.3,
      })
    const metal =
      gold?.clone() ??
      new THREE.MeshStandardMaterial({
        color: '#b9bcc2',
        roughness: 0.3,
        metalness: 0.8,
      })
    const bike = new THREE.Group()
    const add = (...o: THREE.Object3D[]) => bike.add(...o)

    // the front end, worked back from the hoods (or a flat bar's grips)
    const flat = isFlatBar(look.frame)
    const bar = barClamp(look.frame, hoods[0]!.clone().add(hoods[1]!).multiplyScalar(0.5))
    // a mountain bike's stem is short
    const htTop = bar.clone().add(new THREE.Vector3(0, -0.035, flat ? -0.065 : -0.1))
    const steer = new THREE.Vector3(0, -Math.sin(HEAD_ANGLE), Math.cos(HEAD_ANGLE))
    const htBot = htTop.clone().addScaledVector(steer, 0.15)
    const front = htTop
      .clone()
      .addScaledVector(steer, (htTop.y - WHEEL_R) / Math.sin(HEAD_ANGLE))
      .add(new THREE.Vector3(0, 0, 0.045))
    const seatDir = new THREE.Vector3(0, Math.sin(SEAT_ANGLE), -Math.cos(SEAT_ANGLE))
    const stTop = BB.clone().addScaledVector(seatDir, Math.min(0.52, hip.distanceTo(BB) - 0.2))
    // the sit bones are behind and below the hip joints
    const saddle = hip.clone().add(new THREE.Vector3(0, -0.1, -0.065))
    this.bar = bar.clone()

    add(
      tube(BB, stTop, 0.016 * k, frame),
      tube(stTop, htTop.clone().addScaledVector(steer, 0.025), 0.015 * k, frame),
      tube(BB, htBot, 0.021 * k, frame, 0.019 * k),
      tube(htTop.clone().addScaledVector(steer, -0.01), htBot.clone().addScaledVector(steer, 0.01), 0.022 * Math.max(1, k), frame),
      tube(stTop, saddle.clone().add(new THREE.Vector3(0, -0.02, 0)), 0.0135, black),
    )
    for (const sx of [-1, 1]) {
      const rear = REAR_AXLE.clone().setX(sx * 0.065)
      add(tube(BB.clone().setX(sx * 0.04), rear, 0.01 * k, frame))
      add(
        tube(
          stTop
            .clone()
            .addScaledVector(seatDir, -0.03)
            .setX(sx * 0.025),
          rear,
          0.008 * k,
          frame,
        ),
      )
      if (!flat) add(tube(htBot.clone().setX(sx * 0.035), front.clone().setX(sx * 0.05), 0.011 * k, frame, 0.016 * k))
    }
    if (flat) add(buildSuspensionFork(htBot, front, look, { black, metal }))
    // a steel frame's lugs, and the decal down an aero or TT frame's down tube
    if (look.frame === 'steel') {
      const lug = new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.2, metalness: 0.9 })
      for (const p of [BB, stTop, htTop.clone().addScaledVector(steer, 0.01), htBot]) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), lug)
        m.position.copy(p)
        add(m)
      }
    }
    if (look.frame === 'aero' || look.frame === 'tt') {
      const decal = tube(BB.clone().lerp(htBot, 0.25), BB.clone().lerp(htBot, 0.75), 0.021 * k + 0.001, new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.4 }))
      decal.scale.set(0.35, 1, 1.02)
      add(decal)
    }
    // saddle, stem, bars (drops, bullhorns, or bullhorns with TT extensions) and hoods
    this.saddle.copy(saddle).add(new THREE.Vector3(0, 0.0125, 0.025))
    add(...buildSaddle(this.saddle, black, metal), tube(htTop, bar, 0.016, black))
    add(tube(bar.clone().setX(-0.2), bar.clone().setX(0.2), 0.012, black))
    const drops = hasDrops(look.frame)
    this.frame = look.frame
    for (const sx of [-1, 1]) {
      const path = new THREE.CatmullRomCurve3(barCurve(look.frame, sx, bar))
      add(new THREE.Mesh(new THREE.TubeGeometry(path, 24, 0.012, 8), black))
      if (flat) {
        // rubber grips at the ends, and a brake lever reaching forward of each
        const [end] = path.getPoints(1).slice(-1)
        const inner = path.getPointAt(0.55)
        const grip = tube(inner, end!, 0.016, black)
        const lever = tube(inner.clone().add(new THREE.Vector3(-sx * 0.01, 0, 0)), inner.clone().add(new THREE.Vector3(sx * 0.07, -0.01, 0.045)), 0.0045, metal)
        add(grip, lever)
      }
      if (look.frame === 'tt') {
        add(tube(new THREE.Vector3(sx * 0.06, bar.y + 0.04, bar.z - 0.02), new THREE.Vector3(sx * 0.06, bar.y + 0.06, bar.z + 0.3), 0.011, black))
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.1), black)
        pad.position.set(sx * 0.07, bar.y + 0.06, bar.z + 0.02)
        add(pad)
      }
    }

    if (drops) add(buildHoods(bar, black))
    if (!flat && look.frame !== 'chariot') {
      if (look.frame !== 'tt') add(buildComputer(bar, black))
      if (look.frame !== 'track') add(buildBottle(BB, htBot, look.frame === 'gold' ? look.colour : look.trim, black))
    }
    add(...buildDrivetrain(BB, REAR_AXLE, look.frame !== 'track', metal, black))

    // wheels
    for (const axle of [REAR_AXLE, front]) {
      const w = buildWheel(look, axle === REAR_AXLE, WHEEL_R, { black, rim, metal })
      w.position.copy(axle)
      add(w)
      this.wheels.push(w)
    }
    if (look.frame === 'chariot') add(buildChariot(look, REAR_AXLE, WHEEL_R, bar))

    // the crankset turns as one; the pedals are placed each frame
    this.cranks.position.copy(BB)
    this.cranks.add(buildChainring(rim))
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, CRANK, 0.026), black)
      arm.position.x = sx * 0.09
      arm.position.y = sx < 0 ? CRANK / 2 : -CRANK / 2
      this.cranks.add(arm)
    }
    add(this.cranks)
    const pedals = [0, 1].map(() => new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.014, 0.065), black))
    add(...pedals)

    // a soft shadow to sit it on the road; it stays flat when the bike rocks
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: blobTexture(),
        transparent: true,
        opacity: BLOB_OPACITY,
        depthWrite: false,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.scale.set(0.75, 1.75, 1)
    shadow.position.set(0, 0.03, (REAR_AXLE.z + front.z) / 2)
    this.root.add(shadow)
    this.shadow = shadow

    this.bikeGroup = bike
    this.root.add(bike)
    return { pedals }
  }

  /** A shop bike (wardrobe/shop-bikes.ts), built round the rider where its fit seated them. */
  private buildShopBike(shopRig: ShopRig, fit: ShopFit, look: Look, hoods: THREE.Vector3[]): { pedals: THREE.Mesh[] } {
    const mats = {
      frame: new THREE.MeshStandardMaterial({ color: look.bike.colour, roughness: 0.3, metalness: 0.25 }),
      black: new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.8 }),
      rim: new THREE.MeshStandardMaterial({ color: '#25272c', roughness: 0.45, metalness: 0.3 }),
      metal: new THREE.MeshStandardMaterial({ color: '#b9bcc2', roughness: 0.3, metalness: 0.45 }),
    }
    const built = shopRig.build({ look, fit, hoods, mats })
    this.shop = built
    this.frame = look.bike.frame
    this.bar = built.bar.clone()
    this.saddle.copy(built.saddle)
    this.handAt = built.handRest.clone()
    this.seatForPet = built.petSeat
    this.shopContacts = built.contacts
    for (const w of built.wheels) {
      this.wheels.push(w.obj)
      this.wheelR.push(w.r)
      this.wheelDirect.push(w.direct)
    }
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: blobTexture(),
        transparent: true,
        opacity: BLOB_OPACITY,
        depthWrite: false,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.scale.set(built.shadow.width, built.shadow.length, 1)
    shadow.position.set(0, 0.03, built.shadow.z)
    this.root.add(shadow)
    this.shadow = shadow
    this.bikeGroup = built.group
    this.root.add(built.group)
    return { pedals: built.pedals }
  }

  /** The ponytail hanging with gravity and streaming back with speed (`sway` swings it side to side), and the propeller turning. */
  animateExtras(dt: number, speedMps: number, sway = 0): void {
    this.cape?.step(dt, speedMps, this.calm)
    if (this.propeller) this.propeller.rotation.y = (this.propeller.rotation.y + (PROP_IDLE + PROP_PER_MPS * speedMps) * dt) % TAU
    const tail = this.ponytail
    if (!tail?.parent) return
    const wind = Math.min(1, speedMps / 7)
    // every frame, for every rider with a ponytail: scratch objects, never new ones
    const want = _tailWant.set(sway * 0.35, -(1 - 0.6 * wind), -(0.12 + 1.1 * wind)).normalize()
    this.hang.lerp(want, Math.min(1, dt * 7)).normalize()
    // the tail's own frame turned so it hangs along `hang` in the rig, then as seen from the head it's tied to
    const inRig = _tailInRig.setFromUnitVectors(HANG, this.hang)
    const rig = this.root.getWorldQuaternion(_tailRig)
    const parent = tail.parent.getWorldQuaternion(_tailParent)
    tail.quaternion.copy(parent.invert().multiply(rig).multiply(inRig))
    tail.updateMatrixWorld(true)
  }

  /** The Spartan's cape, a cloth of its own; `calm` (Reduce Motion) lets it hang with nothing fluttering. */
  cape: Cape | null = null
  private calm = false

  /** Whether the helmet is worn up off the brow already (HELMET_UP: shades, or up close). */
  helmetLifted = false

  /** The helmet worn (null for none, or a worn head), for the wardrobe's extras to sit over. */
  get helmetObject(): THREE.Object3D | null {
    return this.helmet
  }

  /** The wheels, rear then front, in the bike's frame. */
  get wheelGroups(): THREE.Group[] {
    return this.wheels
  }

  /** Each wheel's radius, m, in `wheelGroups`' order (a shop bike's own; the road bike's 0.336). */
  get wheelSizes(): number[] {
    return this.wheels.map((_, i) => this.wheelR[i] ?? WHEEL_R)
  }

  /** The middle of the bars, in the bike's frame. */
  get barPoint(): THREE.Vector3 {
    return this.bar
  }

  /** Where the cranks are in their turn, rad (what bobs with the pedal stroke: the jester's bells). */
  get crankAngle(): number {
    return this.crank
  }

  /** The bike's frame (what a costume can carry on it: a rack, a bottle cage). */
  get bikeFrame(): BikeLook['frame'] {
    return this.frame
  }

  /** A bone by name. */
  bone(name: string): THREE.Bone {
    return this.bones(name)
  }

  /** The loaded body (the skeleton's root object), which the rig moves to place the hips. */
  get model(): THREE.Object3D {
    return this.body
  }

  /** Turns a bone by `degrees` about an axis given in rig space (pose with the rig at the origin, see `posed`). */
  turnBone(name: string, axis: THREE.Vector3, degrees: number): void {
    turn(this.bones(name), _q.setFromAxisAngle(axis, deg(degrees)))
  }

  /**
   * Reaches an arm's hand (or a leg's ankle) to `target`, the elbow or knee bent toward `hint`, all in rig space; an
   * arm's hand then points its fingers at `fingers`, a leg's foot its ball at `fingers`.
   */
  reach(limb: 'arm' | 'leg', side: 'l' | 'r', target: THREE.Vector3, hint: THREE.Vector3, fingers?: THREE.Vector3): void {
    const b = this.bones
    const [upper, lower, end, tip] = limb === 'arm' ? [b(`upperarm_${side}`), b(`lowerarm_${side}`), b(`hand_${side}`), b(`middle_01_${side}`)] : [b(`thigh_${side}`), b(`calf_${side}`), b(`foot_${side}`), b(`ball_${side}`)]
    const l1 = at(upper).distanceTo(at(lower, _b))
    const l2 = at(lower).distanceTo(at(end, _b))
    const mid = joint(at(upper), target, l1, l2, hint)
    aim(upper, lower, mid)
    aim(lower, end, target)
    if (fingers) aim(end, tip, fingers)
  }

  /** Poses the rig with `fn` as update does: at the origin, facing +Z, then put back where it stands. */
  posed(fn: () => void): void {
    const p = this.root.position.clone()
    const q = this.root.quaternion.clone()
    const s = this.root.scale.clone()
    this.root.position.set(0, 0, 0)
    this.root.quaternion.identity()
    this.root.scale.set(1, 1, 1)
    this.root.updateMatrixWorld(true)
    fn()
    this.root.position.copy(p)
    this.root.quaternion.copy(q)
    this.root.scale.copy(s)
    this.root.updateMatrixWorld(true)
  }

  /** Where a hand goes on the bars in each grip, in the bike's frame. */
  private gripAt(sx: number, g: Grip, hood: THREE.Vector3): THREE.Vector3 {
    const b = this.bar
    if (g === 'drops') return dropsGrip(this.frame, sx, b) ?? hood.clone()
    if (g === 'tops') return new THREE.Vector3(sx * 0.11, b.y + 0.014, b.z + 0.005)
    return hood.clone()
  }

  /**
   * Wears `face` instead of the modelled head and the helmet: the head is shrunk away into the neck, and the face
   * kept where it was, a little up and forward so the cut-out's chin sits at the collar.
   */
  wearHead(face: THREE.Object3D): void {
    if (this.helmet) this.helmet.visible = false
    this.bones('Head').scale.setScalar(0.01)
    this.face = face
    this.root.add(face)
  }

  /** Frees what the rig put on the GPU (its painted body, bike, helmet and shadow), and takes it out of the scene. A worn head is its owner's to free. */
  dispose(): void {
    this.root.removeFromParent()
    disposeTree(this.root, this.face ? [this.face] : [])
  }

  /** Just over the top of the head (the helmet, or a worn cut-out), in the scene: where a name tag goes. */
  overHead(out: THREE.Vector3): THREE.Vector3 {
    this.bones('Head').getWorldPosition(out)
    out.y += this.face ? 0.42 : 0.3
    return out
  }

  /** A hand, in the scene (`side` 'l' the rider's left, 'r' their right). */
  handWorld(side: 'l' | 'r', out: THREE.Vector3): THREE.Vector3 {
    return this.bones(`hand_${side}`).getWorldPosition(out)
  }

  /** The mouth, in the scene. */
  mouthAt(out: THREE.Vector3): THREE.Vector3 {
    return this.bones('Head').localToWorld(out.copy(this.mouthLocal))
  }

  /** Eases each gesture's arm toward where this frame's gesture wants it (at once, held still under Reduce Motion). */
  private easeGestures(dt: number, g: Gesture | null | undefined, still: boolean): void {
    this.gestureStill = still
    for (const k of GESTURE_KINDS) {
      // held still, nothing windmills and nothing is tossed: the hand is simply up while it's caught, drunk or waving
      const want = g?.kind === k && !(still && (k === 'wobble' || k === 'toss')) ? 1 : 0
      if (g?.kind === k) {
        this.gt[k].t = g.t
        this.gt[k].u = g.u
        if (g.kind === 'wave') this.waveStyle = g.style ?? null
      }
      this.gw[k] = still ? want : this.gw[k] + (want - this.gw[k]) * Math.min(1, dt * (want > this.gw[k] ? GESTURE_ON : GESTURE_OFF))
    }
  }

  /**
   * How the head goes with a gesture: up toward the clouds for a wave, a catch, a flex or a thumbs up, tipped back to drink
   * or with a bolt's shock, turned to the swatting hand, down over the bars slumped or straining, degrees.
   */
  private gestureHead(): { nod: number; yaw: number } {
    const w = this.gw
    return {
      nod: -9 * w.wave - 10 * w.catch - 18 * w.drink - 14 * w.zapped - 10 * w.flex - 6 * w.thumbs - 4 * w.swat + 22 * w.slump + 12 * w.strain - 6 * w.pose - 6 * w.tuck,
      yaw: 14 * w.wave * WAVE_SX + 10 * w.thumbs * WAVE_SX + 12 * w.swat * BOTTLE_SX,
    }
  }

  /** How much further forward (or, negative, upright) a gesture leans the body, degrees: tucked, slumped, straining, sitting up. */
  private gestureLean(): number {
    const w = this.gw
    return 14 * w.tuck + 20 * w.slump + 8 * w.strain - 26 * w.pose - 20 * w.situp - 12 * w.zapped - 18 * w.flex - 6 * w.thumbs
  }

  /**
   * One arm's hand, fingers and elbow hint (rig space) moved off the bars for the gestures playing: blended by each
   * gesture's eased weight, so an arm leaves and goes back to the bars smoothly.
   */
  private gestureArm(a: Arm, sh: THREE.Vector3, hand: THREE.Vector3, fingers: THREE.Vector3, hint: THREE.Vector3): void {
    const w = this.gw
    const still = this.gestureStill
    const blend = (k: number, h: THREE.Vector3, f: THREE.Vector3, n: THREE.Vector3) => {
      if (k <= 0.001) return
      hand.lerp(h, k)
      fingers.lerp(f, k)
      hint.lerp(n, k)
    }
    if (w.wave > 0.001 && this.waveStyle) {
      // a wave in a style from the shop: the pose, eased up off the bars and held (finger guns kicking); into the scratch
      // vectors, never a new one a frame
      const { t } = this.gt.wave
      const k = w.wave * waveLift(t, undefined, still)
      const near = a.sx === WAVE_SX
      const mouth = this.mouthAt(_g4)
      // the hand at `base` plus (x, y, z), the fingers on past it by (fx, fy, fz), the elbow toward the hint
      const pose = (base: THREE.Vector3, x: number, y: number, z: number, fx: number, fy: number, fz: number, hx: number, hy: number, hz: number) => {
        _sh.copy(base).add(_g1.set(x, y, z))
        _sf.copy(_sh).add(_g2.set(fx, fy, fz))
        blend(k, _sh, _sf, _g3.set(hx, hy, hz))
      }
      switch (this.waveStyle) {
        case 'dab':
          if (near) pose(sh, a.sx * 0.34, 0.36, 0.22, a.sx * 0.05, 0.09, 0.03, a.sx, -0.4, -0.2)
          else pose(mouth, a.sx * 0.02, 0.06, 0.1, -a.sx * 0.12, -0.02, -0.08, a.sx, 0.6, 0.4)
          break
        case 'salute':
          if (near) pose(mouth, a.sx * 0.05, 0.12, 0.06, -a.sx * 0.11, 0.02, 0.02, a.sx, -0.3, 0)
          break
        case 'flex':
          if (near) pose(sh, a.sx * 0.2, 0.22, 0.1, -a.sx * 0.08, 0.16, 0, a.sx * 0.4, -1, -0.2)
          break
        case 'finger-guns': {
          const kick = !still && Math.floor(t / 0.3) % 2 === 1 ? 0.06 : 0
          pose(sh, a.sx * 0.12, 0.04 + kick, 0.42, 0, 0.04, 0.14, a.sx * 0.5, -1, 0)
          break
        }
        case 'moonwalk':
          if (near) pose(mouth, a.sx * 0.02, 0.24, -0.02, -a.sx * 0.08, 0.04, 0.02, a.sx, 0.3, -0.3)
          break
      }
    } else if (a.sx === WAVE_SX && w.wave > 0.001) {
      const { t } = this.gt.wave
      const swing = waveSwing(t, undefined, still)
      const lift = waveLift(t, undefined, still)
      const h = sh.clone().add(_g1.set(0.2 + swing * 0.11, 0.4, 0.1))
      blend(w.wave * lift, h, h.clone().add(_g2.set(swing * 0.06, 0.15, 0.05)), _g3.set(1, -0.5, -0.2))
    }
    if (a.sx === BOTTLE_SX) {
      if (w.catch > 0.001) {
        const h = sh.clone().add(_g1.set(-0.12, 0.45, 0.32))
        blend(w.catch, h, h.clone().add(_g2.set(0.02, 0.12, 0.08)), _g3.set(-1, -0.5, -0.1))
      }
      if (w.drink > 0.001) {
        const h = this.mouthAt(_g4).add(_g1.set(-0.03, -0.045, 0.16))
        blend(w.drink, h, h.clone().add(_g2.set(0.05, 0.1, -0.05)), _g3.set(-1, -0.6, 0))
      }
      if (w.toss > 0.001) {
        // out to the side and a little back, then onto the bars again
        const k = w.toss * Math.sin(Math.PI * Math.min(1, this.gt.toss.u))
        const h = sh.clone().add(_g1.set(-0.42, 0.22, -0.06))
        blend(k, h, h.clone().add(_g2.set(-0.12, 0.04, -0.06)), _g3.set(-1, -0.2, -0.5))
      }
    }
    if (w.zapped > 0.001) {
      // a bolt's shock: both arms out stiff, fingers spread, with a small shiver (none under Reduce Motion)
      const shiver = still ? 0 : Math.sin(this.clock * 40 + a.sx) * 0.012
      const h = _g4.copy(sh).add(_g1.set(a.sx * 0.34, 0.08 + shiver, 0.3))
      blend(w.zapped, h, _g2.copy(h).add(_g1.set(a.sx * 0.05, 0.1, 0.05)), _g3.set(a.sx, 0, -0.3))
    }
    if (w.flex > 0.001) {
      // both arms up, bent hard at the elbows out to the sides, fists turned in by the ears, pumping a little
      const pump = still ? 0 : Math.sin(this.clock * TAU * 1.2) * 0.025
      const h = _g4.copy(sh).add(_g1.set(a.sx * 0.15, 0.24 + pump, -0.02))
      blend(w.flex, h, _g2.copy(h).add(_g1.set(-a.sx * 0.07, 0.03, 0)), _g3.set(a.sx, -0.3, -0.15))
    }
    if (a.sx === WAVE_SX && w.thumbs > 0.001) {
      // a thumbs up out in front, fist up
      const h = _g4.copy(sh).add(_g1.set(0.12, 0.12, 0.34))
      blend(w.thumbs, h, _g2.copy(h).add(_g1.set(0, 0.1, 0)), _g3.set(1, -0.8, -0.2))
    }
    if (a.sx === BOTTLE_SX && w.swat > 0.001) {
      // swatting at the mosquitoes by the head (the hand held up there under Reduce Motion)
      const swing = still ? 0 : Math.sin(this.gt.swat.t * TAU * 2.2)
      const h = _g4.copy(sh).add(_g1.set(-0.08 + swing * 0.14, 0.4, 0.14 + swing * 0.05))
      blend(w.swat, h, _g2.copy(h).add(_g1.set(swing * 0.08, 0.08, 0.06)), _g3.set(-1, -0.4, -0.2))
    }
    if (w.wobble > 0.001) {
      // both arms windmilling, half a turn apart, dying away as the bike comes back under control
      const { u } = this.gt.wobble
      const k = w.wobble * (u < 0.75 ? 1 : Math.max(0, (1 - u) / 0.25))
      const ang = this.clock * TAU * 1.7 + (a.sx > 0 ? 0 : 2)
      const h = sh.clone().add(_g1.set(a.sx * (0.34 + Math.cos(ang) * 0.12), 0.12 + Math.sin(ang) * 0.3, 0.1 + Math.cos(ang) * 0.12))
      blend(k, h, h.clone().add(_g2.set(a.sx * 0.1, 0.05, 0)), _g3.set(a.sx, -0.3, -0.2))
    }
  }

  /** Moves things on by `dt` seconds. */
  update(dt: number, m: RiderMotion): void {
    this.clock += dt
    const ease = (rate: number) => Math.min(1, dt * rate)
    this.easeGestures(dt, m.gesture, m.still ?? false)

    // the cranks ease to the cadence; coasting, they slow and stop with the pedals level
    const want = m.cadence && m.cadence > 0 ? (m.cadence / 60) * TAU : 0
    this.crankRate += (want - this.crankRate) * ease(3)
    if (want === 0 && this.crankRate < 0.8) {
      const level = this.crank < Math.PI ? Math.PI / 2 : (3 * Math.PI) / 2
      this.crank += (level - this.crank) * ease(2.5)
    } else this.crank = (this.crank + this.crankRate * dt) % TAU
    // up a surprise wall the rider is out of the saddle, whatever the ride says
    this.stand += (((m.standing || this.gw.stand > 0.5) && this.stands ? 1 : 0) - this.stand) * ease(2.5)
    this.effort += (Math.min(1.8, Math.max(0, m.effort)) - this.effort) * ease(1)
    // a shop bike's hands stay where its fit put them (the tandem's captain has a road bike's bars)
    const fixedHands = !!this.fit && !this.fit.road
    // into a headwind, down in the drops; for the paparazzi and in a tailwind, up on the tops
    const asked: Grip = this.gw.tuck > 0.5 ? 'drops' : this.gw.pose > 0.5 || this.gw.situp > 0.5 ? 'tops' : m.grip
    const grip: Grip = fixedHands || this.stand > 0.5 || (asked === 'drops' && !hasDrops(this.frame)) || (asked === 'tops' && isFlatBar(this.frame)) ? 'hoods' : asked
    let total = 0
    for (const g of GRIPS) total += this.grip[g] += ((g === grip ? 1 : 0) - this.grip[g]) * ease(2.2)
    for (const g of GRIPS) this.grip[g] /= total
    this.wheels.forEach((w, i) => {
      // a penny-farthing's, a unicycle's and a Big Wheel's front wheel go round with the cranks
      if (this.wheelDirect[i]) w.rotation.x = this.crank
      else w.rotation.x = (w.rotation.x + (m.speedMps / (this.wheelR[i] ?? WHEEL_R)) * dt) % TAU
    })
    this.cranks.rotation.x = this.crank
    const still = !!m.still
    if (this.shop) {
      for (const c of this.shop.cranks) c.rotation.x = this.crank
      // one state, filled in place every frame
      const st = this.shopState
      st.crank = this.crank
      st.speedMps = m.speedMps
      st.gradePct = m.gradePct ?? 0
      st.moving = m.speedMps > 0.2
      st.still = still
      st.preview = !!m.preview
      this.lift = this.shop.update(dt, st)
    }

    // a little life: breathing, a nod with each stroke, a look to the side now and then
    const hard = Math.min(1, this.effort / 1.4)
    const breath = Math.sin(this.clock * TAU * (0.2 + 0.25 * hard)) * (0.5 + 1.2 * hard)
    const nod = Math.sin(2 * this.crank) * (0.3 + 0.7 * hard) * (this.crankRate > 1 ? 1 : 0)
    if (this.clock > this.glanceAt + GLANCE_S) {
      this.glanceAt = this.clock + GLANCE_EVERY_S[0] + Math.random() * (GLANCE_EVERY_S[1] - GLANCE_EVERY_S[0])
      this.glanceSide = Math.random() < 0.5 ? -1 : 1
    }
    const g = (this.clock - this.glanceAt) / GLANCE_S
    const yaw = g > 0 && g < 1 ? this.glanceSide * GLANCE_DEG * Math.sin(Math.PI * g) ** 2 * (1 - hard * 0.7) : 0
    let gripLean = 0
    for (const k of GRIPS) gripLean += GRIP_LEAN[k] * this.grip[k]

    // pose with the rig at the origin, then put it back where the layer had it
    const p = this.root.position.clone()
    const q = this.root.quaternion.clone()
    this.root.position.set(0, 0, 0)
    this.root.quaternion.identity()

    // pushing down on the right pedal (the first half-turn) rocks the bike to the left, and the hips go with the stroke
    const push = Math.sin(this.crank) * Math.min(1, this.crankRate / 3)
    // the unicycle rolls under the rider, who sways over it with each stroke (never under Reduce Motion)
    const roll = still ? 0 : (this.fit?.roll ?? 0)
    const sway = still ? 0 : (this.fit?.sway ?? 0)
    this.bikeGroup.quaternion.setFromAxisAngle(Z, deg(-push * (ROCK * this.stand + roll)))
    this.bikeGroup.position.y = this.lift
    const gh = this.gestureHead()
    this.holdBody(this.stand, push * (mix(mix(SWAY_EASY, SWAY_HARD, hard), SWAY_STANDING, this.stand) + sway), { lean: gripLean + hard * 4 + breath * 0.4 + this.gestureLean(), nod: nod + gh.nod, yaw: yaw + gh.yaw })
    // fishtailing on a peel, the body sways over the bike (held still under Reduce Motion: no windmill to sway with)
    if (this.gw.wobble > 0.001) turn(this.bones('spine_02'), _q.setFromAxisAngle(Z, deg(Math.sin(this.clock * 9) * 8 * this.gw.wobble)))
    const onBike = (v: THREE.Vector3) => v.clone().applyQuaternion(this.bikeGroup.quaternion).add(this.bikeGroup.position)

    const balance = this.fit?.hands === 'balance'
    for (const a of this.arms) {
      const sh = at(a.upper)
      if (balance) {
        // no bars: the arms out to the sides for balance, wobbling a little (still under Reduce Motion); scratch
        // vectors, as this runs every frame
        const wobble = still ? 0 : Math.sin(this.clock * 2.3 + a.sx) * 0.06 + Math.sin(this.clock * 5.1) * 0.02
        const hand = _hand.copy(sh).add(_off.set(a.sx * 0.56, -0.12 + wobble * a.sx, 0.06 + wobble * 0.5))
        const elbow = joint(sh, hand, a.l1, a.l2, _hint.set(a.sx * 0.1, -0.5, -0.8))
        aim(a.upper, a.lower, elbow)
        aim(a.lower, a.hand, hand)
        aim(a.hand, a.finger, _off.copy(hand).add(_hint.set(a.sx * 0.1, -0.01, 0.01)))
        this.curlHand(a.sx > 0 ? 'l' : 'r', 0.2)
        continue
      }
      const target = new THREE.Vector3()
      for (const k of GRIPS) target.addScaledVector(this.gripAt(a.sx, k, a.hood), this.grip[k])
      const hand = onBike(target)
      // elbows out on the tops, tucked and bent in the drops
      const hint = onBike(new THREE.Vector3(a.sx * mix(0.7, 0.45, this.grip.drops) + a.sx * 0.3 * this.grip.tops, -0.4, -0.35 - 0.3 * this.grip.drops))
      // round a flat bar's grip the fingers curl down over it
      const flat = isFlatBar(this.frame) ? 1 : 0
      const fingers = hand.clone().add(onBike(new THREE.Vector3(0, -0.02 - 0.05 * this.grip.drops - 0.04 * flat, 0.1 - 0.02 * flat)))
      // a hand off the bars: a wave, the bottle, the windmill
      const held = _off.copy(hand)
      this.gestureArm(a, sh, hand, fingers, hint)
      this.curlHand(a.sx > 0 ? 'l' : 'r', 1 - THREE.MathUtils.smoothstep(held.distanceTo(hand), ...HOLDS_WITHIN))
      const elbow = joint(sh, hand, a.l1, a.l2, hint)
      aim(a.upper, a.lower, elbow)
      aim(a.lower, a.hand, hand)
      aim(a.hand, a.finger, fingers)
    }
    for (const s of this.legs) {
      // the right foot (the chainring side, -X) leads; the left is half a turn behind
      const angle = this.crank + (s.sx < 0 ? 0 : Math.PI)
      // a shop bike whose feet don't go round a crank puts them where they are this far through the stroke: the office
      // chair's pushing the road away, the horse's and the war hog's in their stirrups
      const own = this.fit?.foot
      const pitch = own ? own(angle, s.sx, _foot) : 0
      const pedal = own ? _foot : this.bb.clone().add(new THREE.Vector3(s.sx * this.qHalf, this.crankLen * Math.cos(angle), this.crankLen * Math.sin(angle)))
      const tilt = deg(own ? pitch : ankleTilt(angle) + this.footPitch)
      s.pedal.position.copy(pedal)
      s.pedal.rotation.x = tilt
      const x = own ? pedal.x : s.sx * this.qHalf * 0.85
      const ball = pedal
        .clone()
        .setX(x)
        .add(new THREE.Vector3(0, 0.02, 0))
      const ankle = onBike(ball.clone().add(BALL_TO_ANKLE.clone().applyAxisAngle(X, tilt)))
      const knee = joint(at(s.thigh), ankle, s.l1, s.l2, onBike(new THREE.Vector3(s.sx * this.kneeHint.x, this.kneeHint.y, this.kneeHint.z)).sub(this.bikeGroup.position))
      aim(s.thigh, s.calf, knee)
      aim(s.calf, s.foot, ankle)
      aim(s.foot, s.ball, onBike(ball))
    }
    this.root.position.copy(p)
    this.root.quaternion.copy(q)
    this.root.updateMatrixWorld(true)
    this.calm = m.still === true
    this.animateExtras(dt, m.speedMps, push * (0.5 + this.stand))
    if (this.face) this.root.worldToLocal(this.bones('Head').getWorldPosition(this.face.position)).add(FACE_FROM_HEAD)
  }
}

/** How far back the back of the head is at height `y` (rest pose, near the middle), m. */
function backOfHead(mesh: THREE.SkinnedMesh, y: number): number {
  const pos = mesh.geometry.getAttribute('position')
  let back = 0
  for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) < 0.025 && Math.abs(pos.getY(i) - y) < 0.012) back = Math.min(back, pos.getZ(i))
  return back
}
