import * as THREE from 'three'
import { TURF, type Country } from './country'
import { randoms } from './flora'
import type { GroundDetail } from './ground'
import { broadleaves, cottonGrass, fern, litter, mound, pricklyPear, scree, seedGrass, spikes, umbel, yucca } from './herbs'

// What grows close by: tufts of grass, wild flowers in drifts, stones, and the plants of that kind of country
// (country.ts, herbs.ts). One square of each travels with
// the rider, wrapping round as they go, so a tuft stays where it is on the ground while the square moves on
// (none of it is worked out again on the way). Each looks up the ground under it as it's drawn: its height
// and what the land is come from the near ground patch (ground.ts), so grass stands only on the map's grass
// and thins into its woods, dry and mixed with stones where the map has nothing for the land, and there's none on
// the road, in yards or on water. Past the first square a wider one of coarse clumps carries on, so the grass doesn't
// stop at a line a few dozen metres out.

/** The travelling square's side, m, and how far ahead of the rider its middle is. */
export const FIELD_M = 76
const AHEAD_M = 21
/** The same for the wider square of coarse clumps beyond it, and from how far out from the rider they stand, m: from nothing to full. */
const WIDE_M = 210
const WIDE_AHEAD_M = 70
const WIDE_FROM_M = [24, 46] as const
/** Toward a square's edge its plants shrink into the ground: from full to nothing this far from its middle, as a share of its side. */
const GROWN_OUT = [0.36, 0.49] as const
/** The camera is no further behind the rider than this, m, for how far off a turn of it can carry a spot. */
const CAMERA_BACK_M = 30

/**
 * Only what the camera can see is drawn: two thirds of it stands behind the rider, off to the sides or in the corners
 * the square leaves empty, and cost as much as the rest. Picked again once the camera has gone this far, m, or turned
 * this far, radians; what's picked reaches that much past the picture's edges, so nothing is missing in between.
 */
const PICK_AGAIN_M = 1.5
const PICK_AGAIN_TURN = 0.035
/** The most a plant reaches out from its root, m. */
const PLANT_REACH_M = 1.6
/** The steepest ground anything here stands on, rise over run. */
const STEEPEST = 1.1

/** How far a stone reaches from its middle, against its size. */
const STONE_REACH = 1.5

/** One side of what the camera sees: a spot is inside it where n·p + d is above 0. */
export type Side = readonly [nx: number, ny: number, nz: number, d: number]

/** The left and right sides of what a camera sees, from its projection (all the way from the scene to the picture). */
export function sidesOf(m: THREE.Matrix4): [Side, Side] {
  const e = m.elements
  const side = (s: 1 | -1): Side => {
    const [x, y, z, d] = [e[3]! + s * e[0]!, e[7]! + s * e[4]!, e[11]! + s * e[8]!, e[15]! + s * e[12]!]
    const l = Math.hypot(x, y, z) || 1
    return [x / l, y / l, z / l, d / l]
  }
  return [side(1), side(-1)]
}

export interface Sight {
  /** The square's middle in the scene, and where the scene's origin is on the ground, wrapped by the square. */
  middle: readonly [number, number]
  origin: readonly [number, number]
  rider: { x: number; y: number; z: number }
  sides: readonly Side[]
}

/** Which of the first `count` spots of a square could show, in their order: into `out`, and how many. */
export function inSight(spot: Float32Array, count: number, wide: boolean, { middle, origin, rider, sides }: Sight, out: Uint32Array): number {
  const field = wide ? WIDE_M : FIELD_M
  const far = (field * GROWN_OUT[1] + PICK_AGAIN_M) ** 2
  const near = wide ? (WIDE_FROM_M[0] - PICK_AGAIN_M) ** 2 : 0
  const [fromX, fromZ] = [middle[0] - field / 2, middle[1] - field / 2]
  let n = 0
  spots: for (let i = 0; i < count; i++) {
    const x = wrapInto(spot[i * 4]! + origin[0], fromX, field)
    const z = wrapInto(spot[i * 4 + 1]! + origin[1], fromZ, field)
    if ((x - middle[0]) ** 2 + (z - middle[1]) ** 2 > far) continue
    const d2 = (x - rider.x) ** 2 + (z - rider.z) ** 2
    if (d2 < near) continue
    const d = Math.sqrt(d2)
    const spare = PLANT_REACH_M + PICK_AGAIN_M + (d + CAMERA_BACK_M) * PICK_AGAIN_TURN
    // it may stand anywhere up or down the steepest slope from the rider
    for (const [nx, ny, nz, off] of sides) if (nx * x + ny * rider.y + nz * z + off + Math.abs(ny) * d * STEEPEST < -spare) continue spots
    out[n++] = i
  }
  return n
}

interface Plant {
  geometry: THREE.BufferGeometry
  count: number
  /** How big, against its own geometry. */
  size: number
  /** How likely it is to stand on each kind of land. */
  on: { grass: number; rock: number; wood: number }
  sways: boolean
  /** Its own colour, and where in the square: drifts for flowers, anywhere for the rest. */
  colours: readonly string[]
  drifts?: boolean
  /** In the wider square, further out. */
  wide?: boolean
  /** Only its white parts take its colour: a flower's petals, not its stem. */
  bloom?: boolean
  /** In patches some way across with none between, rather than evenly. */
  patchy?: boolean
  /** What of the country's own shade it takes (country.ts). */
  shade?: 'turf' | 'stone'
  /** The country it grows in; left out, all of it. */
  in?: readonly Country[]
}

const fieldOf = (plant: { wide?: boolean }) => (plant.wide ? WIDE_M : FIELD_M)

/** Where `p` (m along one axis) has got to in a square of side `field` whose near edge is at `from`: always inside it. */
export const wrapInto = (p: number, from: number, field: number): number => {
  const d = (p - from) % field
  return from + (d < 0 ? d + field : d)
}

/** Blades from one root, leaning out, dark at the bottom. */
export function tuft(seed: number, blades = 12): THREE.BufferGeometry {
  const r = randoms(seed)
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const index: number[] = []
  for (let k = 0; k < blades; k++) {
    const a = r() * Math.PI * 2
    const d = Math.sqrt(r()) * 0.3
    const h = 0.16 + r() * 0.26
    const leanTo = r() * Math.PI * 2
    const lean = h * (0.2 + r() * 0.5)
    const across = r() * Math.PI * 2
    const w = 0.014 + r() * 0.01
    const o = pos.length / 3
    for (const [t, wide] of [
      [0, 1],
      [0.55, 0.75],
      [1, 0],
    ] as const)
      for (const side of wide === 0 ? [0] : [-1, 1]) {
        pos.push(Math.cos(a) * d + Math.cos(leanTo) * lean * t * t + Math.cos(across) * w * wide * side, h * t * (1 - 0.12 * t), Math.sin(a) * d + Math.sin(leanTo) * lean * t * t + Math.sin(across) * w * wide * side)
        nor.push(Math.cos(leanTo) * 0.3, 1, Math.sin(leanTo) * 0.3)
        const light = 0.42 + t * 0.7
        col.push(light, light, light * (1 - 0.2 * t))
      }
    index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4)
  }
  return built(pos, nor, col, index)
}

/** A clump of coarse grass for further off: a few broad blades, enough to stand up out of the ground and no more. */
export function clump(seed: number): THREE.BufferGeometry {
  const r = randoms(seed)
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const index: number[] = []
  const blades = 9
  for (let k = 0; k < blades; k++) {
    const a = ((k + r() * 0.8) / blades) * Math.PI * 2
    const d = 0.08 + r() * 0.5
    const h = 0.26 + r() * 0.24
    const w = 0.05 + r() * 0.04
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    const across = r() * Math.PI
    const o = pos.length / 3
    pos.push(x - Math.cos(across) * w, 0, z - Math.sin(across) * w, x + Math.cos(across) * w, 0, z + Math.sin(across) * w, x + Math.cos(a) * h * 0.4, h, z + Math.sin(a) * h * 0.4)
    for (const light of [0.55, 0.55, 1.05]) {
      nor.push(0, 1, 0)
      col.push(light, light, light * 0.9)
    }
    index.push(o, o + 1, o + 2)
  }
  return built(pos, nor, col, index)
}

/** Three flowers on stems, white: each spray takes its own colour. */
export function flowers(seed: number): THREE.BufferGeometry {
  const r = randoms(seed)
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const index: number[] = []
  const tri = (p: readonly (readonly [number, number, number])[], shade: readonly [number, number, number]) => {
    const o = pos.length / 3
    for (const [x, y, z] of p) {
      pos.push(x, y, z)
      nor.push(0, 1, 0.2)
      col.push(...shade)
    }
    index.push(o, o + 1, o + 2)
  }
  for (let k = 0; k < 3; k++) {
    const x = (r() - 0.5) * 0.34
    const z = (r() - 0.5) * 0.34
    const h = 0.24 + r() * 0.2
    tri(
      [
        [x - 0.006, 0, z],
        [x + 0.006, 0, z],
        [x, h, z],
      ],
      [0.25, 0.42, 0.12],
    )
    const R = 0.045 + r() * 0.02
    for (let p = 0; p < 6; p++) {
      const a = (p / 6) * Math.PI * 2
      tri(
        [
          [x, h, z],
          [x + Math.cos(a - 0.42) * R, h + 0.02, z + Math.sin(a - 0.42) * R],
          [x + Math.cos(a + 0.42) * R, h + 0.02, z + Math.sin(a + 0.42) * R],
        ],
        [1, 1, 1],
      )
    }
  }
  return built(pos, nor, col, index)
}

/** A stone, half in the ground. */
export function stone(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const k = 1 + Math.sin(x * 2.3 + seed) * Math.cos(y * 2.7 + seed * 2) * 0.22 + Math.sin(z * 4.1 + x * 3 + seed * 3) * 0.09
    p.setXYZ(i, x * k * 1.2, Math.max(-0.35, y * k * 0.75), z * k)
  }
  g.computeVertexNormals()
  const col = new Float32Array(p.count * 3)
  // mossy low down, paler on top
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, Math.min(1, p.getY(i) + 0.35))
    col.set([0.55 + t * 0.45, 0.62 + t * 0.38, 0.48 + t * 0.52], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.deleteAttribute('uv')
  return g
}

function built(pos: number[], nor: number[], col: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(index)
  return g
}

const GREENS = ['#6c9034', '#76993a', '#5f8630', '#869d42', '#6a8b38'] as const
const PETALS = ['#ffffff', '#ffe04a', '#fff6d0', '#8f7be0', '#ffd23a', '#e8503a', '#ffffff'] as const
const STONES = ['#a7a296', '#98958c', '#b4ad9d'] as const

const PLAIN = ['#ffffff', '#f1f1ea', '#e2e6d8'] as const
const GREEN_LANDS = ['temperate', 'northwest', 'humid', 'tropical'] as const
const WET_WOODS = ['temperate', 'northwest', 'humid', 'tropical', 'heath'] as const

export const PLANTS: readonly Plant[] = [
  { geometry: tuft(3), count: 7_000, size: 1, on: { grass: 1, rock: 0.05, wood: 0.35 }, sways: true, colours: GREENS, shade: 'turf' },
  { geometry: tuft(8, 13), count: 5_000, size: 1.15, on: { grass: 1, rock: 0.03, wood: 0.2 }, sways: true, colours: GREENS, shade: 'turf' },
  { geometry: clump(11), count: 9_000, size: 1.35, on: { grass: 1, rock: 0.06, wood: 0.2 }, sways: false, colours: GREENS, wide: true, shade: 'turf' },
  { geometry: stone(2), count: 150, size: 0.34, on: { grass: 0.16, rock: 1, wood: 0.3 }, sways: false, colours: STONES, shade: 'stone' },
  { geometry: stone(9), count: 260, size: 0.5, on: { grass: 0.08, rock: 1, wood: 0.1 }, sways: false, colours: STONES, wide: true, shade: 'stone' },
  { geometry: scree(4), count: 1_000, size: 1, on: { grass: 0.03, rock: 1, wood: 0.05 }, sways: false, colours: STONES, patchy: true, shade: 'stone' },

  // wild flowers, by the country
  { geometry: flowers(5), count: 1_100, size: 1, on: { grass: 0.95, rock: 0, wood: 0.06 }, sways: true, colours: PETALS, drifts: true, bloom: true, in: ['temperate', 'humid', 'prairie', 'northwest'] },
  { geometry: flowers(6), count: 1_300, size: 0.72, on: { grass: 0.95, rock: 0.3, wood: 0 }, sways: true, colours: ['#3f56c4', '#f2d544', '#ffffff', '#6a7fe0', '#f6ecc0'], drifts: true, bloom: true, in: ['alpine'] },
  { geometry: flowers(7), count: 900, size: 0.95, on: { grass: 0.9, rock: 0.2, wood: 0.06 }, sways: true, colours: ['#d43c22', '#f0cf3a', '#ffffff', '#e8a92c'], drifts: true, bloom: true, in: ['mediterranean'] },
  { geometry: flowers(8), count: 260, size: 0.75, on: { grass: 0.5, rock: 0.5, wood: 0 }, sways: true, colours: ['#e9b93a', '#f3e7b4', '#dd7a2e'], drifts: true, bloom: true, in: ['desert'] },

  // meadows and verges
  { geometry: seedGrass(3), count: 1_500, size: 1, on: { grass: 0.8, rock: 0.15, wood: 0.05 }, sways: true, colours: PLAIN, patchy: true, in: ['temperate', 'mediterranean', 'humid', 'northwest', 'heath'] },
  { geometry: seedGrass(5, 12), count: 3_200, size: 1.12, on: { grass: 0.95, rock: 0.4, wood: 0.1 }, sways: true, colours: ['#ffffff', '#ffe9c8', '#f3d9ae'], in: ['prairie'] },
  { geometry: umbel(2), count: 420, size: 1, on: { grass: 0.8, rock: 0.05, wood: 0.25 }, sways: true, colours: ['#f7f6ec', '#fffdf4', '#ece9cf'], bloom: true, patchy: true, in: ['temperate', 'heath', 'northwest'] },
  { geometry: broadleaves(4), count: 900, size: 0.9, on: { grass: 0.55, rock: 0.08, wood: 0.7 }, sways: false, colours: PLAIN, patchy: true, in: GREEN_LANDS },
  { geometry: broadleaves(7), count: 700, size: 1.7, on: { grass: 0.3, rock: 0.05, wood: 1 }, sways: false, colours: ['#d8ffd0', '#ffffff'], patchy: true, in: ['humid', 'tropical'] },
  { geometry: spikes(3, 5, 0.75, 0.16), count: 300, size: 1, on: { grass: 0.7, rock: 0.3, wood: 0 }, sways: true, colours: ['#5b62c8', '#7a70d0', '#4c58b8'], bloom: true, patchy: true, in: ['temperate', 'northwest', 'prairie', 'alpine'] },

  // the forest floor
  { geometry: fern(3), count: 1_000, size: 1.05, on: { grass: 0.03, rock: 0.02, wood: 0.85 }, sways: false, colours: PLAIN, patchy: true, in: WET_WOODS },
  { geometry: litter(3), count: 1_100, size: 1, on: { grass: 0, rock: 0, wood: 0.9 }, sways: false, colours: PLAIN, in: ['temperate', 'northwest', 'humid', 'mediterranean', 'heath', 'prairie', 'alpine'] },

  // high up
  { geometry: cottonGrass(3), count: 700, size: 1, on: { grass: 0.8, rock: 0.05, wood: 0 }, sways: true, colours: ['#f8f8f2'], bloom: true, patchy: true, in: ['alpine', 'heath'] },
  { geometry: mound(5, [0.08, 0.13, 0.055], 0, 0.3, 0.17, 46), count: 700, size: 1.5, on: { grass: 0.3, rock: 0.45, wood: 0.1 }, sways: false, colours: PLAIN, wide: true, patchy: true, in: ['alpine'] },
  { geometry: mound(6, [0.09, 0.13, 0.05], 0, 0.26, 0.17), count: 170, size: 1.1, on: { grass: 0.35, rock: 0.6, wood: 0.1 }, sways: false, colours: PLAIN, patchy: true, in: ['alpine'] },

  // moor
  { geometry: mound(8, [0.075, 0.09, 0.04], 0.95, 0.34, 0.11), count: 520, size: 0.95, on: { grass: 0.6, rock: 1, wood: 0.25 }, sways: false, colours: ['#76588f', '#83659c', '#6a4f86'], bloom: true, patchy: true, in: ['heath'] },
  { geometry: mound(9, [0.075, 0.09, 0.04], 0.95, 0.34, 0.15, 46), count: 2_400, size: 1.25, on: { grass: 0.6, rock: 1, wood: 0.2 }, sways: false, colours: ['#76588f', '#83659c', '#6a4f86'], bloom: true, wide: true, patchy: true, in: ['heath'] },
  { geometry: mound(12, [0.08, 0.15, 0.04], 0.8, 0.75, 0.17, 46), count: 260, size: 1.9, on: { grass: 0.25, rock: 0.4, wood: 0.05 }, sways: false, colours: ['#f0c419', '#e8b80e'], bloom: true, wide: true, patchy: true, in: ['heath'] },

  // the dry south
  { geometry: spikes(7, 22, 0.42, 0.3), count: 420, size: 1.1, on: { grass: 0.4, rock: 0.7, wood: 0.1 }, sways: true, colours: ['#6f62b8', '#7d70c4', '#5f55a8'], bloom: true, patchy: true, in: ['mediterranean'] },
  { geometry: mound(14, [0.13, 0.165, 0.085], 0, 0.42, 0.17), count: 420, size: 1.1, on: { grass: 0.3, rock: 0.7, wood: 0.4 }, sways: false, colours: ['#ffffff', '#dfe8c4', '#e9e2cf'], patchy: true, in: ['mediterranean'] },
  { geometry: mound(15, [0.12, 0.165, 0.07], 0.25, 0.55, 0.17, 46), count: 1_700, size: 1.7, on: { grass: 0.25, rock: 0.75, wood: 0.35 }, sways: false, colours: ['#efc92a', '#f4d95a'], bloom: true, wide: true, patchy: true, in: ['mediterranean'] },

  // the desert: sagebrush well apart, yucca and prickly pear among it
  { geometry: mound(17, [0.19, 0.215, 0.145], 0, 0.52, 0.19), count: 230, size: 1.25, on: { grass: 0.75, rock: 0.8, wood: 0.4 }, sways: false, colours: ['#ffffff', '#f1efdf', '#dfe3d0'], in: ['desert'] },
  { geometry: mound(18, [0.19, 0.215, 0.145], 0, 0.52, 0.19, 46), count: 1_500, size: 1.5, on: { grass: 0.75, rock: 0.8, wood: 0.4 }, sways: false, colours: ['#ffffff', '#f1efdf', '#dfe3d0', '#e8d9b4'], wide: true, in: ['desert'] },
  { geometry: yucca(3), count: 70, size: 1.35, on: { grass: 0.4, rock: 0.75, wood: 0.1 }, sways: false, colours: PLAIN, patchy: true, in: ['desert'] },
  { geometry: yucca(5), count: 200, size: 1.6, on: { grass: 0.3, rock: 0.6, wood: 0.1 }, sways: false, colours: PLAIN, wide: true, patchy: true, in: ['desert'] },
  { geometry: pricklyPear(3), count: 60, size: 1.5, on: { grass: 0.4, rock: 0.8, wood: 0.05 }, sways: false, colours: PLAIN, patchy: true, in: ['desert'] },
]

/** How long the plants of one kind of country take to give way to the next's, s: they shrink into the ground and grow out of it. */
const CHANGE_S = 6
/** The length the patches' pattern repeats over, m: places on the ground are given within it, small enough for a shader. */
const PATTERN_M = 1_216

const uniformsOf = () => ({
  mask: { value: null as THREE.Texture | null },
  heights: { value: null as THREE.Texture | null },
  /** The ground patch: where its middle is in the scene, its side, m, and its cells across. */
  patchAt: { value: new THREE.Vector3() },
  patchM: { value: 1 },
  patchCells: { value: 1 },
  /** The travelling square's middle in the scene, and where the scene's origin is on the ground, wrapped by the square. */
  middle: { value: new THREE.Vector2() },
  origin: { value: new THREE.Vector2() },
  middleWide: { value: new THREE.Vector2() },
  originWide: { value: new THREE.Vector2() },
  rider: { value: new THREE.Vector2() },
  eye: { value: new THREE.Vector3() },
  biasM: { value: 0 },
  /** Where the scene's origin is in the patches' pattern, m. */
  patternAt: { value: new THREE.Vector2() },
  /** The country's own shades (country.ts). */
  lush: { value: new THREE.Vector3(1, 1, 1) },
  dryShade: { value: new THREE.Vector3(1, 1, 1) },
  stoneShade: { value: new THREE.Vector3(1, 1, 1) },
  thick: { value: 1 },
  time: { value: 0 },
})
type Uniforms = ReturnType<typeof uniformsOf>

/** A plant's own numbers: how it likes each kind of land, how grown it is here, 0 to 1, and which patches are its own. */
interface Own {
  likes: { value: THREE.Vector3 }
  here: { value: number }
  patchOf: { value: number }
}

function plantMaterial(plant: Plant, uniforms: Uniforms, own: Own): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: plant.sways ? THREE.DoubleSide : THREE.FrontSide })
  const field = fieldOf(plant)
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, own)
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D mask;
        uniform sampler2D heights;
        uniform vec3 patchAt;
        uniform float patchM;
        uniform float patchCells;
        uniform vec2 ${plant.wide ? 'middleWide' : 'middle'};
        uniform vec2 ${plant.wide ? 'originWide' : 'origin'};
        uniform vec2 rider;
        uniform vec3 eye;
        uniform float biasM;
        uniform float time;
        uniform vec2 patternAt;
        uniform vec3 lush;
        uniform vec3 dryShade;
        uniform vec3 stoneShade;
        uniform float thick;
        uniform vec3 likes;
        uniform float here;
        uniform float patchOf;
        // soft patches over the ground some 30 m across, -1 to 1, a different set for each 'k'; the same wherever the scene hangs from
        float patches(vec2 p, float k) {
          vec2 q = p * ${((Math.PI * 2) / PATTERN_M).toFixed(8)};
          return sin(q.x * 37.0 + k * 1.7 + 1.6 * sin(q.y * 17.0 + k)) * sin(q.y * 41.0 + k * 2.3 + 1.6 * sin(q.x * 13.0 + k * 0.7));
        }
        // where in the square, its own size and turn; and its colour
        attribute vec4 spot;
        attribute vec3 tint;
        // the patch's height at a corner of its grid
        float corner(ivec2 c) { return texelFetch(heights, clamp(c, ivec2(0), ivec2(int(patchCells))), 0).r; }`,
      )
      .replace('#include <color_vertex>', plant.bloom ? '#include <color_vertex>\n// the stem keeps its green\nvColor.rgb = mix(vColor.rgb, vColor.rgb * tint, step(0.9, color.r));' : '#include <color_vertex>\nvColor.rgb *= tint;')
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        float ca = cos(spot.w * 6.2831853);
        float sa = sin(spot.w * 6.2831853);
        vec3 objectNormal = vec3(normal.x * ca - normal.z * sa, normal.y, normal.x * sa + normal.z * ca);`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec2 mid = ${plant.wide ? 'middleWide' : 'middle'};
        vec2 from = mid - ${(field / 2).toFixed(1)};
        vec2 at = from + mod(spot.xy + ${plant.wide ? 'originWide' : 'origin'} - from, ${field.toFixed(1)});
        vec2 onPatch = vec2(at.x - patchAt.x, patchAt.z - at.y) / patchM + 0.5;
        vec4 land = texture2D(mask, onPatch);
        float road = min(land.r, min(land.g, land.b));
        // rough ground is painted some of both grass and rock (ground.ts): drier there, and few flowers
        float dry = smoothstep(0.08, 0.2, min(land.r, land.g) - road);
        // the likelihood of this one here, against its own number
        float chance = dot(max(land.rgb - road, 0.0), likes);
        vec2 place = at + patternAt;
        ${plant.drifts ? 'chance *= 1.0 - 0.6 * dry;' : ''}
        ${plant.patchy ? 'chance *= smoothstep(-0.05, 0.45, patches(place, patchOf));' : ''}
        ${plant.shade === 'turf' ? `// drier in some patches than others, thinner and longer in some too
        float sun = patches(place, 3.0);
        float thirst = clamp(dry * 0.85 + sun * 0.3, 0.0, 1.0);
        vColor.rgb *= mix(lush, dryShade, thirst);
        chance *= mix(1.0, thick, dry) * (1.0 - 0.35 * smoothstep(0.3, 0.9, patches(place, 8.0)));
        float longer = 1.0 + 0.4 * patches(place, 5.0);` : plant.shade === 'stone' ? 'vColor.rgb *= stoneShade;\n        float longer = 1.0;' : 'float longer = 1.0;'}
        float number = fract(spot.w * 7.31 + spot.z * 3.17);
        float grown = step(number, chance * 0.999) * step(0.5, land.a) * step(road, 0.02);
        ${plant.shade === 'stone' ? `// all of a stone off the road and the pavement, not its middle alone
        vec2 reach = vec2(spot.z * ${STONE_REACH.toFixed(2)} / patchM, 0.0);
        vec3 r0 = texture2D(mask, onPatch + reach.xy).rgb;
        vec3 r1 = texture2D(mask, onPatch - reach.xy).rgb;
        vec3 r2 = texture2D(mask, onPatch + reach.yx).rgb;
        vec3 r3 = texture2D(mask, onPatch - reach.yx).rgb;
        grown *= step(max(max(min(r0.r, min(r0.g, r0.b)), min(r1.r, min(r1.g, r1.b))), max(min(r2.r, min(r2.g, r2.b)), min(r3.r, min(r3.g, r3.b)))), 0.02);` : ''}
        vec2 cell = onPatch * patchCells;
        ivec2 c = ivec2(floor(cell));
        vec2 f = fract(cell);
        float h00 = corner(c);
        float h10 = corner(c + ivec2(1, 0));
        float h01 = corner(c + ivec2(0, 1));
        float h11 = corner(c + ivec2(1, 1));
        float ground = mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
        float slope = max(abs(h10 - h00), abs(h01 - h00)) * patchCells / patchM;
        // none on a cliff, nor where the ground hasn't loaded
        grown *= step(slope, 1.1) * step(-400.0, min(min(h00, h10), min(h01, h11)));
        // up out of the ground at the square's edge, so none of it pops in
        grown *= 1.0 - smoothstep(${(field * GROWN_OUT[0]).toFixed(1)}, ${(field * GROWN_OUT[1]).toFixed(1)}, distance(at, mid));
        ${plant.wide ? `grown *= smoothstep(${WIDE_FROM_M[0].toFixed(1)}, ${WIDE_FROM_M[1].toFixed(1)}, distance(at, rider));` : ''}
        vec3 p = position * vec3(1.0, longer, 1.0) * spot.z * grown * here;
        vec3 transformed = vec3(p.x * ca - p.z * sa, p.y, p.x * sa + p.z * ca);
        ${plant.sways ? 'transformed.x += (sin(time * 1.7 + at.x * 0.35 + at.y * 0.21) + 0.5 * sin(time * 4.3 + spot.w * 30.0)) * 0.22 * p.y * p.y * 1.6;' : ''}
        transformed += vec3(at.x, patchAt.y + ground, at.y);`,
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        // its depth pulled toward the camera with the ground it stands on, its place kept (ground.ts)
        vec4 nearer = projectionMatrix * viewMatrix * vec4(transformed + normalize(eye - transformed) * biasM, 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;`,
      )
    // lit the same from both sides: a blade is thin
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
  }
  m.customProgramCacheKey = () => `ch-meadow-${plant.sways}-${!!plant.drifts}-${!!plant.wide}-${!!plant.bloom}-${!!plant.patchy}-${plant.shade ?? ''}`
  return m
}

/** Where each of a plant stands in the square, its size, its turn, and its colour. */
export function sow(plant: Pick<Plant, 'count' | 'size' | 'drifts' | 'colours' | 'wide'>, seed: number): { spot: Float32Array; tint: Float32Array } {
  const field = fieldOf(plant)
  const r = randoms(seed)
  const spot = new Float32Array(plant.count * 4)
  const tint = new Float32Array(plant.count * 3)
  const c = new THREE.Color()
  let drift = { x: 0, z: 0, wide: 1, colour: plant.colours[0]! }
  for (let i = 0; i < plant.count; i++) {
    if (plant.drifts && i % 30 === 0) drift = { x: r() * field, z: r() * field, wide: 2 + r() * 6, colour: plant.colours[Math.floor(r() * plant.colours.length)]! }
    const a = r() * Math.PI * 2
    const d = Math.sqrt(r()) * drift.wide
    spot[i * 4] = plant.drifts ? wrapInto(drift.x + Math.cos(a) * d, 0, field) : r() * field
    spot[i * 4 + 1] = plant.drifts ? wrapInto(drift.z + Math.sin(a) * d, 0, field) : r() * field
    spot[i * 4 + 2] = plant.size * (0.7 + r() * r() * 1.1)
    spot[i * 4 + 3] = r()
    c.set(plant.drifts ? drift.colour : plant.colours[Math.floor(r() * plant.colours.length)]!)
    const light = 0.88 + r() * 0.24
    tint.set([c.r * light, c.g * light, c.b * light], i * 3)
  }
  return { spot, tint }
}

export class Meadow {
  readonly group = new THREE.Group()
  private readonly uniforms = uniformsOf()
  private readonly beds: { mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.MeshLambertMaterial>; count: number; wide: boolean; spot: Float32Array; tint: Float32Array; own: Own; in: readonly Country[] | undefined }[]
  private readonly picks = new Uint32Array(Math.max(...PLANTS.map((p) => p.count)))
  /** Where the camera was on the ground, which way its sides faced and how much was drawn when the plants in sight were last picked. */
  private picked: { x: number; z: number; sides: readonly Side[]; share: number } | null = null
  private country: Country | null = null
  private lastS = 0
  private heights: THREE.DataTexture | null = null
  private seen: { geometry: THREE.BufferGeometry | null; version: number } = { geometry: null, version: -1 }

  constructor(private readonly ground: GroundDetail) {
    this.uniforms.patchM.value = ground.level.cells * ground.level.cellM
    this.uniforms.patchCells.value = ground.level.cells
    this.uniforms.biasM.value = ground.level.depthBiasM
    this.beds = PLANTS.map((plant, k) => {
      const g = new THREE.InstancedBufferGeometry()
      g.setIndex(plant.geometry.index)
      for (const [name, a] of Object.entries(plant.geometry.attributes)) g.setAttribute(name, (a as THREE.BufferAttribute).clone())
      const { spot, tint } = sow(plant, k + 21)
      g.setAttribute('spot', new THREE.InstancedBufferAttribute(spot.slice(), 4).setUsage(THREE.DynamicDrawUsage))
      g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint.slice(), 3).setUsage(THREE.DynamicDrawUsage))
      g.instanceCount = plant.count
      const own: Own = { likes: { value: new THREE.Vector3(plant.on.grass, plant.on.rock, plant.on.wood) }, here: { value: 0 }, patchOf: { value: k } }
      const mesh = new THREE.Mesh(g, plantMaterial(plant, this.uniforms, own))
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      this.group.add(mesh)
      return { mesh, count: plant.count, wide: !!plant.wide, spot, tint, own, in: plant.in }
    })
    this.group.visible = false
  }

  /**
   * Once a frame, after the ground patch has moved. `at` is the rider in the scene facing `heading`, `originM` where the
   * scene's origin is on the ground (east, south, m, any fixed start), `share` how much of it to draw, 0 to 1,
   * `country` what kind of country it is, and `projection` the camera's, from the scene to the picture.
   */
  update(at: THREE.Vector3, heading: number, originM: readonly [number, number], eye: THREE.Vector3, seconds: number, share: number, country: Country, projection: THREE.Matrix4): void {
    const mask = this.ground.mask()
    const { geometry, position } = this.ground.mesh
    this.group.visible = !!mask && share > 0 && this.ground.mesh.visible
    if (!this.group.visible) return
    this.readHeights(geometry)
    const u = this.uniforms
    u.mask.value = mask
    u.patchAt.value.copy(position)
    const h = (heading * Math.PI) / 180
    u.middle.value.set(at.x + Math.sin(h) * AHEAD_M, at.z - Math.cos(h) * AHEAD_M)
    // a spot on the ground is `spot - origin` in the scene, whichever anchor the scene hangs from
    u.origin.value.set(wrapInto(-originM[0], 0, FIELD_M), wrapInto(-originM[1], 0, FIELD_M))
    u.middleWide.value.set(at.x + Math.sin(h) * WIDE_AHEAD_M, at.z - Math.cos(h) * WIDE_AHEAD_M)
    u.originWide.value.set(wrapInto(-originM[0], 0, WIDE_M), wrapInto(-originM[1], 0, WIDE_M))
    u.rider.value.set(at.x, at.z)
    u.eye.value.copy(eye)
    u.time.value = seconds
    u.patternAt.value.set(wrapInto(originM[0], 0, PATTERN_M), wrapInto(originM[1], 0, PATTERN_M))
    this.changeTo(country)
    const sides = sidesOf(projection)
    const [eyeX, eyeZ] = [eye.x + originM[0], eye.z + originM[1]]
    const was = this.picked
    const again =
      !was ||
      was.share !== share ||
      Math.hypot(eyeX - was.x, eyeZ - was.z) > PICK_AGAIN_M * 0.9 ||
      sides.some(([x, y, z], i) => Math.hypot(x - was.sides[i]![0], y - was.sides[i]![1], z - was.sides[i]![2]) > PICK_AGAIN_TURN * 0.9)
    if (again) this.picked = { x: eyeX, z: eyeZ, sides, share }
    for (const b of this.beds) {
      const here = b.own.here.value > 0.001
      // one that has only now begun to grow here hasn't been picked since the last time it did
      if (here && (again || !b.mesh.visible)) this.pick(b, Math.round(b.count * share), at, sides)
      b.mesh.visible = here
    }
  }

  /** Puts the plants of a bed that the camera could see at the front of its list, and draws only those. */
  private pick(b: Meadow['beds'][number], count: number, rider: THREE.Vector3, sides: readonly Side[]): void {
    const u = this.uniforms
    const [middle, origin] = b.wide ? [u.middleWide.value, u.originWide.value] : [u.middle.value, u.origin.value]
    const n = inSight(b.spot, count, b.wide, { middle: [middle.x, middle.y], origin: [origin.x, origin.y], rider, sides }, this.picks)
    const g = b.mesh.geometry
    g.instanceCount = n
    for (const [name, from, size] of [['spot', b.spot, 4], ['tint', b.tint, 3]] as const) {
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute
      const to = a.array as Float32Array
      for (let k = 0; k < n; k++) for (let j = 0; j < size; j++) to[k * size + j] = from[this.picks[k]! * size + j]!
      a.clearUpdateRanges()
      a.addUpdateRange(0, n * size)
      a.needsUpdate = n > 0
    }
  }

  /** The country's plants grown and the last one's shrunk away, a little each frame; all at once the first time. */
  private changeTo(country: Country): void {
    const now = performance.now() / 1_000
    const step = this.country === null ? 1 : Math.min(1, Math.max(0, now - this.lastS) / CHANGE_S)
    this.lastS = now
    this.country = country
    for (const { own, in: lands } of this.beds) {
      const to = !lands || lands.includes(country) ? 1 : 0
      own.here.value += Math.max(-step, Math.min(step, to - own.here.value))
    }
    const { lush, dry, stone: grey, thick } = TURF[country]
    const u = this.uniforms
    for (const [shade, to] of [
      [u.lush, lush],
      [u.dryShade, dry],
      [u.stoneShade, grey],
    ] as const)
      shade.value.lerp(SHADE.set(...to), step === 1 ? 1 : Math.min(1, step * 3))
    u.thick.value += (thick - u.thick.value) * (step === 1 ? 1 : Math.min(1, step * 3))
  }

  /** The patch's heights as a picture the plants look themselves up in, painted again when the patch's have changed. */
  private readHeights(geometry: THREE.BufferGeometry): void {
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
    if (!pos || (this.seen.geometry === geometry && this.seen.version === pos.version)) return
    this.seen = { geometry, version: pos.version }
    const n = this.ground.level.cells + 1
    if (!this.heights) {
      this.heights = new THREE.DataTexture(new Float32Array(n * n), n, n, THREE.RedFormat, THREE.FloatType)
      this.uniforms.heights.value = this.heights
    }
    const data = this.heights.image.data as unknown as Float32Array
    for (let i = 0; i < n * n; i++) data[i] = pos.getY(i)
    this.heights.needsUpdate = true
  }

  dispose(): void {
    this.heights?.dispose()
  }
}
const SHADE = new THREE.Vector3()
