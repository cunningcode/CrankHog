import * as THREE from 'three'
import type { LeanBody } from '../lean'
import { ARM, sounding } from './body'
import { engraving, scroll } from './materials'
import { joined, plate, Sewing, type Pull } from './sewing'
import { bump, clamp, ease, mix, squircle, vec, within, type Place } from './shape'

// The Spartan's plates and strips, all standing on his own body: the muscled breastplate and its belt, the studded
// strips at the hip and shoulder, forearm guards, greaves and sandals.

const { abs, atan2, cos, hypot, sin, sqrt, PI } = Math

/** What each finished piece is made of. */
export type Stuff = 'bronze' | 'breast' | 'trim' | 'belt' | 'hide' | 'strap' | 'tunic'
export type Pieces = Partial<Record<Stuff, THREE.BufferGeometry>>

/** The left leg's joints (the right mirrors x), m. */
export interface Leg {
  knee: THREE.Vector3
  ankle: THREE.Vector3
}

/** The scrolls under the collar, on the breastplate's front. */
export const chestArt = () =>
  engraving('chest', (g) => {
    for (const m of [1, -1]) {
      const at = (x: number, y: number): [number, number] => [512 + x * m * 2400, 1024 - (y - 1) * 1900]
      scroll(g, ...at(0.095, 1.405), 74, m > 0 ? 2 : 1.1, m, 6)
      scroll(g, ...at(0.045, 1.425), 40, m > 0 ? 3 : 0, -m, 5)
    }
  })
const chestGuv = (p: Place): [number, number] => [0.5 + p.x * 2.34, (p.y - 1) * 1.855]

/** A running row of scrolls, for the belt. */
export const beltArt = () =>
  engraving('belt', (g) => {
    for (let x = 64; x < 1024; x += 128) scroll(g, x, 512, 150, 0, x % 256 === 64 ? 1 : -1, 16)
  })

/** The front of the chest, 0 to 1. */
const front = (p: Place) => ease(-0.035, 0.02, p.z)

/** The muscles beaten into the breastplate, m out from it: pecs, four rows of the belly, the ribs' ends, and a spine between shoulder blades. */
function chest(p: Place): number {
  const x = abs(p.x)
  const f = front(p)
  const b = 1 - ease(-0.09, -0.05, p.z)
  let h = 0
  if (f > 0) {
    const pec = squircle((x - 0.073) / 0.07, (p.y - 1.375 + (x - 0.07) * 0.12) / 0.062, 2.6)
    h += 0.0165 * Math.pow(clamp(1 - Math.pow(pec, 3.2)), 0.6)
    for (const [y, tall, wide, deep] of [
      [1.272, 0.026, 0.031, 0.009],
      [1.214, 0.027, 0.031, 0.0095],
      [1.155, 0.028, 0.03, 0.009],
      [1.092, 0.031, 0.027, 0.006],
    ] as const) {
      const block = squircle((x - 0.004 - wide) / wide, (p.y - y - x * 0.12) / tall, 3.5)
      h += deep * Math.pow(clamp(1 - Math.pow(block, 3)), 0.6)
    }
    for (const y of [1.285, 1.25, 1.215]) h += 0.006 * bump(x - 0.108 - (1.25 - y) * 0.15, 0.02) * bump(p.y - y + (x - 0.1) * 0.5, 0.013)
    h += 0.006 * bump(x - 0.1, 0.03) * bump(p.y - 1.13, 0.05)
    h *= f
  }
  if (b > 0) h += b * (0.009 * bump(x - 0.075, 0.045) * bump(p.y - 1.37, 0.055) + 0.005 * bump(x - 0.05, 0.03) * bump(p.y - 1.17, 0.09) - 0.007 * bump(p.x, 0.013))
  return h
}

/** Round the shin from its front, rad. */
const round = (leg: Leg) => (p: Place) => {
  const t = clamp((p.y - leg.ankle.y) / (leg.knee.y - leg.ankle.y))
  return atan2(abs(p.x) - mix(leg.ankle.x, leg.knee.x, t), p.z - mix(leg.ankle.z, leg.knee.z, t))
}

/** The hips' own shape under the skirt: how far out from its middle it is, all the way round and down, m. */
function hips(body: LeanBody) {
  const N = 48
  const TOP = 1.03
  const STEP = 0.05
  const middle = -0.03
  const sound = sounding(body, 'drape', (p) => p.y < 1.25 && p.y > 0.55 && abs(p.x) < 0.35)
  const rows: number[][] = []
  for (let j = 0; j < 8; j++) {
    let r = Array.from({ length: N }, (_, i) => sound(vec(0, TOP - j * STEP, middle), vec(sin((i / N) * 2 * PI), 0, cos((i / N) * 2 * PI)), 0.09))
    // cloth spans the hollows, and never falls back in under the hips
    for (let k = 0; k < 6; k++) r = r.map((x, i) => Math.max(x, (r[(i + 1) % N]! + r[(i + N - 1) % N]!) / 2))
    const above = rows[j - 1]
    rows.push(above ? r.map((x, i) => Math.max(x, above[i]! - 0.004)) : r)
  }
  const far = (a: number, y: number) => {
    const f = within(a / (2 * PI)) * N
    const [i, t] = [Math.floor(f) % N, f - Math.floor(f)]
    const q = clamp((TOP - y) / STEP, 0, rows.length - 1.001)
    const j = Math.floor(q)
    const row = (k: number) => mix(rows[k]![i]!, rows[k]![(i + 1) % N]!, t)
    return mix(row(j), row(j + 1), q - j)
  }
  /** The place `out` off the hips at angle `a` (0 the front) and height `y`. */
  const around = (a: number, y: number, out: number) => {
    const r = far(a, y) + out
    return vec(sin(a) * r, y, middle + cos(a) * r)
  }
  return { around, far }
}

/** What the cuirass brings: the breastplate, belt, strips at hip and shoulder, and the forearm guards. */
export function cuirassPieces(body: LeanBody, coarse: LeanBody, names: readonly string[]): Pieces {
  const bone = (n: string) => names.indexOf(n)
  const sided = (l: string) => (p: Place) => bone(`${l}_${p.x > 0 ? 'l' : 'r'}`)
  const neck = (p: Place) => 1.528 - p.z * 0.45 + 0.03 * ease(0.05, 0.11, abs(p.x)) - p.y

  const breast = plate(body, {
    hems: [neck, (p) => Math.max(1.462 - p.y, hypot(p.x, p.z + 0.06) - 0.092), (p) => 0.168 + Math.max(0, 1.4 - p.y) * 2.2 - abs(p.x) + 0.012 * (1 - bump(p.y - 1.41, 0.04)), (p) => p.y - 1.03],
    off: (d, p) => 0.0085 + chest(p) + 0.004 * ease(0.011, 0.008, d),
    lip: 0.008,
    relief: chest,
    guv: (p) => (front(p) > 0.5 ? chestGuv(p) : [-9, -9]),
  })
  const dip = (p: Place) => 0.022 * bump(p.x, 0.07) * front(p)
  const belt = plate(body, {
    hems: [(p) => p.y - 1 + dip(p), (p) => 1.062 - dip(p) - p.y, (p) => 0.3 - abs(p.x)],
    off: (d) => 0.019 + 0.004 * ease(0.01, 0.007, d),
    lip: 0.008,
    guv: (p) => [atan2(p.x, p.z + 0.03) * 1.1, (p.y - 1) * 8],
  })
  const ridge = (p: Place) => 0.004 * bump(p.z - ARM.z, 0.012)
  const guards = plate(body, {
    hems: [(p) => abs(p.x) - 0.51, (p) => 0.675 - abs(p.x), (p) => p.y - 1.2],
    from: 'skin',
    off: (d, p) => 0.006 + ridge(p) + 0.0035 * ease(0.012, 0.009, d),
    lip: 0.005,
    relief: ridge,
    bone: sided('lowerarm'),
  })

  const [hide, scales, studs] = [new Sewing(), new Sewing(), new Sewing()]
  /** Bright along a scale's sides and foot, dark just inside them. */
  const worn = (u: number, t: number) => (abs(u) > 0.7 || t > 0.93 ? -0.7 : abs(u) > 0.35 ? 0.35 : 0)
  const unworn = () => 0
  /** How wide a strip still is `left` m from its rounded foot, as a share. */
  const foot = (left: number, wide: number) => (left < wide / 2 ? sqrt(Math.max(0.03, 1 - (1 - left / (wide / 2)) ** 2)) : 1)

  // ---- strips at the hip: two rows of leather, the outer one plated ----
  const { around, far } = hips(coarse)
  /** The thighs lift the strips in front as they come up; those behind stay on the saddle with the hips. */
  const pull = (a: number, y: number): Pull => {
    const k = ease(1, 0.82, y) * mix(0.3, 0.92, ease(0.15, 0.7, 0.5 + 0.5 * cos(a)))
    const left = 0.5 + 0.5 * clamp(sin(a) / 0.35, -1, 1)
    return [
      [bone('pelvis'), 1 - k + 1e-4],
      [bone('thigh_l'), k * left],
      [bone('thigh_r'), k * (1 - left)],
    ]
  }
  const strip = (to: Sewing, a: number, top: number, end: number, wide: number, out: number, thick: number, tone: (u: number, t: number) => number, studded: boolean) => {
    const r = far(a, top) + out
    const rows: number[][] = []
    for (let j = 0; j <= 7; j++) {
      const t = j / 7
      const y = mix(top, end, t)
      rows.push(
        [-1, -0.5, 0, 0.5, 1].map((u) => {
          const aa = a + (u * wide * 0.5 * foot((top - end) * (1 - t), wide)) / r
          return to.corner(around(aa, y, out + thick * (1 - 0.35 * u * u) + 0.018 * t), tone(u, t), pull(aa, y))
        }),
      )
    }
    to.weave(rows)
    if (!studded) return
    for (const t of [0.42, 0.86]) {
      const y = mix(top, end, t)
      studs.stud(around(a, y, out + thick + 0.018 * t), vec(sin(a), 0.1, cos(a)).normalize(), 0.008, pull(a, y))
    }
  }
  const ROUND = 22
  for (let i = 0; i < ROUND; i++) {
    const [a, between] = [((i + 0.5) / ROUND) * 2 * PI, (i / ROUND) * 2 * PI]
    strip(hide, between, 1, 0.765, 0.05, 0.009, 0.002, unworn, true)
    strip(hide, a, 1.02, 0.8, 0.052, 0.014, 0.002, unworn, false)
    strip(scales, a, 1.02, 0.808, 0.041, 0.018, 0.004, worn, true)
  }

  // ---- strips over the shoulders ----
  const arm = sounding(coarse, 'skin', (p) => abs(p.x) > 0.12 && abs(p.x) < 0.42 && p.y > 1.3)
  const [from, to] = [0.165, 0.275]
  for (const s of [1, -1]) {
    const [upper, collar] = [bone(s > 0 ? 'upperarm_l' : 'upperarm_r'), bone(s > 0 ? 'clavicle_l' : 'clavicle_r')]
    // the arm's own shape there, felt once and read between
    const [AROUND, ALONG] = [28, 6]
    const felt = Array.from({ length: ALONG + 1 }, (_, j) => Array.from({ length: AROUND + 1 }, (_, i) => arm(vec(s * mix(from, to, j / ALONG), ARM.y, ARM.z), vec(0, cos((i / AROUND - 0.5) * 5), sin((i / AROUND - 0.5) * 5)), 0.055)))
    const thick = (a: number, t: number) => {
      const f = clamp((a / 5 + 0.5) * AROUND, 0, AROUND - 0.001)
      const row = felt[Math.round(t * ALONG)]!
      return mix(row[Math.floor(f)]!, row[Math.floor(f) + 1]!, f % 1)
    }
    const over = (a: number, t: number, out: number) => vec(s * mix(from, to, t), ARM.y + cos(a) * (thick(a, t) + out), ARM.z + sin(a) * (thick(a, t) + out))
    for (let i = 0; i < 9; i++) {
      const middle = ((i - 4) / 4) * 1.95
      const put = (sew: Sewing, wide: number, out: number, tone: (u: number, t: number) => number) => {
        const rows: number[][] = []
        for (let j = 0; j <= ALONG; j++) {
          const t = j / ALONG
          const free = ease(0, 0.5, t)
          rows.push([-1, -0.5, 0, 0.5, 1].map((u) => sew.corner(over(middle + (u * wide * 0.5 * foot((1 - t) * (to - from), wide)) / 0.062, t, out + 0.012 * t), tone(u, t), [[upper, 0.35 + 0.65 * free], [collar, 0.65 * (1 - free) + 1e-4]])))
        }
        sew.weave(rows)
      }
      put(hide, 0.031, 0.008, unworn)
      put(scales, 0.023, 0.012, worn)
      studs.stud(over(middle, 0.84, 0.024), vec(0, cos(middle), sin(middle)), 0.006, [[upper, 1]])
    }
  }

  // ---- the discs at the collar, where the cape is pinned ----
  const breastbone = sounding(coarse, 'drape', (p) => p.y > 0.98 && p.y < 1.54 && abs(p.x) < 0.24)
  const disc = (x: number, y: number, r: number, off: number, tip: number, turn: number) => {
    const g = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tip, turn, 0)).setPosition(x, y, breastbone(vec(x, y, -0.04), vec(0, 0, 1), 0.1) - 0.04 + off)
    const rows = [
      [0.02, 0.006],
      [0.35, 0.0055],
      [0.5, 0.003],
      [0.72, 0.003],
      [0.8, 0.007],
      [0.93, 0.007],
      [1, 0],
    ].map(([k, z], j) => Array.from({ length: 24 }, (_, i) => studs.corner(vec(cos((i / 24) * 2 * PI) * k! * r, sin((i / 24) * 2 * PI) * k! * r, z).applyMatrix4(g), j === 2 || j === 3 ? 0.6 : -0.2, [[bone('spine_03'), 1]])))
    studs.weave(rows, true)
  }
  disc(0, 1.45, 0.038, 0.026, -0.45, 0)
  disc(0.112, 1.432, 0.026, 0.024, -0.5, 0.4)

  return { breast, belt, bronze: joined([guards, scales.done()]), hide: hide.done(), trim: studs.done() }
}

/** What the leg armour brings: greaves on their straps, sandals, and the tunic's skirt. */
export function greavePieces(body: LeanBody, coarse: LeanBody, names: readonly string[], leg: Leg): Pieces {
  const bone = (n: string) => names.indexOf(n)
  const calf = (p: Place) => bone(p.x > 0 ? 'calf_l' : 'calf_r')
  const shin = round(leg)
  const relief = (p: Place) => {
    const a = shin(p)
    const cap = hypot(abs(p.x) - leg.knee.x, p.y - leg.knee.y + 0.007) / 0.052
    return (
      0.005 * bump(a, 0.22) * ease(0.54, 0.44, p.y) +
      0.004 * bump(abs(a) - 0.95, 0.3) * bump(p.y - 0.4, 0.09) +
      0.011 * sqrt(Math.max(0, 1 - cap * cap)) -
      0.002 * bump(p.y - 0.47, 0.008)
    )
  }
  const greaves = plate(body, {
    hems: [(p) => p.y - 0.115 - 0.03 * (1 - cos(shin(p))), (p) => 0.585 - 0.07 * (1 - cos(shin(p))) - p.y, (p) => (2.05 - abs(shin(p))) * 0.05],
    from: 'skin',
    off: (d, p) => 0.007 + relief(p) + 0.003 * ease(0.008, 0.005, d),
    lip: 0.006,
    relief,
    bone: calf,
  })
  const straps = [0.2, 0.41].map((y) => plate(body, { hems: [(p) => 0.008 - abs(p.y - y), (p) => (abs(shin(p)) - 1.95) * 0.05], from: 'skin', off: () => 0.009, lip: 0.004, bone: calf }))
  // sandals: a sole, a strap round the ankle and three over the foot
  const sole = plate(body, { hems: [(p) => 0.02 - p.y], from: 'skin', off: () => 0.006, lip: 0.004 })
  const ties = [
    (p: Place) => 0.009 - abs(p.y - 0.105 - (p.z + 0.08) * 0.35),
    (p: Place) => Math.min(0.0075 - abs(p.z - 0.035 + p.y * 0.4), 0.12 - p.y),
    (p: Place) => Math.min(0.0075 - abs(p.z - 0.075 + p.y * 0.3), 0.12 - p.y),
    (p: Place) => Math.min(0.0075 - abs(p.z + 0.005 - p.y * 0.2), 0.1 - p.y),
  ].map((hem) => plate(body, { hems: [hem], from: 'skin', off: (d) => 0.003 + ease(0, 0.003, d) * 0.0015, lip: 0.003 }))

  const { around } = hips(coarse)
  const skirt = new Sewing()
  const N = 96
  const rows: number[][] = []
  for (let j = 0; j <= 8; j++) {
    const t = j / 8
    const y = mix(1.03, 0.74, t)
    rows.push(
      Array.from({ length: N + 1 }, (_, i) => {
        const a = (i / N) * 2 * PI
        const k = ease(1, 0.82, y) * mix(0.3, 0.92, ease(0.15, 0.7, 0.5 + 0.5 * cos(a)))
        const left = 0.5 + 0.5 * clamp(sin(a) / 0.35, -1, 1)
        const pleat = 0.007 * t * sin(a * 22 + sin(a * 5))
        return skirt.corner(around(a, y, 0.006 + 0.022 * t + pleat), 0, [[bone('pelvis'), 1 - k + 1e-4], [bone('thigh_l'), k * left], [bone('thigh_r'), k * (1 - left)]], [i / N, t])
      }),
    )
  }
  skirt.weave(rows)
  return { bronze: greaves, strap: joined([...straps, sole, ...ties]), tunic: skirt.done() }
}
