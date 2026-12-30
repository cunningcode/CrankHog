import * as THREE from 'three'
import { wool } from './materials'
import { clamp, mix, vec } from './shape'

// The Spartan's cape: a small cloth that hangs from his shoulders, lies on his back, and streams in the wind he makes.
// It's worked out in the rider's own frame, so turning, climbing and the map's scale never throw it about.

/** Squares across and down; its length, and its width at the shoulders and hem, m. */
const ACROSS = 14
const DOWN = 20
const LENGTH = 1
const WIDE = [0.62, 0.86] as const
/** Where it's pinned, on the male body, m: over the left collarbone, round the neck's back, and over the right shoulder. */
export const PINS: readonly (readonly [number, number, number])[] = [
  [0.1, 1.44, 0.06],
  [0.135, 1.5, 0],
  [0.15, 1.51, -0.07],
  [0.1, 1.49, -0.14],
  [0, 1.47, -0.16],
  [-0.1, 1.47, -0.14],
  [-0.14, 1.49, -0.08],
]
/** The body as it feels it: from joint to joint, this thick, m. */
const BODY: readonly [string, string, number][] = [
  ['pelvis', 'spine_02', 0.138],
  ['spine_02', 'spine_03', 0.142],
  ['spine_03', 'neck_01', 0.115],
  ['upperarm_l', 'upperarm_r', 0.1],
  ['thigh_l', 'thigh_r', 0.15],
  ['thigh_l', 'calf_l', 0.112],
  ['thigh_r', 'calf_r', 0.112],
  ['calf_l', 'foot_l', 0.1],
  ['calf_r', 'foot_r', 0.1],
  ['upperarm_l', 'lowerarm_l', 0.085],
  ['upperarm_r', 'lowerarm_r', 0.085],
]
/** The cloth's own clock, s a step, and the most steps one frame takes. */
const STEP = 1 / 90
const MOST = 3
/** Steps to settle from hanging straight, or after the rider is somewhere else altogether. */
const SETTLE = 150
/** A pin further off than this from one frame to the next isn't riding, it's a new pose, m. */
const JUMP = 0.12
const GRAVITY = 9.8

export class Cape {
  readonly mesh: THREE.Mesh
  /** Laid flat over it (the shield on his back): the cape goes under, never through. */
  over: { disc: THREE.Object3D; r: number } | null = null
  /** On a device that can't keep up (ShadowPace has stepped down): one step a frame at most, so it moves slower but costs less. */
  light = false
  private readonly n = (ACROSS + 1) * (DOWN + 1)
  private readonly p = new Float32Array(this.n * 3)
  private readonly was = new Float32Array(this.n * 3)
  /** Corner, corner, length, how firmly. */
  private readonly ties: [number, number, number, number][] = []
  private readonly held: Float32Array
  private readonly ends = new Float32Array(BODY.length * 6)
  private hung = false
  private owed = 0
  private clock = 0
  private readonly joints: THREE.Object3D[]

  /** `pins` move with the shoulders; `root` is the rider's own frame, which the cape is drawn in. */
  constructor(
    private readonly root: THREE.Object3D,
    private readonly pins: readonly THREE.Object3D[],
    bone: (name: string) => THREE.Object3D,
    colour: string,
  ) {
    this.joints = BODY.flatMap(([a, b]) => [bone(a), bone(b)])
    this.held = new Float32Array(pins.length * 3)
    const at = (i: number, j: number) => j * (ACROSS + 1) + i
    const down = LENGTH / DOWN
    for (let j = 0; j <= DOWN; j++) {
      const across = mix(WIDE[0], WIDE[1], j / DOWN) / ACROSS
      for (let i = 0; i <= ACROSS; i++) {
        if (i < ACROSS && j > 0) this.ties.push([at(i, j), at(i + 1, j), across, 1])
        if (j < DOWN) this.ties.push([at(i, j), at(i, j + 1), down, 1])
        if (i < ACROSS && j < DOWN) {
          const slant = Math.hypot(across, down)
          this.ties.push([at(i, j), at(i + 1, j + 1), slant, 0.4], [at(i + 1, j), at(i, j + 1), slant, 0.4])
        }
        if (j < DOWN - 1) this.ties.push([at(i, j), at(i, j + 2), down * 2, 0.25])
      }
    }
    const g = new THREE.PlaneGeometry(1, 1, ACROSS, DOWN)
    const uv = g.getAttribute('uv')
    for (let k = 0; k < this.n; k++) uv.setXY(k, (k % (ACROSS + 1)) / ACROSS, Math.floor(k / (ACROSS + 1)) / DOWN)
    this.mesh = new THREE.Mesh(g, wool(colour, 1))
    this.mesh.frustumCulled = false
    root.add(this.mesh)
  }

  /**
   * Moves on `dt` s with the wind of `speedMps`. `calm` (Reduce Motion) hangs it steady, with nothing fluttering. With no
   * time gone it only settles where it hasn't yet.
   */
  step(dt: number, speedMps: number, calm: boolean): void {
    this.root.updateWorldMatrix(true, false)
    const jumped = this.feel()
    if (!this.hung || jumped) {
      this.hang()
      this.run(SETTLE, speedMps, true)
      this.hung = true
    } else {
      this.owed = Math.min(this.owed + dt, (this.light ? 1 : MOST) * STEP)
      const steps = Math.floor(this.owed / STEP)
      if (!steps && dt <= 0) return
      this.owed -= steps * STEP
      this.run(steps, speedMps, calm)
    }
    const at = this.mesh.geometry.getAttribute('position')
    ;(at.array as Float32Array).set(this.p)
    at.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }

  /** Reads where the pins and the body are now; true when the rider is in another pose altogether. */
  private feel(): boolean {
    let jumped = false
    this.pins.forEach((pin, i) => {
      pin.getWorldPosition(_v)
      this.root.worldToLocal(_v)
      const k = i * 3
      if (Math.hypot(_v.x - this.held[k]!, _v.y - this.held[k + 1]!, _v.z - this.held[k + 2]!) > JUMP) jumped = true
      _v.toArray(this.held, k)
    })
    this.joints.forEach((joint, i) => this.root.worldToLocal(joint.getWorldPosition(_v)).toArray(this.ends, i * 3))
    const { p } = this
    for (let i = 0; i <= ACROSS; i++) {
      // a smooth curve through the pins
      const f = (i / ACROSS) * (this.pins.length - 1)
      const k = Math.min(Math.floor(f), this.pins.length - 2)
      const t = f - k
      const pin = (q: number, a: number) => this.held[clamp(q, 0, this.pins.length - 1) * 3 + a]!
      for (let a = 0; a < 3; a++) {
        const [p0, p1, p2, p3] = [pin(k - 1, a), pin(k, a), pin(k + 1, a), pin(k + 2, a)]
        p[i * 3 + a] = 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
        this.was[i * 3 + a] = p[i * 3 + a]!
      }
    }
    return jumped
  }

  /** Straight down his back from the pins, in light folds, for it to settle from. */
  private hang(): void {
    const { p, was, ends } = this
    // from the neck to the hips (BODY's third end and first)
    const down = _v.set(ends[0]! - ends[15]!, ends[1]! - ends[16]!, ends[2]! - ends[17]!).normalize()
    for (let j = 1; j <= DOWN; j++)
      for (let i = 0; i <= ACROSS; i++) {
        const t = j / DOWN
        const s = i / ACROSS
        const k = (j * (ACROSS + 1) + i) * 3
        p[k] = p[i * 3]! + down.x * t * LENGTH + Math.sin(s * 40) * 0.012 * t
        p[k + 1] = p[i * 3 + 1]! + down.y * t * LENGTH
        p[k + 2] = p[i * 3 + 2]! + down.z * t * LENGTH - 0.03 + Math.cos(s * 47) * 0.012 * t
      }
    was.set(p)
  }

  private run(steps: number, speedMps: number, calm: boolean): void {
    const { p, was, ends, n } = this
    const first = ACROSS + 1
    // the wind he rides into, and a breath of it standing still
    const wind = -Math.min(1, speedMps / 9) * 9 - 0.6
    const disc = this.over
    if (disc) {
      disc.disc.updateWorldMatrix(true, false)
      _out.copy(this.root.matrixWorld).invert().multiply(disc.disc.matrixWorld)
      _in.copy(_out).invert()
    }
    for (let s = 0; s < steps; s++) {
      if (!calm) this.clock += STEP
      const t = this.clock
      const gust = 1 + 0.25 * Math.sin(t * 1.7) + 0.15 * Math.sin(t * 4.3)
      for (let k = first; k < n; k++) {
        const q = k * 3
        const [x, y, z] = [p[q]!, p[q + 1]!, p[q + 2]!]
        const flap = 1 + 0.6 * Math.sin(x * 14 + y * 9 + t * 6)
        const ax = 0.12 * wind * Math.sin(y * 7 + z * 5 + t * 5)
        const ay = -GRAVITY - 0.12 * wind * flap
        const az = wind * gust * flap
        p[q] = x + (x - was[q]!) * 0.965 + ax * STEP * STEP
        p[q + 1] = y + (y - was[q + 1]!) * 0.965 + ay * STEP * STEP
        p[q + 2] = z + (z - was[q + 2]!) * 0.965 + az * STEP * STEP
        was[q] = x
        was[q + 1] = y
        was[q + 2] = z
      }
      for (let pass = 0; pass < 5; pass++) {
        for (const [a, b, long, firm] of this.ties) {
          const [i, j] = [a * 3, b * 3]
          const [dx, dy, dz] = [p[j]! - p[i]!, p[j + 1]! - p[i + 1]!, p[j + 2]! - p[i + 2]!]
          const l = Math.hypot(dx, dy, dz)
          if (l < 1e-6) continue
          const f = ((l - long) / l) * 0.5 * firm
          // the top row is held, so what's tied to it gives twice as much
          const [fa, fb] = [a < first ? 0 : b < first ? 2 * f : f, b < first ? 0 : a < first ? 2 * f : f]
          p[i] = p[i]! + dx * fa
          p[i + 1] = p[i + 1]! + dy * fa
          p[i + 2] = p[i + 2]! + dz * fa
          p[j] = p[j]! - dx * fb
          p[j + 1] = p[j + 1]! - dy * fb
          p[j + 2] = p[j + 2]! - dz * fb
        }
        if (pass % 2) continue
        for (let k = first; k < n; k++) {
          const q = k * 3
          for (let c = 0; c < BODY.length; c++) {
            const e = c * 6
            const [ax, ay, az] = [ends[e]!, ends[e + 1]!, ends[e + 2]!]
            const [bx, by, bz] = [ends[e + 3]! - ax, ends[e + 4]! - ay, ends[e + 5]! - az]
            const [px, py, pz] = [p[q]! - ax, p[q + 1]! - ay, p[q + 2]! - az]
            const u = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1))
            const [nx, ny, nz] = [px - bx * u, py - by * u, pz - bz * u]
            const l = Math.hypot(nx, ny, nz)
            const r = BODY[c]![2]
            if (l >= r) continue
            const f = (r - l) / Math.max(l, 1e-5)
            p[q] = p[q]! + nx * f
            p[q + 1] = p[q + 1]! + ny * f
            p[q + 2] = p[q + 2]! + nz * f
            // it drags where it lies on him
            for (let a = 0; a < 3; a++) was[q + a] = mix(was[q + a]!, p[q + a]!, 0.4)
          }
          if (disc) {
            _v.fromArray(p, q).applyMatrix4(_in)
            if (_v.z > -0.012 && _v.z < 0.3 && Math.hypot(_v.x, _v.y) < disc.r) {
              _v.z = -0.012
              _v.applyMatrix4(_out).toArray(p, q)
            }
          }
          if (p[q + 1]! < 0.03) p[q + 1] = 0.03
        }
      }
    }
  }
}

const _v = vec()
const _in = new THREE.Matrix4()
const _out = new THREE.Matrix4()
