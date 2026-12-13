// The Hogbucks watch moments in 3D (core/hogbucks/moments.ts): what friends
// watching send, on the 3D road. The sky over the view (features/watch/WatchSky)
// draws the clouds and what flies out of them (a bottle lobbed, coins, a peel
// dropped, a cowbell, a disco ball); this picks each up where it lands. The
// bottle in the rider's hand, squirted and tossed, with a coin sparkle into
// their pocket; a tip's coins; the hype train pulling up beside them and its
// coins hopping into their pocket; confetti and fake coins over them; the peel on
// the road ahead and the fishtail; the cow popping up out of the verge; the
// rubber chicken taped to the bars, squashed every stroke; slow disco spots on
// the road; fog with their bike light on; a puff where a swapped coach rides.
// Ported from the approved 3D mockup (December 2026), procedural and small,
// like the wardrobe's extras.
//
// Everything is placed from the moment's phase and this frame's clock, so the
// same moment always looks the same at the same point in it. Under Reduce
// Motion nothing moves and nothing flashes: each moment holds a still picture
// (the bottle in the hand, a frozen burst of confetti, the peel lying by the
// wheel, the cow up, the spots in place in one colour each).
import * as THREE from 'three'
import { DISCO_STEP_S, discoNow, fishtail, fogAmount, lightOn, phaseAt, type Moment, type MomentKind, type Phase } from '@core/hogbucks/moments'
import { disposeTree } from './dispose'
import type { RiderRig } from './rider-rig'
import { canvasTex, hash, mat, mesh, Particles, rod, soft, sphere, TAU } from './wardrobe/extras-3d/kit'
import { clamp01, Coins, easeInOut, pocket, Q1, smooth, T1, T2, T3, UP, v, window01, type MomentsFrame, type Prop, type Road } from './moments-kit'
import { BoarProps } from './boars-3d'
import { DareProps } from './dares-3d'

export type { MomentsFrame } from './moments-kit'

/** The fog prank's colour. */
export const FOG_COLOUR = '#dfe4ea'
/** The watchers' storm's gloom over the road ahead, and how thick it gets at the storm's darkest. */
const STORM_COLOUR = '#3a404d'
const STORM_GLOOM = 0.55
/**
 * The fog's banks: how far ahead of the rider each stands, m, and how thick each is at the fog's thickest. Three's own
 * fog measures depth along the camera's view, and the map's camera here is a bare matrix with no view to measure
 * along, so the fog is drawn as soft banks standing across the road that face the camera: everything behind one, the
 * map's ground, the trees and the town alike, is seen through it, and the rider in front of the first is clear.
 */
const BANKS: readonly (readonly [number, number])[] = [
  [9, 0.22],
  [15, 0.26],
  [23, 0.3],
  [34, 0.34],
  [50, 0.4],
  [75, 0.45],
  [110, 0.55],
]

// ---- a few shared builders ----

/** A water bottle: a white bidon with a blue band, a black cap and nozzle. Its bottom at y -0.085, the nozzle up +Y. */
function bidon(): THREE.Group {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.17, 14), mat('#f2f4f6', { rough: 0.45 })))
  g.add(mesh(new THREE.CylinderGeometry(0.0368, 0.0368, 0.04, 14), mat('#1e59cd', { rough: 0.5 }), [0, 0.02, 0]))
  g.add(mesh(new THREE.CylinderGeometry(0.026, 0.034, 0.03, 12), mat('#22252b', { rough: 0.5 }), [0, 0.1, 0]))
  g.add(mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.03, 8), mat('#22252b', { rough: 0.5 }), [0, 0.125, 0]))
  g.scale.setScalar(1.25)
  return g
}

// ---- the moments ----

/** The water bottle: in the hand, up to the mouth with a squirt, then tossed away to the roadside with a coin sparkle. */
class BottleProp implements Prop {
  private readonly b = bidon()
  private readonly squirt = new Particles(10)
  private readonly coins: Coins
  private toss: { p: THREE.Vector3; v: THREE.Vector3 } | null = null
  constructor(private readonly road: Road) {
    road.world.add(this.b, this.squirt.obj)
    this.coins = new Coins(road.world, 5)
    this.b.visible = false
  }
  update(p: Phase, f: MomentsFrame): void {
    const r = f.rider
    const show = (on: boolean) => (this.b.visible = on)
    this.squirtOff()
    if (!r || p.phase === 'throw') {
      // the sky lobs it; it's in the hand from the catch
      show(false)
      this.coins.hide()
      return
    }
    const hand = r.handWorld('r', T1)
    if (p.phase === 'catch' || p.phase === 'drink') {
      show(true)
      // caught upright and a little forward; drinking, the nozzle turned to the mouth
      const mouth = r.mouthAt(T2)
      const axis = p.phase === 'drink' ? T3.copy(mouth).sub(hand).normalize() : T3.set(0, 1, 0.35).applyQuaternion(this.road.follow.quaternion).normalize()
      this.b.quaternion.setFromUnitVectors(UP, axis)
      this.b.position.copy(hand).addScaledVector(axis, 0.05)
      if (p.phase === 'drink' && !f.still && p.u > 0.2 && p.u < 0.72) {
        const nozzle = this.b.localToWorld(T3.set(0, 0.14, 0))
        for (let i = 0; i < this.squirt.n; i++) {
          const k = (i / this.squirt.n + p.t * 3) % 1
          this.squirt.set(i, nozzle.x + (mouth.x - nozzle.x) * k, nozzle.y + (mouth.y - nozzle.y) * k + Math.sin(k * Math.PI) * 0.03, nozzle.z + (mouth.z - nozzle.z) * k, '#bfe6ff', 0.85, 0.02)
        }
        this.squirt.done()
      }
      this.coins.hide()
      return
    }
    // tossed: away to the right side and back, bouncing on the road, while coins go into the pocket
    if (f.still) show(false)
    else {
      show(true)
      const follow = this.road.follow
      if (!this.toss) this.toss = { p: follow.worldToLocal(hand.clone()), v: v(-2.4, 2.2, -1.2) }
      const s = this.toss
      s.v.y -= 9.8 * f.dt
      s.p.addScaledVector(s.v, f.dt)
      s.p.z -= f.speedMps * f.dt
      if (s.p.y < 0.06) {
        s.p.y = 0.06
        s.v.y = Math.abs(s.v.y) * 0.3
        s.v.x *= 0.5
      }
      this.b.position.copy(follow.localToWorld(T2.copy(s.p)))
      this.b.quaternion.multiply(Q1.setFromAxisAngle(T3.set(1, 0, 0), f.dt * 12))
    }
    this.coins.update(p.u, p.len, hand, pocket(r, T2), f.still)
  }
  private squirtOff(): void {
    for (let i = 0; i < this.squirt.n; i++) this.squirt.set(i, 0, 0, 0, '#bfe6ff', 0, 0)
    this.squirt.done()
  }
  dispose(): void {
    this.b.removeFromParent()
    disposeTree(this.b)
    this.squirt.obj.removeFromParent()
    disposeTree(this.squirt.obj)
    this.coins.dispose()
  }
}

/** A tip: the coins the sky threw, from the hand into the back pocket with a sparkle. */
class TipProp implements Prop {
  private readonly coins: Coins
  constructor(road: Road, amount: number) {
    this.coins = new Coins(road.world, Math.max(3, Math.min(12, Math.round(amount / 25) + 3)))
  }
  update(p: Phase, f: MomentsFrame): void {
    if (!f.rider || p.phase !== 'coins') return this.coins.hide()
    this.coins.update(p.u, p.len, f.rider.handWorld('r', T1).add(T3.set(0, 0.15, 0)), pocket(f.rider, T2), f.still)
  }
  dispose(): void {
    this.coins.dispose()
  }
}

/**
 * The hype train (core/hogbucks/hype.ts), as the sky's run ends: a little engine (dark iron, gold bands and a gold
 * cowcatcher, its cab window lit) pulling two wagons heaped with coins rolls back along the rider's left at the height
 * of the bars, pulls up beside them while the coins hop off into their back pocket, then puffs off up and away. Never
 * between the rider and the chase camera, never pink. Its wheels turn as it rolls. Still: parked beside the rider, two
 * coins by the pocket.
 */
class HypeProp implements Prop {
  private readonly train = new THREE.Group()
  private readonly wheels: THREE.Mesh[] = []
  private readonly wagons: THREE.Object3D[] = []
  private readonly steam = new Particles(8)
  private readonly coins: Coins
  constructor(private readonly road: Road, amount: number) {
    this.train.name = 'hype-train'
    const iron = mat('#2a2f3c', { rough: 0.55 })
    const gold = mat('#f2c230', { metal: 0.45, rough: 0.3, emissive: '#7a5410', ei: 0.35 })
    const slate = mat('#5a6070', { rough: 0.7 })
    const lit = mat('#fff3b0', { emissive: '#fff3b0', ei: 0.8 })
    const wheel = new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12).rotateZ(Math.PI / 2)
    // the engine, facing +Z (its way along the rider's frame is back toward them, so it's turned round below)
    const engine = new THREE.Group()
    const boiler = new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12).rotateX(Math.PI / 2)
    engine.add(mesh(boiler, iron, [0, 0.085, 0.03]))
    for (const z of [-0.02, 0.06]) engine.add(mesh(new THREE.TorusGeometry(0.046, 0.006, 6, 16), gold, [0, 0.085, z]))
    engine.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.07), iron, [0, 0.1, -0.08]))
    engine.add(mesh(new THREE.BoxGeometry(0.104, 0.035, 0.04), lit, [0, 0.12, -0.08]))
    engine.add(mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.06, 8), iron, [0, 0.15, 0.08]))
    engine.add(mesh(new THREE.ConeGeometry(0.05, 0.05, 4).rotateX(Math.PI / 2), gold, [0, 0.04, 0.13]))
    engine.add(mesh(new THREE.BoxGeometry(0.11, 0.015, 0.26), iron, [0, 0.045, 0]))
    for (const z of [-0.08, 0.02, 0.1])
      for (const x of [-0.05, 0.05]) {
        const w = mesh(wheel, iron, [x, 0.035, z])
        engine.add(w)
        this.wheels.push(w)
      }
    this.train.add(engine)
    // two wagons behind it, heaped with coins
    const coin = new THREE.CylinderGeometry(0.02, 0.02, 0.006, 12)
    for (let k = 0; k < 2; k++) {
      const wg = new THREE.Group()
      wg.position.z = -0.24 - k * 0.17
      wg.add(mesh(new THREE.BoxGeometry(0.1, 0.05, 0.14), slate, [0, 0.07, 0]))
      wg.add(mesh(new THREE.BoxGeometry(0.104, 0.008, 0.144), iron, [0, 0.096, 0]))
      for (let i = 0; i < 7; i++) wg.add(mesh(coin, gold, [(hash(i, k) - 0.5) * 0.07, 0.105 + (i % 3) * 0.008, (hash(i, k + 5) - 0.5) * 0.1], [hash(i, 9) * 0.4, 0, hash(i, 11) * 0.4]))
      for (const z of [-0.04, 0.04])
        for (const x of [-0.05, 0.05]) {
          const w = mesh(wheel, iron, [x, 0.035, z])
          wg.add(w)
          this.wheels.push(w)
        }
      this.wagons.push(wg)
      this.train.add(wg)
    }
    // pointing back along the rider's frame, the way it rolls in
    this.train.rotation.y = Math.PI
    // a plain group, never a rig bone: big enough to read beside the rider
    this.train.scale.setScalar(2.2)
    this.train.visible = false
    road.follow.add(this.train)
    road.world.add(this.steam.obj)
    this.coins = new Coins(road.world, Math.max(4, Math.min(12, Math.round(amount / 25) + 4)))
  }
  update(p: Phase, f: MomentsFrame): void {
    this.steamOff()
    if (!f.rider || p.phase !== 'coins') {
      this.train.visible = false
      this.coins.hide()
      return
    }
    this.train.visible = true
    // on the rider's left (+X), at the bars' height, rolling back from ahead to beside them, then up and away
    const u = f.still ? 0.5 : p.u
    const roll = smooth(u / 0.4)
    const away = f.still ? 0 : smooth((u - 0.82) / 0.18)
    this.train.position.set(0.95 + away * 0.6, 1.05 + away * 0.9, 2.2 - roll * 1.95)
    this.train.visible = away < 0.98
    this.train.updateMatrixWorld(true)
    if (!f.still && u < 0.4) for (const w of this.wheels) w.rotation.x -= f.dt * 18
    // steam from the chimney while it rolls
    if (!f.still && u < 0.9) {
      const chimney = this.train.localToWorld(T3.set(0, 0.19, 0.08))
      for (let i = 0; i < this.steam.n; i++) {
        const k = (i / this.steam.n + p.t * 1.5) % 1
        this.steam.set(i, chimney.x + (hash(i, 3) - 0.5) * 0.05, chimney.y + k * 0.25, chimney.z + k * 0.12, '#f4f6f8', 0.55 * (1 - k), 0.05 + k * 0.08)
      }
      this.steam.done()
    }
    // pulled up: the coins hop off the wagons into the back pocket
    const from = this.wagons[0]!.localToWorld(T1.set(0, 0.12, 0))
    if (f.still) this.coins.update(1, p.len, from, pocket(f.rider, T2), true)
    else if (u >= 0.4) this.coins.update(clamp01((u - 0.4) / 0.45), p.len * 0.45, from, pocket(f.rider, T2), false)
    else this.coins.hide()
  }
  private steamOff(): void {
    for (let i = 0; i < this.steam.n; i++) this.steam.set(i, 0, 0, 0, '#f4f6f8', 0, 0)
    this.steam.done()
  }
  dispose(): void {
    this.train.removeFromParent()
    disposeTree(this.train)
    this.steam.obj.removeFromParent()
    disposeTree(this.steam.obj)
    this.coins.dispose()
  }
}

const CONFETTI = ['#e0383b', '#ec7a1c', '#f5d33a', '#46c46a', '#3fd0ff', '#1e59cd', '#8a5cff', '#ffffff', '#f2c230']

/** A burst of confetti and fake coins over the rider, drifting down behind them. */
class ConfettiProp implements Prop {
  private readonly bits: THREE.InstancedMesh
  private readonly fake: THREE.InstancedMesh
  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly e = new THREE.Euler()
  private readonly s = v(1, 1, 1)
  private readonly p = v()
  private origin: THREE.Vector3 | null = null
  private static readonly N = 120
  private static readonly COINS = 10
  constructor(private readonly road: Road) {
    const paper = new THREE.PlaneGeometry(0.035, 0.05)
    this.bits = new THREE.InstancedMesh(paper, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, transparent: true }), ConfettiProp.N)
    const c = new THREE.Color()
    for (let i = 0; i < ConfettiProp.N; i++) this.bits.setColorAt(i, c.set(CONFETTI[i % CONFETTI.length]!))
    const coin = new THREE.CylinderGeometry(0.03, 0.03, 0.007, 14)
    coin.rotateX(Math.PI / 2)
    this.fake = new THREE.InstancedMesh(coin, mat('#f2c230', { metal: 0.45, rough: 0.3, emissive: '#7a5410', ei: 0.6 }), ConfettiProp.COINS)
    for (const o of [this.bits, this.fake]) {
      o.frustumCulled = false
      road.follow.add(o)
    }
  }
  update(p: Phase, f: MomentsFrame): void {
    const r = f.rider
    if (!r) return
    // from over the helmet, in the rider's own frame, so it bursts round them as they ride
    this.origin ??= this.road.follow.worldToLocal(r.bone('Head').getWorldPosition(T1)).add(T2.set(0, 0.35, 0.15))
    // held still: the burst frozen a moment in
    const t = f.still ? 0.55 : p.t
    const fade = f.still ? 1 : 1 - smooth((p.t - (p.len - 0.6)) / 0.6)
    ;(this.bits.material as THREE.MeshBasicMaterial).opacity = fade
    const o = this.origin
    for (let i = 0; i < ConfettiProp.N; i++) {
      const a = hash(i, 1) * TAU
      const out = 0.6 + hash(i, 2) * 1.6
      const up = 0.7 + hash(i, 3) * 1.5
      // thrown out and up, slowed by the air, then fluttering down, left a little behind
      const k = 1 - Math.exp(-t * 2.2)
      const x = o.x + Math.cos(a) * out * k * 0.6 + Math.sin(t * (3 + hash(i, 4) * 4) + i) * 0.06
      const y = o.y + (up * k) / 2.2 - 1.1 * t * t * 0.5
      const z = o.z + Math.sin(a) * out * k * 0.6 - 0.8 * t
      this.e.set(t * (4 + hash(i, 5) * 6) + i, t * (3 + hash(i, 6) * 5), i)
      this.m.compose(this.p.set(x, Math.max(0.02, y), z), this.q.setFromEuler(this.e), this.s)
      this.bits.setMatrixAt(i, this.m)
    }
    this.bits.instanceMatrix.needsUpdate = true
    for (let i = 0; i < ConfettiProp.COINS; i++) {
      const a = hash(i, 11) * TAU
      const vx = Math.cos(a) * (0.6 + hash(i, 12)),
        vz = Math.sin(a) * (0.6 + hash(i, 12))
      const vy = 2.6 + hash(i, 13) * 1.6
      const y = Math.max(0.02, o.y + vy * t - 4.9 * t * t)
      this.m.compose(this.p.set(o.x + vx * t, y, o.z + vz * t - 0.8 * t), this.q.setFromAxisAngle(UP, t * 12 + i), this.s.setScalar(fade > 0.05 ? 1.1 : 0.0001))
      this.fake.setMatrixAt(i, this.m)
      this.s.set(1, 1, 1)
    }
    this.fake.instanceMatrix.needsUpdate = true
  }
  dispose(): void {
    for (const o of [this.bits, this.fake]) {
      o.removeFromParent()
      disposeTree(o)
    }
  }
}

/** Across from the front wheel's line, m (their left): a touch to the side, so the chase camera sees it past the rider, the tyre still on it. */
export const PEEL_X = 0.16

/** The banana peel: lands on the road just ahead, the front wheel rolls onto it, and it shoots out behind spinning. */
class PeelProp implements Prop {
  private readonly peel = new THREE.Group()
  private readonly dust = new Particles(10, false)
  private land = 0
  private kick: { p: THREE.Vector3; v: THREE.Vector3; at: number } | null = null
  constructor(private readonly road: Road) {
    const y = mat('#f2d23a', { rough: 0.6, flat: true, side: THREE.DoubleSide })
    const brown = mat('#7a5a22', { rough: 0.8 })
    this.peel.add(sphere(0.05, y, [0, 0.03, 0], [1, 0.7, 1]))
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.3
      this.peel.add(mesh(new THREE.SphereGeometry(0.1, 8, 6, 0, Math.PI * 0.5, 0, Math.PI), y, [Math.cos(a) * 0.08, 0.02, Math.sin(a) * 0.08], [0, -a, Math.PI / 2 - 0.3], [0.5, 1.4, 0.5]))
      this.peel.add(sphere(0.018, brown, [Math.cos(a) * 0.2, 0.01, Math.sin(a) * 0.2], undefined, 6))
    }
    this.peel.add(rod(v(0, 0.04, 0), v(0, 0.12, 0.02), 0.012, brown))
    this.peel.scale.setScalar(1.6)
    this.peel.visible = false
    road.follow.add(this.peel, this.dust.obj)
  }
  /** Where it lands, m ahead of the bike's origin: where the sky drops it (the spot's `ahead`). */
  landAt(speedMps: number): number {
    return this.road.front() + Math.max(0.4, Math.min(3.5, speedMps * 0.6))
  }
  update(p: Phase, f: MomentsFrame): void {
    const front = this.road.front()
    const pe = this.peel
    for (let i = 0; i < this.dust.n; i++) this.dust.set(i, 0, 0, 0, '#d8cfb0', 0, 0)
    if (f.still) {
      // lying by the front wheel the whole time, nothing moving
      pe.visible = true
      pe.position.set(0.18, 0.01, front + 0.45)
      pe.rotation.set(0, 1, 0)
      this.dust.done()
      return
    }
    if (p.phase === 'drop') {
      this.land = this.landAt(f.speedMps)
      // the sky drops it; the last of the fall is here, onto the road
      pe.visible = p.u > 0.8
      const k = smooth((p.u - 0.8) / 0.2)
      pe.position.set(PEEL_X, 0.5 * (1 - k), this.land)
      pe.rotation.set((1 - k) * 4, 1, 0)
    } else if (p.phase === 'roll') {
      // still on the road, coming at the front wheel as the rider rides onto it
      pe.visible = true
      pe.position.set(PEEL_X, 0.01, this.land - (this.land - front) * p.u)
      pe.rotation.set(0, 1, 0)
    } else {
      // under the wheel: out behind, spinning, bouncing, with a puff of dust where it went
      if (!this.kick) this.kick = { p: v(PEEL_X, 0.05, front - 0.05), v: v(0.9, 3.0, -2.2), at: p.t }
      const s = this.kick
      s.v.y -= 9.8 * f.dt
      s.p.addScaledVector(s.v, f.dt)
      s.p.z -= f.speedMps * f.dt
      if (s.p.y < 0.02) {
        s.p.y = 0.02
        s.v.multiplyScalar(0.4)
        s.v.y = Math.abs(s.v.y)
      }
      pe.visible = !(p.phase === 'gone' && p.u > 0.8)
      pe.position.copy(s.p)
      pe.rotation.x += f.dt * 14
      pe.rotation.z += f.dt * 9
      const since = p.phase === 'slip' ? p.t : 99
      if (since < 0.6)
        for (let i = 0; i < this.dust.n; i++) {
          const a = hash(i, 1) * TAU
          const r = 0.05 + since * (0.4 + hash(i, 2) * 0.4)
          this.dust.set(i, Math.cos(a) * r, 0.04 + since * 0.4 * hash(i, 3), front - 0.1 - since * f.speedMps * 0.5 + Math.sin(a) * r * 0.5, '#d8cfb0', 0.6 * (1 - since / 0.6), 0.12 + since * 0.2)
        }
    }
    this.dust.done()
  }
  dispose(): void {
    this.peel.removeFromParent()
    disposeTree(this.peel)
    this.dust.obj.removeFromParent()
    disposeTree(this.dust.obj)
  }
}

/** The cow: a cartoon head popping up out of the verge ahead on the right, looking round, ducking back down. */
class CowProp implements Prop {
  private readonly cow = new THREE.Group()
  private z: number | null = null
  constructor(private readonly road: Road) {
    const white = mat('#f4f2ec', { rough: 0.8, flat: true })
    const black = mat('#1d1d22', { rough: 0.8, flat: true })
    const add = (o: THREE.Object3D) => this.cow.add(o)
    add(mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), white, [0, 0.4, 0]))
    add(mesh(new THREE.BoxGeometry(0.2, 0.2, 0.05), black, [0.12, 0.5, 0.2]))
    add(mesh(new THREE.BoxGeometry(0.15, 0.25, 0.05), black, [-0.18, 0.35, 0.18], [0, 0.3, 0]))
    add(mesh(new THREE.BoxGeometry(0.44, 0.2, 0.2), mat('#d8c3a5', { rough: 0.8 }), [0, 0.26, 0.26]))
    for (const sx of [-1, 1]) {
      add(sphere(0.022, black, [sx * 0.07, 0.26, 0.365], undefined, 6))
      add(sphere(0.045, mat('#ffffff'), [sx * 0.11, 0.52, 0.21], undefined, 8))
      add(sphere(0.025, black, [sx * 0.11, 0.52, 0.245], undefined, 6))
      add(mesh(new THREE.BoxGeometry(0.18, 0.07, 0.12), white, [sx * 0.29, 0.5, 0], [0, 0, sx * -0.4]))
      add(mesh(new THREE.ConeGeometry(0.035, 0.14, 6), mat('#efe6cf', { rough: 0.5 }), [sx * 0.15, 0.67, -0.05], [0, 0, sx * -0.4]))
    }
    // tufts of grass in front of it, so it comes up out of something
    const grass = mat('#5f8f31', { rough: 0.9, flat: true })
    for (let i = 0; i < 7; i++) add(mesh(new THREE.ConeGeometry(0.05, 0.22 + hash(i, 1) * 0.12, 4), grass, [(i - 3) * 0.1, 0.08, 0.3 + hash(i, 2) * 0.08], [0.15, i, 0.1]))
    this.cow.scale.setScalar(2)
    this.cow.visible = false
    road.follow.add(this.cow)
  }
  update(p: Phase, f: MomentsFrame): void {
    // where it comes up: a few metres ahead on the verge, then left there as the rider goes by
    this.z = this.z === null ? 4 + f.speedMps * 0.9 : this.z - f.speedMps * f.dt
    const up = f.still ? 1 : window01(p.t, 0.2, p.len, 0.3)
    this.cow.visible = up > 0.01
    // the rider's right (-X), off the road's edge
    this.cow.position.set(-2.8, -0.75 * 2 * (1 - up), this.z)
    this.cow.rotation.y = Math.PI + 0.4 + (f.still ? 0 : Math.sin(p.t * 5) * 0.5 * smooth((p.t - 0.5) / 0.3))
  }
  dispose(): void {
    this.cow.removeFromParent()
    disposeTree(this.cow)
  }
}

/** The rubber chicken taped to the bars: squashed on every pedal stroke, a squeak out of its beak. */
class ChickenProp implements Prop {
  private readonly chick = new THREE.Group()
  private readonly body = new THREE.Group()
  private readonly beak: THREE.Mesh
  private readonly squeak: THREE.Mesh[] = []
  private on: RiderRig | null = null
  constructor() {
    const y = mat('#f5d33a', { rough: 0.4 })
    const red = mat('#e0383b', { rough: 0.5 })
    const orange = mat('#ec7a1c', { rough: 0.5 })
    this.body.add(sphere(0.07, y, [0, 0.06, 0], [1, 0.8, 1.3]))
    this.body.add(sphere(0.045, y, [0, 0.13, 0.06]))
    for (let i = 0; i < 3; i++) this.body.add(sphere(0.014, red, [0, 0.175 + (i === 1 ? 0.008 : 0), 0.045 + i * 0.016], undefined, 6))
    this.beak = mesh(new THREE.ConeGeometry(0.018, 0.05, 6), orange, [0, 0.125, 0.11], [Math.PI / 2, 0, 0])
    this.body.add(this.beak)
    for (const sx of [-1, 1]) this.body.add(sphere(0.008, mat('#111111'), [sx * 0.025, 0.14, 0.095], undefined, 6))
    this.chick.add(this.body)
    // the tape round the bar under it
    this.chick.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 12, 1, true), mat('#9aa0a8', { rough: 0.6, side: THREE.DoubleSide }), [0, -0.005, 0], [0, 0, Math.PI / 2]))
    const lines = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, fog: false })
    for (let i = 0; i < 3; i++) {
      const l = mesh(new THREE.BoxGeometry(0.006, 0.05, 0.006), lines, [(i - 1) * 0.04, 0.2, 0.16], [0.6, 0, (i - 1) * -0.6])
      this.squeak.push(l)
      this.body.add(l)
    }
    this.chick.scale.setScalar(1.7)
    this.chick.rotation.y = 0.5
  }
  update(_p: Phase, f: MomentsFrame): void {
    const r = f.rider
    if (!r) return
    if (this.on !== r) {
      this.chick.removeFromParent()
      r.bikeGroup.add(this.chick)
      this.chick.position.copy(r.barPoint).add(T1.set(0.28, 0.035, 0.04))
      this.on = r
    }
    // squashed on each stroke, in time with the cranks (held still: just taped there)
    const k = f.still ? 0 : Math.max(0, Math.sin(2 * r.crankAngle)) ** 6
    this.body.scale.set(1 + k * 0.3, 1 - k * 0.45, 1 + k * 0.2)
    this.beak.scale.set(1 + k * 0.6, 1 + k * 0.5, 1)
    ;(this.squeak[0]!.material as THREE.MeshBasicMaterial).opacity = k > 0.6 ? ((k - 0.6) / 0.4) * 0.9 : 0
  }
  dispose(): void {
    this.chick.removeFromParent()
    disposeTree(this.chick)
  }
}

const DISCO = ['#3fd0ff', '#ffd23a', '#46e06a', '#ff8a2a', '#4f6bff', '#9a6bff', '#2ae0c0']

/** Disco: slow spots of colour wheeling over the road round the rider, each changing colour no faster than every two seconds. */
class DiscoProp implements Prop {
  private readonly spots: THREE.Mesh[] = []
  private readonly a = new THREE.Color()
  private readonly b = new THREE.Color()
  private static readonly N = 14
  constructor(road: Road) {
    const g = new THREE.CircleGeometry(0.5, 20)
    g.rotateX(-Math.PI / 2)
    for (let i = 0; i < DiscoProp.N; i++) {
      const m = new THREE.Mesh(i === 0 ? g : g.clone(), new THREE.MeshBasicMaterial({ map: soft(), color: DISCO[i % DISCO.length]!, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      m.renderOrder = 3
      this.spots.push(m)
      road.follow.add(m)
    }
  }
  update(_p: Phase, f: MomentsFrame): void {
    const d = discoNow(f.list, f.now, f.still)
    const amount = d?.amount ?? 0
    // held still, the spots stay where they are, in their first colours
    const t = f.still || !d ? 0 : d.t
    const step = Math.floor(t / DISCO_STEP_S)
    const blend = smooth(((t % DISCO_STEP_S) / DISCO_STEP_S) * (DISCO_STEP_S / 0.7))
    for (let i = 0; i < this.spots.length; i++) {
      const m = this.spots[i]!
      const ang = t * 0.35 + (i / this.spots.length) * TAU
      const r = 1.2 + (i % 4) * 0.9
      m.position.set(Math.cos(ang) * r, 0.05 + i * 0.001, 2.2 + Math.sin(ang * 1.3 + i) * 3.2)
      m.scale.setScalar(0.8 + (i % 3) * 0.35)
      const c0 = DISCO[Math.floor(hash(i, step - 1) * DISCO.length)]!
      const c1 = DISCO[Math.floor(hash(i, step) * DISCO.length)]!
      const mm = m.material as THREE.MeshBasicMaterial
      if (f.still) mm.color.set(DISCO[i % DISCO.length]!)
      else mm.color.copy(this.a.set(c0).lerp(this.b.set(c1), blend))
      mm.opacity = 0.75 * amount
    }
  }
  dispose(): void {
    for (const m of this.spots) {
      m.removeFromParent()
      disposeTree(m)
    }
  }
}

/** A puff of smoke where the coach rides, as another coach takes their place. */
class PuffProp implements Prop {
  private readonly smoke = new Particles(22, false)
  constructor(road: Road) {
    road.world.add(this.smoke.obj)
  }
  update(p: Phase, f: MomentsFrame): void {
    const c = f.coach
    const on = p.phase === 'poof' && !!c?.root.visible
    for (let i = 0; i < this.smoke.n; i++) {
      if (!on || !c) {
        this.smoke.set(i, 0, 0, 0, '#c9ccd1', 0, 0)
        continue
      }
      const at = c.root.localToWorld(T1.set(0, 0.9, 0))
      const a = hash(i, 1) * TAU
      const e = hash(i, 2) * Math.PI - Math.PI / 2
      // held still: one cloud of smoke, not growing
      const k = f.still ? 0.5 : easeInOut(p.u)
      const r = 0.25 + k * (0.6 + hash(i, 3) * 0.5)
      this.smoke.set(i, at.x + Math.cos(a) * Math.cos(e) * r, at.y + Math.sin(e) * r * 0.8 + 0.2 * k, at.z + Math.sin(a) * Math.cos(e) * r, i % 2 ? '#d6d9de' : '#aeb3ba', f.still ? 0.8 : 0.85 * (1 - smooth((p.u - 0.55) / 0.45)), 0.35 + k * 0.4)
    }
    this.smoke.done()
  }
  dispose(): void {
    this.smoke.obj.removeFromParent()
    disposeTree(this.smoke.obj)
  }
}

/** The rider's bike light, on in the fog: a lens on the bars, a cone of light ahead and a pool on the road. */
class Headlight {
  private readonly lens: THREE.Mesh
  private readonly cone: THREE.Mesh
  private readonly pool: THREE.Mesh
  private on: RiderRig | null = null
  constructor(private readonly road: Road) {
    this.lens = mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.03, 12), new THREE.MeshBasicMaterial({ color: '#fff6d0', fog: false }), undefined, [Math.PI / 2, 0, 0])
    const cg = new THREE.ConeGeometry(1.1, 6, 20, 6, true)
    cg.translate(0, -3, 0)
    cg.rotateX(-Math.PI / 2)
    // bright at the lamp, gone by the far end: a beam, never a disc seen from behind
    const pos = cg.getAttribute('position')
    const fade = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) fade.fill((1 - Math.min(1, pos.getZ(i) / 6)) ** 3, i * 3, i * 3 + 3)
    cg.setAttribute('color', new THREE.BufferAttribute(fade, 3))
    this.cone = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: '#ffe9b0', vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }))
    this.cone.rotation.x = 0.13
    const pg = new THREE.CircleGeometry(1, 24)
    pg.rotateX(-Math.PI / 2)
    this.pool = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: soft(), color: '#fff0c0', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    this.pool.renderOrder = 3
    this.pool.scale.set(1.5, 1, 3.4)
    this.pool.position.set(0, 0.04, 5.2)
    road.follow.add(this.pool)
    this.show(false)
  }
  private show(on: boolean): void {
    this.lens.visible = on
    this.cone.visible = on
    this.pool.visible = on
  }
  update(f: MomentsFrame, amount: number, light: boolean): void {
    const r = f.rider
    if (r && this.on !== r) {
      this.lens.removeFromParent()
      this.cone.removeFromParent()
      r.bikeGroup.add(this.lens, this.cone)
      const at = r.barPoint.clone().add(T1.set(0, -0.035, 0.07))
      this.lens.position.copy(at)
      this.cone.position.copy(at)
      this.on = r
    }
    const show = light && !!r
    this.show(show)
    if (!show) return
    ;(this.cone.material as THREE.MeshBasicMaterial).opacity = 0.09 * amount
    ;(this.pool.material as THREE.MeshBasicMaterial).opacity = 0.5 * amount
  }
  dispose(): void {
    for (const o of [this.lens, this.cone, this.pool]) {
      o.removeFromParent()
      disposeTree(o)
    }
  }
}

/** The fog prank's banks (see BANKS), standing across the road ahead and turned to face the camera every frame. */
class FogBanks {
  private readonly banks: THREE.Mesh[] = []
  private readonly tex: THREE.Texture
  constructor(parent: THREE.Object3D, colour = FOG_COLOUR) {
    // thick at the bottom, thinning to nothing at the top and the sides, with a few soft lumps so it isn't a flat sheet
    this.tex = canvasTex(256, 128, (g) => {
      const h = g.createLinearGradient(0, 0, 0, 128)
      h.addColorStop(0, 'rgba(255,255,255,0)')
      h.addColorStop(0.45, 'rgba(255,255,255,0.75)')
      h.addColorStop(1, 'rgba(255,255,255,1)')
      g.fillStyle = h
      g.fillRect(0, 0, 256, 128)
      for (let i = 0; i < 18; i++) {
        const x = 16 + hash(i, 1) * 224
        const y = 30 + hash(i, 2) * 40
        const r = 16 + hash(i, 3) * 26
        const gr = g.createRadialGradient(x, y, 0, x, y, r)
        gr.addColorStop(0, 'rgba(255,255,255,0.5)')
        gr.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = gr
        g.fillRect(0, 0, 256, 128)
      }
      // the sides fade out
      g.globalCompositeOperation = 'destination-in'
      const w = g.createLinearGradient(0, 0, 256, 0)
      w.addColorStop(0, 'rgba(0,0,0,0)')
      w.addColorStop(0.15, 'rgba(0,0,0,1)')
      w.addColorStop(0.85, 'rgba(0,0,0,1)')
      w.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = w
      g.fillRect(0, 0, 256, 128)
    })
    const geo = new THREE.PlaneGeometry(1, 1)
    for (let i = 0; i < BANKS.length; i++) {
      const m = new THREE.Mesh(i === 0 ? geo : geo.clone(), new THREE.MeshBasicMaterial({ map: this.tex, color: colour, transparent: true, opacity: 0, depthWrite: false, fog: false }))
      // drawn far to near, after everything solid
      m.renderOrder = 10 + BANKS.length - i
      m.visible = false
      this.banks.push(m)
      parent.add(m)
    }
  }
  /** Stands the banks ahead of the rider (the follow group's frame) at `amount`, each turned to face the camera at `eye` (scene). */
  update(follow: THREE.Object3D, eye: THREE.Vector3 | null, amount: number): void {
    for (let i = 0; i < this.banks.length; i++) {
      const b = this.banks[i]!
      b.visible = amount > 0.001 && eye !== null
      if (!b.visible || !eye) continue
      const [d, thick] = BANKS[i]!
      // wide enough to cross the picture at its distance, and down under the ground so a dip doesn't show under it
      const w = 30 + d * 1.6
      const h = 10 + d * 0.45
      follow.localToWorld(b.position.set(0, h / 2 - 6, d))
      b.scale.set(w, h, 1)
      b.lookAt(eye.x, b.position.y, eye.z)
      ;(b.material as THREE.MeshBasicMaterial).opacity = thick * amount
    }
  }
  dispose(): void {
    for (const b of this.banks) {
      b.removeFromParent()
      ;(b.material as THREE.MeshBasicMaterial).map = null
      disposeTree(b)
    }
    this.tex.dispose()
  }
}

/**
 * Every moment playing on the 3D road. The layer puts its groups in the scene, places the follow group under the rider
 * each frame (`place`), updates it, then reads back the bike's fishtail, the fog and where the sky should drop a peel.
 */
export class Moments3D {
  /** The rider's own frame, following them down the road (facing +Z, the road under the wheels at y 0). */
  readonly follow = new THREE.Group()
  /** Props placed by where they are in the scene (a bottle in a hand, coins, smoke). */
  readonly world = new THREE.Group()
  private readonly props = new Map<string, { kind: MomentKind; prop: Prop }>()
  private readonly live = new Set<string>()
  private readonly light: Headlight
  private readonly banks: FogBanks
  /** The watchers' storm darkening the road ahead: the fog's banks again, in storm grey. */
  private readonly gloom: FogBanks
  private readonly dares: DareProps
  private readonly boars: BoarProps
  private readonly road: Road
  private front = 0.6
  /** The bike's fishtail this frame, radians: a yaw and a roll for the layer to turn the rider by. */
  readonly fish = { yaw: 0, roll: 0 }
  /** How thick the fog is this frame, 0 to 1. */
  fog = 0
  /** How dark the watchers' storm makes the scene this frame, 0 to 1 (the layer dims its light by it). */
  dim = 0
  /** How far the Hogfather's strides shake the ground this frame, m (0 under Reduce Motion and for every other boar). */
  shake = 0
  /** Where the road just ahead is, m along the bike: where a dropped peel lands (the sky aims there). */
  aheadZ = 1.2

  constructor() {
    this.road = { follow: this.follow, world: this.world, front: () => this.front }
    this.light = new Headlight(this.road)
    this.banks = new FogBanks(this.world)
    this.gloom = new FogBanks(this.world, STORM_COLOUR)
    this.dares = new DareProps(this.road)
    this.boars = new BoarProps(this.road)
  }

  /** Under the rider: where they are, facing the way they ride, up or down the road's grade (never their lean). */
  place(position: THREE.Vector3, pitch: number, heading: number): void {
    this.follow.position.copy(position)
    this.follow.rotation.set(pitch, heading, 0, 'YXZ')
    this.follow.updateMatrixWorld(true)
  }

  update(f: MomentsFrame): void {
    if (f.rider) this.front = f.rider.contacts[1]
    const live = this.live
    live.clear()
    this.fish.yaw = 0
    this.fish.roll = 0
    this.aheadZ = this.front + Math.max(0.4, Math.min(3.5, f.speedMps * 0.6))
    this.dares.begin()
    for (const m of f.list) {
      const p = phaseAt(m, f.now)
      if (!p) continue
      let entry = this.props.get(m.id)
      if (!entry) {
        const prop = this.make(m)
        if (!prop) continue
        entry = { kind: m.kind, prop }
        this.props.set(m.id, entry)
      }
      live.add(m.id)
      entry.prop.update(p, f, m)
      if (m.kind === 'banana') {
        this.aheadZ = (entry.prop as PeelProp).landAt(f.speedMps)
        if (p.phase === 'slip') {
          this.fish.yaw = fishtail(p.t, p.len, f.still) * 0.17
          this.fish.roll = fishtail(p.t + 0.08, p.len, f.still) * 0.09
        }
      }
    }
    for (const [id, e] of this.props)
      if (!live.has(id)) {
        e.prop.dispose()
        this.props.delete(id)
      }
    this.dares.update(f)
    this.dim = this.dares.dim
    this.shake = this.boars.shake
    this.fog = fogAmount(f.list, f.now, f.still)
    this.light.update(f, this.fog, lightOn(f.list, f.now))
  }

  private make(m: Moment): Prop | null {
    switch (m.kind) {
      case 'bottle':
        return new BottleProp(this.road)
      case 'tip':
        return new TipProp(this.road, m.amount ?? 10)
      case 'hype':
        return new HypeProp(this.road, m.amount ?? 50)
      case 'confetti':
        return new ConfettiProp(this.road)
      case 'banana':
        return new PeelProp(this.road)
      case 'cowbell':
        return new CowProp(this.road)
      case 'chicken':
        return new ChickenProp()
      case 'disco':
        return new DiscoProp(this.road)
      case 'swap':
        return new PuffProp(this.road)
      // the boar chases, their ends and the bacon decoy (boars-3d.ts)
      case 'piglet':
      case 'wildboar':
      case 'razorback':
      case 'hogfather':
      case 'stampede':
      case 'escaped':
      case 'caught':
      case 'decoy':
        return this.boars.make(m)
      // the dares' (dares-3d.ts); the rest are the sky's (the arrival, the clouds waving back, the heart), the rig's (the
      // wave, the reactions) and the look's (the mustache)
      default:
        return this.dares.make(m)
    }
  }

  /** Turns the fog's banks to face the camera at `eye` (scene), once the frame's camera is known. */
  faceCamera(eye: THREE.Vector3 | null): void {
    this.banks.update(this.follow, eye, this.fog)
    this.gloom.update(this.follow, eye, this.dim * STORM_GLOOM)
  }

  dispose(): void {
    for (const e of this.props.values()) e.prop.dispose()
    this.props.clear()
    this.light.dispose()
    this.banks.dispose()
    this.gloom.dispose()
    this.dares.dispose()
    this.boars.dispose()
    this.follow.removeFromParent()
    this.world.removeFromParent()
    disposeTree(this.follow)
    disposeTree(this.world)
  }
}
