// The Hogbucks dares in 3D (core/hogbucks/moments.ts, core/hogbucks/dares.ts):
// what a watcher's dare does on and round the rider, under the sky overlay
// (features/watch/WatchSky), which draws the clouds and what flies out of
// them. A bolt: a dark cloud gathering over the rider, the strike with one
// small white flash and sparks, a smoking helmet, then arcs crawling over the
// bike and the wheels glowing blue (grounded into the road on a pass, a tiny
// rain cloud on a fail). The wind: streaks and leaves at the rider (or with
// them, sparkling, for a tailwind), a tumbleweed, an umbrella on the bars
// that turns inside out once. A surprise wall rising out of the road ahead
// with chevron boards, and sweat. Sir Loin hopping onto the rack (the only
// pink). Mosquitoes round the head, left behind at speed. Paparazzi at the
// roadside, each flash single and spaced. The watchers' thunderstorm: a dark
// sky, rain, three strikes. A lightning rod sending a bolt back up. And the
// collector, a grey pig in a waistcoat with a clipboard and a "PAID" sign,
// taking the coins.
//
// Ported from the approved 3D mockup (December 2026), procedural and small.
// Everything is placed from the moments' phases and this frame's clock; what
// lingers between moments (the wind, the wall, Sir Loin, the swarm, the
// storm, the arcs) is a system read from the whole list each frame. Under
// Reduce Motion nothing moves and nothing flashes: each holds a still picture
// (a bolt is a still symbol over the rider), and there's never a light flash.
// Nothing is made per frame: scratch vectors and particle buffers are reused.
import * as THREE from 'three'
import {
  arcsNow,
  collectorNow,
  collectorSign,
  FLASH_MS,
  flashNow,
  hitchNow,
  MOSQUITO_RPM,
  paparazziNow,
  playing,
  stormEffort,
  stormNow,
  swarmNow,
  wallNow,
  windNow,
  type Moment,
  type Phase,
} from '@core/hogbucks/moments'
import { disposeTree } from './dispose'
import type { RiderRig } from './rider-rig'
import { canvasTex, hash, mat, mesh, Particles, rod, sphere, TAU } from './wardrobe/extras-3d/kit'
import { sirLoin } from './wardrobe/shop-bikes-more'
import { clamp01, Coins, easeInOut, pocket, smooth, v, type MomentsFrame, type Prop, type Road } from './moments-kit'

type V3 = THREE.Vector3

const S1 = v()
const S2 = v()
const S3 = v()
const S4 = v()
const DOWN = v(0, -1, 0)

/** The point light at a strike, at its brightest (kept small: a few metres' reach). */
const FLASH_INTENSITY = 5
const FLASH_REACH_M = 5

const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3
const easeOutBack = (t: number) => {
  const x = clamp01(t) - 1
  return 1 + 2.4 * x * x * x + 1.4 * x * x
}

// ---- where things are on the rider, in the road's frame (the follow group: facing +Z, the road at y 0) ----

/** The middle of the head, in the road's frame; a seated rider's when none is drawn. */
function headLocal(f: MomentsFrame, road: Road, out: V3): V3 {
  if (!f.rider) return out.set(0, 1.42, 0.25)
  f.rider.bone('Head').getWorldPosition(out)
  return road.follow.worldToLocal(out)
}

/** The rider's upper back, in the road's frame: where the lightning rod stands. */
function backLocal(f: MomentsFrame, road: Road, out: V3): V3 {
  if (!f.rider) return out.set(0, 1.12, -0.12)
  f.rider.bone('spine_03').getWorldPosition(out)
  road.follow.worldToLocal(out)
  return out.add(S4.set(0, 0.02, -0.12))
}

/** A point in the road's frame, in the scene. */
const toWorld = (road: Road, p: V3, out: V3): V3 => road.follow.localToWorld(out.copy(p))

// ---- shared pieces ----

/** Particles with their own motion (sparks, smoke, sweat, dust, splashes): emitted, then fading as they live. */
class Burst {
  readonly p: Particles
  private readonly pos: Float32Array
  private readonly vel: Float32Array
  private readonly life: Float32Array
  private readonly len: Float32Array
  private readonly size: Float32Array
  private readonly col: string[]
  private next = 0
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
  }
  /** Moves everything on by `dt`, the road going by under them at `back` m/s, and draws them. */
  step(dt: number, back = 0, alpha = 1): void {
    let alive = 0
    for (let i = 0; i < this.n; i++) {
      const life = this.life[i]!
      if (life <= 0) {
        this.p.set(i, 0, 0, 0, '#ffffff', 0, 0)
        continue
      }
      alive++
      this.life[i] = life - dt
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! + (this.gravity * dt)
      this.pos[i * 3] = this.pos[i * 3]! + (this.vel[i * 3]! * dt)
      this.pos[i * 3 + 1] = this.pos[i * 3 + 1]! + (this.vel[i * 3 + 1]! * dt)
      this.pos[i * 3 + 2] = this.pos[i * 3 + 2]! + ((this.vel[i * 3 + 2]! - back) * dt)
      const k = life / this.len[i]!
      this.p.set(i, this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!, this.col[i]!, Math.min(1, k * 1.5) * alpha, this.size[i]! * (1 + this.grow * (1 - k)))
    }
    this.p.obj.visible = alive > 0
    this.p.done()
  }
  clear(): void {
    this.life.fill(0)
    for (let i = 0; i < this.n; i++) this.p.set(i, 0, 0, 0, '#ffffff', 0, 0)
    this.p.obj.visible = false
    this.p.done()
  }
  dispose(): void {
    this.p.obj.removeFromParent()
    disposeTree(this.p.obj)
  }
}

/** A jagged path from (0, 0, 0) straight down to (0, −1, 0), by midpoint displacement, `n` segments (a power of two). */
function jagged(seed: number, n: number, jag: number): V3[] {
  const pts: V3[] = []
  for (let i = 0; i <= n; i++) pts.push(v(0, -i / n, 0))
  let step = n
  let disp = jag
  let k = 0
  while (step > 1) {
    const half = step >> 1
    for (let i = half; i < n; i += step) {
      const a = pts[i - half]!
      const b = pts[i + half]!
      pts[i]!.set((a.x + b.x) / 2 + (hash(seed, k++) - 0.5) * disp, (a.y + b.y) / 2, (a.z + b.z) / 2 + (hash(seed + 7, k++) - 0.5) * disp)
    }
    disp *= 0.55
    step = half
  }
  return pts
}

function polylineTube(pts: V3[], r: number, radial: number): THREE.TubeGeometry {
  const path = new THREE.CurvePath<THREE.Vector3>()
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i]!, pts[i + 1]!))
  return new THREE.TubeGeometry(path, (pts.length - 1) * 2, r, radial, false)
}

/** A lightning bolt: a white core in a blue glow, with a fork, grown from its top. Unit long, set between two points. */
class BoltMesh {
  readonly g = new THREE.Group()
  private readonly parts: { m: THREE.Mesh; max: number; seg: number; radial: number; base: number }[] = []
  constructor(seed: number) {
    const main = jagged(seed, 16, 0.22)
    const forkAt = main[6 + Math.floor(hash(seed, 50) * 4)]!
    const fork = jagged(seed + 3, 8, 0.3).map((p) => p.multiplyScalar(0.3).add(forkAt).add(S1.set((hash(seed, 51) - 0.5) * 0.2, 0, 0)))
    const add = (pts: V3[], r: number, colour: string, opacity: number, additive: boolean) => {
      const geo = polylineTube(pts, r, 5)
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }),
      )
      m.frustumCulled = false
      m.renderOrder = 6
      this.parts.push({ m, max: geo.index!.count, seg: (pts.length - 1) * 2, radial: 5, base: opacity })
      this.g.add(m)
    }
    add(main, 0.03, '#3a7bff', 0.28, true)
    add(main, 0.011, '#9fd4ff', 0.6, true)
    add(main, 0.004, '#ffffff', 1, false)
    add(fork, 0.009, '#9fd4ff', 0.45, true)
    add(fork, 0.003, '#ffffff', 0.9, false)
    this.g.visible = false
  }
  /** From `a` to `b` (the parent's frame), grown `reach` (0 to 1) down from `a`, at `alpha`. */
  set(a: V3, b: V3, reach: number, alpha: number): void {
    const len = S1.copy(b).sub(a).length()
    this.g.visible = alpha > 0.01 && reach > 0 && len > 0.01
    if (!this.g.visible) return
    this.g.position.copy(a)
    this.g.quaternion.setFromUnitVectors(DOWN, S1.normalize())
    // as long as it needs to be, but no fatter (or wider in its zig-zags) than a few metres' bolt
    const across = Math.min(len, 2.5)
    this.g.scale.set(across, len, across)
    for (const p of this.parts) {
      p.m.geometry.setDrawRange(0, Math.max(1, Math.floor(p.seg * clamp01(reach))) * p.radial * 6)
      ;(p.m.material as THREE.MeshBasicMaterial).opacity = p.base * alpha
    }
  }
  hide(): void {
    this.g.visible = false
  }
  dispose(): void {
    this.g.removeFromParent()
    disposeTree(this.g)
  }
}

/** The bolt as a still symbol (Reduce Motion): a yellow zigzag, standing over the rider. */
function boltSymbol(): THREE.Mesh {
  const sh = new THREE.Shape()
  sh.moveTo(0.02, 0.32)
  sh.lineTo(-0.08, 0.06)
  sh.lineTo(0.0, 0.06)
  sh.lineTo(-0.06, -0.2)
  sh.lineTo(0.09, 0.1)
  sh.lineTo(0.01, 0.1)
  sh.lineTo(0.1, 0.32)
  sh.closePath()
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false })
  g.translate(-0.01, 0, -0.02)
  const m = mesh(g, mat('#ffe65a', { emissive: '#ffd21a', ei: 1.1, rough: 0.5 }))
  m.rotation.y = Math.PI
  m.visible = false
  return m
}

/** A dark cloud of lumpy puffs, `w` m across; its two greys are returned so it can darken. */
function stormCloud(w: number, dark = '#3b4150'): { g: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
  const g = new THREE.Group()
  const mats = [new THREE.MeshStandardMaterial({ color: dark, roughness: 1, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#545b6b', roughness: 1, flatShading: true })]
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU
    const r = (0.35 + hash(i, 5) * 0.25) * w
    const o = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mats[i % 2]!)
    o.position.set(Math.cos(a) * 0.55 * w, (hash(i, 6) - 0.5) * 0.25 * w, Math.sin(a) * 0.3 * w)
    o.scale.set(1, 0.7, 1)
    g.add(o)
  }
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 * w, 1), mats[0]!)
  top.position.y = 0.1 * w
  top.scale.set(1.2, 0.75, 1)
  g.add(top)
  return { g, mats }
}

/** A soft white glow ball, for a strike's small flash and a camera's pop. */
function glowBall(r: number, colour = '#ffffff'): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }))
  m.visible = false
  m.renderOrder = 7
  return m
}

/** Holds the light at a strike: whoever is brightest this frame has it (one small light, never a strobe). */
export interface Flash {
  light(at: V3, k: number, colour?: string): void
}

// ---- the moments ----

/**
 * A bolt: a dark cloud gathers over the rider while they're warned (a still bolt symbol under Reduce Motion), the
 * strike comes down onto the helmet with one small white flash and sparks, and the helmet smokes through the effort.
 * The arcs and blue wheels of the effort are ElectricSystem's.
 */
class BoltProp implements Prop {
  private readonly cloud = stormCloud(0.8)
  private readonly bolt: BoltMesh
  private readonly symbol = boltSymbol()
  private readonly glow = glowBall(0.07)
  private readonly sparks: Burst
  private readonly smoke: Burst
  private struck = false
  /** This moment alone, for flashNow (made once, not every frame). */
  private only: Moment[] | null = null
  constructor(
    private readonly road: Road,
    private readonly flash: Flash,
    seed: number,
  ) {
    this.bolt = new BoltMesh(seed)
    road.follow.add(this.cloud.g, this.bolt.g, this.symbol, this.glow)
    this.sparks = new Burst(road.follow, 40, true, -6)
    this.smoke = new Burst(road.follow, 36, false, 0.5, 1.2)
    this.cloud.g.visible = false
  }
  update(p: Phase, f: MomentsFrame, m: Moment): void {
    const head = headLocal(f, this.road, S2)
    const top = S3.copy(head).add(S1.set(0, 0.17, 0))
    // the cloud over them: gathering and darkening while they're warned, thinning once it has struck
    const grow = f.still ? (p.phase === 'effort' ? 0 : 1) : p.phase === 'warn' ? easeOut(p.u * 1.3) : p.phase === 'strike' ? 1 : Math.max(0, 1 - p.t / 1.2)
    const c = this.cloud.g
    c.visible = grow > 0.01
    if (c.visible) {
      // ahead of them and over the head, where the chase camera sees it above the rider, never in front of them
      c.position.set(0.1, top.y + 1.05, 1.8)
      c.scale.setScalar(grow)
      c.rotation.y = f.still ? 0 : p.t * 0.15
      const dk = p.phase === 'warn' ? p.u : 1
      this.cloud.mats[0]!.color.setRGB(0.42 + (0.18 - 0.42) * dk, 0.45 + (0.2 - 0.45) * dk, 0.52 + (0.25 - 0.52) * dk)
    }
    // Reduce Motion: a still bolt symbol over them from the warning to the end of the effort, never a strike
    this.symbol.visible = f.still
    if (f.still) {
      this.symbol.position.copy(top).add(S1.set(0, 0.45, 0))
      this.bolt.hide()
      this.glow.visible = false
      this.sparks.clear()
      this.smoke.clear()
      return
    }
    if (p.phase === 'strike') {
      // from the cloud's belly to the helmet, grown in a few hundredths of a second, gone by the end of the strike
      const from = S4.set(c.position.x + 0.1, c.position.y - 0.25, c.position.z)
      this.bolt.set(from, top, clamp01(p.t / 0.07), 1 - smooth((p.t - 0.3) / 0.3))
      this.only ??= [m]
      const k = flashNow(this.only, f.now)
      this.glow.visible = k > 0.01
      this.glow.position.copy(top)
      ;(this.glow.material as THREE.MeshBasicMaterial).opacity = k * 0.6
      if (k > 0) this.flash.light(toWorld(this.road, top, S1), k)
      if (!this.struck) {
        this.struck = true
        for (let i = 0; i < 30; i++) {
          const a = hash(i, 1) * TAU
          this.sparks.emit(top.x, top.y, top.z, Math.cos(a) * (1 + hash(i, 2) * 2), 0.8 + hash(i, 3) * 2.4, Math.sin(a) * (1 + hash(i, 2) * 2), 0.35 + hash(i, 4) * 0.35, 0.05, i % 3 ? '#cfe8ff' : '#ffffff')
        }
      }
    } else {
      this.bolt.hide()
      this.glow.visible = false
    }
    // the helmet smoking from the strike on, thinning through the effort
    const soot = p.phase === 'strike' ? smooth(p.t / 0.25) : p.phase === 'effort' ? Math.max(0.3, 1 - p.t / 9) : 0
    if (soot > 0.2 && hash(Math.floor(f.now / 40), 3) < soot * 0.7) this.smoke.emit(top.x + (hash(f.now, 1) - 0.5) * 0.1, top.y + 0.02, top.z + (hash(f.now, 2) - 0.5) * 0.1, 0, 0.35, -0.4, 1.3, 0.09, '#5a5d63')
    this.sparks.step(f.dt, f.speedMps * 0.3)
    this.smoke.step(f.dt, f.speedMps * 0.15, 0.4)
  }
  dispose(): void {
    for (const o of [this.cloud.g, this.symbol, this.glow]) {
      o.removeFromParent()
      disposeTree(o)
    }
    this.bolt.dispose()
    this.sparks.dispose()
    this.smoke.dispose()
  }
}

/** The arcs on the bike and its blue wheels, through a bolt's effort and a storm bolt's; run into the road on a pass. */
class ElectricSystem {
  private readonly arcs = new Particles(48)
  private readonly rings: THREE.Mesh[] = []
  private readonly sparks: Burst
  private readonly dust: Burst
  private on: RiderRig | null = null
  /** Points on the bike to run arcs between (the bike's frame), found as it's first ridden. */
  private readonly pts: V3[] = []
  private rear = -0.41
  private front = 0.6
  private grounded: string | null = null
  constructor(private readonly road: Road) {
    const gm = new THREE.MeshBasicMaterial({ color: '#4fb4ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false })
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(i === 0 ? new THREE.TorusGeometry(0.336, 0.03, 8, 40) : (this.rings[0]!.geometry as THREE.TorusGeometry).clone(), i === 0 ? gm : gm.clone())
      r.rotation.y = Math.PI / 2
      r.visible = false
      r.renderOrder = 5
      this.rings.push(r)
    }
    this.sparks = new Burst(road.follow, 30, true, -7)
    this.dust = new Burst(road.follow, 24, false, -0.5, 1.5)
  }
  private attach(r: RiderRig): void {
    this.arcs.obj.removeFromParent()
    for (const ring of this.rings) ring.removeFromParent()
    r.bikeGroup.add(this.arcs.obj, ...this.rings)
    const centres = r.wheelCentres
    const sizes = r.wheelSizes
    for (let i = 0; i < 2; i++) {
      const c = centres[i]
      const ring = this.rings[i]!
      if (c) ring.position.copy(c)
      ring.scale.setScalar((sizes[i] ?? 0.336) / 0.336)
    }
    const [rear, front] = r.contacts
    this.rear = rear
    this.front = front
    const top = r.saddle.y
    const bar = r.barPoint
    this.pts.length = 0
    this.pts.push(v(0, 0.33, rear), v(0, 0.27, 0), v(0, top - 0.08, -0.08), v(0, bar.y - 0.05, bar.z - 0.05), v(0, 0.33, front), v(0, top * 0.6, (rear + 0) / 2), v(0, bar.y * 0.7, bar.z * 0.6), v(0, 0.05, rear), v(0, 0.05, front))
    this.on = r
  }
  update(f: MomentsFrame): void {
    const r = f.rider
    if (r && this.on !== r) this.attach(r)
    const live = arcsNow(f.list, f.now, f.still)
    const pass = playing(f.list, 'pass', f.now)
    const grounding = pass && pass.m.dare === 'bolt' ? pass : null
    const k = grounding ? (f.still ? 0 : 1 - smooth(grounding.p.u / 0.5)) : live
    for (const ring of this.rings) {
      ring.visible = !!r && k > 0.01
      ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * k
    }
    // the arcs: three, between points on the frame that change slowly (under once a second), crawling as they go, held
    // still under Reduce Motion; on a pass they run down into the road
    const n = this.arcs.n
    this.arcs.obj.visible = !!r && k > 0.01 && this.pts.length > 0
    if (!r || k <= 0.01 || this.pts.length === 0) {
      for (let i = 0; i < n; i++) this.arcs.set(i, 0, 0, 0, '#ffffff', 0, 0)
    } else {
      const t = f.still ? 0 : f.now / 1000
      const seed = f.still ? 1 : Math.floor(t / 0.9)
      const down = grounding && !f.still ? smooth(grounding.p.u / 0.35) : 0
      const per = n / 3
      for (let a = 0; a < 3; a++) {
        const A = this.pts[Math.floor(hash(seed, a) * this.pts.length)]!
        const B = this.pts[Math.floor(hash(seed, a + 5) * this.pts.length)]!
        for (let j = 0; j < per; j++) {
          const u = j / (per - 1)
          const wob = (Math.sin(t * 6 + j * 1.7 + a * 2) * 0.05 + (hash(seed * 31 + a, j) - 0.5) * 0.1) * Math.sin(Math.PI * u)
          const x = A.x + (B.x - A.x) * u + wob
          let y = A.y + (B.y - A.y) * u + Math.sin(t * 5 + j + a) * 0.025
          const z = A.z + (B.z - A.z) * u
          y = y + (0.01 - y) * down * u
          this.arcs.set(a * per + j, x, y, z, j % 4 === 0 ? '#ffffff' : '#7fc4ff', 0.85 * k, j % 4 === 0 ? 0.035 : 0.05)
        }
      }
    }
    this.arcs.done()
    // sparks off the back wheel through the effort (none under Reduce Motion)
    if (!f.still && live > 0.5 && !grounding) {
      const i = Math.floor(f.now / 30)
      this.sparks.emit((hash(i, 1) - 0.5) * 0.06, 0.03, this.rear - 0.05, (hash(i, 2) - 0.5) * 1.6, 0.8 + hash(i, 3) * 1.6, -0.5 - hash(i, 4) * 2, 0.35, 0.04, hash(i, 5) < 0.5 ? '#8fd0ff' : '#ffffff')
    }
    // grounded: a puff of dust round each tyre as the arcs reach the road
    if (grounding && !f.still && grounding.p.u > 0.3 && this.grounded !== grounding.m.id) {
      this.grounded = grounding.m.id
      for (const z of [this.rear, this.front])
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU
          this.dust.emit(0, 0.05, z, Math.cos(a) * 1.3, 0.3, Math.sin(a) * 1.3, 0.9, 0.12, '#b9c6d8')
        }
    }
    this.sparks.step(f.dt, f.speedMps * 0.2)
    this.dust.step(f.dt, f.speedMps * 0.6, 0.7)
  }
  dispose(): void {
    this.arcs.obj.removeFromParent()
    disposeTree(this.arcs.obj)
    for (const r of this.rings) {
      r.removeFromParent()
      disposeTree(r)
    }
    this.sparks.dispose()
    this.dust.dispose()
  }
}

const LEAVES = ['#7aa83a', '#9cbf3e', '#c8a238', '#b8742c', '#5f8f31']

/**
 * The wind (windNow): streaks of air past the rider, leaves tumbling with them; into their face for a headwind and an
 * umbrella's gust, from behind with a sparkle for a tailwind. An open umbrella splits the streaks round it. Under Reduce
 * Motion the streaks hold still where they are.
 */
class WindSystem {
  private static readonly STREAKS = 40
  private static readonly DOTS = 5
  private readonly streaks = new Particles(WindSystem.STREAKS * WindSystem.DOTS)
  private readonly leaves = new Particles(26, false)
  private readonly s = new Float32Array(WindSystem.STREAKS * 4)
  private readonly l = new Float32Array(26 * 4)
  private dir = 0
  /** An umbrella open over the bars this frame, 0 to 1: the streaks part round it. */
  umbrella = 0
  constructor(road: Road) {
    road.follow.add(this.streaks.obj, this.leaves.obj)
    this.reseed(-1)
  }
  private reseed(dir: number): void {
    this.dir = dir
    for (let i = 0; i < WindSystem.STREAKS; i++) this.spawn(i, true)
    for (let i = 0; i < 26; i++) {
      const k = i * 4
      this.l[k] = -4 + hash(i, 21) * 9
      this.l[k + 1] = 0.2 + hash(i, 22) * 2.4
      this.l[k + 2] = -4 + hash(i, 23) * 24
      this.l[k + 3] = hash(i, 24) * TAU
    }
  }
  private spawn(i: number, anywhere: boolean): void {
    const k = i * 4
    this.s[k] = -4 + hash(i, 11) * 9
    this.s[k + 1] = 0.2 + hash(i, 12) * 2.6
    this.s[k + 2] = anywhere ? -3 + hash(i, 13) * 26 : this.dir < 0 ? 18 + hash(i, 14) * 8 : -4 - hash(i, 14) * 2
    this.s[k + 3] = 1 + hash(i, 15) * 1.6
  }
  update(f: MomentsFrame): void {
    const w = windNow(f.list, f.now, f.still)
    const amount = w?.amount ?? 0
    this.streaks.obj.visible = this.leaves.obj.visible = amount > 0.001
    if (amount <= 0.001) return
    if (w && w.push !== this.dir) this.reseed(w.push)
    const sparkle = this.dir > 0
    const sp = this.dir < 0 ? 18 + f.speedMps * 0.3 : 13
    for (let i = 0; i < WindSystem.STREAKS; i++) {
      const k = i * 4
      if (!f.still && amount > 0) {
        this.s[k + 2] = this.s[k + 2]! + (this.dir * sp * f.dt)
        if ((this.dir < 0 && this.s[k + 2]! < -4) || (this.dir > 0 && this.s[k + 2]! > 24)) this.spawn(i, false)
      }
      let x = this.s[k]!
      let y = this.s[k + 1]!
      const z = this.s[k + 2]!
      // round an open umbrella over the bars
      if (this.umbrella > 0.5 && z < 2.5 && z > -1) {
        const dx = x
        const dy = y - 1.45
        const d = Math.hypot(dx, dy)
        if (d < 0.9) {
          const push = (0.9 - d) * this.umbrella
          x += (dx / (d + 1e-3)) * push
          y += (dy / (d + 1e-3)) * push
        }
      }
      const fade = this.dir < 0 ? clamp01((z + 4) / 3) * clamp01((26 - z) / 4) : clamp01((z + 4) / 2) * clamp01((24 - z) / 4)
      const len = this.s[k + 3]!
      for (let j = 0; j < WindSystem.DOTS; j++) {
        const zz = z - this.dir * len * (j / (WindSystem.DOTS - 1))
        this.streaks.set(i * WindSystem.DOTS + j, x, y, zz, sparkle ? (j === 0 ? '#fff6d0' : '#ffe9a8') : '#ffffff', (sparkle ? 0.8 : 0.7) * amount * fade * (1 - j * 0.15), sparkle ? 0.07 : 0.06)
      }
    }
    this.streaks.done()
    for (let i = 0; i < 26; i++) {
      const k = i * 4
      if (!f.still && amount > 0) {
        this.l[k + 2] = this.l[k + 2]! + (this.dir * (sp * 0.7) * f.dt)
        this.l[k + 1] = this.l[k + 1]! + (Math.sin(f.now / 300 + i) * 0.4 * f.dt)
        this.l[k + 3] = this.l[k + 3]! + (f.dt * 6)
        if ((this.dir < 0 && this.l[k + 2]! < -4) || (this.dir > 0 && this.l[k + 2]! > 24)) this.l[k + 2] = this.dir < 0 ? 20 : -4
      }
      const flutter = f.still ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(this.l[k + 3]!))
      this.leaves.set(i, this.l[k]!, this.l[k + 1]!, this.l[k + 2]!, LEAVES[i % LEAVES.length]!, 0.9 * amount * (i % 2 || !sparkle ? 1 : 0.6), 0.07 * flutter)
    }
    this.leaves.done()
  }
  dispose(): void {
    for (const p of [this.streaks, this.leaves]) {
      p.obj.removeFromParent()
      disposeTree(p.obj)
    }
  }
}

/** A tumbleweed of tangled twigs. */
function tumbleweed(): THREE.Group {
  const g = new THREE.Group()
  const twig = mat('#b08d57', { rough: 1 })
  for (let i = 0; i < 18; i++) {
    const c = new THREE.CylinderGeometry(0.01, 0.01, 0.7, 3)
    c.rotateX(hash(i, 1) * TAU)
    c.rotateZ(hash(i, 2) * TAU)
    c.rotateY(hash(i, 3) * TAU)
    g.add(new THREE.Mesh(c, twig))
  }
  for (let i = 0; i < 12; i++) {
    const t = new THREE.TorusGeometry(0.18 + hash(i, 4) * 0.16, 0.008, 3, 12, 2 + hash(i, 5) * 2)
    t.rotateX(hash(i, 6) * TAU)
    t.rotateY(hash(i, 7) * TAU)
    g.add(new THREE.Mesh(t, twig))
  }
  return g
}

/** A headwind's tumbleweed, rolling past once along the verge (resting at the verge ahead under Reduce Motion). */
class HeadwindProp implements Prop {
  private readonly weed = tumbleweed()
  private z = 26
  private y = 0.4
  private vy = 0
  constructor(road: Road) {
    this.weed.visible = false
    road.follow.add(this.weed)
  }
  update(p: Phase, f: MomentsFrame): void {
    if (f.still) {
      this.weed.visible = p.phase === 'effort'
      this.weed.position.set(2.3, 0.36, 6)
      this.weed.rotation.set(0, 0, 0)
      return
    }
    const rolling = p.phase === 'effort' && p.t > 1.5 && this.z > -12
    this.weed.visible = rolling
    if (!rolling) return
    this.z -= (9 + f.speedMps) * f.dt
    this.vy -= 9.8 * f.dt
    this.y += this.vy * f.dt
    if (this.y < 0.36) {
      this.y = 0.36
      this.vy = 2 + hash(Math.floor(this.z), 1) * 1.4
    }
    this.weed.position.set(2.3, this.y, this.z)
    this.weed.rotation.x -= f.dt * 9
    this.weed.rotation.z = Math.sin(f.now / 500) * 0.3
  }
  dispose(): void {
    this.weed.removeFromParent()
    disposeTree(this.weed)
  }
}

function heartShape(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape()
  s.moveTo(0, -0.12)
  s.bezierCurveTo(-0.2, 0.02, -0.12, 0.16, 0, 0.07)
  s.bezierCurveTo(0.12, 0.16, 0.2, 0.02, 0, -0.12)
  return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 })
}

/** A tailwind's small heart from the sender, floating down to the rider (held over them a moment under Reduce Motion). */
class TailwindProp implements Prop {
  private readonly heart = mesh(heartShape(), mat('#e0383b', { emissive: '#6a0d10', ei: 0.6, rough: 0.4 }))
  private readonly glow: Burst
  private burst = false
  constructor(private readonly road: Road) {
    this.heart.visible = false
    road.follow.add(this.heart)
    this.glow = new Burst(road.follow, 16, true, -1)
  }
  update(p: Phase, f: MomentsFrame): void {
    const head = headLocal(f, this.road, S2).add(S1.set(0, 0.45, 0))
    if (f.still) {
      this.heart.visible = p.t < 3
      this.heart.position.copy(head)
      this.heart.rotation.set(0, Math.PI, 0)
      this.glow.clear()
      return
    }
    const k = clamp01((p.t - 0.4) / 2.2)
    this.heart.visible = k > 0 && k < 1
    if (this.heart.visible) {
      // down from high up ahead, where the sky's clouds are, swaying as it comes
      this.heart.position.set(head.x + Math.sin(k * TAU * 1.5) * 0.25, head.y + 0.1 + (1 - easeInOut(k)) * 1.8 + Math.sin(k * Math.PI) * 0.3, head.z + (1 - easeInOut(k)) * 2)
      // turned to the chase camera behind, swaying
      this.heart.rotation.set(0, Math.PI + Math.sin(f.now / 330) * 0.4, 0)
      this.heart.scale.setScalar(1.2 + Math.sin(k * Math.PI) * 0.5)
    }
    if (k >= 1 && !this.burst) {
      this.burst = true
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU
        this.glow.emit(head.x, head.y, head.z, Math.cos(a) * 1.1, Math.sin(a) * 1.1 + 0.4, 0, 0.6, 0.05, i % 2 ? '#ff6a5a' : '#ffd0c8')
      }
    }
    this.glow.step(f.dt)
  }
  dispose(): void {
    this.heart.removeFromParent()
    disposeTree(this.heart)
    this.glow.dispose()
  }
}

/** Vertex colours for a mesh, painted by where each vertex is. */
function paint(g: THREE.BufferGeometry, colourAt: (x: number, y: number, z: number, out: THREE.Color) => void): THREE.BufferGeometry {
  const pos = g.getAttribute('position')
  const cols = new Float32Array(pos.count * 3)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    colourAt(pos.getX(i), pos.getY(i), pos.getZ(i), c)
    cols.set([c.r, c.g, c.b], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  return g
}

/**
 * The umbrella: clamped to the bars, it pops open into the gust, turns inside out once, comically, snaps back and holds,
 * the streaks parting round it (WindSystem). Under Reduce Motion it's simply open.
 */
class UmbrellaProp implements Prop {
  private readonly g = new THREE.Group()
  private readonly canopy = new THREE.Group()
  constructor(
    private readonly road: Road,
    private readonly wind: WindSystem,
  ) {
    // eight gores, red and white, the apex facing the wind ahead
    const cg = new THREE.ConeGeometry(0.62, 0.3, 8, 2, true)
    cg.translate(0, -0.15, 0)
    paint(cg, (x, _y, z, out) => out.set(Math.floor(((Math.atan2(z, x) + Math.PI) / TAU) * 8 + 0.5) % 2 ? '#e0383b' : '#f4f4f0'))
    const cm = new THREE.Mesh(cg, mat('#ffffff', { vc: true, rough: 0.7, side: THREE.DoubleSide, flat: true }))
    cm.rotation.x = Math.PI / 2
    this.canopy.add(cm)
    const rib = mat('#22252b', { rough: 0.5 })
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU
      this.canopy.add(rod(v(0, 0, 0.3), v(Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0), 0.006, rib))
    }
    this.canopy.add(sphere(0.025, rib, [0, 0, 0.33]))
    this.canopy.position.set(0, 0, 0.62)
    this.g.add(this.canopy)
    this.g.add(rod(v(0, 0, -0.05), v(0, 0, 0.95), 0.01, rib))
    this.g.visible = false
    road.follow.add(this.g)
  }
  update(p: Phase, f: MomentsFrame): void {
    this.g.visible = true
    // up off the bars, tilted into the wind over the rider's head
    if (f.rider) {
      f.rider.root.localToWorld(S1.copy(f.rider.barPoint))
      this.road.follow.worldToLocal(S1)
    } else S1.set(0, 1.0, 0.55)
    this.g.position.set(S1.x, S1.y + 0.35, S1.z - 0.1)
    this.g.rotation.set(-1.1, 0, 0)
    const t = p.phase === 'open' ? p.t : p.phase === 'flip' ? 0.8 + p.t : 1.5 + p.t
    let open = 1
    let inv = 1
    if (!f.still) {
      open = t < 0.3 ? easeOutBack(t / 0.3) : 1
      // the gust catches it: inside out, wobbling, then back the right way
      if (p.phase === 'flip') inv = p.u < 0.45 ? 1 - 2 * smooth(p.u / 0.2) + Math.sin(p.t * 40) * 0.1 : -1 + 2 * easeOutBack((p.u - 0.45) / 0.55)
    }
    this.canopy.scale.set(Math.max(0.12, open), Math.max(0.12, open), inv * Math.max(0.3, open))
    this.canopy.rotation.z = f.still ? 0 : p.phase === 'flip' ? Math.sin(p.t * 30) * 0.2 : 0
    this.wind.umbrella = Math.max(this.wind.umbrella, open > 0.6 ? 1 : 0)
  }
  dispose(): void {
    this.g.removeFromParent()
    disposeTree(this.g)
  }
}

let chevron: THREE.Texture | null = null
/** The chevron board's picture, shared by every board (never freed with one). */
function chevronTex(): THREE.Texture {
  if (chevron) return chevron
  chevron = canvasTex(140, 100, (g) => {
    g.fillStyle = '#111d36'
    g.fillRect(0, 0, 140, 100)
    g.fillStyle = '#f2c230'
    g.fillRect(5, 5, 130, 90)
    g.fillStyle = '#111d36'
    for (let i = 0; i < 2; i++) {
      const y = 18 + i * 34
      g.beginPath()
      g.moveTo(70, y)
      g.lineTo(112, y + 30)
      g.lineTo(96, y + 30)
      g.lineTo(70, y + 12)
      g.lineTo(44, y + 30)
      g.lineTo(28, y + 30)
      g.closePath()
      g.fill()
    }
  })
  chevron.userData.shared = true
  return chevron
}

/** A ramp across the road, rising `h` over `l` then flat for `top`, `w` wide: its foot at z 0, on the road. */
function rampGeometry(w: number, l: number, h: number, top: number): THREE.BufferGeometry {
  const x = w / 2
  // a wedge then a block: the face, the top, two sides, the back
  const p = [
    [-x, 0, 0, x, 0, 0, x, h, l, -x, h, l],
    [-x, h, l, x, h, l, x, h, l + top, -x, h, l + top],
  ]
  const verts: number[] = []
  const uvs: number[] = []
  for (const q of p) {
    verts.push(q[0]!, q[1]!, q[2]!, q[3]!, q[4]!, q[5]!, q[6]!, q[7]!, q[8]!, q[0]!, q[1]!, q[2]!, q[6]!, q[7]!, q[8]!, q[9]!, q[10]!, q[11]!)
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1)
  }
  for (const s of [-1, 1]) {
    const xx = s * x
    const tri = [xx, 0, 0, xx, h, l, xx, 0, l, xx, 0, l, xx, h, l, xx, h, l + top, xx, 0, l, xx, h, l + top, xx, 0, l + top]
    verts.push(...tri)
    for (let i = 0; i < 9; i++) uvs.push(0, 0)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  g.computeVertexNormals()
  return g
}

/**
 * The surprise wall (wallNow): the road ahead kicking up into a steep ramp with a chevron on its face, chevron boards on
 * posts along both verges going by, and sweat flying off the rider while they climb. Under Reduce Motion the ramp stands
 * and the boards hold still.
 */
class WallSystem {
  private readonly ramp: THREE.Mesh
  private readonly face: THREE.Mesh
  private readonly boards: THREE.Group[] = []
  private readonly sweat: Burst
  private readonly z = new Float32Array(8)
  constructor(private readonly road: Road) {
    this.ramp = new THREE.Mesh(rampGeometry(3.6, 4, 1.2, 8), mat('#43464c', { rough: 0.9, flat: true, side: THREE.DoubleSide }))
    this.face = mesh(new THREE.PlaneGeometry(1.4, 1.0), new THREE.MeshStandardMaterial({ map: chevronTex(), roughness: 0.6, transparent: true }))
    this.ramp.position.set(0, 0, 7)
    this.ramp.visible = false
    this.face.visible = false
    road.follow.add(this.ramp, this.face)
    const post = mat('#8a8f96', { metal: 0.4, rough: 0.4 })
    const boardM = new THREE.MeshStandardMaterial({ map: chevronTex(), roughness: 0.6, side: THREE.DoubleSide })
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group()
      g.add(rod(v(0, 0, 0), v(0, 1.1, 0), 0.03, i === 0 ? post : post.clone()))
      const b = mesh(new THREE.PlaneGeometry(0.7, 0.5), i === 0 ? boardM : boardM.clone(), [0, 1.25, 0])
      b.rotation.y = Math.PI
      g.add(b)
      g.position.x = i % 2 ? 2.3 : -2.3
      g.visible = false
      this.boards.push(g)
      this.z[i] = 2 + Math.floor(i / 2) * 6
      road.follow.add(g)
    }
    this.sweat = new Burst(road.follow, 30, true, -6)
  }
  update(f: MomentsFrame): void {
    const k = wallNow(f.list, f.now, f.still)
    const on = k > 0.01
    this.ramp.visible = this.face.visible = on
    if (on) {
      // risen out of the road ahead, never under the rider
      this.ramp.scale.set(1, Math.max(0.01, k), 1)
      this.ramp.position.y = -0.02
      // the chevron on its face, lying on the slope with its arrows pointing up it
      const a = Math.atan2(1.2 * k, 4)
      this.face.rotation.set(-(Math.PI / 2 + a), 0, Math.PI)
      this.face.position.set(0, 0.6 * k + 0.02 * Math.cos(a), 9 - 0.02 * Math.sin(a))
    }
    for (let i = 0; i < this.boards.length; i++) {
      const b = this.boards[i]!
      b.visible = on
      if (!on) continue
      if (!f.still) {
        this.z[i] = this.z[i]! - (f.speedMps * f.dt)
        if (this.z[i]! < -6) this.z[i] = this.z[i]! + (24)
      }
      b.position.set(b.position.x, -1.4 * (1 - k), this.z[i]!)
    }
    // sweat off the helmet while they climb it
    const climbing = playing(f.list, 'wall', f.now)
    if (!f.still && climbing && climbing.p.phase === 'climb') {
      const head = headLocal(f, this.road, S3)
      const i = Math.floor(f.now / 90)
      if (hash(i, 9) < 0.6) this.sweat.emit(head.x + (hash(i, 1) - 0.5) * 0.16, head.y + 0.05, head.z, (hash(i, 2) - 0.5) * 1.6, 0.6 + hash(i, 3) * 0.8, -0.4 - hash(i, 4) * 0.6, 0.7, 0.045, '#9fd0ff')
    }
    this.sweat.step(f.dt, f.speedMps * 0.1)
  }
  dispose(): void {
    for (const o of [this.ramp, this.face, ...this.boards]) {
      o.removeFromParent()
      disposeTree(o)
    }
    this.sweat.dispose()
  }
}

/**
 * Sir Loin hitching a ride (hitchNow): a bound from the verge onto a rack behind the saddle, riding along waving, then
 * off again to the verge. The only pink thing. Under Reduce Motion he simply sits on the rack, a hand up.
 */
class HitchSystem {
  private hog: ReturnType<typeof sirLoin> | null = null
  private rack: THREE.Group | null = null
  private offFrom = v()
  private offSet = false
  private hopFrom = v()
  private hopSet = false
  constructor(private readonly road: Road) {}
  private build(): void {
    this.hog = sirLoin()
    this.hog.root.scale.setScalar(0.72)
    const m = mat('#2a2d33', { metal: 0.4, rough: 0.4 })
    const rack = new THREE.Group()
    rack.add(mesh(new THREE.BoxGeometry(0.14, 0.012, 0.3), m))
    for (const sx of [-1, 1]) rack.add(rod(v(sx * 0.06, 0, -0.12), v(sx * 0.065, -0.3, -0.12), 0.006, m), rod(v(sx * 0.06, 0, 0.12), v(sx * 0.03, -0.18, 0.2), 0.006, m))
    this.rack = rack
    this.road.follow.add(this.hog.root, rack)
  }
  private free(): void {
    for (const o of [this.hog?.root, this.rack]) {
      if (!o) continue
      o.removeFromParent()
      disposeTree(o)
    }
    this.hog = null
    this.rack = null
    this.offSet = this.hopSet = false
  }
  /** Where he sits on the rack, in the road's frame. */
  private seat(f: MomentsFrame, out: V3): V3 {
    if (!f.rider) return out.set(0, 0.86, -0.42)
    f.rider.root.localToWorld(out.copy(f.rider.saddle).add(S4.set(0, -0.12, -0.32)))
    return this.road.follow.worldToLocal(out)
  }
  update(f: MomentsFrame): void {
    const h = hitchNow(f.list, f.now)
    if (!h) {
      if (this.hog) this.free()
      return
    }
    if (!this.hog) this.build()
    const hog = this.hog!
    const rack = this.rack!
    const seat = this.seat(f, S1)
    rack.position.copy(seat).add(S2.set(0, 0.02, 0.02))
    rack.visible = h.phase !== 'off'
    // facing the way they ride, a little turned to the camera behind, so his face shows over the rider's shoulder
    hog.root.rotation.set(0, Math.PI - 0.55, 0)
    hog.wave.rotation.set(-2.6, 0, -0.3)
    // his seat on the rack: he's turned to the camera, so a little forward of the rack's middle, and down onto it
    const on = S3.copy(seat).add(S2.set(0, -0.13, 0.1))
    if (f.still) {
      // sat on the rack while he rides; off, simply gone
      hog.root.visible = rack.visible = h.phase !== 'off'
      hog.root.position.copy(on)
      return
    }
    hog.root.visible = true
    if (h.phase === 'hop') {
      if (!this.hopSet) {
        this.hopSet = true
        this.hopFrom.set(-2.2, 0, 1.2)
      }
      const e = easeInOut(h.u)
      hog.root.position.lerpVectors(this.hopFrom, on, e)
      hog.root.position.y += Math.sin(Math.PI * h.u) * 0.9
      hog.root.rotation.y = 0.6 + (Math.PI - 0.55 - 0.6) * e
    } else if (h.phase === 'ride') {
      hog.root.position.copy(on)
      hog.root.position.y += Math.abs(Math.sin(h.t * 5)) * 0.015
      // waving now and then, the other trotter on the saddle
      const waving = h.t % 4 < 2.2
      hog.wave.rotation.set(waving ? -2.7 : -0.6, 0, waving ? -0.3 + Math.sin(h.t * TAU * 1.6) * 0.45 : 0.2)
    } else {
      if (!this.offSet) {
        this.offSet = true
        this.offFrom.copy(on)
      }
      this.offFrom.z -= f.speedMps * f.dt * h.u
      const e = easeInOut(h.u)
      hog.root.position.set(this.offFrom.x + (-2.2 - this.offFrom.x) * e, this.offFrom.y * (1 - e) + Math.sin(Math.PI * h.u) * 0.7, this.offFrom.z - e * 1.5)
      hog.wave.rotation.set(-2.7, 0, -0.3 + Math.sin(h.t * TAU * 1.6) * 0.45)
    }
  }
  dispose(): void {
    this.free()
  }
}

/**
 * The mosquito swarm (swarmNow): a cloud of buzzing dots round the head, falling behind while the legs spin at
 * MOSQUITO_RPM or more, scattering on a pass. Held still round the head under Reduce Motion.
 */
class SwarmSystem {
  private static readonly N = 40
  private readonly dots = new Particles(SwarmSystem.N, false)
  private lag = 0
  private spread = 1
  constructor(private readonly road: Road) {
    road.follow.add(this.dots.obj)
  }
  update(f: MomentsFrame): void {
    const amount = swarmNow(f.list, f.now, f.still)
    const pass = playing(f.list, 'pass', f.now)
    const leaving = pass && pass.m.dare === 'mosquito' ? pass : null
    const n = SwarmSystem.N
    this.dots.obj.visible = amount !== null || !!leaving
    if (amount === null && !leaving) {
      this.lag = 0
      this.spread = 1
      return
    }
    const fast = (f.cadence ?? 0) >= MOSQUITO_RPM
    const lagTo = leaving ? -3.2 - leaving.p.t * 4 : fast ? -3.2 : 0
    if (!f.still) {
      this.lag += (lagTo - this.lag) * Math.min(1, f.dt * 1.6)
      this.spread += ((leaving ? 2.5 : 1) - this.spread) * Math.min(1, f.dt)
    }
    const head = headLocal(f, this.road, S1)
    const t = f.still ? 0 : f.now / 1000
    const fade = leaving ? 1 - leaving.p.u : (amount ?? 1)
    for (let i = 0; i < n; i++) {
      const a = t * (5 + hash(i, 1) * 6) + i
      const b = t * (4 + hash(i, 2) * 5) + i * 2
      const r = (0.18 + hash(i, 3) * 0.3) * this.spread
      this.dots.set(
        i,
        head.x + Math.cos(a) * r + (f.still ? 0 : Math.sin(t * 37 + i) * 0.02),
        head.y + 0.05 + Math.sin(b) * r * 0.6,
        head.z + 0.05 + Math.sin(a * 1.3) * r + this.lag * (0.6 + hash(i, 4) * 0.4),
        '#15161a',
        0.95 * fade,
        0.035,
      )
    }
    this.dots.done()
  }
  dispose(): void {
    this.dots.obj.removeFromParent()
    disposeTree(this.dots.obj)
  }
}

/** One photographer: a coat, a head in a flat cap, arms up holding a camera with a flash bulb. */
function photographer(i: number): { g: THREE.Group; bulb: THREE.Mesh } {
  const g = new THREE.Group()
  const coat = mat(['#2b2f3a', '#3a3230', '#24343a'][i % 3]!, { rough: 0.8, flat: true })
  const skin = mat(['#d6a483', '#a8714c', '#f0c6a0'][i % 3]!, { rough: 0.7 })
  const ink = mat('#1d1f24', { rough: 0.5 })
  g.add(mesh(new THREE.CapsuleGeometry(0.2, 0.7, 4, 10), coat, [0, 0.62, 0]))
  g.add(sphere(0.13, skin, [0, 1.25, 0.02]))
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 14), ink, [0, 1.36, 0]))
  g.add(mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.1, 14), ink, [0, 1.41, 0]))
  for (const sx of [-1, 1]) g.add(rod(v(sx * 0.2, 1.0, 0), v(sx * 0.08, 1.2, 0.25), 0.045, coat))
  const cam = new THREE.Group()
  cam.add(mesh(new THREE.BoxGeometry(0.2, 0.13, 0.1), mat('#18191d', { rough: 0.4 })))
  cam.add(mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 12), mat('#2a2c31', { rough: 0.3 }), [0, 0, 0.1], [Math.PI / 2, 0, 0]))
  cam.add(mesh(new THREE.BoxGeometry(0.1, 0.06, 0.05), mat('#2a2c31'), [0.02, 0.12, 0]))
  cam.position.set(0, 1.25, 0.25)
  g.add(cam)
  const bulb = glowBall(0.09)
  bulb.position.set(0.02, 1.4, 0.3)
  g.add(bulb)
  return { g, bulb }
}

/**
 * The paparazzi: photographers along both verges ahead, turned to follow the rider, each flash single and spaced out
 * (paparazziNow), lighting the rider a moment with a small light. Under Reduce Motion they stand with cameras up.
 */
class PaparazziProp implements Prop {
  private readonly snappers: { g: THREE.Group; bulb: THREE.Mesh; z: number; x: number }[] = []
  constructor(
    private readonly road: Road,
    private readonly flash: Flash,
  ) {
    for (let i = 0; i < 4; i++) {
      const p = photographer(i)
      const x = i % 2 ? 2.5 : -2.5
      this.snappers.push({ ...p, z: 4 + i * 4, x })
      p.g.visible = false
      road.follow.add(p.g)
    }
  }
  update(p: Phase, f: MomentsFrame): void {
    const pz = paparazziNow(f.list, f.now, f.still)
    // they step up out of the verge as the warning ends
    const up = f.still ? 1 : p.phase === 'warn' ? smooth((p.u - 0.6) / 0.4) : 1
    for (let i = 0; i < this.snappers.length; i++) {
      const s = this.snappers[i]!
      if (!f.still) {
        s.z -= f.speedMps * f.dt * 0.6
        if (s.z < -4) s.z += 16
      }
      s.g.visible = up > 0.01
      s.g.position.set(s.x, -1.6 * (1 - up), s.z)
      s.g.rotation.y = Math.atan2(-s.x, 0.4 - s.z)
      const k = pz && pz.who % this.snappers.length === i ? pz.flash : 0
      s.bulb.visible = k > 0.01
      ;(s.bulb.material as THREE.MeshBasicMaterial).opacity = k
      if (k > 0.01) this.flash.light(s.bulb.getWorldPosition(S1), k * 0.6, '#ffffff')
    }
  }
  dispose(): void {
    for (const s of this.snappers) {
      s.g.removeFromParent()
      disposeTree(s.g)
    }
  }
}

/**
 * The watchers' thunderstorm (stormNow): dark clouds over the whole road, rain falling round the rider, and at each
 * strike a bolt down onto the helmet with one small flash, sparks and smoke. `dim` darkens the scene's light. Under
 * Reduce Motion the rain hangs still and each strike is a still bolt symbol over the rider while it's ridden.
 */
class StormSystem {
  private static readonly DROPS = 280
  private sky: THREE.Group | null = null
  private readonly rain = new Particles(StormSystem.DROPS * 2, false)
  private readonly drops = new Float32Array(StormSystem.DROPS * 3)
  private readonly bolt = new BoltMesh(77)
  private readonly symbol = boltSymbol()
  private readonly glow = glowBall(0.07)
  private readonly sparks: Burst
  private readonly smoke: Burst
  private struck = -1
  /** How dark the storm makes the scene now, 0 to 1. */
  dim = 0
  constructor(
    private readonly road: Road,
    private readonly flash: Flash,
  ) {
    road.follow.add(this.rain.obj, this.bolt.g, this.symbol, this.glow)
    for (let i = 0; i < StormSystem.DROPS; i++) {
      this.drops[i * 3] = -9 + hash(i, 1) * 19
      this.drops[i * 3 + 1] = hash(i, 2) * 9
      this.drops[i * 3 + 2] = -8 + hash(i, 3) * 30
    }
    this.sparks = new Burst(road.follow, 30, true, -6)
    this.smoke = new Burst(road.follow, 24, false, 0.5, 1.2)
  }
  private build(): void {
    const g = new THREE.Group()
    const mats = ['#3a404d', '#2f3440', '#4a5160'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }))
    for (let i = 0; i < 26; i++) {
      const o = new THREE.Mesh(new THREE.IcosahedronGeometry(3 + hash(i, 4) * 3, 1), mats[i % 3]!)
      o.position.set(-30 + hash(i, 5) * 60, (hash(i, 6) - 0.5) * 1.2, -10 + hash(i, 7) * 80)
      o.scale.set(1.4, 0.45, 1)
      g.add(o)
    }
    this.sky = g
    this.road.follow.add(g)
  }
  update(f: MomentsFrame): void {
    const st = stormNow(f.list, f.now, f.still)
    const amount = st?.amount ?? 0
    this.dim = amount
    if (amount > 0.01 && !this.sky) this.build()
    if (this.sky) {
      this.sky.visible = amount > 0.01
      this.sky.position.set(0, 22 + (12 - 22) * amount, 0)
      if (amount <= 0.01) {
        this.sky.removeFromParent()
        disposeTree(this.sky)
        this.sky = null
      }
    }
    // the rain, falling a little slanted, the road going by under it
    this.rain.obj.visible = amount > 0.01
    for (let i = 0; i < StormSystem.DROPS; i++) {
      let x = this.drops[i * 3]!
      let y = this.drops[i * 3 + 1]!
      let z = this.drops[i * 3 + 2]!
      if (!f.still && amount > 0) {
        y -= 15 * f.dt
        z -= f.speedMps * f.dt * 0.6
        x += 0.8 * f.dt
        if (y < 0) {
          y += 9
          x = -9 + hash(i, Math.floor(f.now / 997)) * 19
          z = -8 + hash(i + 1, Math.floor(f.now / 991)) * 30
        }
        this.drops[i * 3] = x
        this.drops[i * 3 + 1] = y
        this.drops[i * 3 + 2] = z
      }
      // a streak: the drop and a fainter one just above it
      this.rain.set(i * 2, x, y, z, '#dfe8f4', 0.85 * amount, 0.065)
      this.rain.set(i * 2 + 1, x - 0.02, y + 0.2, z, '#c8d4e4', 0.5 * amount, 0.05)
    }
    this.rain.done()
    // a strike onto the helmet: one small flash, sparks, the helmet smoking
    const head = headLocal(f, this.road, S2)
    const top = S3.copy(head).add(S1.set(0, 0.17, 0))
    const strike = st?.strike ?? null
    // Reduce Motion: a still bolt symbol over them while the storm's bolts come
    this.symbol.visible = f.still && amount > 0.01 && playing(f.list, 'storm', f.now)?.p.phase === 'hold'
    if (this.symbol.visible) this.symbol.position.copy(top).add(S1.set(0, 0.45, 0))
    if (strike && !f.still) {
      const t = strike.e / 1000
      this.bolt.set(S4.set(top.x + 1.2, top.y + 9, top.z + 3), top, clamp01(t / 0.07), 1 - smooth((t - 0.3) / 0.3))
      const k = strike.e < FLASH_MS ? flashNow(f.list, f.now) : 0
      this.glow.visible = k > 0.01
      this.glow.position.copy(top)
      ;(this.glow.material as THREE.MeshBasicMaterial).opacity = k * 0.6
      if (k > 0) this.flash.light(toWorld(this.road, top, S1), k)
      if (this.struck !== strike.index) {
        this.struck = strike.index
        for (let i = 0; i < 26; i++) {
          const a = hash(i, 11) * TAU
          this.sparks.emit(top.x, top.y, top.z, Math.cos(a) * (1 + hash(i, 12) * 2), 0.8 + hash(i, 13) * 2.4, Math.sin(a) * (1 + hash(i, 12) * 2), 0.35 + hash(i, 14) * 0.35, 0.05, i % 3 ? '#cfe8ff' : '#ffffff')
        }
      }
    } else {
      this.bolt.hide()
      this.glow.visible = false
      if (!strike) this.struck = st ? this.struck : -1
    }
    const riding = !f.still && stormEffort(f.list, f.now)
    if (riding && riding.u < 0.8 && hash(Math.floor(f.now / 50), 5) < 0.5) this.smoke.emit(top.x, top.y + 0.02, top.z, 0, 0.35, -0.4, 1.2, 0.09, '#5a5d63')
    this.sparks.step(f.dt, f.speedMps * 0.3)
    this.smoke.step(f.dt, f.speedMps * 0.15, 0.4)
  }
  dispose(): void {
    if (this.sky) {
      this.sky.removeFromParent()
      disposeTree(this.sky)
    }
    for (const o of [this.rain.obj, this.symbol, this.glow]) {
      o.removeFromParent()
      disposeTree(o)
    }
    this.bolt.dispose()
    this.sparks.dispose()
    this.smoke.dispose()
  }
}

/**
 * The lightning rod: up off the rider's back, it takes the bolt (one small flash at its tip) and sends it straight back
 * up into the sky toward the sender's cloud. Under Reduce Motion the rod stands with a still bolt symbol by its tip.
 */
class RodProp implements Prop {
  private readonly g = new THREE.Group()
  private readonly down = new BoltMesh(31)
  private readonly up = new BoltMesh(57)
  private readonly symbol = boltSymbol()
  private readonly glow = glowBall(0.07)
  private readonly sparks: Burst
  private burst = { strike: false, reflect: false }
  /** This moment alone, for flashNow (made once, not every frame). */
  private only: Moment[] | null = null
  constructor(
    private readonly road: Road,
    private readonly flash: Flash,
  ) {
    const metal = mat('#c9ccd2', { metal: 0.45, rough: 0.3 })
    this.g.add(rod(v(0, 0, 0), v(0, 1.05, 0), 0.022, metal, 0.014))
    this.g.add(sphere(0.06, mat('#d8dbe0', { metal: 0.45, rough: 0.25, emissive: '#334455', ei: 0.3 }), [0, 1.08, 0]))
    this.g.add(mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 12), metal, [0, 0.35, 0], [Math.PI / 2, 0, 0]))
    this.g.add(mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 12), metal, [0, 0.6, 0], [Math.PI / 2, 0, 0]))
    this.g.add(mesh(new THREE.BoxGeometry(0.1, 0.06, 0.03), mat('#2a2d33', { rough: 0.6 }), [0, 0.02, 0]))
    road.follow.add(this.g, this.down.g, this.up.g, this.symbol, this.glow)
    this.sparks = new Burst(road.follow, 36, true, -6)
  }
  update(p: Phase, f: MomentsFrame, m: Moment): void {
    backLocal(f, this.road, this.g.position)
    this.g.rotation.set(-0.25, 0, 0)
    // it springs up off the back (simply there under Reduce Motion)
    const pop = f.still ? 1 : easeOutBack(clamp01(((f.now - m.at) / 1000) / 0.25))
    this.g.scale.set(1, Math.max(0.01, pop), 1)
    this.g.updateMatrix()
    const tip = S2.set(0, 1.08, 0).applyMatrix4(this.g.matrix)
    this.symbol.visible = f.still
    if (f.still) {
      this.symbol.position.copy(tip).add(S1.set(0.25, 0.1, 0))
      this.down.hide()
      this.up.hide()
      this.glow.visible = false
      this.sparks.clear()
      return
    }
    if (p.phase === 'strike') {
      const t = p.t
      this.down.set(S3.set(tip.x + 0.6, tip.y + 9, tip.z + 2.5), tip, clamp01(t / 0.07), 1 - smooth((t - 0.35) / 0.25))
      this.up.hide()
      this.only ??= [m]
      const k = flashNow(this.only, f.now)
      this.glow.visible = k > 0.01
      this.glow.position.copy(tip)
      ;(this.glow.material as THREE.MeshBasicMaterial).opacity = k * 0.6
      if (k > 0) this.flash.light(toWorld(this.road, tip, S1), k)
      if (!this.burst.strike) {
        this.burst.strike = true
        for (let i = 0; i < 24; i++) {
          const a = hash(i, 1) * TAU
          this.sparks.emit(tip.x, tip.y, tip.z, Math.cos(a) * 1.8, 0.6 + hash(i, 2) * 2, Math.sin(a) * 1.8, 0.4, 0.05, '#cfe8ff')
        }
      }
    } else {
      // straight back up the way it came, zig-zagging out of the top of the view
      this.down.hide()
      this.glow.visible = false
      this.up.set(tip, S3.set(tip.x - 0.8, tip.y + 12, tip.z + 3), clamp01(p.t / 0.12), 1 - smooth((p.t - 0.5) / 0.5))
      if (!this.burst.reflect) {
        this.burst.reflect = true
        for (let i = 0; i < 12; i++) this.sparks.emit(tip.x, tip.y, tip.z, (hash(i, 3) - 0.5) * 2, hash(i, 4) * 2, (hash(i, 5) - 0.5) * 2, 0.3, 0.04, '#fff1a0')
      }
    }
    this.sparks.step(f.dt, f.speedMps * 0.3)
  }
  dispose(): void {
    for (const o of [this.g, this.symbol, this.glow]) {
      o.removeFromParent()
      disposeTree(o)
    }
    this.down.dispose()
    this.up.dispose()
    this.sparks.dispose()
  }
}

/**
 * A dare's end. Ridden: coins dropping into the back pocket with a sparkle (a bolt's arcs grounding are ElectricSystem's,
 * Sir Loin hopping off HitchSystem's, the swarm scattering SwarmSystem's). Failed: the coins up out of the pocket to the
 * sender, and for a bolt a tiny rain cloud drizzling on the helmet. Under Reduce Motion the coins wait by the pocket (or
 * over it, failed) and the rain cloud holds still.
 */
class EndProp implements Prop {
  private readonly coins: Coins
  private rain: { g: THREE.Group; drops: Particles } | null = null
  constructor(
    private readonly road: Road,
    private readonly won: boolean,
    m: Moment,
  ) {
    this.coins = new Coins(road.world, 6)
    if (!won && m.dare === 'bolt') {
      const c = stormCloud(0.3, '#7c8494')
      const drops = new Particles(18, false)
      c.g.add(drops.obj)
      c.g.visible = false
      road.follow.add(c.g)
      this.rain = { g: c.g, drops }
    }
  }
  update(p: Phase, f: MomentsFrame): void {
    const r = f.rider
    const head = headLocal(f, this.road, S2)
    if (this.rain) {
      const k = f.still ? 1 : easeOutBack(p.t / 0.5)
      const g = this.rain.g
      g.visible = k > 0.01
      g.position.set(head.x, head.y + 0.75 + (f.still ? 0 : Math.sin(f.now / 500) * 0.03), head.z)
      g.scale.setScalar(Math.max(0.01, k))
      const d = this.rain.drops
      const t = f.still ? 0.3 : p.t
      for (let i = 0; i < d.n; i++) {
        const fall = ((t * 1.6 + hash(i, 1)) % 1) * 1.6
        d.set(i, (hash(i, 2) - 0.5) * 0.9, -0.3 - fall, (hash(i, 3) - 0.5) * 0.45, '#5f8fe0', k > 0.5 ? 0.85 : 0, 0.06)
      }
      d.done()
    }
    if (!r) return this.coins.hide()
    const pk = pocket(r, S3)
    if (this.won) this.coins.update(p.u, p.len, toWorld(this.road, S1.copy(head).add(S4.set(0, 1.1, 0.6)), S1), pk, f.still)
    else this.coins.update(p.u, p.len, pk, toWorld(this.road, S4.copy(head).add(S1.set(0.4, 1.6, 1.2)), S4), f.still)
  }
  dispose(): void {
    this.coins.dispose()
    if (this.rain) {
      this.rain.g.removeFromParent()
      disposeTree(this.rain.g)
    }
  }
}

/** The collector's sign, white with "PAID 50" in ink, on its own picture. */
function signTexture(text: string): THREE.CanvasTexture {
  return canvasTex(256, 96, (g) => {
    g.fillStyle = '#111d36'
    g.fillRect(0, 0, 256, 96)
    g.fillStyle = '#f4f2ea'
    g.fillRect(6, 6, 244, 84)
    g.fillStyle = '#111d36'
    g.font = '900 54px "Saira", "Arial Black", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 128, 52)
  })
}

/** The collector: a grey pig on two legs, in a dark waistcoat and bowler, a clipboard under one arm, a satchel. */
function collectorPig(): { root: THREE.Group; body: THREE.Group; head: THREE.Group; legs: THREE.Group[]; armR: THREE.Group; armL: THREE.Group; satchel: THREE.Object3D } {
  // grey, never pink: only Sir Loin is pink
  const skin = mat('#9a9da3', { rough: 0.8, flat: true })
  const shade = mat('#7c8087', { rough: 0.8, flat: true })
  const ink = mat('#1d1f24', { rough: 0.5 })
  const vest = mat('#2f4a3a', { rough: 0.7, flat: true, side: THREE.DoubleSide })
  const gold = mat('#f2c230', { metal: 0.45, rough: 0.3, emissive: '#5a3e08', ei: 0.5 })
  const leather = mat('#7a4e2a', { rough: 0.75 })
  const root = new THREE.Group()
  const body = new THREE.Group()
  body.position.y = 0.42
  root.add(body)
  body.add(sphere(1, skin, [0, 0.2, 0], [0.24, 0.27, 0.22]))
  body.add(mesh(new THREE.SphereGeometry(1, 16, 10, Math.PI * 0.12, Math.PI * 1.76, Math.PI * 0.3, Math.PI * 0.42), vest, [0, 0.2, 0], [0, Math.PI, 0], [0.252, 0.282, 0.232]))
  for (let i = 0; i < 3; i++) body.add(sphere(0.016, gold, [0, 0.3 - i * 0.07, 0.226], undefined, 6))
  const head = new THREE.Group()
  head.position.set(0, 0.52, 0.02)
  head.add(sphere(1, skin, [0, 0, 0], [0.19, 0.17, 0.17]))
  head.add(mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.07, 12), shade, [0, -0.03, 0.18], [Math.PI / 2, 0, 0]))
  for (const sx of [-1, 1]) {
    head.add(sphere(0.013, ink, [sx * 0.026, -0.03, 0.216], [1, 1.3, 0.5], 6))
    head.add(sphere(0.02, ink, [sx * 0.075, 0.05, 0.15], [1, 1.2, 0.6], 6))
    head.add(mesh(new THREE.ConeGeometry(0.055, 0.11, 3), shade, [sx * 0.11, 0.14, -0.02], [-0.3, 0, -sx * 0.5], [1, 1, 0.45]))
  }
  const hat = new THREE.Group()
  hat.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.015, 16), ink))
  hat.add(mesh(new THREE.SphereGeometry(0.085, 14, 8, 0, TAU, 0, Math.PI / 2), ink))
  hat.position.set(0, 0.15, -0.01)
  hat.rotation.z = 0.1
  head.add(hat)
  body.add(head)
  const arm = (sx: number) => {
    const a = new THREE.Group()
    a.position.set(sx * 0.21, 0.33, 0.02)
    a.add(mesh(new THREE.CapsuleGeometry(0.045, 0.16, 4, 8), skin, [0, -0.1, 0]))
    a.add(sphere(0.05, shade, [0, -0.2, 0], [1, 0.8, 1], 8))
    body.add(a)
    return a
  }
  const armR = arm(-1)
  const armL = arm(1)
  // the clipboard under the left arm
  const board = new THREE.Group()
  board.add(mesh(new THREE.BoxGeometry(0.02, 0.24, 0.18), mat('#9a6a3c', { rough: 0.8 })))
  board.add(mesh(new THREE.BoxGeometry(0.022, 0.2, 0.15), mat('#f4f2ea', { rough: 0.9 }), [0.002, -0.01, 0]))
  board.add(mesh(new THREE.BoxGeometry(0.03, 0.03, 0.06), mat('#b9bcc2', { metal: 0.4, rough: 0.35 }), [0, 0.12, 0]))
  board.position.set(0.03, -0.2, 0.05)
  board.rotation.set(0.2, 0, 0.15)
  armL.add(board)
  // the satchel on its hip, the strap across the chest
  const bag = new THREE.Group()
  bag.add(mesh(new THREE.BoxGeometry(0.08, 0.15, 0.17), leather))
  bag.add(mesh(new THREE.BoxGeometry(0.085, 0.06, 0.175), mat('#5e3a1e', { rough: 0.75 }), [0, 0.05, 0]))
  bag.position.set(-0.26, 0.08, 0)
  body.add(bag)
  const satchel = new THREE.Object3D()
  satchel.position.set(-0.26, 0.17, 0)
  body.add(satchel)
  const legs: THREE.Group[] = []
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group()
    leg.position.set(sx * 0.1, 0.42, 0)
    leg.add(mesh(new THREE.CapsuleGeometry(0.055, 0.22, 4, 8), skin, [0, -0.18, 0]))
    leg.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.05, 8), mat('#2b2522', { rough: 0.6 }), [0, -0.38, 0.01]))
    root.add(leg)
    legs.push(leg)
  }
  root.scale.setScalar(0.95)
  return { root, body, head, legs, armR, armL, satchel }
}

/**
 * The collector (collectorNow): trotting in from behind on the rider's right, holding up "PAID 50" while coins hop
 * from the back pocket into its satchel, then trotting off ahead. Under Reduce Motion it stands beside the rider with
 * the sign up.
 */
class CollectorProp implements Prop {
  private readonly pig = collectorPig()
  private readonly sign: THREE.Mesh
  private readonly stick: THREE.Mesh
  private readonly coins: Coins
  constructor(
    private readonly road: Road,
    m: Moment,
  ) {
    this.sign = mesh(new THREE.PlaneGeometry(0.62, 0.23), new THREE.MeshBasicMaterial({ map: signTexture(collectorSign(m.amount ?? 0)), transparent: true, fog: false }))
    this.stick = rod(v(0, 0, 0), v(0, 0.55, 0), 0.012, mat('#8a6238', { rough: 0.8 }))
    this.sign.visible = this.stick.visible = false
    road.follow.add(this.pig.root, this.sign, this.stick)
    this.coins = new Coins(road.world, 6)
  }
  update(p: Phase, f: MomentsFrame): void {
    const c = collectorNow(f.list, f.now)
    const pig = this.pig
    let z = -0.55
    let x = -0.85
    let raise = 1
    let rate = 0
    if (!f.still && c) {
      if (c.phase === 'in') {
        z = -6 + (5.45 * easeOut(c.u))
        raise = 0
        rate = 7
      } else if (c.phase === 'collect') {
        z = -0.55 + Math.sin(c.t * 3) * 0.06
        raise = smooth(c.t / 0.3)
      } else {
        z = -0.55 + 8.55 * c.u * c.u * c.u
        x = -0.85 - 0.5 * c.u
        raise = 1 - smooth(c.u / 0.3)
        rate = 8
      }
    }
    pig.root.position.set(x, 0, z)
    // trotting: legs swinging, a bob; held still, standing
    const t = f.now / 1000
    const step = rate > 0 ? Math.sin(t * rate * 2) : 0
    pig.legs[0]!.rotation.x = step * 0.7
    pig.legs[1]!.rotation.x = -step * 0.7
    pig.body.position.y = 0.42 + (rate > 0 ? Math.abs(step) * 0.03 : 0)
    pig.root.rotation.y = c?.phase === 'collect' || f.still ? 0.5 : 0
    pig.head.rotation.y = c?.phase === 'collect' ? 0.4 : 0
    pig.armR.rotation.set(-(0.2 + 2.7 * raise), 0, 0.3 - 0.4 * raise)
    pig.armL.rotation.set(-0.5, 0, -0.35)
    // the sign held high where the camera behind reads it, turned to face it
    this.sign.visible = this.stick.visible = raise > 0.05
    if (this.sign.visible) {
      const s = Math.max(0.01, f.still ? 1 : easeOutBack(raise))
      this.stick.position.set(x - 0.15, 0.95, z)
      this.stick.scale.set(1, s, 1)
      this.sign.position.set(x - 0.15, 0.95 + 0.55 * s + 0.1, z)
      this.sign.rotation.set(0, Math.PI, 0)
      this.sign.scale.set(1, s, 1)
    }
    // the coins, from the back pocket into the satchel while it collects
    const r = f.rider
    if (!r || (c?.phase !== 'collect' && !f.still)) {
      this.coins.hide()
      return
    }
    pig.root.updateMatrixWorld(true)
    const satchel = pig.satchel.getWorldPosition(S1)
    this.coins.update(c?.phase === 'collect' ? c.u : 1, p.len, pocket(r, S2), satchel, f.still)
  }
  dispose(): void {
    for (const o of [this.pig.root, this.sign, this.stick]) {
      o.removeFromParent()
      disposeTree(o)
    }
    this.coins.dispose()
  }
}

/**
 * The dares on the 3D road: per-moment props (`make`) and the systems that read the whole list each frame (`update`),
 * plus the one small light a strike or a camera's pop lights the rider with.
 */
export class DareProps implements Flash {
  private readonly electric: ElectricSystem
  private readonly wind: WindSystem
  private readonly wall: WallSystem
  private readonly hitch: HitchSystem
  private readonly swarm: SwarmSystem
  private readonly storm: StormSystem
  private readonly flashLight = new THREE.PointLight('#dfeeff', 0, FLASH_REACH_M, 2)
  private bright = 0
  constructor(private readonly road: Road) {
    road.follow.add(this.flashLight)
    this.electric = new ElectricSystem(road)
    this.wind = new WindSystem(road)
    this.wall = new WallSystem(road)
    this.hitch = new HitchSystem(road)
    this.swarm = new SwarmSystem(road)
    this.storm = new StormSystem(road, this)
  }

  /** How dark the watchers' storm makes the scene, 0 to 1 (the layer dims its light by it). */
  get dim(): number {
    return this.storm.dim
  }

  /** Before the moments' props: the light starts the frame off, and the umbrella has to say it's open again. */
  begin(): void {
    this.bright = 0
    this.flashLight.intensity = 0
    this.wind.umbrella = 0
  }

  /** The strike's light, at `at` (the scene): whoever's brightest this frame has it. */
  light(at: V3, k: number, colour = '#dfeeff'): void {
    if (k <= this.bright) return
    this.bright = k
    this.road.follow.worldToLocal(this.flashLight.position.copy(at))
    this.flashLight.color.set(colour)
    this.flashLight.intensity = FLASH_INTENSITY * k
  }

  /** After the moments' props: the systems, from the whole list. */
  update(f: MomentsFrame): void {
    this.electric.update(f)
    this.wind.update(f)
    this.wall.update(f)
    this.hitch.update(f)
    this.swarm.update(f)
    this.storm.update(f)
  }

  /** A dare moment's props, or null for what's only the systems', the rig's or the sky's. */
  make(m: Moment): Prop | null {
    const seed = Math.floor(hash(m.at % 100_000, m.id.length) * 9999)
    switch (m.kind) {
      case 'bolt':
        return new BoltProp(this.road, this, seed)
      case 'headwind':
        return new HeadwindProp(this.road)
      case 'tailwind':
        return new TailwindProp(this.road)
      case 'umbrella':
        return new UmbrellaProp(this.road, this.wind)
      case 'paparazzi':
        return new PaparazziProp(this.road, this)
      case 'rod':
        return new RodProp(this.road, this)
      case 'pass':
        return new EndProp(this.road, true, m)
      case 'fail':
        return new EndProp(this.road, false, m)
      case 'collector':
        return new CollectorProp(this.road, m)
      // the wall, the hitch, the swarm and the storm are systems; a double dare and the reactions are the sky's and the rig's
      default:
        return null
    }
  }

  dispose(): void {
    this.flashLight.removeFromParent()
    this.flashLight.dispose()
    this.electric.dispose()
    this.wind.dispose()
    this.wall.dispose()
    this.hitch.dispose()
    this.swarm.dispose()
    this.storm.dispose()
  }
}
