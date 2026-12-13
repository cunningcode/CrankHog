// What the watch moments in 3D share (moments-3d.ts, dares-3d.ts): the frame they're drawn from, a moment's props,
// the rider's road frame, the coins and a few small helpers. Scratch vectors are reused every frame.
import * as THREE from 'three'
import type { Moment, Phase } from '@core/hogbucks/moments'
import { disposeTree } from './dispose'
import type { RiderRig } from './rider-rig'
import { hash, mat, Particles, TAU } from './wardrobe/extras-3d/kit'

/** What the moments are drawn from this frame. */
export interface MomentsFrame {
  list: readonly Moment[]
  /** ms, the moments' own clock (Date.now()). */
  now: number
  /** s since the last frame. */
  dt: number
  /** Reduce Motion. */
  still: boolean
  /** The rider's road speed, m/s: what's left on the road goes by at it. */
  speedMps: number
  rider: RiderRig | null
  coach: RiderRig | null
  /** The rider's cadence, rpm (the mosquitoes fall behind at MOSQUITO_RPM); null or left out when unknown. */
  cadence?: number | null
}

export const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const smooth = (t: number) => {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}
export const easeInOut = (t: number) => {
  const x = clamp01(t)
  return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2
}
/** 0 before `a`, up over `e`, held, down over `e` to 0 at `b`. */
export const window01 = (t: number, a: number, b: number, e: number) => smooth((t - a) / e) * (1 - smooth((t - (b - e)) / e))

export const T1 = v()
export const T2 = v()
export const T3 = v()
export const Q1 = new THREE.Quaternion()
export const UP = v(0, 1, 0)

/** One moment's props, made the first time it plays and freed when it's over. */
export interface Prop {
  update(p: Phase, f: MomentsFrame, m: Moment): void
  dispose(): void
}

/** Where the road is under and around the rider: the follow group's frame (facing +Z, the road at y 0, their left +X). */
export interface Road {
  follow: THREE.Group
  /** Things placed in the scene itself, by where they are in it. */
  world: THREE.Group
  /** The front wheel's middle, m along the bike (+Z). */
  front(): number
}

/** Gold coins (a Hogbuck each) and a sparkle where they land: up out of a hand and into the back pocket. */
export class Coins {
  readonly coins: THREE.InstancedMesh
  readonly glow = new Particles(18)
  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly s = v()
  private readonly p = v()
  private readonly o = v()
  constructor(
    parent: THREE.Object3D,
    readonly n: number,
  ) {
    const g = new THREE.CylinderGeometry(0.036, 0.036, 0.008, 16)
    g.rotateX(Math.PI / 2)
    this.coins = new THREE.InstancedMesh(g, mat('#f2c230', { metal: 0.45, rough: 0.3, emissive: '#7a5410', ei: 0.6 }), n)
    this.coins.frustumCulled = false
    this.glow.obj.renderOrder = 4
    parent.add(this.coins, this.glow.obj)
    this.hide()
  }

  hide(): void {
    this.coins.count = 0
    for (let i = 0; i < this.glow.n; i++) this.glow.set(i, 0, 0, 0, '#ffe38a', 0, 0)
    this.glow.done()
  }

  /**
   * The coins `u` (0..1) through their flight of `len` s from `from` to `to` (both in the parent's frame), one after
   * another. Held still, two coins wait by the pocket instead, with no sparkle.
   */
  update(u: number, len: number, from: THREE.Vector3, to: THREE.Vector3, still: boolean): void {
    if (still) {
      this.coins.count = 2
      for (let i = 0; i < 2; i++) {
        this.p.copy(to).add(this.o.set(i ? -0.05 : 0.04, 0.1 + i * 0.05, 0.02))
        this.m.compose(this.p, this.q.setFromAxisAngle(UP, i * 0.9), this.s.setScalar(1.15))
        this.coins.setMatrixAt(i, this.m)
      }
      this.coins.instanceMatrix.needsUpdate = true
      for (let i = 0; i < this.glow.n; i++) this.glow.set(i, 0, 0, 0, '#ffe38a', 0, 0)
      this.glow.done()
      return
    }
    const t = u * len
    const gap = Math.min(0.07, (len * 0.4) / this.n)
    this.coins.count = this.n
    let landed = 0
    for (let i = 0; i < this.n; i++) {
      const k = (t - i * gap) / (len * 0.55)
      if (k <= 0 || k >= 1) {
        if (k >= 1) landed++
        this.m.compose(this.p.set(0, -1000, 0), this.q.identity(), this.s.setScalar(0.0001))
      } else {
        this.p.lerpVectors(from, to, easeInOut(k))
        this.p.y += Math.sin(Math.PI * k) * (0.35 + hash(i, 3) * 0.2)
        this.p.x += Math.sin(Math.PI * k) * (hash(i, 4) - 0.5) * 0.25
        this.m.compose(this.p, this.q.setFromAxisAngle(UP, t * 14 + i), this.s.setScalar(1.2))
      }
      this.coins.setMatrixAt(i, this.m)
    }
    this.coins.instanceMatrix.needsUpdate = true
    // a sparkle at the pocket as they go in
    const shine = landed > 0 ? Math.max(0, 1 - (t - this.n * gap - len * 0.55) / 0.6) : 0
    for (let i = 0; i < this.glow.n; i++) {
      const a = (i / this.glow.n) * TAU + t * 2
      const r = 0.06 + (1 - shine) * 0.12 + hash(i, 7) * 0.05
      this.glow.set(i, to.x + Math.cos(a) * r, to.y + 0.04 + Math.sin(a * 1.7) * r * 0.8, to.z + Math.sin(a) * r * 0.5, i % 3 ? '#ffe38a' : '#fff6d0', shine * 0.9, 0.05 + hash(i, 9) * 0.04)
    }
    this.glow.done()
  }

  dispose(): void {
    disposeTree(this.coins)
    disposeTree(this.glow.obj)
    this.coins.removeFromParent()
    this.glow.obj.removeFromParent()
  }
}

/** Where the rider's back pocket is, in the scene. */
export function pocket(rider: RiderRig, out: THREE.Vector3): THREE.Vector3 {
  return rider.root.localToWorld(out.set(0, rider.saddle.y + 0.16, rider.saddle.z - 0.16))
}

