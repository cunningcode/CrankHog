import * as THREE from 'three'
import type { AvatarClock } from '@core/avatar/animate'
import { BANNER_G, BANNER_H, BANNER_POSTS, BANNER_W, BEAM_BOX, CROWN_COLOURS, PET_RUN, petFlyY, POST_W } from '@core/crew-race/scenes'
import { bannerPet, bannerPetX, blankPetState, type BannerPetState } from '@core/crew-race/banner-pets'
import { petFlies, type PetAct } from '@core/pixel-road/extras'
import { resolveLook, type Look, type PetKind } from '@core/wardrobe'
import { blobTexture, Figure, kitOf, StandMotion } from '../../avatar/avatar-3d'
import { disposeTree } from '../../journeys/rider/dispose'
import { RiderRig } from '../../journeys/rider/rider-rig'
import { Extras3D, needsExtras, prepareExtras, setParticleViewport } from '../../journeys/rider/wardrobe/extras-3d/frame'
import { buildHogMesh, poseHog, type HogMesh } from '../../hogbucks/hog-mesh'
import { dropFrame, nextDecorationFrame } from '../../journeys/next-frame'

// The crew's banner in 3D: everyone in their kit under a start arch, as the
// pixel banner has them (scenes.ts), with the 3D avatar's bodies and faces
// (avatar-3d.ts), and their pets playing behind them (banner-pets.ts, as the
// pixel banner has them). The camera is worked out so the picture lines up with the
// pixel one: the beam where the page writes the crew's name, the feet on the
// same ground line, each rider over the same spot, so the name, the race clock
// and the wave buttons over the picture serve both. The sky is the page's own
// (CSS, under this transparent canvas); this draws the ground, the hills, the
// arch and the riders. Each rider moves on their own avatar clock, the one the
// pixel banner uses, so a wave asked for plays in either. They're built as the
// avatar builds them (close up, with the minutes ladder's hats, faces and backs),
// but standing in a row: no bike, trail or aura. Each crew-mate's pet is built
// as the avatar's is (Extras3D: its model, its hat, as big as its treats have
// made it and crowned at 50), on its own, and runs across behind the crew.

/** A rider standing on the banner: their look, their clock, and the middle of their spot as a share of its width. */
export interface BannerRider {
  id: string
  look: Look
  clock: AvatarClock
  at: number
}

/** The crew's Hogbucks on the banner (core/hogbucks/crew-pot.ts): who wears hog of the week's crown, what the pot bought. */
export interface BannerHogbucks3D {
  crowned: readonly string[]
  /** 'crew-banner' (the bunting), 'crew-boar', 'crew-jersey' (the sashes). */
  upgrades: readonly string[]
  /** The crew's colour, for the bunting and the sashes (scenes.ts crewColour). */
  colour: string
}

export interface CrewBanner3D {
  /** Who stands where: riders whose look changed are built again, the old one standing until the new one's ready. */
  setRiders(riders: readonly BannerRider[]): Promise<void>
  /** The crown, the bunting, the boar and the sashes, as the crew has them now. */
  setHogbucks(hog: BannerHogbucks3D): void
  /** 0 day, 0.5 dusk, 1 night (core/avatar/figure.ts nightAt). */
  setNight(night: number): void
  /** Draws again after a wave asked for, even under Reduce Motion. */
  kick(): void
  /** Stops the render loop while off screen; resumes. */
  setPaused(paused: boolean): void
  dispose(): void
}

const deg = (d: number) => (d * Math.PI) / 180

/** The camera's lens, degrees up and down. */
export const FOV = 22
/** Looking up a touch at the riders, as the pixel banner does: it puts the far horizon where the pixel one is. */
export const TILT = -3
/** A rider standing, helmet and all, m. */
export const TALL = 1.86
/** Where the top of a rider's helmet comes in the pixel banner, a share of its height from the top. */
const HEAD_AT = 0.21
/** How far behind the riders the arch stands, m: their helmets under its beam. */
const ARCH_Z = -0.9
/** The back row, when the crew is big enough for two: half a step back, so a wave doesn't hit a neighbour. */
const BACK_ROW_Z = -0.32
/** Where the crew's boar stands, m: behind the back row, in front of the arch. */
const BOAR_Z = -0.5
/** The far and near hills, m away. */
const FAR_HILLS_Z = -70
const NEAR_HILLS_Z = -36
/**
 * The time between frames drawn, ms: 20 a second, slower than the 3D avatar's 30 ms for up to twelve riders at once,
 * and still smoother than the pixel banner's 80 ms (figure-loop.ts), which a 3D figure's breathing would show as steps.
 */
export const FRAME_MS = 50

/**
 * Where the camera stands (height and distance, m) so that a rider `tall` m high at z 0 has their feet `feetAt` and the
 * top of their head `headAt` down the picture (shares of its height), for a lens of `fovDeg` tilted `tiltDeg` (down
 * positive). The camera looks along -Z from (0, y, z).
 */
export function bannerCamera(fovDeg: number, tiltDeg: number, feetAt: number, headAt: number, tall: number): { y: number; z: number } {
  const t = Math.tan(deg(fovDeg) / 2)
  // how far below the horizontal each is seen, from how far below the picture's middle it is
  const feet = deg(tiltDeg) + Math.atan((2 * feetAt - 1) * t)
  const head = deg(tiltDeg) + Math.atan((2 * headAt - 1) * t)
  const z = tall / (Math.tan(feet) - Math.tan(head))
  return { y: Math.tan(feet) * z, z }
}

/** The pixel banner's x and y (art px) as the camera's -1..1. */
const ndcX = (x: number) => (x / BANNER_W) * 2 - 1
const ndcY = (y: number) => 1 - (y / BANNER_H) * 2

/** Where the camera's ray through a point of the picture (-1..1 each way) meets the upright plane at `z`. */
export function onPlane(camera: THREE.Camera, nx: number, ny: number, z: number): THREE.Vector3 {
  const o = camera.position
  const v = new THREE.Vector3(nx, ny, 0.5).unproject(camera)
  return o.clone().lerp(v, (z - o.z) / (v.z - o.z))
}

/** Where the camera's ray through a point of the picture meets the ground. */
export function onGround(camera: THREE.Camera, nx: number, ny: number): THREE.Vector3 {
  const o = camera.position
  const v = new THREE.Vector3(nx, ny, 0.5).unproject(camera)
  return o.clone().lerp(v, o.y / (o.y - v.y))
}

/** A colour of the pixel world, dimmed for the light of day as the pixel backdrop dims it (figure.ts drawBackdrop). */
function shade(c: string, night: number): THREE.Color {
  const col = new THREE.Color(c)
  if (night >= 0.75) return col.lerp(new THREE.Color('#0d1730'), 0.55)
  if (night >= 0.25) return col.lerp(new THREE.Color('#3b2a4a'), 0.25)
  return col
}

/** The pixel backdrop's ridge lines (figure.ts drawBackdrop), art px from the top at art x. */
const HORIZON = BANNER_G - 34
const farRidge = (x: number) => HORIZON - 6 - 5 * Math.sin(x * 0.05) - 3 * Math.sin(x * 0.13 + 1)
const nearRidge = (x: number) => HORIZON + 2 - 4 * Math.sin(x * 0.07 + 2) - 2 * Math.sin(x * 0.19)

/** The checkered flags at the beam's ends: rows of dots, as the pixel beam has them. */
function flagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 10
  const g = c.getContext('2d')!
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#111d36' : '#ebf1f7'
      g.fillRect(x, y * 3, 1, 1)
    }
  const t = new THREE.CanvasTexture(c)
  t.magFilter = THREE.NearestFilter
  t.minFilter = THREE.NearestFilter
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

interface Standing {
  id: string
  key: string
  clock: AvatarClock
  at: number
  /** Where they stand, and which way they face: to the camera. The rig stays a child of the scene (RiderRig.posed). */
  place: { x: number; z: number; yaw: number }
  figure: Figure | null
  /** The minutes ladder's hats, faces and backs they wear, when any. */
  extras: Extras3D | null
  motion: StandMotion
  shadow: THREE.Mesh
  /** The newest build asked for: an older one finishing late is thrown away. */
  ticket: number
  /** That build while it's under way, so a later setRiders waits for it too. */
  building: Promise<void> | null
  /** Put in place and pose at once on the next frame, rather than eased there. */
  snap: boolean
  /** Whether they've been given a place yet: a newcomer snaps to it, everyone else eases. */
  placed: boolean
  /** Hog of the week's crown on their helmet and the crew's sash, worn with the figure (shown as the crew has them). */
  bits: BannerBits | null
  /** Their pet, playing behind the crew. */
  pet: BannerPet3D | null
}

/** A crew-mate's pet on the banner, built as the avatar's, put where its path (banner-pets.ts) has it each frame. */
interface BannerPet3D {
  extras: Extras3D
  kind: Exclude<PetKind, 'none'>
  /** Where its model puts it (the ride view's frame, pet-3d.ts NATIVE), m. */
  native: readonly [number, number, number]
  /** Its size here: the avatar's, less what keeps a grown one under the beam. */
  scale: number
  /** How far it reaches either side of its middle, m at that size: how far behind the riders it goes. */
  half: number
  /** Its place among the crew's pets (the path spreads them). */
  n: number
  /** Its plane, m (negative: behind the riders), and the picture's x (art px) to the world's x on it: x = ax + bx × px. */
  z: number
  ax: number
  bx: number
  /** A flyer's middle, m up (0 for a walker). */
  y: number
  state: BannerPetState
  act: PetAct
}

/** Where each pet's model puts it, built for the ride view (pet-3d.ts NATIVE). */
const PET_NATIVE: Record<string, readonly [number, number, number]> = {
  'pet.pigeon': [0.1, 0, -1.7],
  'pet.dog': [0.1, 0, -1.8],
  'pet.crab': [0.1, 0, -1.7],
  'pet.goose': [0.15, 0, -1.9],
  'pet.ducks': [0.1, 0, -1.7],
  'pet.hatchling': [0.15, 0, -1.6],
  'pet.geese': [0.15, 0, -2.03],
  'pet.drone': [-0.5, 1.5, -1.3],
  'pet.ghost': [0.25, 0.6, -1.7],
  'pet.ufo': [0, 3.0, 0.1],
  'pet.drake': [1.5, 1.2, -0.8],
  'pet.dragon': [2.2, 2.6, -0.5],
  'pet.elder': [1.0, 4.0, 0.5],
  'pet.phoenix': [2.0, 2.4, -0.6],
  'pet.shark': [0.1, 0, -1.8],
  'pet.croc': [0.9, 1.6, -1.2],
}
/** Each pet's size beside the avatar (pet-3d.ts BESIDE's s): the banner's riders are the avatar's size. */
const PET_SCALE: Record<string, number> = {
  'pet.pigeon': 1.0,
  'pet.dog': 1.0,
  'pet.crab': 1.3,
  'pet.goose': 0.43,
  'pet.ducks': 0.75,
  'pet.hatchling': 0.81,
  'pet.geese': 0.37,
  'pet.drone': 0.53,
  'pet.ghost': 0.67,
  'pet.ufo': 0.65,
  'pet.drake': 0.54,
  'pet.dragon': 0.26,
  'pet.elder': 0.29,
  'pet.phoenix': 0.4,
  'pet.shark': 0.9,
  'pet.croc': 0.45,
}
/** How far behind the riders' back row a pet keeps, m, past its own reach toward them. */
const PET_CLEAR = 0.12
/** How far under the beam a pet's top (its crown too) keeps, m, and a flyer's bottom off the ground. */
const PET_TOP_GAP = 0.06
const PET_FLOOR = 0.05
/** Turned a little to the camera as it runs, radians off side on. */
const PET_TURN = 0.35
const UP = new THREE.Vector3(0, 1, 0)

/** What a rider on the banner can wear of the crew's Hogbucks: both on the rig's own bones, freed with it. */
interface BannerBits {
  crown: THREE.Object3D
  sash: THREE.Mesh
}

/** The crown's points and its band, gold, with the pixel crown's two jewels. */
function buildCrown(): THREE.Group {
  const g = new THREE.Group()
  const gold = new THREE.MeshStandardMaterial({ color: CROWN_COLOURS.o, roughness: 0.35, metalness: 0.25, emissive: CROWN_COLOURS.d, emissiveIntensity: 0.25 })
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.08, 0.045, 20, 1, true), gold)
  band.material.side = THREE.DoubleSide
  band.position.y = 0.0225
  g.add(band)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2
    const point = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.05, 4), gold)
    point.position.set(Math.sin(a) * 0.08, 0.068, Math.cos(a) * 0.08)
    g.add(point)
  }
  const jewels = [new THREE.MeshStandardMaterial({ color: CROWN_COLOURS.g, roughness: 0.2 }), new THREE.MeshStandardMaterial({ color: CROWN_COLOURS.t, roughness: 0.2 })]
  for (let i = 0; i < 3; i++) {
    const a = ((i - 1) / 5) * Math.PI * 2
    const j = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), jewels[i % 2]!)
    j.position.set(Math.sin(a) * 0.086, 0.023, Math.cos(a) * 0.086)
    g.add(j)
  }
  return g
}

/**
 * Puts a crown on the rider's helmet and the crew's sash round their chest, both on the rig's bones (the head, the upper
 * spine), measured while it stands as modelled and put back in the pose it was in, as the extras are (extras-3d).
 * Hidden until the crew has them.
 */
function wearBannerBits(rig: RiderRig, colour: string): BannerBits {
  const crown = buildCrown()
  crown.visible = false
  let skinned: THREE.SkinnedMesh | null = null
  rig.root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned ??= o as THREE.SkinnedMesh
  })
  const bones: THREE.Bone[] = []
  rig.root.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone)
  })
  const pose = bones.map((b) => b.quaternion.clone())
  const body = rig.model.position.clone()
  let sash!: THREE.Mesh
  rig.posed(() => {
    rig.toRest()
    // on top of the helmet (or the head, with none), a touch into it so it sits
    const top = rig.helmetObject ? new THREE.Box3().setFromObject(rig.helmetObject).max.y : rig.headTop
    crown.position.set(rig.headCentre.x, top - 0.008, rig.headCentre.z)
    // the chest, from the body's own shape: how wide and deep it is round the upper spine
    const spine = rig.bone('spine_03')
    const chest = spine.getWorldPosition(new THREE.Vector3())
    let minZ = chest.z - 0.11
    let maxZ = chest.z + 0.11
    let half = 0.17
    if (skinned) {
      const sk: THREE.SkinnedMesh = skinned
      sk.updateMatrixWorld(true)
      const pos = sk.geometry.getAttribute('position')
      const p = new THREE.Vector3()
      let lo = Infinity
      let hi = -Infinity
      let wide = 0
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(sk.matrixWorld)
        // the torso only: near the chest's height and the middle, not the arms out in a T
        if (Math.abs(p.y - chest.y) > 0.03 || Math.abs(p.x) > 0.26) continue
        lo = Math.min(lo, p.z)
        hi = Math.max(hi, p.z)
        wide = Math.max(wide, Math.abs(p.x))
      }
      if (Number.isFinite(lo) && hi > lo) {
        minZ = lo
        maxZ = hi
        half = Math.min(0.24, wide)
      }
    }
    // a ring round the torso, a hair off it, tipped from one shoulder down to the other hip
    const g = new THREE.TorusGeometry(1, 0.075, 6, 36)
    g.rotateX(Math.PI / 2)
    g.scale(half + 0.012, 0.5, (maxZ - minZ) / 2 + 0.012)
    g.rotateZ(0.62)
    sash = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7 }))
    sash.position.set(chest.x, chest.y - 0.07, (minZ + maxZ) / 2)
    sash.visible = false
    rig.root.add(crown, sash)
    rig.bone('Head').attach(crown)
    spine.attach(sash)
    bones.forEach((b, i) => b.quaternion.copy(pose[i]!))
    rig.model.position.copy(body)
    rig.root.updateMatrixWorld(true)
  })
  return { crown, sash }
}

/** What a rider standing on the banner wears of the extras: no bike, so nothing on it; pets, trails and auras stay on the road. */
const NONE = { kind: 'none' } as const
export const bannerWear = (look: Look): Look => ({ ...look, bits: NONE, wheels: NONE, trail: NONE, pet: NONE, aura: NONE })

/**
 * Takes out the lights a worn item brings (the greatsword's and the legend's glow on the road). Standing in a row they'd
 * light the riders either side, and every one coming or going changes how many lights the scene has, which makes every
 * lit material compile again: a hitch each time. Their glowing parts still glow.
 */
export function dropItemLights(...roots: THREE.Object3D[]): number {
  const lights: THREE.Light[] = []
  for (const root of roots) root.traverse((o) => void ((o as THREE.Light).isLight && lights.push(o as THREE.Light)))
  for (const l of lights) {
    l.removeFromParent()
    l.dispose()
  }
  return lights.length
}

/** What the extras are told each frame: standing still, nothing to react to, never on fire. */
const STANDING = { speedMps: 0, effort: 0, gradePct: 0, moving: false, still: false, preview: true, noFire: true }
const STANDING_STILL = { ...STANDING, still: true }
/** A pet running across the banner: its legs going. */
const RUNNING = { ...STANDING, moving: true, speedMps: 3 }

/**
 * The look a pet is built from on the banner: only the pet (its hat and its treats with it), on the plain road bike, so
 * it walks rather than riding a seat there's no bike for.
 */
const PLAIN = resolveLook({}, '#2456c9')
export const petOnly = (look: Look): Look => ({ ...PLAIN, pet: look.pet })

/** What can be seen of a group, in its own frame: hidden props (a trick's stick, its words) left out. */
function seenBox(root: THREE.Object3D, out: THREE.Box3): THREE.Box3 {
  out.makeEmpty()
  root.updateMatrixWorld(true)
  const part = new THREE.Box3()
  const walk = (o: THREE.Object3D) => {
    if (!o.visible) return
    const m = o as THREE.Mesh
    if (m.isMesh && m.geometry) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
      out.union(part.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld))
    }
    for (const c of o.children) walk(c)
  }
  walk(root)
  return out
}

/** Draws into `canvas` (sized by CSS; follows devicePixelRatio, capped at 2), transparent where the sky is. */
export async function createCrewBanner3D(canvas: HTMLCanvasElement, opts: { reduceMotion?: boolean; night?: number } = {}): Promise<CrewBanner3D> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  try {
    return setUp(canvas, renderer, opts)
  } catch (e) {
    // no stage, no scene: let the context go before saying so
    renderer.dispose()
    renderer.forceContextLoss()
    throw e
  }
}

function setUp(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer, opts: { reduceMotion?: boolean; night?: number }): CrewBanner3D {
  const still = opts.reduceMotion === true
  let night = opts.night ?? 0
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene()
  const hemi = new THREE.HemisphereLight('#eef4ff', '#58683f', 2.0)
  const key = new THREE.DirectionalLight('#fff3df', 2.5)
  key.position.set(1.2, 2.6, 2.4)
  const rim = new THREE.DirectionalLight('#d6e8ff', 1.1)
  rim.position.set(-1.5, 1.8, -2.2)
  scene.add(hemi, key, rim)
  const camera = new THREE.PerspectiveCamera(FOV, BANNER_W / BANNER_H, 0.05, 200)
  const at = bannerCamera(FOV, TILT, BANNER_G / BANNER_H, HEAD_AT, TALL)
  camera.position.set(0, at.y, at.z)
  camera.rotation.set(-deg(TILT), 0, 0)

  const blob = blobTexture()
  const shadowMat = new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false })
  const flags = flagTexture()

  // the stage: ground, hills, the arch. Its colours change with the light of day; its shapes with the picture's
  // shape (worked out from where the pixel banner has them), so it's built again on a resize
  // the crew's Hogbucks: who wears the crown, what the pot bought, the crew's colour
  let hog: BannerHogbucks3D = { crowned: [], upgrades: [], colour: '#f2c230' }
  const has = (item: string) => hog.upgrades.includes(item)
  // the bunting's three colours (the crew's, the trim's gold, the board's white), kept like the stage's own
  const buntingMats = [
    new THREE.MeshStandardMaterial({ color: hog.colour, roughness: 0.8, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.8, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ color: '#ebf1f7', roughness: 0.8, side: THREE.DoubleSide }),
  ]
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#8d939c', roughness: 0.7 })
  /** The bunting's pennants, each hung from its top edge, swinging a little (rebuilt with the stage). */
  let pennants: THREE.Mesh[] = []
  /** The crew's boar beside the arch, when the pot bought it. */
  let boar: HogMesh | null = null
  const mats = {
    grass: new THREE.MeshBasicMaterial(),
    field: new THREE.MeshBasicMaterial(),
    near: new THREE.MeshBasicMaterial(),
    far: new THREE.MeshBasicMaterial(),
    post: new THREE.MeshStandardMaterial({ color: '#d9dee6', roughness: 0.6 }),
    beam: new THREE.MeshStandardMaterial({ color: '#1b2c4f', roughness: 0.55 }),
    trim: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.4, metalness: 0.2 }),
    flag: new THREE.MeshBasicMaterial({ map: flags, transparent: true }),
  }
  const light = () => {
    mats.grass.color.copy(shade('#6aae4c', night))
    mats.field.color.copy(shade('#5f9a55', night))
    mats.near.color.copy(shade('#5f9a55', night))
    mats.far.color.copy(shade('#8fb7a0', night))
    const dark = night >= 0.75
    const dusk = !dark && night >= 0.25
    hemi.color.set(dark ? '#7f90b8' : dusk ? '#f3d2c0' : '#eef4ff')
    hemi.intensity = dark ? 0.9 : dusk ? 1.5 : 2.0
    key.color.set(dark ? '#b9c8f0' : dusk ? '#ffc48e' : '#fff3df')
    key.intensity = dark ? 0.8 : dusk ? 1.9 : 2.5
    rim.intensity = dark ? 0.7 : 1.1
  }
  light()

  let stage: THREE.Group | null = null
  const buildStage = () => {
    if (stage) {
      scene.remove(stage)
      // the materials are kept: only the shapes go
      stage.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    }
    stage = new THREE.Group()
    camera.updateMatrixWorld(true)
    const s = stage

    // the ground: the grass the riders stand on as far back as the pixel grass goes, then the field to the near hills
    const edge = onGround(camera, 0, ndcY(BANNER_G - 14)).z
    const ground = (z0: number, z1: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(200, z0 - z1), mat)
      m.rotation.x = -Math.PI / 2
      m.position.set(0, 0, (z0 + z1) / 2)
      s.add(m)
    }
    ground(camera.position.z, edge, mats.grass)
    ground(edge, NEAR_HILLS_Z - 4, mats.field)

    // the hills: the pixel ridge lines, stood up far off (they go below the ground, which hides what's under it)
    const ridge = (line: (x: number) => number, z: number, mat: THREE.Material) => {
      const shape = new THREE.Shape()
      const xs: number[] = []
      for (let x = -12; x <= BANNER_W + 12; x += 3) xs.push(x)
      const bottom = -8
      shape.moveTo(onPlane(camera, ndcX(xs[0]!), 0, z).x, bottom)
      for (const x of xs) {
        const p = onPlane(camera, ndcX(x), ndcY(line(x)), z)
        shape.lineTo(p.x, p.y)
      }
      shape.lineTo(onPlane(camera, ndcX(xs[xs.length - 1]!), 0, z).x, bottom)
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat)
      m.position.z = z
      s.add(m)
    }
    ridge(farRidge, FAR_HILLS_Z, mats.far)
    ridge(nearRidge, NEAR_HILLS_Z, mats.near)

    // the arch: posts and a beam where the pixel ones are, so the page's name sits on the beam
    const front = ARCH_Z
    const box = (x0: number, y0: number, x1: number, y1: number, depth: number, mat: THREE.Material, z = front) => {
      // corners on the plane of the front face: the middle row for the sides, the middle column for the top and bottom
      const mid = (y0 + y1) / 2
      const l = onPlane(camera, ndcX(x0), ndcY(mid), z).x
      const r = onPlane(camera, ndcX(x1), ndcY(mid), z).x
      const top = onPlane(camera, ndcX((x0 + x1) / 2), ndcY(y0), z).y
      const bot = y1 >= BANNER_G ? 0 : onPlane(camera, ndcX((x0 + x1) / 2), ndcY(y1), z).y
      const m = new THREE.Mesh(new THREE.BoxGeometry(r - l, top - bot, depth), mat)
      m.position.set((l + r) / 2, (top + bot) / 2, z - depth / 2)
      s.add(m)
      return m
    }
    for (const x of BANNER_POSTS) box(x, BEAM_BOX.y, x + POST_W, BANNER_G, 0.22, mats.post, front - 0.04)
    const b = { x0: BEAM_BOX.x - 6, y0: BEAM_BOX.y - 2, x1: BEAM_BOX.x + BEAM_BOX.w + 6, y1: BEAM_BOX.y + BEAM_BOX.h + 2 }
    box(b.x0, b.y0, b.x1, b.y1, 0.3, mats.beam)
    // the gold trim along its top and bottom, a touch proud of it
    box(b.x0, b.y0, b.x1, b.y0 + 1, 0.34, mats.trim, front + 0.02)
    box(b.x0, b.y1 - 1, b.x1, b.y1, 0.34, mats.trim, front + 0.02)
    for (const x0 of [BEAM_BOX.x - 4, BEAM_BOX.x + BEAM_BOX.w - 4]) {
      const l = onPlane(camera, ndcX(x0), ndcY(BEAM_BOX.y + 5), front)
      const r = onPlane(camera, ndcX(x0 + 8), ndcY(BEAM_BOX.y + 5), front)
      const top = onPlane(camera, ndcX(x0 + 4), ndcY(BEAM_BOX.y + 1), front).y
      const bot = onPlane(camera, ndcX(x0 + 4), ndcY(BEAM_BOX.y + 11), front).y
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r.x - l.x, top - bot), mats.flag)
      m.position.set((l.x + r.x) / 2, (top + bot) / 2, front + 0.005)
      s.add(m)
    }
    // the bunting (the crew pot's banner upgrade): a rope sagging under the beam from post to post, pennants on it, behind
    // the riders as the pixel bunting is
    pennants = []
    if (has('crew-banner')) {
      const x0 = BANNER_POSTS[0] + POST_W
      const x1 = BANNER_POSTS[1] - 1
      const ropeTop = BEAM_BOX.y + BEAM_BOX.h + 2
      const sagAt = (x: number) => ropeTop + 16 * ((x - x0) / (x1 - x0)) * (1 - (x - x0) / (x1 - x0))
      const z = front + 0.02
      const pts: THREE.Vector3[] = []
      for (let x = x0; x <= x1; x += 8) pts.push(onPlane(camera, ndcX(x), ndcY(sagAt(x)), z))
      s.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.008, 5), ropeMat))
      let k = 0
      for (let x = x0 + 4; x + 6 <= x1 - 2; x += 10, k++) {
        const a = onPlane(camera, ndcX(x), ndcY(sagAt(x + 3) + 1), z)
        const b = onPlane(camera, ndcX(x + 6), ndcY(sagAt(x + 3) + 1), z)
        const depth = onPlane(camera, ndcX(x + 3), ndcY(sagAt(x + 3) + 6), z)
        const w = b.x - a.x
        const h = a.y - depth.y
        const shape = new THREE.Shape()
        shape.moveTo(-w / 2, 0)
        shape.lineTo(w / 2, 0)
        shape.lineTo(0, -h)
        shape.closePath()
        const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), buntingMats[k % 3]!)
        m.position.set((a.x + b.x) / 2, a.y, z)
        s.add(m)
        pennants.push(m)
      }
    }
    scene.add(s)
  }

  /**
   * The boar beside the arch: by the left post's foot, behind the riders' row (a rider stepping across never has it in
   * front of them) and in front of the arch, a big friendly boar facing into the banner.
   */
  const placeBoar = () => {
    if (!boar) return
    camera.updateMatrixWorld(true)
    const p = onPlane(camera, ndcX(17), ndcY(BANNER_G - 11), BOAR_Z)
    boar.root.position.set(p.x, 0, BOAR_Z)
  }
  const fitBoar = () => {
    if (has('crew-boar') && !boar) {
      boar = buildHogMesh({ hide: '#7a4e2d', ridge: true, tusks: true, puff: true })
      // about the pixel boar's size beside a rider, a plain group scaled (never a bone); turned into the banner and a
      // little to the camera
      boar.root.scale.setScalar(0.62)
      boar.root.rotation.y = Math.PI / 2 - 0.55
      scene.add(boar.root)
      placeBoar()
    } else if (!has('crew-boar') && boar) {
      scene.remove(boar.root)
      disposeTree(boar.root)
      boar = null
    }
  }

  /** Each rider's crown and sash shown as the crew has them, the sashes in its colour. */
  const dress = (r: Standing) => {
    if (!r.bits) return
    r.bits.crown.visible = hog.crowned.includes(r.id)
    r.bits.sash.visible = has('crew-jersey')
    ;(r.bits.sash.material as THREE.MeshStandardMaterial).color.set(hog.colour)
  }

  const riders = new Map<string, Standing>()
  /**
   * Where each rider stands: over their spot, a back row for every other one in a big crew, turned to the camera. A
   * newcomer, or everyone when the picture changed shape (`all`), is put there at once; the rest ease over, mid-breath,
   * so the crew's page polling for news doesn't jolt them.
   */
  const layout = (all: boolean) => {
    camera.updateMatrixWorld(true)
    const list = [...riders.values()].sort((a, b) => a.at - b.at)
    const rows = list.length > 5
    list.forEach((r, i) => {
      const z = rows && i % 2 === 1 ? BACK_ROW_Z : 0
      // over the middle of the figure in the pixel banner, so the wave button over it is over them
      const x = onPlane(camera, r.at * 2 - 1, ndcY((BANNER_G + BANNER_H * HEAD_AT) / 2), z).x
      r.place = { x, z, yaw: Math.atan2(camera.position.x - x, camera.position.z - z) }
      r.shadow.position.set(x, 0.01, z)
      if (all || !r.placed) r.snap = true
      r.placed = true
    })
    orderPets()
  }

  // ---- the crew-mates' pets ----

  let petCount = 0
  /** Each pet's place among the crew's (their order across the banner), and its lane for this picture's shape. */
  const orderPets = () => {
    camera.updateMatrixWorld(true)
    petCount = 0
    for (const r of [...riders.values()].sort((a, b) => a.at - b.at)) {
      if (!r.pet) continue
      r.pet.n = petCount++
      lanePet(r.pet)
    }
  }
  /** Where a pet runs: its plane behind the back row (past its own reach), the picture's x on it, a flyer's height. */
  const lanePet = (p: BannerPet3D) => {
    p.z = BACK_ROW_Z - PET_CLEAR - p.half
    const a = onPlane(camera, ndcX(0), 0, p.z).x
    const b = onPlane(camera, ndcX(BANNER_W), 0, p.z).x
    p.ax = a
    p.bx = (b - a) / BANNER_W
    p.y = petFlies(p.kind) ? onPlane(camera, 0, ndcY(petFlyY(p.kind)), p.z).y : 0
  }
  const at3 = new THREE.Vector3()
  /** A pet where its path has it now (banner-pets.ts, as the pixel banner's), facing the way it runs, its trick playing. */
  const runPet = (p: BannerPet3D, now: number, dt: number) => {
    bannerPet(p.n, petCount, p.kind, now, still, p.state, p.act)
    const x = p.ax + p.bx * bannerPetX(p.state, PET_RUN.from, PET_RUN.to)
    const yaw = p.state.right ? Math.PI / 2 - PET_TURN : -(Math.PI / 2 - PET_TURN)
    const g = p.extras.group
    at3.set(p.native[0], p.native[1], p.native[2]).multiplyScalar(p.scale).applyAxisAngle(UP, yaw)
    // a flyer's bob, a pixel or two as the pixel banner's (bx is m a pixel across; down is positive there)
    g.position.set(x - at3.x, p.y - p.state.bob * p.bx - at3.y, p.z - at3.z)
    g.rotation.set(0, yaw, 0)
    g.scale.setScalar(p.scale)
    p.extras.setPetAct(p.state.act)
    p.extras.update(still ? 0 : dt, still ? STANDING_STILL : p.state.moving ? RUNNING : STANDING, false)
  }

  /**
   * A crew-mate's pet, built as the avatar's: measured once at its grown size so it stays under the beam (a flyer off the
   * ground too), and far enough back that its reach never comes through the riders. Null when there's none or it can't
   * be built (the rider stands without it).
   */
  const buildPet = (rig: RiderRig, look: Look): BannerPet3D | null => {
    if (look.pet.kind === 'none') return null
    const id = `pet.${look.pet.kind}`
    const native = PET_NATIVE[id]
    const base = PET_SCALE[id]
    if (!native || !base) return null
    let extras: Extras3D | null = null
    try {
      extras = new Extras3D(rig, { lite: true })
      extras.wear(petOnly(look))
      dropItemLights(extras.group)
      const g = extras.group
      g.scale.setScalar(base)
      extras.update(0, STANDING_STILL, false)
      const box = seenBox(g, new THREE.Box3())
      if (box.isEmpty()) throw new Error('no pet to see')
      const flyer = petFlies(look.pet.kind)
      camera.updateMatrixWorld(true)
      // the beam's underside where the pet runs, and where a flyer's middle goes
      const z = BACK_ROW_Z - PET_CLEAR
      const beam = onPlane(camera, 0, ndcY(BEAM_BOX.y + BEAM_BOX.h + 2), z).y - PET_TOP_GAP
      const mid = native[1] * base
      const flyAt = flyer ? onPlane(camera, 0, ndcY(petFlyY(look.pet.kind)), z).y : 0
      const up = box.max.y - mid
      const down = mid - box.min.y
      const fit = Math.max(0.2, Math.min(1, flyer ? Math.min((beam - flyAt) / Math.max(1e-3, up), (flyAt - PET_FLOOR) / Math.max(1e-3, down)) : beam / Math.max(1e-3, box.max.y)))
      // side on it reaches toward the camera as far as it did across: that keeps it behind the riders
      const half = Math.max(Math.abs(box.max.x - native[0] * base), Math.abs(box.min.x - native[0] * base)) * fit
      return { extras, kind: look.pet.kind, native, scale: base * fit, half, n: 0, z: 0, ax: 0, bx: 0, y: 0, state: blankPetState(), act: { kind: 'flip', s: 0 } }
    } catch (e) {
      console.warn('[crew banner] a pet could not be built', e)
      extras?.dispose()
      return null
    }
  }

  const size = () => {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    buildStage()
    layout(true)
    placeBoar()
  }
  size()

  let paused = false
  let disposed = false
  let raf = 0
  let last = performance.now()
  let drawn = -Infinity
  /** Until when a Reduce Motion loop runs: a wave playing, then settling. */
  let busyUntil = 0

  const drawing = new THREE.Vector2()
  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    for (const r of riders.values()) {
      const f = r.figure
      if (!f) continue
      const p = r.clock.pose(now, still)
      if (r.clock.playing(now)) busyUntil = now + 700
      const k = r.snap || (still && now >= busyUntil) ? 1 : dt
      r.snap = false
      f.face.set(p.eyes, p.mouth, k)
      r.motion.step(f, p, r.clock.mood, null, now, dt, k, still, null, r.place)
      const lift = r.motion.s.lift
      r.shadow.scale.set(0.62 - lift * 0.6, 0.42 - lift * 0.4, 1)
      // their extras' own group (a jetpack's flame, a sword's glow) stands where they do; nothing here needs the
      // extra passes (afterimages and auras), which only trails and auras ask for
      r.extras?.update(still ? 0 : dt, still ? STANDING_STILL : STANDING)
      if (r.pet) runPet(r.pet, now, dt)
    }
    // the bunting swings a little, slowly; the boar breathes and now and then snorts (all still under Reduce Motion)
    for (let i = 0; i < pennants.length; i++) pennants[i]!.rotation.x = still ? 0 : Math.sin(now / 900 + i * 0.7) * 0.22
    if (boar) poseHog(boar, now, { snorts: true, still })
    setParticleViewport(renderer.getDrawingBufferSize(drawing).y)
    renderer.render(scene, camera)
  }

  const loop = (now: number) => {
    raf = 0
    if (disposed || paused) return
    // no frame comes at all while nobody can see the window or nobody is using it (next-frame.ts)
    if (now - drawn < FRAME_MS) {
      raf = nextDecorationFrame(loop, drawn + FRAME_MS - now)
      return
    }
    drawn = now
    frame(now)
    // under Reduce Motion the riders stand still, but for a wave asked for
    if (!still || now < busyUntil) raf = nextDecorationFrame(loop, FRAME_MS)
  }
  function kick(): void {
    if (disposed || paused || raf) return
    last = performance.now()
    drawn = -Infinity
    raf = nextDecorationFrame(loop)
  }

  const resize =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          size()
          kick()
        })
      : null
  resize?.observe(canvas)
  let dpr = window.devicePixelRatio || 1
  const onWindowResize = () => {
    if ((window.devicePixelRatio || 1) === dpr) return
    dpr = window.devicePixelRatio || 1
    size()
    kick()
  }
  window.addEventListener('resize', onWindowResize)

  /** Takes a rider's figure and extras out of the scene and frees them. */
  const unmount = (r: Standing) => {
    // the crown and the sash are on the rig's bones: freed with it
    r.bits = null
    r.extras?.dispose()
    r.extras = null
    r.pet?.extras.dispose()
    r.pet = null
    if (r.figure) scene.remove(r.figure.rig.root)
    r.figure?.rig.dispose()
    r.figure = null
  }
  const drop = (r: Standing) => {
    r.ticket++
    unmount(r)
    scene.remove(r.shadow)
    r.shadow.geometry.dispose()
    riders.delete(r.id)
    orderPets()
  }

  /** Builds a rider's rig for their look and stands it in their spot, unless a newer build or a drop came first. */
  const build = async (r: Standing, look: Look) => {
    const ticket = ++r.ticket
    // close up, as the avatar's: hair under the helmet, its strap, and the helmet sitting above the eyes
    const rig = await RiderRig.create(kitOf(look), look, { closeUp: true })
    await prepareExtras(look, { lite: true })
    if (disposed || ticket !== r.ticket) {
      rig.dispose()
      return
    }
    // standing in a row: no bike, and the rig's own shadow (the bike's) goes with it
    rig.bikeGroup.visible = false
    if (rig.shadow) rig.shadow.visible = false
    const next = new Figure(rig, look)
    const worn = bannerWear(look)
    const extras = needsExtras(worn) ? new Extras3D(rig) : null
    extras?.wear(worn)
    if (extras) dropItemLights(rig.root, extras.group)
    // the crown and the sash are extras: a rig that can't take them (no skin to measure, say) still stands, without them
    let bits: BannerBits | null = null
    try {
      bits = wearBannerBits(rig, hog.colour)
    } catch (e) {
      console.warn('[crew banner] no crown or sash for a rider', e)
    }
    // their pet, playing behind the crew
    const pet = buildPet(rig, look)
    unmount(r)
    r.figure = next
    r.extras = extras
    r.bits = bits
    r.pet = pet
    dress(r)
    if (extras) scene.add(extras.group)
    if (pet) scene.add(pet.extras.group)
    orderPets()
    scene.add(rig.root)
    r.snap = true
    kick()
  }

  return {
    async setRiders(list) {
      const wanted = new Set(list.map((r) => r.id))
      for (const r of [...riders.values()]) if (!wanted.has(r.id)) drop(r)
      for (const want of list) {
        const key = JSON.stringify(want.look)
        let r = riders.get(want.id)
        if (!r) {
          const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat)
          shadow.rotation.x = -Math.PI / 2
          shadow.scale.set(0.62, 0.42, 1)
          r = { id: want.id, key: '', clock: want.clock, at: want.at, place: { x: 0, z: 0, yaw: 0 }, figure: null, extras: null, motion: new StandMotion(performance.now()), shadow, ticket: 0, building: null, snap: true, placed: false, bits: null, pet: null }
          riders.set(want.id, r)
          scene.add(shadow)
        }
        r.at = want.at
        r.clock = want.clock
        if (r.key !== key) {
          r.key = key
          const who = r
          // a look that can't be built leaves the rider as they were (or out of the picture, the first time)
          const b: Promise<void> = build(who, want.look)
            .catch((e: unknown) => console.error('[crew banner] a rider could not be built', e))
            .finally(() => {
              if (who.building === b) who.building = null
            })
          who.building = b
        }
      }
      layout(false)
      kick()
      // every listed rider's build under way, whichever call started it (a second call while the first crew is still
      // loading starts none, and mustn't take "nobody built yet" for "nobody could be built"), and any started meanwhile
      const underWay = () => list.flatMap((w) => riders.get(w.id)?.building ?? [])
      for (let b = underWay(); b.length > 0 && !disposed; b = underWay()) await Promise.all(b)
      // a crew with nobody standing (every build failed: the rider model missing after a deploy, say) is an empty arch,
      // which the page swaps for the pixel banner; riders a newer call took off are that call's to judge
      const here = list.flatMap((w) => riders.get(w.id) ?? [])
      if (!disposed && here.length > 0 && !here.some((r) => r.figure)) throw new Error('no rider on the banner could be built')
    },
    setHogbucks(next) {
      const bunting = has('crew-banner')
      hog = next
      buntingMats[0]!.color.set(hog.colour)
      // the bunting is part of the stage, built for the picture's shape: built again when it comes or goes
      if (has('crew-banner') !== bunting) buildStage()
      fitBoar()
      for (const r of riders.values()) dress(r)
      busyUntil = Math.max(busyUntil, performance.now() + 100)
      kick()
    },
    setNight(n) {
      if (n === night) return
      night = n
      light()
      kick()
    },
    kick() {
      busyUntil = Math.max(busyUntil, performance.now() + 700)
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
      for (const r of [...riders.values()]) drop(r)
      disposeTree(scene)
      for (const m of Object.values(mats)) m.dispose()
      for (const m of buntingMats) m.dispose()
      ropeMat.dispose()
      boar = null
      shadowMat.dispose()
      blob.dispose()
      flags.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
