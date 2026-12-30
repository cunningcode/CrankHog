import * as THREE from 'three'
import { petFull, petSize, type PetHatKind } from '@core/wardrobe'
import { PET_ACT_S, petFlies, TOSS, tossFed, tossSwell, TOSS_SWELL, type PetAct } from '@core/pixel-road/extras'
import { mat, mesh, sphere, textSprite } from './kit'
import { disposeTree } from '../../dispose'

// The Hogbucks shop's pet things in 3D (core/hogbucks/shop.ts, the pets
// shelf), as the Pixel Road has them (core/pixel-road/extras/pet-acts.ts): a
// hat on the pet's head (each pet's model says where its head is, `Built.head`),
// and a trick or a treat. A trick moves the pet in a pair of groups put round
// it, turning it about its middle (a backflip; a loop for a flyer), running it
// back for a stick and turning it round, or hopping it for a howl; the pet's own
// animation goes on inside. Under Reduce Motion nothing moves: a howl and a
// treat leave their still picture (the word, the biscuit at its feet). Nothing
// is made per frame; the stick, the biscuit, the sparkles and the words are made
// once and moved.
//
// Treats make it bigger (core/wardrobe/pet-growth.ts): the same groups scale it
// about its feet (a flyer about its middle), a walker on the road stepping out
// to the side and further back as it grows so it never stands between the
// rider and the chase camera, a flyer growing no higher than the sky allows.
// At 50 it wears the crown, on top of its hat if it has one.
//
// A treat a friend watching tossed it (`toss`, core/hogbucks/moments.ts `treat`;
// the sky draws the biscuit falling from their cloud): it leaps up to catch it
// (CHOMP), swells like a balloon well past its size, wobbling and floating up,
// BURPs with a little puff and drops to its new size, a treat bigger, as the
// Pixel Road has it (pet-acts.ts TOSS). Under Reduce Motion: the biscuit at its
// feet and the BURP.

/** The pixel hats' colours (core/pixel-road/extras/pet-acts.ts PET_HAT_ART). */
const C = { white: '#f4f4f0', blue: '#2456c9', dark: '#2a2f3c', ink: '#1b1d22', gold: '#f2c230', red: '#e0383b', azure: '#77c3ff', yellow: '#ffe27a', wood: '#b07a45' }

/** A hat for a pet, one unit across at the brim (scaled to the pet's head). Never pink. */
export function petHat3d(kind: PetHatKind): THREE.Group {
  const g = new THREE.Group()
  if (kind === 'helmet') {
    // a tiny road helmet: the white shell, a blue stripe over the top, a dark visor
    g.add(sphere(0.5, mat(C.white, { rough: 0.35 }), [0, 0, 0], [1, 0.62, 1.15], 18))
    g.add(mesh(new THREE.BoxGeometry(0.16, 0.06, 1.12), mat(C.blue, { rough: 0.4 }), [0, 0.3, 0], undefined, [1, 1, 1]))
    g.add(mesh(new THREE.BoxGeometry(0.8, 0.06, 0.2), mat(C.dark, { rough: 0.3 }), [0, 0.02, 0.56]))
    g.position.y = 0.05
  } else if (kind === 'crown') {
    const gold = mat(C.gold, { metal: 0.45, rough: 0.3 })
    g.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 20, 1, true), gold, [0, 0.15, 0]))
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      g.add(mesh(new THREE.ConeGeometry(0.1, 0.24, 6), gold, [Math.cos(a) * 0.4, 0.42, Math.sin(a) * 0.4]))
      g.add(sphere(0.05, mat(i % 2 ? C.azure : C.red, { rough: 0.2 }), [Math.cos(a + 0.6) * 0.43, 0.14, Math.sin(a + 0.6) * 0.43], undefined, 8))
    }
  } else if (kind === 'party') {
    g.add(mesh(new THREE.ConeGeometry(0.36, 0.95, 18), mat(C.blue, { rough: 0.5 }), [0, 0.47, 0]))
    for (const [y, r] of [
      [0.25, 0.27],
      [0.55, 0.16],
    ] as const)
      g.add(mesh(new THREE.TorusGeometry(r, 0.035, 6, 18), mat(C.yellow, { rough: 0.5 }), [0, y, 0], [Math.PI / 2, 0, 0]))
    g.add(sphere(0.11, mat(C.white, { rough: 0.8 }), [0, 0.98, 0], undefined, 10))
    g.rotation.z = -0.18
  } else {
    // a top hat: the brim, the crown and a red band
    const black = mat(C.ink, { rough: 0.5 })
    g.add(mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 22), black, [0, 0.02, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.33, 0.35, 0.62, 20), black, [0, 0.34, 0]))
    g.add(mesh(new THREE.CylinderGeometry(0.355, 0.36, 0.1, 20), mat(C.red, { rough: 0.5 }), [0, 0.1, 0]))
    g.rotation.z = 0.12
  }
  return g
}

/** How high a pet's middle is over where its model puts it, m: what a flip turns it about. Flyers' models are their middles. */
const MIDDLE: Record<string, number> = { 'pet.pigeon': 0.2, 'pet.dog': 0.17, 'pet.crab': 0.09, 'pet.goose': 0.36, 'pet.ducks': 0.18, 'pet.geese': 0.36, 'pet.hatchling': 0.2, 'pet.shark': 0.28 }

/** The fetch's moments, as the Pixel Road has them. */
const FETCH = { walk: { land: 0.7, go: [0.7, 1.7], pick: 1.85, back: [2.0, 3.0], drop: 4.1 }, fly: { land: 0.7, go: [0.2, 0.7], pick: 0.7, back: [0.9, 1.9], drop: 4.1 } } as const
const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))
const hop = (s: number, from: number, len: number, h: number): number => (s > from && s < from + len ? h * Math.sin((Math.PI * (s - from)) / len) : 0)
/** How high a grown flyer may reach, m over the road: over that it grows no more. */
const SKY_M = 6
/** How far a grown flyer reaches over its middle for each time its starting size, m. */
const FLYER_UP_M = 1.5
/** How far a walker on the road steps aside and back for each time its starting size it grows, m (the chase camera's clear). */
const ASIDE_M = -0.3
const BACK_STEP_M = -0.35

/** How far a fetch goes, m, and where the rider's hand is in their own frame (a stick or a treat comes from it). */
const BACK_M = 2.4
const HAND = new THREE.Vector3(0.25, 1.1, 0.15)

interface Wrapped {
  id: string
  pet: THREE.Object3D
  act: THREE.Group
  inner: THREE.Group
}

/** A pet's hat, tricks and treats in 3D: one per rider (Extras3D keeps it). */
export class PetActs3D {
  /** In the rider's own frame: the stick and the biscuit in flight, the sparkles and the words. */
  readonly props = new THREE.Group()
  private wrapped: Wrapped | null = null
  private hat: { kind: PetHatKind; obj: THREE.Group } | null = null
  /** A full pet's crown (pet-growth.ts), on its head over any hat. */
  private crown: THREE.Group | null = null
  /** How big its treats have made it, times its starting size, and the treats (a toss shows the size before it until the burp). */
  private size = 1
  private fed = 0
  private readonly p = new THREE.Vector3()
  private readonly q = new THREE.Vector3()
  private readonly r = new THREE.Vector3()
  private readonly stick: THREE.Mesh
  private readonly mouthStick: THREE.Mesh
  private readonly biscuit: THREE.Mesh
  private readonly sparks: THREE.Mesh[]
  private readonly awoo: THREE.Sprite
  private readonly yum: THREE.Sprite
  private readonly chomp: THREE.Sprite
  private readonly burp: THREE.Sprite
  /** The burp's puff: a few grey balls, made once. */
  private readonly puff: THREE.Mesh[]
  private readonly v = new THREE.Vector3()
  private readonly w = new THREE.Vector3()
  private readonly x = new THREE.Vector3()

  constructor(private readonly scene: THREE.Group) {
    const wood = mat(C.wood, { rough: 0.8 })
    this.stick = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), wood, undefined, [0, 0, Math.PI / 2])
    this.mouthStick = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), wood, undefined, [0, 0, Math.PI / 2])
    this.biscuit = mesh(new THREE.BoxGeometry(0.14, 0.05, 0.07), mat('#d9a35b', { rough: 0.8 }))
    this.sparks = [0, 1, 2].map(() => mesh(new THREE.OctahedronGeometry(0.05), mat(C.gold, { emissive: C.gold, ei: 0.8 })))
    this.awoo = textSprite('AWOO', '#ffffff', 0.22)
    this.yum = textSprite('YUM', '#ffffff', 0.22)
    this.chomp = textSprite('CHOMP', '#ffffff', 0.22)
    this.burp = textSprite('BURP', '#ffffff', 0.26)
    this.puff = [0, 1, 2, 3].map(() => sphere(0.07, mat('#dfe4ea', { rough: 1 }), [0, 0, 0], undefined, 10))
    this.props.add(this.stick, this.biscuit, this.awoo, this.yum, this.chomp, this.burp, ...this.puff, ...this.sparks)
    this.hideProps()
    scene.add(this.props)
  }

  private hideProps(): void {
    for (const o of this.props.children) o.visible = false
    this.mouthStick.visible = false
  }

  /**
   * Puts the pet worn now (its built objects' first, `pet`, an object in the rider's frame) in the trick's groups, and
   * its hat on its head (`head`, from its model). A pet held on a bike's seat keeps its hat but does no tricks.
   */
  wear(id: string | null, pet: THREE.Object3D | null, head: { obj: THREE.Object3D; at: [number, number, number]; size: number } | null, hat: PetHatKind | undefined, seated: boolean, fed = 0): void {
    // a pet held on a bike's seat stays its starting size, crownless (the seat holds what it holds)
    this.size = seated ? 1 : petSize(fed)
    this.fed = seated ? 0 : fed
    const full = !seated && petFull(fed)
    if (this.wrapped && (this.wrapped.id !== id || this.wrapped.pet !== pet || seated)) this.unwrap()
    if (id && pet && !seated && !this.wrapped) {
      const act = new THREE.Group()
      const inner = new THREE.Group()
      act.add(inner)
      this.scene.add(act)
      inner.add(pet)
      this.wrapped = { id, pet, act, inner }
    }
    // a full pet wearing the shop's crown wears only the big one
    const worn = full && hat === 'crown' ? undefined : hat
    const want = head && worn ? worn : null
    if (this.hat && (this.hat.kind !== want || this.hat.obj.parent !== head?.obj)) {
      this.hat.obj.removeFromParent()
      disposeTree(this.hat.obj)
      this.hat = null
    }
    if (want && head && !this.hat) {
      const obj = petHat3d(want)
      obj.scale.setScalar(head.size)
      obj.position.set(...head.at)
      head.obj.add(obj)
      this.hat = { kind: want, obj }
    }
    if (this.crown && (!full || this.crown.parent !== head?.obj || (this.crown.userData as { hat?: string }).hat !== (worn ?? ''))) {
      this.crown.removeFromParent()
      disposeTree(this.crown)
      this.crown = null
    }
    if (full && head && !this.crown) {
      const obj = petHat3d('crown')
      obj.scale.setScalar(head.size * 1.15)
      // on top of its hat (about three quarters of a hat's height), or on its head
      obj.position.set(head.at[0], head.at[1] + (worn ? head.size * 0.8 : 0), head.at[2])
      obj.userData = { hat: worn ?? '' }
      head.obj.add(obj)
      this.crown = obj
    }
    // the stick a pet carries goes in its mouth, under its head
    this.mouthStick.removeFromParent()
    if (head) {
      head.obj.add(this.mouthStick)
      this.mouthStick.scale.setScalar(head.size * 10)
      this.mouthStick.position.set(head.at[0], head.at[1] - head.size * 0.9, head.at[2] + head.size * 0.9)
      this.mouthStick.visible = false
    }
  }

  private unwrap(): void {
    const w = this.wrapped!
    this.scene.add(w.pet)
    w.act.removeFromParent()
    this.wrapped = null
  }

  /**
   * After the pet's own animation this frame: where its trick takes it, and the props. `still`: Reduce Motion, when only
   * a howl's word and a treat's biscuit show.
   */
  apply(act: PetAct | null, still: boolean, head: { obj: THREE.Object3D; at: [number, number, number]; size: number } | null, follows = true, most = Infinity): void {
    this.hideProps()
    const w = this.wrapped
    if (w) {
      w.act.position.set(0, 0, 0)
      w.act.rotation.set(0, 0, 0)
      w.act.scale.setScalar(1)
      w.inner.position.set(0, 0, 0)
    }
    if (!w) return
    const flyer = petFlies(w.id.replace(/^pet\./u, '') as Parameters<typeof petFlies>[0])
    // grown by treats: about its feet (a flyer about its middle), a flyer no higher than the sky, a walker on the road
    // stepping aside and back
    const P = this.p.copy(w.pet.position)
    if (!flyer) P.y = 0
    // a tossed treat: the size before it until the burp, swollen up past it on the way (none under Reduce Motion)
    const tossing = act?.kind === 'toss' && !still
    const sized = tossing ? (petSize(tossFed(this.fed, act.s)) / petSize(this.fed)) * this.size * tossSwell(act.s) : this.size
    const cap = flyer ? Math.max(1, 1 + (SKY_M - P.y) / FLYER_UP_M) : Infinity
    // (`most`: what the picture it's in has room for, the avatar's)
    const G = Math.min(sized, Math.max(Math.min(cap, most), 1))
    const grownAt = (to: THREE.Vector3): THREE.Vector3 => {
      to.copy(P)
      // (a swell doesn't step it aside: only what its treats have made it)
      const step = Math.min(G, this.size)
      if (step !== 1 && follows && !flyer) to.add(this.x.set(ASIDE_M * (step - 1), 0, BACK_STEP_M * (step - 1)))
      return to
    }
    if (G !== 1) {
      grownAt(w.act.position)
      w.act.scale.setScalar(G)
      w.inner.position.set(-P.x, -P.y, -P.z)
    }
    if (!act) return
    const { s } = act
    // its middle, in the rider's frame (where its own animation put it)
    const mid = this.v.copy(w.pet.position)
    mid.y += MIDDLE[w.id] ?? 0
    const off = this.w.set(0, 0, 0)
    let rx = 0
    let ry = 0
    let rz = 0
    let mouth = false
    if (!still) {
      if (act.kind === 'flip') {
        const u = Math.min(1, Math.max(0, s / PET_ACT_S.flip))
        if (flyer) {
          const th = u * Math.PI * 2
          off.set(0, 0.8 * (1 - Math.cos(th)), 0.8 * Math.sin(th))
          rx = -th
        } else {
          off.y = 0.6 * Math.sin(Math.PI * u)
          rx = -Math.PI * 2 * ease(u)
        }
      } else if (act.kind === 'fetch') {
        const f = flyer ? FETCH.fly : FETCH.walk
        off.z = -BACK_M * (ease((s - f.go[0]) / (f.go[1] - f.go[0])) - ease((s - f.back[0]) / (f.back[1] - f.back[0])))
        if (s > f.go[0] && s < f.go[1]) ry = Math.PI
        off.y = hop(s, 3.2, 0.35, 0.08)
        mouth = s >= f.pick && s < f.drop
        const land = this.props.worldToLocal(w.inner.localToWorld(this.x.set(w.pet.position.x, flyer ? w.pet.position.y : 0.03, w.pet.position.z - BACK_M)))
        if (s < f.land) {
          const k = s / f.land
          this.stick.position.lerpVectors(HAND, land, k)
          this.stick.position.y += Math.sin(Math.PI * k) * 0.6
          this.stick.rotation.x = k * 6
          this.stick.visible = true
        } else if (s < f.pick) {
          this.stick.position.copy(land)
          this.stick.rotation.set(0, 0, Math.PI / 2)
          this.stick.visible = true
        }
      } else if (act.kind === 'howl') off.y = hop(s, 0, 0.3, 0.1)
      else if (act.kind === 'toss') {
        // up to meet the biscuit, comically high, floating up as it swells, a little bounce as it lands after the burp
        off.y = hop(s, TOSS.leap, TOSS.land - TOSS.leap, flyer ? 0.5 : 1.1) + (0.3 * Math.max(0, tossSwell(s) - 1)) / TOSS_SWELL + hop(s, TOSS.settle, 0.3, 0.06)
        if (s > TOSS.swell && s < TOSS.burp) rz = Math.sin((s - TOSS.swell) * 6) * 0.12
      } else off.y = hop(s, 0.8, 0.4, 0.18) + hop(s, 1.4, 0.3, 0.1) + hop(s, 1.9, 0.3, 0.1)
      // about its middle, as big as it is: P + (mid - P) G + off G, the inner group taking the middle back off
      const to = grownAt(this.q)
      w.act.position.copy(to).addScaledVector(this.r.copy(mid).sub(P), G).addScaledVector(off, G)
      w.act.rotation.set(rx, ry, rz, 'YXZ')
      w.inner.position.set(-mid.x, -mid.y, -mid.z)
    }
    w.act.updateMatrixWorld(true)
    this.mouthStick.visible = mouth
    // the head, in the rider's frame, for the words, the biscuit and the sparkles
    const top = head ? this.props.worldToLocal(head.obj.localToWorld(this.v.set(head.at[0], head.at[1] + head.size * 1.4, head.at[2]))) : this.v.copy(w.pet.position).setY(w.pet.position.y + 0.5)
    if (act.kind === 'howl' && (still || (s > 0.3 && s < 2.4))) {
      this.awoo.position.copy(top).setY(top.y + 0.15)
      this.awoo.visible = true
    }
    if (act.kind === 'toss') {
      if (still) {
        this.biscuit.position.copy(w.pet.position).setY(0.03)
        this.biscuit.position.x += 0.18
        this.biscuit.visible = true
        this.burp.position.copy(top).setY(top.y + 0.15)
        this.burp.visible = true
        return
      }
      // caught at the top of the leap, crunched for a moment
      if (s >= TOSS.catch && s < TOSS.catch + 0.25) {
        this.biscuit.position.copy(top).setY(top.y - 0.12)
        this.biscuit.visible = true
      }
      if (s >= TOSS.catch && s < TOSS.catch + 0.8) {
        this.chomp.position.copy(top).setY(top.y + 0.15)
        this.chomp.visible = true
      }
      if (s >= TOSS.burp && s < TOSS.burp + 0.9) {
        const a = s - TOSS.burp
        this.burp.position.copy(top).setY(top.y + 0.2 + a * 0.1)
        this.burp.visible = true
        // the puff, drifting up and away from its mouth
        this.puff.forEach((b, i) => {
          b.position.set(top.x + 0.1 + a * 0.3 + i * 0.05, top.y - 0.1 + a * 0.4 + i * 0.04, top.z)
          b.scale.setScalar(Math.max(0.2, 1 + a * 1.5 - i * 0.2))
          b.visible = a < 0.8 - i * 0.1
        })
      }
      this.sparks.forEach((sp, i) => {
        if (!(s > TOSS.sparkle + i * 0.25 && s < PET_ACT_S.toss)) return
        const a = i * 2.1
        sp.position.set(top.x + Math.cos(a) * 0.22, top.y - 0.05 + i * 0.06, top.z + Math.sin(a) * 0.22)
        sp.visible = true
      })
      return
    }
    if (act.kind === 'treat') {
      if (still) {
        this.biscuit.position.copy(w.pet.position).setY(0.03)
        this.biscuit.position.x += 0.18
        this.biscuit.visible = true
        this.yum.position.copy(top).setY(top.y + 0.15)
        this.yum.visible = true
        return
      }
      if (s < 0.8) {
        const k = s / 0.8
        this.biscuit.position.lerpVectors(HAND, top, k)
        this.biscuit.position.y += Math.sin(Math.PI * k) * 0.5
        this.biscuit.rotation.y = k * 8
        this.biscuit.visible = true
      }
      if (s > 1.0 && s < 2.8) {
        this.yum.position.copy(top).setY(top.y + 0.15)
        this.yum.visible = true
      }
      this.sparks.forEach((sp, i) => {
        if (!(s > 1.0 + i * 0.3 && s < 3.1)) return
        const a = i * 2.1
        sp.position.set(top.x + Math.cos(a) * 0.22, top.y - 0.05 + i * 0.06, top.z + Math.sin(a) * 0.22)
        sp.visible = true
      })
    }
  }

  dispose(): void {
    if (this.wrapped) this.unwrap()
    if (this.crown) {
      this.crown.removeFromParent()
      disposeTree(this.crown)
    }
    if (this.hat) {
      this.hat.obj.removeFromParent()
      disposeTree(this.hat.obj)
    }
    this.mouthStick.removeFromParent()
    disposeTree(this.mouthStick)
    this.props.removeFromParent()
    disposeTree(this.props)
  }
}
