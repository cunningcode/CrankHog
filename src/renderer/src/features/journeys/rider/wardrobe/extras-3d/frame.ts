// The minutes ladder's extras on a 3D rider (the ride view's, and the avatar's):
// frames on the head, the spine and the pelvis, placed in the rest pose (a
// bone's attach turns a position into the bone's own, so the rest positions are
// taken first, and the rig goes back to the pose it was in), the bike, and a group that follows the rider down the road for
// pets, trails and auras. Each worn item is built the first time it's worn, then
// shown, moved on and freed with the rider.
import * as THREE from 'three'
import { costumeHat, EXTRA_SLOTS, FIRE_ONLY, fireFree, hasWheels, petRides, shopCostume, type BikeLook, type Look } from '@core/wardrobe'
import { disposeTree } from '../../dispose'
import { EYES, type RiderRig } from '../../rider-rig'
import { BIKE_FX } from './bike-fx'
import { COSTUME_ITEMS } from './costumes'
import { ITEMS, MARKER_MUSTACHE } from './items'
import { Particles } from './kit'
import { RIDERS } from './riders'
import { RoadBehind } from './road-behind'
import { PetActs3D } from './pet-acts-3d'
import { preparePet } from './pets/pour'
import type { PetAct } from '@core/pixel-road/extras'

type V3 = THREE.Vector3

/** How the ride is going, for the extras that react to it. */
export interface Ride3D {
  speedMps: number
  /** Power over FTP (0 when it isn't known or the rider isn't pedalling). */
  effort: number
  gradePct: number
  /** Rolling: pets walk and trails stream. */
  moving: boolean
  /** Reduce Motion: nothing moves, and the trails are off. */
  still: boolean
  /** Off the bike (the Wardrobe, a profile): nothing to react to, so everything shows what it does on a loop. */
  preview?: boolean
  /** No dragon fire (an avatar standing for its picture). */
  noFire?: boolean
  /** Over FTP, with some give (core/pixel-road/extras/latch.ts); left out, from `effort` alone. */
  overFtp?: boolean
}

/** What an item gets to build with. */
export interface Kx {
  rig: RiderRig
  /** The rider's own frame, following them down the road (facing +Z, the road under the wheels at y 0). */
  scene: THREE.Group
  /** Rest axes, origin at the head's middle. */
  head: THREE.Group
  /** Rest axes, origin at spine_03. */
  back: THREE.Group
  pelvis: THREE.Group
  /** Rest axes, origin at the right hand's wrist (in the rest pose's T, the fingers point down -X, the palm down). */
  hand: THREE.Group
  /** The left hand's, its fingers down +X. */
  handL: THREE.Group
  bike: THREE.Group
  /** The eyes in the head's frame, the helmet's top over the head's middle, the back's surface in the spine's frame. */
  eyes: V3
  helmTop: number
  helmet: THREE.Object3D | null
  /** The bike's frame: a costume's briefcase and whisk ride only on one built like the road bike's. */
  bikeFrame: BikeLook['frame']
  backZ: number
  saddle: V3
  bar: V3
  rear: V3
  front: V3
  wheels: THREE.Group[]
  /**
   * The wheels the wheels extras go on, each once, with its middle (bike frame) and radius: real wheels 0.12 m across
   * or more, so none on castors (the shopping cart's, the office chair's) or the Big Wheel's little back wheels.
   */
  wheelSpots: { at: V3; r: number; obj: THREE.Group }[]
  /** How far back the trails start, m (negative): behind a bike longer than the road bike, never under its tandem seat or cab. */
  trailShift: number
  /** How the ride is going, as of this frame. */
  ride: Ride3D
  /** A point in `obj`'s frame, in the rider's own (`scene`): where world-space effects are worked out. */
  toRider: (obj: THREE.Object3D, p: V3) => V3
  /**
   * A point in the rider's own frame, laid as if the road ran straight back from them (down -Z), taken onto the road
   * behind as they really rode it, its dips, rises and bends (in place): what the trails stream along.
   */
  onRoad: (p: V3) => V3
  /** Someone else's rider (a friend alongside, a crew on its banner): their pet is a lighter one. */
  lite?: boolean
  /** The look being worn, as of the last `wear` (a shop bike's own effects take its colours). */
  look?: Look
}

export interface Built {
  objs: THREE.Object3D[]
  update?: (t: number, dt: number) => void
  show?: () => void
  hide?: () => void
  /** Draw the rider again behind them, fading (the afterimages). */
  ghosts?: boolean
  /** Draw a glowing shell round the rider (the golden aura, ascended). */
  aura?: boolean
  /** Frees what it keeps off `objs` (materials for parts it makes again, which may be on nothing when it goes). */
  dispose?: () => void
  /**
   * Poses the rig after its own pose, every frame, even when held still under Reduce Motion (the arm holding the foam
   * finger up): rotations only, through the rig's `reach`, never a bone scaled. `t` is the animation clock.
   */
  pose?: (t: number) => void
  /** Settles once what it shows has loaded (a photo), for a still taken at once (rider-still.ts). */
  ready?: Promise<void>
  /** Drawn on as it's drawn, 0 to 1 (the marker mustache), or all there (null). */
  reveal?: (k: number | null) => void
  /** A pet's head: where a hat from the shop sits on it (`at` in `obj`'s frame) and how big the hat is (pet-acts-3d.ts). */
  head?: { obj: THREE.Object3D; at: [number, number, number]; size: number }
}

export interface Item3 {
  build: (k: Kx) => Built
}

const STILL_RIDE: Ride3D = { speedMps: 0, effort: 0, gradePct: 0, moving: false, still: false, preview: true }

/** Takes a built item off the rider and out of the scene, and frees it: its objects, and what it keeps off them. */
export function freeBuilt(b: Built): void {
  b.hide?.()
  for (const o of b.objs) {
    o.removeFromParent()
    disposeTree(o)
  }
  b.dispose?.()
}

/**
 * The ids of the extras a look wears (none of the Nones), then a shop costume's props (costumes.ts): `jersey.<costume>`,
 * and its headgear, `jersey.<costume>.hat`, only with no hat from the hat slot; and the pieces a rider from the shop
 * puts on the head (riders.ts: the skeleton's jaw, the hog's snout and ears, the secret rider's photo head), keyed by
 * its jersey's id.
 * Nothing goes on wheels a horse, a war hog or a hoverboard hasn't got, and last come its bike's own effects where it
 * has them (bike-fx.ts: the rocket bike, the mower, the bathtub).
 */
export function extraIds(look: Look): string[] {
  const ids = EXTRA_SLOTS.map((s) => look[s].kind)
    .map((kind, i) => `${EXTRA_SLOTS[i]}.${kind}`)
    .filter((id) => !id.endsWith('.none') && id in ITEMS && (hasWheels(look.bike.frame) || !id.startsWith('wheels.')) && !(fireFree(look.bike.frame) && FIRE_ONLY.includes(id)))
  const costume = shopCostume(look.jersey)
  if (costume) {
    const id = `jersey.${costume}`
    if (id in COSTUME_ITEMS) ids.push(id)
    if (costumeHat(look) && `${id}.hat` in COSTUME_ITEMS) ids.push(`${id}.hat`)
  }
  const rider = `jersey.${look.jersey.pattern}`
  if (rider in RIDERS) ids.push(rider)
  const fx = `bike.${look.bike.frame}`
  if (fx in BIKE_FX) ids.push(fx)
  return ids
}

/** The marker mustache's id among what's worn (not a wardrobe item: a prank's, `look.mustache`). */
const MARKER = 'prank.mustache'

/** An extra's model, a costume's props, a bike's effects, or the marker mustache. */
const itemFor = (id: string): Item3 | undefined => (id === MARKER ? MARKER_MUSTACHE : (ITEMS[id] ?? COSTUME_ITEMS[id] ?? RIDERS[id] ?? BIKE_FX[id]))

/** Whether a look needs any extras built: something in the extra slots, or a mustache drawn on. */
export const needsExtras = (look: Look): boolean => !!look.mustache || extraIds(look).length > 0

/**
 * Settles once `look`'s pet can be built without holding up a frame: await it before `wear`. Sculpting one takes up to
 * most of a second, done in a worker (pets/pour.ts). `lite` as the Extras3D it's for.
 */
export const prepareExtras = (look: Look, o: { lite?: boolean } = {}): Promise<void> => preparePet(`pet.${look.pet.kind}`, o.lite ?? false)

/** Where a bike ends behind, m along it from its origin (its frame's own, wherever it's been put). */
function tailOf(bike: THREE.Object3D): number {
  bike.updateWorldMatrix(true, true)
  const inv = bike.matrixWorld.clone().invert()
  const box = new THREE.Box3()
  const part = new THREE.Box3()
  const m = new THREE.Matrix4()
  bike.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(m.multiplyMatrices(inv, mesh.matrixWorld)))
  })
  return box.isEmpty() ? 0 : box.min.z
}

/** Whether an item walks or streams: it moves only while the rider rolls. */
const rolls = (id: string): boolean => id.startsWith('pet.') || id.startsWith('trail.')

export class Extras3D {
  readonly k: Kx
  private readonly built = new Map<string, Built>()
  private worn: string[] = []
  /** Seconds of animation, and of rolling (pets walk and trails stream by it). */
  private clock = 0
  private rolled = 0
  private readonly glow: THREE.MeshBasicMaterial
  private readonly ghost: THREE.MeshBasicMaterial
  /** Where the rider has been, for the trails to follow (only while the group follows them). */
  private readonly road = new RoadBehind()
  /** How far back `onRoad` lays a point while a trail is laid (the trail's shift), else 0. */
  private trailNow = 0

  constructor(rig: RiderRig, o: { lite?: boolean } = {}) {
    const follow = new THREE.Group()
    const headF = new THREE.Group()
    const backF = new THREE.Group()
    const pelF = new THREE.Group()
    const handF = new THREE.Group()
    const handLF = new THREE.Group()
    let skinned: THREE.SkinnedMesh | null = null
    rig.root.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned ??= o as THREE.SkinnedMesh
    })
    let backZ = -0.12
    let helmTop = 0.105
    let eyes = new THREE.Vector3()
    // the pose it's in now, to put it back in once the frames are on (the avatar poses it its own way)
    const bones: THREE.Bone[] = []
    rig.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone)
    })
    const pose = bones.map((b) => b.quaternion.clone())
    const body = rig.model.position.clone()
    rig.posed(() => {
      rig.toRest()
      headF.position.copy(rig.headCentre)
      const spine = rig.bone('spine_03')
      spine.getWorldPosition(backF.position)
      rig.bone('pelvis').getWorldPosition(pelF.position)
      rig.bone('hand_r').getWorldPosition(handF.position)
      rig.bone('hand_l').getWorldPosition(handLF.position)
      const chest = backF.position.clone()
      // the back's surface at the chest, from the body's own shape
      if (skinned) {
        const s: THREE.SkinnedMesh = skinned
        s.updateMatrixWorld(true)
        const pos = s.geometry.getAttribute('position')
        const p = new THREE.Vector3()
        let z = Infinity
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(s.matrixWorld)
          if (Math.abs(p.x) < 0.05 && Math.abs(p.y - chest.y) < 0.05) z = Math.min(z, p.z)
        }
        if (Number.isFinite(z)) backZ = z - chest.z
      }
      const e = EYES[rig.sex]
      eyes = new THREE.Vector3(e.x, e.y, e.z).sub(rig.headCentre).setX(e.x)
      if (rig.helmetObject) helmTop = new THREE.Box3().setFromObject(rig.helmetObject).max.y - rig.headCentre.y
      rig.root.add(headF, backF, pelF, handF, handLF)
      rig.bone('Head').attach(headF)
      spine.attach(backF)
      rig.bone('pelvis').attach(pelF)
      rig.bone('hand_r').attach(handF)
      rig.bone('hand_l').attach(handLF)
      bones.forEach((b, i) => b.quaternion.copy(pose[i]!))
      rig.model.position.copy(body)
      rig.root.updateMatrixWorld(true)
    })
    const wheels = rig.wheelGroups
    const centres = rig.wheelCentres
    const sizes = rig.wheelSizes
    const wheelSpots: Kx['wheelSpots'] = []
    wheels.forEach((obj, i) => {
      if (sizes[i]! >= 0.12 && !wheelSpots.some((s) => s.obj === obj)) wheelSpots.push({ at: centres[i]!, r: sizes[i]!, obj })
    })
    // a trail starts behind the back wheel on a road bike; on a longer one, behind wherever the bike ends
    const tail = tailOf(rig.bikeGroup)
    this.k = {
      rig,
      scene: follow,
      head: headF,
      back: backF,
      pelvis: pelF,
      hand: handF,
      handL: handLF,
      bike: rig.bikeGroup,
      eyes,
      helmTop,
      helmet: rig.helmetObject,
      bikeFrame: rig.bikeFrame,
      backZ,
      saddle: rig.saddle.clone(),
      bar: rig.barPoint.clone(),
      rear: centres[0] ?? new THREE.Vector3(0, 0.34, -0.5),
      front: centres[1] ?? new THREE.Vector3(0, 0.34, 0.5),
      wheels,
      wheelSpots,
      trailShift: tail < -0.8 ? tail + 0.45 : 0,
      ride: { ...STILL_RIDE },
      lite: o.lite ?? false,
      toRider: (obj, p) => follow.worldToLocal(obj.localToWorld(p)),
      onRoad: (p) => {
        p.z += this.trailNow
        return this.road.bend(p)
      },
    }
    this.glow = new THREE.MeshBasicMaterial({ color: '#ffd34a', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide })
    this.glow.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * 0.035;')
    }
    this.glow.customProgramCacheKey = () => 'crankhog-extras-aura'
    this.ghost = new THREE.MeshBasicMaterial({ color: '#8fd0ff', transparent: true, opacity: 0.22, depthWrite: false })
  }

  /** The group that follows the rider: its owner puts it in the scene and places it each frame (`follow`). */
  get group(): THREE.Group {
    return this.k.scene
  }

  /** Wears what `look` has in the extra slots: anything else worn before comes off. */
  wear(look: Look): void {
    this.k.look = look
    const ids = look.mustache ? [...extraIds(look), MARKER] : extraIds(look)
    for (const id of this.worn)
      if (!ids.includes(id)) {
        const b = this.built.get(id)
        if (!b) continue
        for (const o of b.objs) o.visible = false
        b.hide?.()
      }
    for (const id of ids) {
      let b = this.built.get(id)
      if (!b) {
        b = itemFor(id)!.build(this.k)
        this.built.set(id, b)
        // a pet that rides on the bike (the tandem's back seat, the cruiser's basket) goes onto its seat, where it's
        // held still; whatever follows it (the ducklings, the other two geese) walks on behind
        const seat = this.k.rig.petSeat
        if (seat && id.startsWith('pet.') && petRides({ bike: look.bike, pet: look.pet }) && b.objs[0]) {
          const pet = b.objs[0]
          seat.add(pet)
          pet.position.set(0, 0, 0)
          pet.rotation.set(0, 0, 0)
          pet.scale.setScalar((seat.userData as { scale?: number }).scale ?? 1)
          this.seated.add(pet)
        }
      }
      for (const o of b.objs) o.visible = true
      b.show?.()
    }
    this.worn = ids
    // the pet's hat from the shop, and the groups its tricks move it in (pet-acts-3d.ts)
    const petId = ids.find((id) => id.startsWith('pet.')) ?? null
    const pet = petId ? this.built.get(petId) : undefined
    if (pet || this.petActs) {
      this.petActs ??= new PetActs3D(this.k.scene)
      const obj = pet?.objs[0] ?? null
      this.petActs.wear(petId, obj, pet?.head ?? null, look.pet.hat, !!obj && this.seated.has(obj), look.pet.fed ?? 0)
    }
  }

  /** A pet's hat, tricks and treats, made the first time there's a pet to wear them. */
  private petActs: PetActs3D | null = null
  private petAct: PetAct | null = null

  /** What the pet is doing now (a trick, a treat), or null: hogbucks/pets.ts, every frame. */
  setPetAct(act: PetAct | null): void {
    this.petAct = act
  }

  /** The pets riding on the bike, held where they sit whatever their walk would do. */
  private readonly seated = new Set<THREE.Object3D>()

  /** Settles once everything worn has loaded what it shows (a photo head), for a still taken at once. */
  get ready(): Promise<void> {
    return Promise.all(this.worn.map((id) => this.built.get(id)?.ready)).then(() => undefined)
  }

  /** The marker mustache being drawn on, 0 to 1, or all there (null): core/hogbucks/moments.ts mustacheDrawn. */
  drawMustache(k: number | null): void {
    if (this.worn.includes(MARKER)) this.built.get(MARKER)?.reveal?.(k)
  }

  /** Whether anything is worn. */
  get wearing(): boolean {
    return this.worn.length > 0
  }

  /**
   * Places the following group where the rider is (their position, heading and the road's grade, not their lean), and
   * moves the worn extras on by `dt` seconds.
   */
  update(dt: number, ride: Ride3D, follow = true): void {
    // every field, the ones left out too (copying `ride` over would leave the Wardrobe's preview on for a ride)
    const r = this.k.ride
    r.speedMps = ride.speedMps
    r.effort = ride.effort
    r.gradePct = ride.gradePct
    r.moving = ride.moving
    r.still = ride.still
    r.preview = ride.preview
    // nothing burns on the rickshaw, which carries Sir Loin (never cooked): a dragon's breath, embers, exhaust go out
    r.noFire = ride.noFire || fireFree(this.k.bikeFrame)
    r.overFtp = ride.overFtp
    // (the avatar places the group itself: its pet stands beside it)
    if (follow) {
      const root = this.k.rig.root
      const group = this.k.scene
      group.position.copy(root.position)
      group.rotation.set(root.rotation.x, root.rotation.y, 0, 'YXZ')
      group.updateMatrixWorld(true)
      this.road.track(group.position)
      this.road.measure(group)
    }
    if (!ride.still) this.clock += dt
    if (ride.moving && !ride.still) this.rolled += dt
    // held still (Reduce Motion), everything is drawn once as it is and then left alone, but drawn once more when
    // what the ride sets off changes: going over FTP or back under (lasers, fire, smoke), or a climb starting or
    // ending (the elder's fire)
    const cue = ((ride.overFtp ?? ride.effort >= 1) ? 1 : 0) + (ride.gradePct >= 3 ? 2 : 0)
    const frozen = ride.still && this.posed && cue === this.cue
    this.posed = true
    this.cue = cue
    for (const id of this.worn) {
      const b = this.built.get(id)
      if (!b) continue
      // a pose goes on every frame, after the rig's own: the rig poses itself afresh each frame
      b.pose?.(this.clock)
      // (a trail's points start behind a long bike: `onRoad` moves them back while it lays them)
      this.trailNow = id.startsWith('trail.') ? this.k.trailShift : 0
      if (!frozen) b.update?.(rolls(id) ? this.rolled : this.clock, ride.still ? 0 : dt)
      this.trailNow = 0
      for (const o of b.objs) if (this.seated.has(o)) o.position.set(0, 0, 0)
      // a trail streams only while rolling, and never under Reduce Motion; its light stays in the scene at nothing, as
      // a light coming and going makes every lit material in the scene build its shader again
      if (id.startsWith('trail.')) {
        const on = ride.moving && !ride.still
        for (const o of b.objs) {
          if (o instanceof THREE.Light) {
            if (!on) o.intensity = 0
          } else o.visible = on
        }
      }
    }
    this.applyPetAct(ride.still, follow)
  }

  /** Where the pet's trick takes it this frame, after its own animation. */
  /** The most a pet grown by treats grows here, times its starting size: the avatar's picture has less room than the road. */
  petMost = Infinity

  private applyPetAct(still: boolean, follows: boolean): void {
    if (!this.petActs) return
    const id = this.worn.find((x) => x.startsWith('pet.'))
    this.petActs.apply(id ? this.petAct : null, still, (id && this.built.get(id)?.head) || null, follows, this.petMost)
  }

  /**
   * The scene the rider is placed in moved its origin (the map's anchor moved on): `move` takes a point from the old
   * frame to the new, so the road they've ridden, which the trails follow, moves with it.
   */
  rebase(move: (p: V3) => void): void {
    this.road.rebase(move)
  }

  /** Whether the worn extras have been moved on at least once (so a still frame has something to hold). */
  private posed = false
  /** What the ride was setting off when they were last moved on: over FTP (1), climbing (2). */
  private cue = 0

  /** Whether the rider needs drawing again after the scene: fading copies behind, or a glowing shell. */
  get passes(): { ghosts: boolean; aura: boolean } {
    const bs = this.worn.map((id) => this.built.get(id))
    return { ghosts: bs.some((b) => b?.ghosts) && this.k.ride.moving && !this.k.ride.still, aura: bs.some((b) => b?.aura) }
  }

  /**
   * Draws the rider alone again over what's drawn (the scene's other things hidden, no clearing): the afterimages a
   * bike length apart behind them, and the aura's shell.
   */
  drawPasses(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const { ghosts, aura } = this.passes
    if (!ghosts && !aura) return
    // whatever happens, the scene and the renderer go back as they were
    const restore: (() => void)[] = []
    try {
      this.passesOf(renderer, scene, camera, ghosts, aura, restore)
    } finally {
      for (const r of restore.reverse()) r()
    }
  }

  private passesOf(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, ghosts: boolean, aura: boolean, restore: (() => void)[]): void {
    const root = this.k.rig.root
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    restore.push(() => (renderer.autoClear = autoClear))
    const bg = scene.background
    const fog = scene.fog
    scene.background = null
    scene.fog = null
    restore.push(() => {
      scene.background = bg
      scene.fog = fog
      scene.overrideMaterial = null
    })
    const hidden: THREE.Object3D[] = []
    for (const c of scene.children)
      if (c !== root && c.visible && !(c instanceof THREE.Light)) {
        c.visible = false
        hidden.push(c)
      }
    restore.push(() => {
      for (const o of hidden) o.visible = true
    })
    const shadow = this.k.rig.shadow
    const shadowWas = shadow?.visible ?? false
    if (shadow) shadow.visible = false
    restore.push(() => {
      if (shadow) shadow.visible = shadowWas
    })
    if (ghosts) {
      scene.overrideMaterial = this.ghost
      const at = root.position.clone()
      const facing = root.quaternion.clone()
      const lean = root.rotation.z
      restore.push(() => {
        root.position.copy(at)
        root.quaternion.copy(facing)
        root.updateMatrixWorld(true)
      })
      const group = this.k.scene
      for (const [dz, a] of [
        [-0.95, 0.3],
        [-1.9, 0.18],
        [-2.85, 0.1],
      ] as const) {
        this.ghost.opacity = a
        root.position.copy(at)
        root.quaternion.copy(facing)
        // on the road behind, as the trails are (straight back from the rider is the follow group's -Z), and facing
        // the way it ran there, leaning as the rider does
        if (this.road.following) {
          root.position.copy(this.road.bend(ghostAt.set(0, 0, dz)).applyMatrix4(group.matrix))
          root.quaternion.copy(group.quaternion).multiply(ghostTurn.setFromAxisAngle(Y_AXIS, this.road.turnAt(dz))).multiply(ghostLean.setFromAxisAngle(Z_AXIS, lean))
        } else root.translateZ(dz)
        root.updateMatrixWorld(true)
        renderer.render(scene, camera)
      }
      root.position.copy(at)
      root.quaternion.copy(facing)
      root.updateMatrixWorld(true)
    }
    if (aura) {
      scene.overrideMaterial = this.glow
      this.glow.opacity = 0.45 + 0.15 * Math.sin(this.clock * 3)
      renderer.render(scene, camera)
    }
  }

  /** Frees everything built, and takes it out of the rider and the scene. Their rig is its owner's to free. */
  dispose(): void {
    const k = this.k
    this.petActs?.dispose()
    for (const b of this.built.values()) freeBuilt(b)
    this.built.clear()
    for (const f of [k.head, k.back, k.pelvis, k.hand, k.handL]) f.removeFromParent()
    k.scene.removeFromParent()
    disposeTree(k.scene)
    this.glow.dispose()
    this.ghost.dispose()
  }
}

const ghostAt = new THREE.Vector3()
const ghostTurn = new THREE.Quaternion()
const ghostLean = new THREE.Quaternion()
const Y_AXIS = new THREE.Vector3(0, 1, 0)
const Z_AXIS = new THREE.Vector3(0, 0, 1)

/** How big the soft particles are drawn: the drawing buffer's height, px. Set by whoever renders, before each frame. */
export function setParticleViewport(heightPx: number): void {
  Particles.viewH.value = heightPx
}
