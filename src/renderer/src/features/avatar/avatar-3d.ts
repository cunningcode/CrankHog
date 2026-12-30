import * as THREE from 'three'
import { AvatarClock, EMOTE_MS, type ArmPose, type AvatarFocus, type Emote, type Pose } from '@core/avatar/animate'
import type { CoachFace } from '@core/avatar/coaches'
import { isShopFrame, petSize, type Look } from '@core/wardrobe'
import { disposeTree } from '../journeys/rider/dispose'
import { EYES, RiderRig, type Kit } from '../journeys/rider/rider-rig'
import { Extras3D, needsExtras, prepareExtras, setParticleViewport } from '../journeys/rider/wardrobe/extras-3d/frame'
import { placePet3d } from './pet-3d'
import type { PetAct } from '@core/pixel-road/extras'
import { bareHeadFor, dressCoach } from './coach-3d'
import { dropFrame, nextDecorationFrame } from '../journeys/next-frame'

/** The most a pet grown by treats grows beside the 3D avatar, times its starting size: its head and crown stay in the picture. */
const AVATAR_PET_MOST = 2.4

export type { Emote }

// The profile's avatar in 3D: the rider, big, standing beside their parked
// bike and alive like a Mii, or on it pedalling while they're out riding.
// The body, kit and bike are the road's own RiderRig; this adds a face (eyes
// that blink, brows, a mouth) and poses the body standing. What it does and
// when comes from the same clock as the pixel avatar (core/avatar/animate.ts),
// so the two behave alike: breathing, weight shifts, glances, fidgets and the
// emotes asked for. The pixel pose is coarse (a pixel this way or that); here
// every part eases toward it, so it moves smoothly.
//
// Scene space: metres, Y up, the rider at the origin facing +Z. The screen's
// left is the rider's right (-X), where the bike stands; the pixel pose's
// `armL` is that arm, resting on the saddle.

export interface AvatarScene {
  setLook(look: Look): Promise<void>
  /** On the bike pedalling (they're riding now), or standing beside it. */
  setRiding(on: boolean): void
  /** Closes in on a part of the rider standing (the Locker's or the Trough's part), or shows the whole fit; a new part glides the camera back round from any swivel. */
  setFocus(focus: AvatarFocus): void
  /** Swivels the camera round the rider by `radians` (a drag across the picture), from wherever it is. */
  turn(radians: number): void
  /**
   * Looks at the rider from behind (their back is the part being changed), close up or not; or from the front again.
   * `bike`: the bike parked behind them is the part, so the whole fit widens round it, a shop bike's length and all.
   */
  setBehind(on: boolean, bike?: boolean): void
  /** 0 worn out .. 1 fresh: how lively the idle is (yawns and slumps when low, bounces when high). */
  setMood(energy: number): void
  /** Saying a line: the mouth opens and shuts (held still under Reduce Motion). */
  setTalking(on: boolean): void
  play(emote: Emote): void
  /** Stops the render loop while off screen or hidden; resumes. */
  setPaused(paused: boolean): void
  dispose(): void
}

const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
const TAU = Math.PI * 2
const deg = (d: number) => (d * Math.PI) / 180

/** The camera's lens, degrees up and down. */
const FOV = 24
/** Where the camera looks from, standing: a little to the rider's left, so they're turned a touch toward the bike. */
const STAND_AZIMUTH = deg(16)
/** Riding: three-quarter from the front, on the chain's side. */
const RIDE_AZIMUTH = deg(-48)
/** How much of the picture's height the ground and the top of the helmet leave, as shares from the bottom and top. */
const STAND_FRAME = { ground: 0.1, top: 0.08, height: 1.86, width: 1.95 }
const RIDE_FRAME = { ground: 0.14, top: 0.12, height: 1.62, width: 2.0 }
/** A riding frame round a shop bike and its rider, as they sit on it (`up`, m, for a hop over the top). */
function shopRideFrame(rig: RiderRig, up: number): typeof RIDE_FRAME {
  const box = new THREE.Box3().setFromObject(rig.root)
  const size = box.getSize(new THREE.Vector3())
  return { ...RIDE_FRAME, height: Math.max(RIDE_FRAME.height, box.max.y + up + 0.06), width: Math.max(RIDE_FRAME.width, size.z * 1.12) }
}
/** The pedalling on show: a steady 85 rpm at an easy pace, wheels turning, going nowhere. */
const RIDING = { cadence: 85, speedMps: 8.3, standing: false, grip: 'hoods' as const, effort: 0.65 }
/** The time between frames drawn, ms (a little under 1/30 s, so a 60 Hz screen draws every other one). */
const FRAME_MS = 30
/** A jump at its highest, m: the pixel pose's 9 px. */
const LIFT_PER_PX = 0.035

/** How far the camera stands back so a box `height` tall and `width` wide fills the picture at this aspect, m. */
export function fitDistance(fovDeg: number, aspect: number, height: number, width: number): number {
  const t = Math.tan(deg(fovDeg) / 2)
  return Math.max(height / (2 * t), width / (2 * t * aspect))
}

export interface ArmTarget {
  /** The wrist, from the shoulder, in the chest's frame (+X the rider's left, +Z forward), m, for the left arm; the right mirrors x. */
  hand: [number, number, number]
  /** Which way the elbow bends. */
  elbow: [number, number, number]
  /** Which way the fingers point from the wrist. */
  fingers: [number, number, number]
}

/**
 * Each of the pixel figure's arm poses, as a reach from the shoulder (left arm; x mirrors for the right). Sized for an
 * arm of the male body's length (0.49 m), scaled to the rider's own. 'rest' is the hand on the saddle, found from the bike.
 */
export const ARM_POSES: Record<Exclude<ArmPose, 'rest'>, ArmTarget> = {
  down: { hand: [0.055, -0.47, 0.05], elbow: [0.35, 0, -1], fingers: [0.0, -1, 0.15] },
  // swung forward mid-stride
  walk: { hand: [0.06, -0.43, 0.17], elbow: [0.35, 0, -1], fingers: [0.0, -1, 0.3] },
  hip: { hand: [0.03, -0.42, 0.06], elbow: [1, -0.1, -0.6], fingers: [-0.4, -0.3, 0.6] },
  wave1: { hand: [0.21, 0.17, 0.1], elbow: [1, -0.8, 0.1], fingers: [0.3, 1, 0.1] },
  wave2: { hand: [0.08, 0.2, 0.12], elbow: [1, -0.8, 0.1], fingers: [-0.25, 1, 0.1] },
  up: { hand: [0.14, 0.44, 0.06], elbow: [1, 0, -0.3], fingers: [0.1, 1, 0] },
  flex: { hand: [0.2, 0.2, 0.02], elbow: [0.4, -1, -0.2], fingers: [-0.5, 0.6, 0.1] },
  watch: { hand: [-0.17, -0.18, 0.3], elbow: [0.6, -1, 0], fingers: [-1, 0.05, 0.15] },
  chin: { hand: [-0.17, 0.08, 0.17], elbow: [0.5, -1, 0.2], fingers: [-0.3, 0.8, 0.2] },
  mouth: { hand: [-0.16, 0.12, 0.2], elbow: [0.5, -1, 0.3], fingers: [-0.3, 0.6, 0.4] },
  stretch: { hand: [-0.15, 0.47, 0.03], elbow: [1, 0, -0.2], fingers: [-0.1, 1, 0] },
  // the coach's hand signals on the Home infield (core/avatar/coach-talk.ts), drawn only in pixels for now: reaches
  // laid out by eye from the pixel poses, so a 3D coach could make them too
  cup: { hand: [-0.11, 0.14, 0.2], elbow: [1, -0.5, 0.1], fingers: [-0.3, 0.7, 0.4] },
  megaphone: { hand: [-0.08, 0.1, 0.24], elbow: [0.8, -1, 0], fingers: [-0.2, 0.3, 1] },
  point: { hand: [0.42, 0.12, 0.25], elbow: [0.2, -1, -0.2], fingers: [1, 0.15, 0.4] },
  jab: { hand: [0.32, 0.06, 0.28], elbow: [0.3, -1, -0.2], fingers: [1, 0.1, 0.5] },
  pump: { hand: [0.1, 0.44, 0.08], elbow: [1, 0, -0.3], fingers: [0, 1, 0] },
  pumpLow: { hand: [0.18, 0.16, 0.06], elbow: [0.4, -1, -0.2], fingers: [-0.4, 0.7, 0.1] },
  clap: { hand: [-0.13, -0.1, 0.3], elbow: [0.6, -1, 0], fingers: [-0.3, 0.6, 0.6] },
  clapOpen: { hand: [-0.04, -0.1, 0.3], elbow: [0.6, -1, 0], fingers: [-0.1, 0.6, 0.7] },
  beckon: { hand: [0.38, 0.06, 0.25], elbow: [0.3, -1, -0.2], fingers: [0.6, 0.6, 0.4] },
  beckonIn: { hand: [0.28, 0.2, 0.22], elbow: [0.3, -1, -0.2], fingers: [-0.2, 1, 0.2] },
  roll1: { hand: [-0.08, -0.12, 0.3], elbow: [0.6, -1, 0], fingers: [-0.5, 0.3, 0.6] },
  roll2: { hand: [-0.1, -0.24, 0.28], elbow: [0.6, -1, 0], fingers: [-0.5, -0.3, 0.6] },
  fold: { hand: [-0.17, -0.2, 0.17], elbow: [0.8, -1, 0.2], fingers: [-1, 0.05, 0] },
  // the Hogbucks shop's wave styles (core/hogbucks/flair.ts): a dab's arm up and out, its arm bent across the face, a salute
  dabUp: { hand: [0.36, 0.33, 0.08], elbow: [0.4, -1, -0.2], fingers: [0.6, 0.8, 0] },
  dabFace: { hand: [-0.27, 0.2, 0.24], elbow: [1, 0.5, 0.2], fingers: [-1, 0.2, 0.1] },
  salute: { hand: [-0.06, 0.3, 0.15], elbow: [1, -0.3, 0], fingers: [-0.8, 0.5, 0.2] },
  gun: { hand: [0.22, -0.02, 0.32], elbow: [0.5, -1, 0], fingers: [0.5, 0, 1] },
  gunUp: { hand: [0.22, 0.1, 0.3], elbow: [0.5, -1, 0], fingers: [0.5, 0.5, 0.8] },
}

/** How far a moonwalk glides, m, and how far round it turns them on the way, radians. */
const MOONWALK_M = 0.22
const MOONWALK_TURN = 0.9

/** The male body's arm, shoulder to wrist, m: what ARM_POSES were laid out for. */
const ARM_M = 0.4945

type MouthShape = Pose['mouth']

/** A blob shadow's picture: soft and round. */
export function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 1, 32, 32, 32)
  grad.addColorStop(0, 'rgba(20,30,20,0.6)')
  grad.addColorStop(0.5, 'rgba(20,30,20,0.32)')
  grad.addColorStop(1, 'rgba(20,30,20,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

/** Eases `v` toward `to` at `rate` per second. */
const ease = (v: number, to: number, rate: number, dt: number) => v + (to - v) * Math.min(1, dt * rate)
const easeV = (v: THREE.Vector3, to: THREE.Vector3, rate: number, dt: number) => v.lerp(to, Math.min(1, dt * rate))
const smooth = (t: number) => t * t * (3 - 2 * t)

/**
 * Which way the rider faces (radians about Y, 0 to the camera): right round once through a spin, ending exactly where it
 * began; otherwise back to facing out by the short way, eased, so a spin cut short never leaves them looking away.
 */
export function facing(turn: number, spinning: boolean, u: number, dt: number): number {
  if (spinning) return smooth(Math.min(1, Math.max(0, u / 0.95))) * Math.PI * 2
  const short = Math.atan2(Math.sin(turn), Math.cos(turn))
  const next = ease(short, 0, 10, dt)
  return Math.abs(next) < 1e-3 ? 0 : next
}

/** A coach's own mouth, as the face draws it (a rider's comes from the pose). */
type FaceMouth = MouthShape | 'frown' | 'smirk' | 'beam' | 'bellow' | 'scream' | 'snaggle'
const COACH_MOUTH: Record<CoachFace['mouth'], FaceMouth | null> = {
  smile: 'smile',
  grin: 'grin',
  beam: 'beam',
  bellow: 'bellow',
  smirk: 'smirk',
  frown: 'frown',
  straight: 'flat',
  scream: 'scream',
  snaggle: 'snaggle',
  none: null,
}
/** How open a coach's eyes are at most (a blink still shuts them). */
const COACH_EYES: Record<CoachFace['eyes'], number> = { open: 1, closed: 0.1, half: 0.55, slit: 0.3, mismatched: 1, none: 1 }

/**
 * The face the rig doesn't have: eyes (each in a lid that blinks), brows and a mouth that changes shape, on the head
 * bone. A coach (core/avatar/coaches.ts) gets their own: their eyes, brows and mouth, or none at all.
 */
class Face {
  readonly root = new THREE.Group()
  private readonly lids: THREE.Group[] = []
  private readonly mouths = new Map<FaceMouth, THREE.Object3D>()
  private shown: FaceMouth | null = null
  private open = 1
  /** The coach's own mouth when the pose isn't asking for an open one; null for no mouth. */
  private readonly own: FaceMouth | null | undefined
  /** As open as these eyes get. */
  private readonly widest: number

  constructor(rig: RiderRig, look: Look, coach?: CoachFace) {
    const eyes = EYES[rig.sex]
    this.own = coach ? COACH_MOUTH[coach.mouth] : undefined
    this.widest = coach ? COACH_EYES[coach.eyes] : 1
    const dark = new THREE.MeshStandardMaterial({ color: '#1b1c21', roughness: 0.25 })
    const glint = new THREE.MeshBasicMaterial({ color: '#ffffff' })
    const bareTop = coach && (coach.hair === 'bald' || coach.hair === 'none')
    const browMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(bareTop ? look.body.skin : look.body.hair).multiplyScalar(bareTop ? 0.62 : 0.8), roughness: 0.8 })
    if (coach?.eyes !== 'none')
      for (const sx of [-1, 1] as const) {
        const lid = new THREE.Group()
        lid.position.set(sx * (eyes.x - 0.002), eyes.y + 0.002, eyes.z + 0.0005)
        // odd eyes: one big and staring, one small; the big one on the left as we look at them, as in 2D
        const size = coach?.eyes === 'mismatched' ? (sx < 0 ? 1.7 : 0.6) : 1
        if (size > 1) {
          const white = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.3 }))
          white.scale.set(0.0125 * size, 0.0125 * size, 0.004)
          white.position.z = -0.0008
          lid.add(white)
        }
        const eye = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), dark)
        eye.scale.set(0.0074 * Math.min(size, 1.2), 0.0104 * Math.min(size, 1.2), 0.0044)
        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.0019, 8, 6), glint)
        shine.position.set(sx * -0.0022 + 0.0012, 0.0035, 0.0035)
        lid.add(eye, shine)
        this.lids.push(lid)
        this.root.add(lid)
      }
    // a short brow over each eye: tipped down toward the nose, or as the coach wears theirs
    const brows = coach?.brows ?? 'rider'
    if (brows !== 'none')
      for (const sx of [-1, 1] as const) {
        const heavy = brows === 'heavy'
        const brow = new THREE.Mesh(new THREE.CapsuleGeometry(heavy ? 0.0036 : 0.0022, heavy ? 0.021 : 0.017, 3, 8), browMat)
        const raised = brows === 'up' || (brows === 'one-up' && sx > 0)
        const tip = brows === 'rider' ? 0.12 : brows === 'scowl' ? 0.5 : raised ? -0.18 : 0
        brow.rotation.z = Math.PI / 2 + sx * tip
        brow.position.set(sx * (eyes.x + 0.001), eyes.y + (raised ? 0.031 : brows === 'scowl' ? 0.018 : heavy ? 0.02 : 0.022), eyes.z + 0.004)
        this.root.add(brow)
      }
    // the mouth, under the nose: a smile, a grin, an O, a yawn or a line, and the coaches' own
    const lip = new THREE.MeshStandardMaterial({ color: '#5a2a24', roughness: 0.6 })
    const inside = new THREE.MeshStandardMaterial({ color: '#3a1512', roughness: 0.7 })
    const tooth = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.4 })
    const at = new THREE.Vector3(0, eyes.y - 0.071, eyes.z + 0.013)
    /** An arc of lip `a` radians round: curving up at the ends (a smile), or down (a frown). */
    const arc = (r: number, a: number, t: number, down = false) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 18, a), lip)
      m.rotation.z = (down ? 0 : Math.PI) + (Math.PI - a) / 2
      m.position.copy(at).add(new THREE.Vector3(0, (down ? -1 : 1) * r * 0.75, 0))
      m.scale.z = 0.5
      return m
    }
    const oval = (w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), inside)
      m.scale.set(w, h, 0.004)
      m.position.copy(at)
      return m
    }
    const line = (w: number) => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.0018, w, 3, 6), lip)
      m.rotation.z = Math.PI / 2
      m.position.copy(at)
      return m
    }
    const teeth = (w: number, h: number, dx: number, dy: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.003), tooth)
      m.position.copy(at).add(new THREE.Vector3(dx, dy, 0.003))
      return m
    }
    const both = (...parts: THREE.Object3D[]) => {
      const g = new THREE.Group()
      g.add(...parts)
      return g
    }
    this.mouths.set('smile', arc(0.011, Math.PI * 0.62, 0.0019))
    this.mouths.set('grin', arc(0.014, Math.PI * 0.75, 0.0026))
    this.mouths.set('open', oval(0.0075, 0.009))
    this.mouths.set('yawn', oval(0.01, 0.016))
    this.mouths.set('flat', line(0.014))
    if (coach) {
      this.mouths.set('frown', arc(0.011, Math.PI * 0.55, 0.0021, true))
      const smirk = arc(0.009, Math.PI * 0.5, 0.0019)
      smirk.rotation.z += 0.45
      smirk.position.x += 0.006
      this.mouths.set('smirk', smirk)
      this.mouths.set('beam', both(oval(0.016, 0.01), teeth(0.022, 0.005, 0, 0.004)))
      this.mouths.set('bellow', oval(0.012, 0.014))
      this.mouths.set('scream', both(oval(0.013, 0.02), teeth(0.004, 0.006, -0.006, 0.013), teeth(0.004, 0.006, 0.006, 0.013)))
      this.mouths.set('snaggle', both(line(0.026), teeth(0.005, 0.007, 0.007, 0.005)))
    }
    for (const m of this.mouths.values()) {
      m.visible = false
      this.root.add(m)
    }
    // put on while the head is where it was modelled (the rig comes posed on the bike)
    rig.posed(() => {
      rig.toRest()
      rig.root.add(this.root)
      rig.bone('Head').attach(this.root)
    })
  }

  /** Eyes open, half shut or closed, eased; the mouth's shape at once (a coach's own, unless the pose opens it). */
  set(eyes: Pose['eyes'], mouth: MouthShape, dt: number): void {
    const want = Math.min(this.widest, eyes === 'closed' ? 0.1 : eyes === 'half' ? 0.55 : 1)
    // shutting is quicker than opening
    this.open = ease(this.open, want, want < this.open ? 40 : 18, dt)
    for (const l of this.lids) l.scale.y = this.open
    // a coach's own mouth, unless the pose opens it; one with no mouth (Slender Man) never gets one, talking or yawning
    const shape: FaceMouth | null = this.own === undefined ? mouth : this.own === null ? null : mouth === 'open' || mouth === 'yawn' ? mouth : this.own
    if (shape !== this.shown) {
      if (this.shown) this.mouths.get(this.shown)!.visible = false
      if (shape) this.mouths.get(shape)!.visible = true
      this.shown = shape
    }
  }
}

interface Arm {
  sx: 1 | -1
  side: 'l' | 'r'
  /** Where the wrist is, the elbow's bend and the fingers' way, eased, in the chest's frame (scaled to this rider's arm). */
  hand: THREE.Vector3
  elbow: THREE.Vector3
  fingers: THREE.Vector3
}

/** A rider in the scene: their rig, their face, and how they're posed. */
export class Figure {
  readonly face: Face
  /** Spine_03 as modelled, in the rig: the chest's frame turns from it. */
  private readonly chestRest = new THREE.Quaternion()
  private readonly arms: Arm[]
  private readonly armScale: number
  private readonly feet: { side: 'l' | 'r'; sx: number; ankle: THREE.Vector3; ball: THREE.Vector3 }[] = []

  constructor(
    readonly rig: RiderRig,
    look: Look,
    coach?: CoachFace,
  ) {
    this.face = new Face(rig, look, coach)
    let scale = 1
    rig.posed(() => {
      rig.toRest()
      rig.bone('spine_03').getWorldQuaternion(this.chestRest)
      for (const side of ['l', 'r'] as const) {
        const ankle = rig.bone(`foot_${side}`).getWorldPosition(new THREE.Vector3())
        const ball = rig.bone(`ball_${side}`).getWorldPosition(new THREE.Vector3())
        const sx = Math.sign(ankle.x) || (side === 'l' ? 1 : -1)
        // the feet a touch apart and turned out, as people stand
        const out = new THREE.Quaternion().setFromAxisAngle(Y, sx * deg(12))
        ankle.x += sx * 0.015
        this.feet.push({ side, sx, ankle, ball: ankle.clone().add(ball.sub(rig.bone(`foot_${side}`).getWorldPosition(new THREE.Vector3())).applyQuaternion(out)) })
      }
      const sh = rig.bone('upperarm_l').getWorldPosition(new THREE.Vector3())
      const wrist = rig.bone('hand_l').getWorldPosition(new THREE.Vector3())
      scale = sh.distanceTo(wrist) / ARM_M
    })
    this.armScale = scale
    const down = ARM_POSES.down
    this.arms = (['l', 'r'] as const).map((side) => {
      const sx = side === 'l' ? 1 : -1
      return { sx, side, hand: new THREE.Vector3(...down.hand).multiply(new THREE.Vector3(sx, 1, 1)).multiplyScalar(this.armScale), elbow: new THREE.Vector3(...down.elbow).multiply(new THREE.Vector3(sx, 1, 1)), fingers: new THREE.Vector3(...down.fingers).multiply(new THREE.Vector3(sx, 1, 1)) }
    })
  }

  /** The chest's turn from how it was modelled, in the rig. */
  private chest(out: THREE.Quaternion): THREE.Quaternion {
    return this.rig.bone('spine_03').getWorldQuaternion(out).multiply(this.chestRest.clone().invert())
  }

  /**
   * Stands the rider (the rig at the origin, see RiderRig.posed): hips shifted and lowered, the back bent and turned, the
   * head turned, feet planted where they stand, each arm reaching for its target. `rest` is where a hand on the saddle
   * goes (rig space), when it can get there.
   */
  stand(s: StandPose, rest: THREE.Vector3 | null, dt: number): void {
    const rig = this.rig
    rig.toRest()
    rig.model.position.set(s.sway * 0.032, -0.012 - s.crouch * 0.17 - s.slump * 0.012, 0)
    rig.root.updateMatrixWorld(true)
    rig.turnBone('pelvis', Z, s.sway * 3.2)
    rig.turnBone('pelvis', X, s.crouch * 12)
    rig.turnBone('spine_01', X, s.slump * 5 + s.crouch * 8)
    rig.turnBone('spine_02', X, s.slump * 6 + s.breath * 0.8)
    rig.turnBone('spine_03', X, s.slump * 4 - s.breath * 1.6)
    // the shoulders level again over the tilted hips, and the chest turned with a look
    rig.turnBone('spine_02', Z, -s.sway * 2.2)
    rig.turnBone('spine_03', Z, -s.sway * 1.4)
    rig.turnBone('spine_02', Y, s.twist * 0.5)
    rig.turnBone('spine_03', Y, s.twist * 0.5)
    // a breath in lifts the shoulders; a shoulder roll circles them
    for (const [side, sx] of [
      ['l', 1],
      ['r', -1],
    ] as const) {
      rig.turnBone(`clavicle_${side}`, Z, sx * (s.breath * 1.2 + s.shrug * 7) - sx * s.slump * 3)
      rig.turnBone(`clavicle_${side}`, Y, sx * s.roll * 6)
    }
    rig.turnBone('neck_01', X, s.pitch * 0.4 + s.slump * 7)
    rig.turnBone('Head', X, s.pitch * 0.6 + s.slump * 4)
    rig.turnBone('neck_01', Y, s.yaw * 0.4)
    rig.turnBone('Head', Y, s.yaw * 0.6)
    rig.turnBone('Head', Z, s.tilt)

    for (const f of this.feet) rig.reach('leg', f.side, f.ankle, new THREE.Vector3(f.sx * 0.12, 0, 1), f.ball)

    const chest = this.chest(new THREE.Quaternion())
    const inChest = chest.clone().invert()
    for (const a of this.arms) {
      const pose = s.arms[a.side]
      const sh = rig.bone(`upperarm_${a.side}`).getWorldPosition(new THREE.Vector3())
      let hand: THREE.Vector3
      let elbow: THREE.Vector3
      let fingers: THREE.Vector3
      const mirror = new THREE.Vector3(a.sx, 1, 1)
      if (pose === 'rest' && rest) {
        // the hand on the saddle, wherever the body has moved: its reach in the chest's frame this frame
        hand = rest.clone().sub(sh).applyQuaternion(inChest)
        elbow = new THREE.Vector3(a.sx * 1, -0.2, -0.6)
        fingers = new THREE.Vector3(0, -0.7, 0.5).applyQuaternion(inChest)
      } else {
        const t = ARM_POSES[pose === 'rest' ? 'down' : pose]
        hand = new THREE.Vector3(...t.hand).multiply(mirror).multiplyScalar(this.armScale)
        elbow = new THREE.Vector3(...t.elbow).multiply(mirror)
        fingers = new THREE.Vector3(...t.fingers).multiply(mirror)
      }
      const rate = pose === 'wave1' || pose === 'wave2' ? 14 : 8
      easeV(a.hand, hand, rate, dt)
      easeV(a.elbow, elbow, rate, dt)
      easeV(a.fingers, fingers, rate, dt)
      const target = sh.clone().add(a.hand.clone().applyQuaternion(chest))
      rig.reach('arm', a.side, target, a.elbow.clone().applyQuaternion(chest), target.clone().addScaledVector(a.fingers.clone().normalize().applyQuaternion(chest), 0.1))
    }
  }

  /** On the bike, after the rig's own pedalling: an arm off the bars for an emote, `w` of the way to its target. */
  offTheBars(arms: { l: ArmPose; r: ArmPose }, w: number): void {
    if (w <= 0.001) return
    const rig = this.rig
    for (const a of this.arms) {
      const pose = arms[a.side]
      if (pose === 'rest' || pose === 'down') continue
      const t = ARM_POSES[pose]
      const mirror = new THREE.Vector3(a.sx, 1, 1)
      const sh = rig.bone(`upperarm_${a.side}`).getWorldPosition(new THREE.Vector3())
      const onBar = rig.bone(`hand_${a.side}`).getWorldPosition(new THREE.Vector3())
      // on the bike the body leans forward: hold the reach upright, as if sitting up to do it
      const want = sh.clone().add(new THREE.Vector3(...t.hand).multiply(mirror).multiplyScalar(this.armScale))
      const target = onBar.lerp(want, w)
      const elbow = new THREE.Vector3(...t.elbow).multiply(mirror)
      rig.reach('arm', a.side, target, elbow, target.clone().addScaledVector(new THREE.Vector3(...t.fingers).multiply(mirror).normalize(), 0.1))
    }
  }

  /** Where the saddle's top is, for a hand resting on it, in the rig's space. */
  restOnSaddle(bike: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    bike.updateMatrixWorld(true)
    out.copy(this.rig.handRest)
    bike.localToWorld(out)
    return this.rig.root.worldToLocal(out)
  }
}

/** Every eased part of a standing pose. */
interface StandPose {
  sway: number
  crouch: number
  slump: number
  breath: number
  twist: number
  shrug: number
  roll: number
  yaw: number
  pitch: number
  tilt: number
  lift: number
  turn: number
  arms: { l: ArmPose; r: ArmPose }
}

/** The pixel pose's arms by the rider's own sides: its left of the screen (armL, beside the bike) is the rider's right arm. */
const armsOf = (p: Pose): { l: ArmPose; r: ArmPose } => ({ r: p.armL, l: p.armR })

const rollEvery = () => 9000 + Math.random() * 8000

/**
 * How a rider standing moves from frame to frame: the clock's pixel pose eased into place, breathing, a jump's arc and a
 * spin from the emote playing, and now and then a roll of the shoulders. One for each rider standing in a scene.
 */
export class StandMotion {
  readonly s: StandPose = { sway: 0, crouch: 0, slump: 0, breath: 0, twist: 0, shrug: 0, roll: 0, yaw: 0, pitch: 0, tilt: 0, lift: 0, turn: 0, arms: { l: 'rest', r: 'down' } }
  private nextRoll: number
  private rollAt = -Infinity

  constructor(now: number) {
    this.nextRoll = now + rollEvery()
  }

  /**
   * Stands `f` in the pose `p` (from a clock of `mood`), `r` of the way there (1 snaps); `m` is the emote playing and when
   * it started, `rest` where a hand on the saddle goes (rig space), `dt` the seconds since the last frame. `place` is where
   * they stand and which way they face (radians about Y, 0 to +Z) when it isn't the origin: the rig stays a child of the
   * scene itself, as RiderRig.posed needs.
   */
  step(
    f: Figure,
    p: Pose,
    mood: number,
    m: { kind: Emote; at: number } | null,
    now: number,
    dt: number,
    r: number,
    still: boolean,
    rest: THREE.Vector3 | null,
    place: { x: number; z: number; yaw: number } | null = null,
  ): void {
    const s = this.s
    const rig = f.rig
    const e = mood
    const breathing = still ? 0 : Math.sin((now / (3200 + (1 - e) * 1600)) * TAU) * (0.6 + 0.6 * (1 - e))
    s.breath = breathing
    s.sway = ease(s.sway, p.sway, 2.2, r)
    s.slump = ease(s.slump, p.slump ? 1 : 0, 2, r)
    s.yaw = ease(s.yaw, p.look * 30, 4, r)
    s.pitch = ease(s.pitch, p.lookDown ? 22 : 0, 4, r)
    s.tilt = ease(s.tilt, p.look * -4 + (e > 0.75 && !still ? Math.sin(now / 900) * 2 : 0), 3, r)
    s.twist = ease(s.twist, p.look * 8, 3, r)
    s.arms = armsOf(p)
    // under Reduce Motion a wave is the hand raised and held, not waved
    if (still) for (const k of ['l', 'r'] as const) if (s.arms[k] === 'wave2') s.arms[k] = 'wave1'
    // a jump: down into a crouch, up, and down again
    const u = m ? (now - m.at) / EMOTE_MS[m.kind] : 0
    const jump = m?.kind === 'jump' && !still
    const crouch = jump ? Math.max(0, 1 - Math.abs(u - 0.08) / 0.1) * 0.9 + Math.max(0, 1 - Math.abs(u - 0.9) / 0.1) * 0.7 : p.slump && !m ? 0.08 : 0
    s.crouch = ease(s.crouch, crouch, 14, r)
    const lift = jump ? (u > 0.15 && u < 0.8 ? Math.sin(((u - 0.15) / 0.65) * Math.PI) * 9 : 0) : still ? 0 : p.lift
    // a fresh rider bounces a little on their toes
    const bounce = e > 0.75 && !still && !m ? Math.max(0, Math.sin(now / 260)) * 0.012 * (e - 0.75) * 4 : 0
    s.lift = jump ? lift * LIFT_PER_PX : ease(s.lift, lift * LIFT_PER_PX + bounce, 12, r)
    // a spin: right round once, and never left facing away
    s.turn = facing(s.turn, m?.kind === 'spin' && !still, u, r)
    // now and then, with nothing else going on, a roll of the shoulders
    if (!still && !m && now > this.nextRoll) {
      this.rollAt = now
      this.nextRoll = now + rollEvery()
    }
    const ru = (now - this.rollAt) / 1400
    const rolling = ru >= 0 && ru < 1
    s.shrug = rolling ? Math.max(0, Math.sin(ru * TAU - 1)) * 0.9 : m?.kind === 'cheer' ? 0.4 : 0
    s.roll = rolling ? Math.sin(ru * TAU) * Math.sin(ru * Math.PI) : 0
    // a moonwalk (a wave style from the shop): turned side on, gliding back, then facing out again to finish
    const moon = m?.kind === 'moonwalk' && !still ? (u < 0.8 ? u / 0.8 : 1 - (u - 0.8) / 0.2) : 0
    const glide = Math.sin((moon * Math.PI) / 2)
    rig.posed(() => f.stand(s, rest, r))
    rig.root.position.set((place?.x ?? 0) + glide * MOONWALK_M, s.lift, place?.z ?? 0)
    rig.root.rotation.y = (place?.yaw ?? 0) + s.turn - glide * MOONWALK_TURN
    rig.root.updateMatrixWorld(true)
    rig.animateExtras(still ? 0 : dt, 0, (p.swing + s.sway) * 0.3)
  }
}

export const kitOf = (look: Look): Kit => ({ jersey: look.jersey.base, shorts: look.pants.base, skin: look.body.skin, helmet: look.helmet.shell, frame: look.bike.colour })

/** Draws into `canvas` (sized by CSS; follows devicePixelRatio, capped at 2), transparent background. */
export async function createAvatar3D(canvas: HTMLCanvasElement, look: Look, opts: { reduceMotion?: boolean; face?: CoachFace; petAct?: (now: number) => PetAct | null } = {}): Promise<AvatarScene> {
  const still = opts.reduceMotion === true
  /** A coach standing, bare-headed in their own hat and face (coach-3d.ts), rather than a rider in a helmet. */
  const coach = opts.face
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight('#eef4ff', '#58683f', 2.0))
  const key = new THREE.DirectionalLight('#fff3df', 2.5)
  key.position.set(1.2, 2.6, 2.4)
  const rim = new THREE.DirectionalLight('#d6e8ff', 1.1)
  rim.position.set(-1.5, 1.8, -2.2)
  scene.add(key, rim)
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60)

  // soft shadows on the grass under the rider and under the parked bike
  const blob = blobTexture()
  const shadowMat = new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false })
  const riderShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat)
  riderShadow.rotation.x = -Math.PI / 2
  riderShadow.scale.set(0.62, 0.42, 1)
  riderShadow.position.y = 0.002
  const bikeShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat)
  bikeShadow.rotation.x = -Math.PI / 2
  bikeShadow.position.y = 0.001
  scene.add(riderShadow, bikeShadow)

  let figure: Figure | null = null
  // the minutes ladder's hat, face and back pieces (pets, trails and auras stay on the road)
  let extras: Extras3D | null = null
  let petId = 'pet.none'
  // how big the pet's treats have made it (core/wardrobe/pet-growth.ts): placePet3d moves a grown one back
  let petGrowth = 1
  const drawing = new THREE.Vector2()
  let riding = false
  let talking = false
  let paused = false
  let disposed = false
  let raf = 0
  let last = performance.now()
  // each avatar on its own clock, so a page of them doesn't fidget in step
  const clock = new AvatarClock(1 + Math.floor(Math.random() * 1e6), last)
  /** The emote asked for and when, for the parts the pixel pose only hints at (a spin's angle, a jump's arc). */
  let emote: { kind: Emote; at: number } | null = null
  /** Until when a Reduce Motion render loop runs (an emote playing, then settling). */
  let busyUntil = 0
  /** The next frame jumps straight to the pose rather than easing into it. */
  let snap = true
  /** The camera between standing and riding: 0 standing, 1 riding, eased. */
  let ride = 0
  const motion = new StandMotion(last)

  /** The riding picture's frame: RIDE_FRAME, or one round a shop bike's rider. */
  let rideFrame = RIDE_FRAME
  /** The parked bike's middle, worked out as it's parked. */
  const bikeMiddle = new THREE.Vector3(-0.6, 0.55, 0)
  /**
   * How tall a box the bike's close-up shows, m: the parked bike whole with a little room (it's side on, so its
   * length goes across; a shop bike can be a tandem or a penny-farthing), worked out as it's parked.
   */
  let bikeView = 1.8
  /** The whole fit round the rider and the parked bike, from behind: its middle across and how wide, m. */
  const bikeFit = { cx: -0.42, width: STAND_FRAME.width }
  /** Where the parked bike stands: behind the rider's right hand, side on to the camera, its front wheel off to the left. */
  const parkBike = (rig: RiderRig) => {
    const b = rig.bikeGroup
    // coasting to a stop leaves the cranks level, as a bike is parked (the body is stood up again after)
    mountBike(rig)
    for (let i = 0; i < 3; i++) rig.update(1, { cadence: 0, speedMps: 0, standing: false, grip: 'hoods', effort: 0 })
    b.quaternion.identity()
    scene.attach(b)
    b.quaternion.setFromAxisAngle(Y, STAND_AZIMUTH - Math.PI / 2)
    // the saddle (or where a shop bike's hand rest is) where the right hand hangs, a little behind the rider so the
    // back wheel passes behind their legs
    const saddle = rig.handRest.clone().add(new THREE.Vector3(0, -0.07, -0.03)).applyQuaternion(b.quaternion)
    b.position.set(-0.27 - saddle.x, 0, -0.27 - saddle.z)
    b.updateMatrixWorld(true)
    const mid = new THREE.Vector3(0, 0, (rig.contacts[0] + rig.contacts[1]) / 2)
    b.localToWorld(mid)
    bikeShadow.position.set(mid.x, 0.001, mid.z)
    // where the parked bike's middle is and how big it is, for a close-up on it: it doesn't move while parked
    const box = new THREE.Box3().setFromObject(b)
    box.getCenter(bikeMiddle)
    const size = box.getSize(new THREE.Vector3())
    // the close-up shows a box this tall and 1.1 times as wide (`place`): the bike's height, or its length across
    bikeView = Math.max(size.y + 0.2, (Math.hypot(size.x, size.z) + 0.15) / 1.1)
    // the rider stands within about 0.3 m of the middle
    const lo = Math.min(box.min.x, -0.3)
    const hi = Math.max(box.max.x, 0.3)
    bikeFit.cx = (lo + hi) / 2
    bikeFit.width = Math.max(STAND_FRAME.width, hi - lo + 0.35)
    bikeShadow.rotation.z = STAND_AZIMUTH - Math.PI / 2
    bikeShadow.scale.set(0.42, rig.contacts[1] - rig.contacts[0] + 0.75, 1)
    if (rig.shadow) rig.shadow.visible = false
  }
  /** Back on its wheels under the rider, for riding. */
  const mountBike = (rig: RiderRig) => {
    const b = rig.bikeGroup
    rig.root.add(b)
    b.position.set(0, 0, 0)
    b.quaternion.identity()
    if (rig.shadow) rig.shadow.visible = true
  }

  const size = () => {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  size()
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => (size(), kick())) : null
  resize?.observe(canvas)
  /** The screen's pixel density as last sized for: a move to another screen sizes again. */
  let dpr = window.devicePixelRatio || 1
  // a move to a screen of another pixel density sizes again and draws, even with the loop stopped (Reduce Motion)
  const onWindowResize = () => {
    if ((window.devicePixelRatio || 1) === dpr) return
    dpr = window.devicePixelRatio || 1
    size()
    kick()
  }
  window.addEventListener('resize', onWindowResize)

  /**
   * How far the rider has swivelled the camera round them by dragging, radians on top of the usual angle; `homing`
   * glides it back (a new part to close in on is framed from the front again).
   */
  let swivel = 0
  let homing = false
  /** Round behind the rider (their back being changed): 0 in front .. π behind, eased. */
  let behindOn = false
  let behind = 0
  /** Whether the bike is what's shown from behind, and how far the whole fit has widened round it, 0 .. 1, eased. */
  let bikeOn = false
  let bikeT = 0
  /** Where the camera closes in (the Wardrobe's tab), and how far it has got there, 0 the whole fit .. 1 close. */
  let focus: AvatarFocus = 'all'
  let zoom = 0
  /** The part closed in on, where it is now (it moves with the rider), and how tall a box round it the picture shows, m. */
  /** Every frame while closed in: scratch objects, never new ones. */
  const _calf = new THREE.Vector3()
  const focusAt = (f: AvatarFocus, out: THREE.Vector3): number => {
    const rig = figure?.rig
    if (!rig || f === 'all') return 0
    const bone = (n: string) => rig.bone(n).getWorldPosition(out)
    switch (f) {
      case 'head':
        bone('Head').y += 0.1
        return 0.5
      case 'hat':
        // higher and wider than the head, for what stands up off the helmet
        bone('Head').y += 0.2
        return 0.72
      case 'eyes':
        bone('Head').y += 0.07
        return 0.32
      case 'torso':
      case 'back':
        bone('spine_02')
        return 0.85
      case 'legs': {
        rig.bone('calf_l').getWorldPosition(_calf)
        bone('calf_r').add(_calf).multiplyScalar(0.5)
        out.y += 0.05
        return 1.05
      }
      case 'bike':
        out.copy(bikeMiddle)
        return bikeView
    }
  }
  const _focus = new THREE.Vector3()
  /**
   * What the close-up looks at and how tall a box it shows, eased toward the part asked for, so going from the helmet
   * to the jersey glides down the rider rather than cutting (as the pixel picture's zoom does); and it follows the part
   * as the rider breathes and fidgets.
   */
  const aim = new THREE.Vector3()
  let aimSize = 0
  const steer = (dt: number, snapTo: boolean) => {
    const size = focusAt(focus, _focus)
    if (size <= 0) return
    if (aimSize === 0 || snapTo || zoom < 0.01) {
      aim.copy(_focus)
      aimSize = size
      return
    }
    aim.lerp(_focus, Math.min(1, dt * 4))
    aimSize = ease(aimSize, size, 4, dt)
  }

  /** The camera for standing (0) or riding (1), and between, closed in on the aim by `zoom` (standing only). */
  const place = (t: number) => {
    const k = smooth(Math.min(1, Math.max(0, t)))
    const view = (az: number, f: typeof STAND_FRAME, cx: number, cz: number) => {
      const d = fitDistance(FOV, camera.aspect, f.height / (1 - f.ground - f.top), f.width)
      // look at the height that puts the ground and the helmet where the frame wants them
      const y = (f.height * (0.5 - f.ground)) / (1 - f.ground - f.top)
      return { pos: new THREE.Vector3(cx + Math.sin(az) * d, y + 0.25, cz + Math.cos(az) * d), at: new THREE.Vector3(cx, y, cz) }
    }
    // the whole fit, or round the rider and the bike behind them when that's the part
    const bt = smooth(bikeT)
    const stand = bt > 0 ? { ...STAND_FRAME, width: STAND_FRAME.width + (bikeFit.width - STAND_FRAME.width) * bt } : STAND_FRAME
    const a = view(STAND_AZIMUTH + swivel + behind, stand, -0.42 + (bikeFit.cx + 0.42) * bt, -0.1)
    if (zoom > 0.001 && aimSize > 0) {
      // the same side as the whole fit, near enough for the part to fill the picture, looking a touch down at it
      const d = fitDistance(FOV, camera.aspect, aimSize, aimSize * 1.1)
      const close = { pos: new THREE.Vector3(aim.x + Math.sin(STAND_AZIMUTH + swivel + behind) * d, aim.y + 0.08, aim.z + Math.cos(STAND_AZIMUTH + swivel + behind) * d), at: aim.clone() }
      const z = smooth(zoom)
      a.pos.lerp(close.pos, z)
      a.at.lerp(close.at, z)
    }
    const b = view(RIDE_AZIMUTH + swivel, rideFrame, 0, 0.08)
    camera.position.copy(a.pos.lerp(b.pos, k))
    camera.lookAt(a.at.lerp(b.at, k))
  }

  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    const f = figure
    // everything eases into place, but for the first frame of a new rider or a ride, and under Reduce Motion but for an
    // emote playing (a single gentle move)
    const r = snap || (still && now >= busyUntil) ? 1 : dt
    snap = false
    ride = ease(ride, riding ? 1 : 0, 5, still ? 1 : dt)
    // the aim first (from where it was), then how close: so a close-up starts on the right part
    steer(still ? 1 : dt, still)
    zoom = ease(zoom, focus !== 'all' && !riding ? 1 : 0, 4, still ? 1 : dt)
    behind = ease(behind, behindOn && !riding ? Math.PI : 0, 4, still ? 1 : dt)
    bikeT = ease(bikeT, bikeOn && behindOn && !riding ? 1 : 0, 4, still ? 1 : dt)
    if (homing) {
      swivel = ease(swivel, 0, 5, still ? 1 : dt)
      if (Math.abs(swivel) < 0.002) {
        swivel = 0
        homing = false
      }
    }
    place(ride)
    if (f) {
      const rig = f.rig
      const p = clock.pose(now, still)
      const m = emote && now - emote.at < EMOTE_MS[emote.kind] ? emote : null
      if (!m) emote = null
      f.face.set(p.eyes, talking && !still && Math.floor(now / 160) % 2 === 1 ? 'open' : p.mouth, r)
      if (riding) {
        const playing = m
        rig.update(still ? 0 : dt, still ? { ...RIDING, cadence: 0, speedMps: 0, still: true } : { ...RIDING, preview: true })
        // an emote on the bike: a hand (or two) off the bars, eased in and out; a jump is a little hop of the whole bike
        const u = playing ? (now - playing.at) / EMOTE_MS[playing.kind] : 1
        const w = playing ? smooth(Math.min(1, u / 0.2, (1 - u) / 0.2)) : 0
        // (a jump is a hop with both hands kept on the bars)
        if (playing?.kind !== 'jump') rig.posed(() => f.offTheBars(armsOf(p), w))
        rig.root.position.y = playing?.kind === 'jump' ? Math.max(0, Math.sin(Math.min(1, u / 0.7) * Math.PI)) * 0.12 : 0
        rig.root.rotation.y = 0
      } else {
        // the pixel pose, eased into place
        const rest = rig.bikeGroup.parent === scene ? f.restOnSaddle(rig.bikeGroup, new THREE.Vector3()) : null
        motion.step(f, p, clock.mood, m, now, dt, r, still, rest)
        const lift = motion.s.lift
        riderShadow.scale.set(0.62 - lift * 0.6, 0.42 - lift * 0.4, 1)
      }
    }
    riderShadow.visible = !riding
    bikeShadow.visible = !riding
    if (extras) placePet3d(extras.group, petId, riding, petGrowth)
    // the rider's own pet: a treat just given, or its trick loop (Hogbucks, hogbucks/pets.ts)
    extras?.setPetAct(opts.petAct?.(now) ?? null)
    extras?.update(still ? 0 : dt, { speedMps: riding ? RIDING.speedMps : 0, effort: 0, gradePct: 0, moving: !still, still, preview: true, noFire: true }, false)
    setParticleViewport(renderer.getDrawingBufferSize(drawing).y)
    renderer.render(scene, camera)
    extras?.drawPasses(renderer, scene, camera)
  }

  /** When the last frame was drawn: the idle is drawn at about 30 frames a second, which is plenty for it and half the GPU's work. */
  let drawn = -Infinity
  const loop = (now: number) => {
    raf = 0
    if (disposed || paused) return
    // no frame comes at all while nobody can see the window or nobody is using it (next-frame.ts)
    if (now - drawn < FRAME_MS && !snap) {
      raf = nextDecorationFrame(loop, drawn + FRAME_MS - now)
      return
    }
    if ((window.devicePixelRatio || 1) !== dpr) {
      dpr = window.devicePixelRatio || 1
      size()
    }
    drawn = now
    frame(now)
    // under Reduce Motion the picture only moves while something asked for plays, and the camera settles
    if (!still || now < busyUntil || homing || Math.abs(behind - (behindOn && !riding ? Math.PI : 0)) > 0.002 || Math.abs(bikeT - (bikeOn && behindOn && !riding ? 1 : 0)) > 0.002 || Math.abs(ride - (riding ? 1 : 0)) > 0.002 || Math.abs(zoom - (focus !== 'all' && !riding ? 1 : 0)) > 0.002) raf = nextDecorationFrame(loop)
  }
  /** Draws again: the loop if it's stopped and should run, or one frame under Reduce Motion. */
  function kick(): void {
    if (disposed || paused || raf) return
    last = performance.now()
    raf = nextDecorationFrame(loop)
  }

  /** Builds the rig for a look; the newest look asked for wins. */
  let wanted = 0
  const build = async (l: Look) => {
    const ticket = ++wanted
    // a coach's specs are their own (coach-3d.ts), not the shades they ride in
    const wear: Look = coach ? { ...l, eyewear: { ...l.eyewear, shape: 'none' } } : l
    // the pet stays beside the avatar, as in its pixel picture, never in a shop bike's basket or on its back seat
    const rig = await RiderRig.create(kitOf(wear), wear, { closeUp: true, bareHead: coach ? bareHeadFor(coach) : undefined, petAside: true })
    if (!coach) await prepareExtras(wear)
    if (disposed || ticket !== wanted) {
      rig.dispose()
      return
    }
    // riding, the picture takes in a shop bike's rider wherever it seats them (high over a penny-farthing's wheel, a
    // tandem's length, the BMX's hop); the wardrobe's own bikes keep the frame as it was
    rideFrame = isShopFrame(wear.bike.frame) && wear.bike.frame !== 'gold' ? shopRideFrame(rig, wear.bike.frame === 'bmx' ? 0.2 : 0) : RIDE_FRAME
    if (coach) dressCoach(rig, coach, wear)
    const next = new Figure(rig, wear, coach)
    // the pet stands beside them (pet-3d.ts); trails and auras stay on the road
    const worn: Look = { ...wear, trail: { kind: 'none' }, aura: { kind: 'none' } }
    const nextExtras = !coach && needsExtras(worn) ? new Extras3D(rig) : null
    // a pet grown by treats stays in the picture, its head and crown under the top (pet-3d.ts moves it behind them)
    if (nextExtras) nextExtras.petMost = AVATAR_PET_MOST
    nextExtras?.wear(worn)
    if (figure) {
      const old = figure.rig
      extras?.dispose()
      mountBike(old)
      old.dispose()
    }
    figure = next
    extras = nextExtras
    petId = `pet.${worn.pet.kind}`
    petGrowth = Math.min(AVATAR_PET_MOST, petSize(worn.pet.fed ?? 0))
    if (extras) {
      scene.add(extras.group)
      placePet3d(extras.group, petId, riding, petGrowth)
    }
    scene.add(rig.root)
    if (riding) mountBike(rig)
    else parkBike(rig)
    snap = true
    kick()
  }
  try {
    await build(look)
  } catch (e) {
    // no rider, no scene: let the context go before saying so
    disposed = true
    resize?.disconnect()
    disposeTree(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    throw e
  }

  return {
    // a look that can't be built leaves the rider as they were
    setLook: (l) => build(l).catch((e: unknown) => console.error('[avatar] the look could not be built', e)),
    setRiding(on) {
      if (on === riding) return
      riding = on
      snap = true
      const f = figure
      if (f) {
        if (on) mountBike(f.rig)
        else {
          f.rig.root.position.set(0, 0, 0)
          f.rig.root.rotation.set(0, 0, 0)
          parkBike(f.rig)
        }
      }
      kick()
    },
    setMood(energy) {
      clock.setMood(energy)
      kick()
    },
    setTalking(on) {
      talking = on
      kick()
    },
    setFocus(f) {
      if (f === focus) return
      focus = f
      homing = swivel !== 0
      kick()
    },
    setBehind(on, bike = false) {
      if (on === behindOn && bike === bikeOn) return
      behindOn = on
      bikeOn = bike
      homing = swivel !== 0
      kick()
    },
    turn(radians) {
      // round and round, but kept to one turn either way so it never winds up
      swivel = (((swivel + radians + Math.PI) % TAU) + TAU) % TAU - Math.PI
      homing = false
      kick()
    },
    play(kind) {
      // under Reduce Motion, the moves that throw the whole body about are left out
      if (still && (kind === 'jump' || kind === 'spin')) return
      const now = performance.now()
      clock.play(kind, now)
      emote = { kind, at: now }
      busyUntil = now + EMOTE_MS[kind] + 700
      kick()
    },
    setPaused(p) {
      paused = p
      if (p && raf) {
        dropFrame(raf)
        raf = 0
      }
      kick()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (raf) dropFrame(raf)
      resize?.disconnect()
      window.removeEventListener('resize', onWindowResize)
      if (figure) mountBike(figure.rig)
      extras?.dispose()
      extras = null
      figure?.rig.dispose()
      figure = null
      disposeTree(scene)
      blob.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
