import * as THREE from 'three'
import { randoms } from './flora'

// The plants of open ground and the forest floor, one of each kind, made in code: a few dozen triangles each, as there
// are thousands. Their colours are their own; a part coloured pure white is the bloom, which takes the plant's tint
// (meadow.ts), so one shape does for several flowers.

type P3 = readonly [number, number, number]
const BLOOM: P3 = [1, 1, 1]

class Shape {
  private readonly pos: number[] = []
  private readonly nor: number[] = []
  private readonly col: number[] = []
  constructor(readonly r: () => number) {}

  tri(a: P3, b: P3, c: P3, shade: P3, tip: P3 = shade): void {
    this.pos.push(...a, ...b, ...c)
    for (let k = 0; k < 3; k++) this.nor.push(0, 1, 0)
    this.col.push(...shade, ...shade, ...tip)
  }

  /** A blade from `at`, `l` long the way `a` faces and `up` high at its tip, `w` wide at the foot. */
  blade(at: P3, a: number, l: number, up: number, w: number, shade: P3, tip: P3): void {
    const [x, y, z] = at
    const c = Math.cos(a)
    const s = Math.sin(a)
    this.tri([x - s * w, y, z + c * w], [x + s * w, y, z - c * w], [x + c * l, y + up, z + s * l], shade, tip)
  }

  /** A leaf: out from `at`, broadest in the middle, its tip drooping. */
  leaf(at: P3, a: number, l: number, up: number, droop: number, w: number, shade: P3, tip: P3): void {
    const [x, y, z] = at
    const c = Math.cos(a)
    const s = Math.sin(a)
    const mid = (side: number): P3 => [x + c * l * 0.5 - s * w * side, y + up, z + s * l * 0.5 + c * w * side]
    const end: P3 = [x + c * l, y + up - droop, z + s * l]
    this.tri(mid(1), mid(-1), at, tip, shade)
    this.tri(mid(1), mid(-1), end, tip, tip)
  }

  stem(a: P3, b: P3, w: number, shade: P3): void {
    this.tri([a[0] - w, a[1], a[2]], [a[0] + w, a[1], a[2]], b, shade)
    this.tri([a[0], a[1], a[2] - w], [a[0], a[1], a[2] + w], b, shade)
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex([...Array(this.pos.length / 3).keys()])
    return g
  }
}

const turn = (r: () => number) => r() * Math.PI * 2

/** A fern: arching fronds from one crown, their leaflets shortening to the tip. */
export function fern(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  const fronds = 8
  for (let k = 0; k < fronds; k++) {
    const a = ((k + s.r() * 0.6) / fronds) * Math.PI * 2
    const l = 0.5 + s.r() * 0.22
    const at = (t: number): P3 => [Math.cos(a) * l * t, 0.04 + 0.62 * l * Math.sin(t * 2.3), Math.sin(a) * l * t]
    for (let i = 1; i <= 7; i++) {
      const t = i / 7.4
      const w = 0.17 * Math.sin(Math.min(1, t * 1.6 + 0.25) * Math.PI * 0.5) * (1 - t * 0.85)
      const [p, q] = [at(t - 0.075), at(t + 0.075)]
      const light = 0.62 + t * 0.5
      for (const side of [-1, 1]) {
        const tip: P3 = [at(t + 0.09)[0] - Math.sin(a) * w * side, at(t)[1] - w * 0.25, at(t + 0.09)[2] + Math.cos(a) * w * side]
        s.tri(p, q, tip, [0.14 * light, 0.3 * light, 0.05 * light], [0.2 * light, 0.42 * light, 0.07 * light])
      }
    }
  }
  return s.done()
}

/** Tall grass gone to seed: fine stems with pale, feathery heads over a few blades. */
export function seedGrass(seed: number, stems = 9): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < stems; k++) {
    const a = turn(s.r)
    const x = Math.cos(a) * s.r() * 0.16
    const z = Math.sin(a) * s.r() * 0.16
    const h = 0.55 + s.r() * 0.32
    const lean = 0.08 + s.r() * 0.16
    const top: P3 = [x + Math.cos(a) * lean, h, z + Math.sin(a) * lean]
    s.stem([x, 0, z], top, 0.006, [0.3, 0.32, 0.12])
    const head = 0.13 + s.r() * 0.08
    const tip: P3 = [top[0] + Math.cos(a) * head * 0.6, h + head * 0.8, top[2] + Math.sin(a) * head * 0.6]
    const mid = (dx: number, dz: number): P3 => [(top[0] + tip[0]) / 2 + dx, h + head * 0.3, (top[2] + tip[2]) / 2 + dz]
    s.tri(mid(-0.022, 0), mid(0.022, 0), tip, [0.62, 0.5, 0.28], [0.75, 0.62, 0.38])
    s.tri(mid(-0.022, 0), mid(0.022, 0), top, [0.62, 0.5, 0.28])
    s.tri(mid(0, -0.022), mid(0, 0.022), tip, [0.58, 0.46, 0.25], [0.75, 0.62, 0.38])
    s.blade([x, 0, z], turn(s.r), 0.16, 0.25 + s.r() * 0.15, 0.012, [0.12, 0.2, 0.05], [0.32, 0.4, 0.14])
  }
  return s.done()
}

/** Cow parsley and its like: branching stems, each with a flat plate of tiny florets. */
export function umbel(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < 3; k++) {
    const x = (s.r() - 0.5) * 0.3
    const z = (s.r() - 0.5) * 0.3
    const h = 0.55 + s.r() * 0.35
    s.stem([x, 0, z], [x, h, z], 0.009, [0.14, 0.26, 0.07])
    const R = 0.1 + s.r() * 0.04
    for (let f = 0; f < 9; f++) {
      const a = f * 2.4
      const d = R * Math.sqrt(f / 8)
      const at: P3 = [x + Math.cos(a) * d, h + 0.03 - d * 0.18, z + Math.sin(a) * d]
      const q = 0.03
      s.tri([at[0] - q, at[1], at[2] - q * 0.6], [at[0] + q, at[1], at[2] - q * 0.6], [at[0], at[1] + 0.006, at[2] + q], BLOOM)
      s.tri([at[0] - q, at[1], at[2] + q * 0.6], [at[0] + q, at[1], at[2] + q * 0.6], [at[0], at[1] + 0.006, at[2] - q], BLOOM)
    }
    for (let f = 0; f < 3; f++) s.leaf([x, 0.08 + f * 0.1, z], turn(s.r), 0.24, 0.08, 0.08, 0.05, [0.09, 0.2, 0.04], [0.16, 0.32, 0.07])
  }
  return s.done()
}

/** Broad leaves in a rosette: dock, burdock, plantain. */
export function broadleaves(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < 9; k++) {
    const light = 0.8 + s.r() * 0.4
    s.leaf([0, 0.01, 0], k * 2.4 + s.r() * 0.4, 0.26 + s.r() * 0.2, 0.12 + s.r() * 0.12, 0.08, 0.06 + s.r() * 0.03, [0.07 * light, 0.17 * light, 0.035 * light], [0.17 * light, 0.33 * light, 0.07 * light])
  }
  return s.done()
}

/** Flowers in spikes: lavender in a clump of many short stems, sage and lupin in a few tall ones. */
export function spikes(seed: number, stems: number, high: number, spread: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < stems; k++) {
    const a = k * 2.4 + s.r() * 0.5
    const out = Math.sqrt((k + 0.5) / stems) * spread
    const h = high * (0.8 + s.r() * 0.3)
    const top: P3 = [Math.cos(a) * out, h, Math.sin(a) * out]
    s.stem([Math.cos(a) * out * 0.3, 0, Math.sin(a) * out * 0.3], top, 0.006, [0.2, 0.28, 0.14])
    const head = h * 0.42
    for (let f = 0; f < 4; f++) {
      const t = f / 4
      const w = 0.026 * (1 - t * 0.6) * (high > 0.5 ? 1.5 : 1)
      const y = h - head + head * t
      const b = s.r() * 3
      const [cx, cz] = [Math.cos(b) * w, Math.sin(b) * w]
      s.tri([top[0] - cx, y, top[2] - cz], [top[0] + cx, y, top[2] + cz], [top[0], y + head * 0.36, top[2]], BLOOM)
      s.tri([top[0] - cz, y, top[2] + cx], [top[0] + cz, y, top[2] - cx], [top[0], y + head * 0.36, top[2]], BLOOM)
    }
    s.blade([Math.cos(a) * out * 0.4, 0, Math.sin(a) * out * 0.4], a, spread * 0.5, high * 0.35, 0.012, [0.12, 0.18, 0.09], [0.3, 0.38, 0.24])
  }
  return s.done()
}

/**
 * A low, dense shrub: heather, juniper, sagebrush, gorse. `leaf` is its own colour, and `bloom` how much of its top is in
 * flower. Out in the wider square fewer, broader `sprigs` do.
 */
export function mound(seed: number, leaf: P3, bloom: number, tall = 0.42, twig = 0.13, sprigs = 110): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < sprigs; k++) {
    const y = (k + 0.5) / sprigs
    const a = k * 2.39996
    const flat = Math.sqrt(1 - y * y)
    const lump = 0.86 + 0.2 * Math.sin(a * 2 + seed) * Math.cos(y * 5 + seed)
    const d = (0.82 + s.r() * 0.24) * lump
    const at: P3 = [Math.cos(a) * flat * 0.46 * d, y * tall * d, Math.sin(a) * flat * 0.46 * d]
    const l = twig * (0.75 + s.r() * 0.5)
    const across = turn(s.r)
    const w = l * (sprigs > 80 ? 0.27 : 0.42)
    const tip: P3 = [at[0] + Math.cos(a) * flat * l + (s.r() - 0.5) * 0.05, at[1] + (0.35 + y * 0.75) * l, at[2] + Math.sin(a) * flat * l + (s.r() - 0.5) * 0.05]
    const light = (0.42 + 0.7 * y) * (0.85 + s.r() * 0.3)
    const own: P3 = [leaf[0] * light, leaf[1] * light, leaf[2] * light]
    s.tri([at[0] - Math.cos(across) * w, at[1], at[2] - Math.sin(across) * w], [at[0] + Math.cos(across) * w, at[1] - w * 0.4, at[2] + Math.sin(across) * w], tip, own, [own[0] * 1.4, own[1] * 1.4, own[2] * 1.4])
    if (s.r() < bloom * (0.35 + y)) {
      const b = sprigs > 80 ? 0.026 : 0.045
      s.tri([tip[0] - b, tip[1] - b, tip[2]], [tip[0] + b, tip[1] - b, tip[2]], [tip[0], tip[1] + b, tip[2]], BLOOM)
      if (sprigs > 80) s.tri([tip[0], tip[1] - b, tip[2] - b], [tip[0], tip[1] - b, tip[2] + b], [tip[0], tip[1] + b, tip[2]], BLOOM)
    }
  }
  return s.done()
}

/** Stiff leaves out of one point, sharp at the tip: yucca and agave. */
export function yucca(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < 34; k++) {
    const up = (k + 0.5) / 34
    const tilt = 0.12 + up * 1.25
    const l = 0.46 + s.r() * 0.1
    const light = 0.75 + up * 0.4
    s.blade([0, 0.05 + up * 0.05, 0], k * 2.39996, Math.cos(tilt) * l, Math.sin(tilt) * l, 0.022, [0.2 * light, 0.27 * light, 0.13 * light], [0.42 * light, 0.46 * light, 0.24 * light])
  }
  return s.done()
}

/** Prickly pear: flat pads growing from each other's edges. */
export function pricklyPear(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  const pad = (x: number, y: number, z: number, a: number, lean: number, R: number) => {
    const point = (t: number, out: number): P3 => {
      const u = Math.sin(t) * R * 0.78
      const v = R - Math.cos(t) * R
      return [x + Math.cos(a) * u + Math.sin(a) * (out + v * lean), y + v, z + Math.sin(a) * u - Math.cos(a) * (out + v * lean)]
    }
    const n = 9
    for (const face of [-1, 1]) {
      const middle = point(Math.PI / 2, face * R * 0.16)
      const centre: P3 = [x + Math.sin(a) * (face * R * 0.16 + R * lean), middle[1], z - Math.cos(a) * (face * R * 0.16 + R * lean)]
      for (let i = 0; i < n; i++) s.tri(point((i / n) * Math.PI * 2, 0), point(((i + 1) / n) * Math.PI * 2, 0), centre, [0.07, 0.115, 0.05], face > 0 ? [0.17, 0.24, 0.11] : [0.12, 0.18, 0.08])
    }
    return point(Math.PI * (0.8 + s.r() * 0.4), 0)
  }
  for (let k = 0; k < 7; k++) {
    const a = k * 1.7 + s.r()
    const at: P3 = [Math.cos(a) * 0.17, -0.02, Math.sin(a) * 0.17]
    const top = pad(...at, a, 0.2, 0.12 + s.r() * 0.03)
    if (k < 5) pad(...top, a + 0.9, 0.35, 0.09 + s.r() * 0.02)
  }
  return s.done()
}

/** Cotton grass: thin stems, each with a tuft of white down. */
export function cottonGrass(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < 7; k++) {
    const a = turn(s.r)
    const d = s.r() * 0.2
    const h = 0.24 + s.r() * 0.14
    const top: P3 = [Math.cos(a) * d + 0.03, h, Math.sin(a) * d]
    s.stem([Math.cos(a) * d, 0, Math.sin(a) * d], top, 0.004, [0.24, 0.3, 0.1])
    for (let f = 0; f < 4; f++) {
      const b = f * 1.57 + s.r()
      const q = 0.03
      s.tri([top[0] - Math.cos(b) * q, h, top[2] - Math.sin(b) * q], [top[0] + Math.cos(b) * q, h, top[2] + Math.sin(b) * q], [top[0] + 0.012, h + (f % 2 ? 0.05 : -0.045), top[2]], BLOOM)
    }
  }
  return s.done()
}

/** Leaves fallen on the ground, and a twig or two among them. */
export function litter(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < 22; k++) {
    const a = turn(s.r)
    const d = Math.sqrt(s.r()) * 0.6
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d]
    const b = turn(s.r)
    const l = 0.03 + s.r() * 0.025
    const brown = 0.6 + s.r() * 0.7
    const shade: P3 = s.r() < 0.5 ? [0.3 * brown, 0.17 * brown, 0.06 * brown] : [0.36 * brown, 0.25 * brown, 0.09 * brown]
    s.leaf([x, 0.025, z], b, l * 2, 0.02 + s.r() * 0.025, 0.015, l * 0.6, shade, shade)
  }
  for (let k = 0; k < 2; k++) {
    const a = turn(s.r)
    const l = 0.3 + s.r() * 0.4
    s.blade([(s.r() - 0.5) * 0.6, 0.03, (s.r() - 0.5) * 0.6], a, l, 0.03, 0.014, [0.12, 0.08, 0.05], [0.2, 0.14, 0.09])
  }
  return s.done()
}

/** Broken rock: a scatter of small, sharp stones. */
export function scree(seed: number): THREE.BufferGeometry {
  const s = new Shape(randoms(seed))
  for (let k = 0; k < 9; k++) {
    const a = turn(s.r)
    const d = Math.sqrt(s.r()) * 0.62
    const q = 0.035 + s.r() * s.r() * 0.13
    const [x, z] = [Math.cos(a) * d, Math.sin(a) * d]
    const top: P3 = [x + (s.r() - 0.5) * q, q * (0.4 + s.r() * 0.4), z + (s.r() - 0.5) * q]
    const n = 5
    const spin = turn(s.r)
    const at = (i: number): P3 => [x + Math.cos(spin + (i / n) * Math.PI * 2) * q * (0.85 + ((i * 7) % 3) * 0.16), -0.02, z + Math.sin(spin + (i / n) * Math.PI * 2) * q]
    for (let i = 0; i < n; i++) {
      const light = 0.36 + ((i * 3 + k) % n) * 0.08
      s.tri(at(i + 1), at(i), top, [light, light, light * 0.96], [light * 1.35, light * 1.35, light * 1.3])
    }
  }
  return s.done()
}
