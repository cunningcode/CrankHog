import * as THREE from 'three'
import { SUN_AT } from './light'

// Fine detail on the ground near the rider. Outside the few countries with open aerial photos, the
// only open imagery is satellite at 10 m a pixel, a smear at a rider's eye height. So a patch of
// ground a few hundred metres across is laid just over the map's own terrain, and it lightens and
// darkens what the map drew with fine texture picked by the map's land cover: grass, rock and
// scree (and anything steep), forest floor, asphalt grain on the road. It blends as "2× multiply"
// (0.5 leaves a pixel alone), so the photo's colours and the road's markings stay, and it fades
// out with distance and at its edges. The textures are made here, in code: no image files.

export type LonLat = [number, number]
/** What the land is. `bare` is ground nothing grows on: ice, a yard, a car park. */
export type Cover = 'grass' | 'rock' | 'wood' | 'water' | 'bare'
export interface CoverPolygon {
  cover: Cover
  /** Outer ring first, then holes; lon/lat. */
  rings: number[][][]
}

/** What the ground needs from the map. */
export interface GroundSource {
  /** The ground's height as the map draws it, m, or null where it hasn't loaded. */
  height(lon: number, lat: number): number | null
  /** The land cover around a box (west, south, east, north), or null while its tiles are still on the way. */
  cover(box: [number, number, number, number]): CoverPolygon[] | null
  /** The journey's road through the patch, as centre lines (in pieces: a bridge's road is on its deck, not on the ground). */
  road(): LonLat[][]
}

const M_PER_DEG = 111_319.49

/** A patch of ground detail: how fine, how big, and where. */
export interface GroundLevel {
  /** Grid spacing, m, and cells across: the patch is `cells` × `cellM` square. */
  cellM: number
  cells: number
  /** How far ahead of the rider the patch is centred, m, and how far that point may drift before a new one is laid. */
  aheadM: number
  moveM: number
  /** Just over the terrain, m, so it isn't lost in it. */
  liftM: number
  /**
   * How much nearer the camera it counts as when tested against the terrain, m. MapLibre's drawn terrain can sit a
   * few decimetres off the heights it answers queries with (more on steep slopes, and on the far patch's coarser
   * grid), which hid the detail where it was below. Only the depth moves: it's drawn exactly where it is.
   */
  depthBiasM: number
  /** Heights read again per frame once it's down, for terrain that loads (or sharpens) after it was laid. */
  refreshPerFrame: number
  /** The far patch: big shapes (boulders, ledges, clumps of trees) from 150 m out, rather than grass and grit up close. */
  far: boolean
  /** A water surface over the map's water, instead of detail on the land (see the water shader). */
  water?: boolean
}

/** Up close: grass, stones and grit, 512 m across. */
export const NEAR_GROUND: GroundLevel = { cellM: 4, cells: 128, aheadM: 100, moveM: 64, liftM: 0.05, depthBiasM: 0.75, refreshPerFrame: 300, far: false }
/** Further off: boulders, ledges and clumps on the slopes across the valley, 2 km across. */
export const FAR_GROUND: GroundLevel = { cellM: 16, cells: 128, aheadM: 400, moveM: 250, liftM: 0.1, depthBiasM: 2, refreshPerFrame: 150, far: true }
/**
 * The water over the map's seas, lakes and rivers: up close all round the rider (the camera can be turned to look
 * back over it), then out to two kilometres ahead, the far one taking over where the near one fades.
 */
export const NEAR_WATER: GroundLevel = { cellM: 4, cells: 128, aheadM: 0, moveM: 48, liftM: 0.08, depthBiasM: 0.75, refreshPerFrame: 300, far: false, water: true }
export const FAR_WATER: GroundLevel = { cellM: 20, cells: 160, aheadM: 600, moveM: 250, liftM: 0.12, depthBiasM: 2, refreshPerFrame: 150, far: true, water: true }
/** Where a height hasn't loaded: well under the terrain, so nothing shows there until it has. */
const HIDDEN_M = -500
/**
 * The detail texture repeats every TILE_M m, and at 4, 8, 16, 32 and 64 times that for the bigger shapes;
 * texture coordinates wrap at WRAP_M, a multiple of every one of those, so neighbouring patches agree.
 */
const TILE_M = 3
const WRAP_M = TILE_M * 1024
const MASK_PX = 1024
/** The road and verge as TileMap draws them, m wide. */
const TARMAC_M = 5
const VERGE_M = 6.2
/** Heights read per frame while a new patch is being laid. */
const BUILD_PER_FRAME = 2_500

/** Rough ground turns from mostly grass to mostly stones between these heights, m. */
const STONY_FROM_M = 2_200
const STONY_FULL_M = 2_900
/**
 * How much of the ground the map says nothing about is grass, and how much is rock, by its height. Plenty of the country
 * has no land cover on the map, and left as nothing at all it was a flat green sheet beside meadows full of grass.
 */
export function roughMix(eleM: number): { grass: number; rock: number } {
  const t = Math.max(0, Math.min(1, (eleM - STONY_FROM_M) / (STONY_FULL_M - STONY_FROM_M)))
  return { grass: 0.62 - 0.44 * t, rock: 0.24 + 0.4 * t }
}

const hash01 = (n: number) => {
  let x = n | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x ^= x >>> 16
  return (x >>> 0) / 4_294_967_296
}

/** Smooth value noise that tiles: `f` cells across the unit square. */
const valueNoise = (seed: number, f: number) => {
  const g = new Float32Array(f * f)
  for (let i = 0; i < g.length; i++) g[i] = hash01(seed * 7_919 + i * 31 + 17)
  return (x: number, y: number) => {
    const fx = x * f
    const fy = y * f
    const ix = Math.floor(fx)
    const iy = Math.floor(fy)
    const tx = fx - ix
    const ty = fy - iy
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const x0 = ((ix % f) + f) % f
    const y0 = ((iy % f) + f) % f
    const x1 = (x0 + 1) % f
    const y1 = (y0 + 1) % f
    const a = g[y0 * f + x0]!
    const b = g[y0 * f + x1]!
    const c = g[y1 * f + x0]!
    const d = g[y1 * f + x1]!
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
  }
}

/**
 * Cellular noise that tiles: `f` cells across the unit square, a random point in each. Gives, for a
 * spot, how far it is from the nearest point (in cells) and that point's own random value: stones.
 */
const cells = (seed: number, f: number) => {
  const px = new Float32Array(f * f)
  const py = new Float32Array(f * f)
  const val = new Float32Array(f * f)
  for (let i = 0; i < f * f; i++) {
    px[i] = hash01(seed * 104_729 + i * 3)
    py[i] = hash01(seed * 104_729 + i * 3 + 1)
    val[i] = hash01(seed * 104_729 + i * 3 + 2)
  }
  return (x: number, y: number): [number, number] => {
    const fx = x * f
    const fy = y * f
    const ix = Math.floor(fx)
    const iy = Math.floor(fy)
    let best = Infinity
    let v = 0
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = (((ix + dx) % f) + f) % f
        const cy = (((iy + dy) % f) + f) % f
        const c = cy * f + cx
        const d = Math.hypot(ix + dx + px[c]! - fx, iy + dy + py[c]! - fy)
        if (d < best) {
          best = d
          v = val[c]!
        }
      }
    }
    return [best, v]
  }
}

let detailTexture: THREE.DataTexture | null = null
/**
 * One tiling texture, a pattern per channel, each around 0.5: grass (tufts and blades), rock and
 * gravel (stones, each its own shade, on ridged rock), forest floor (blotches and leaf litter),
 * asphalt (fine grain with bright chips of stone).
 */
function detail(): THREE.DataTexture {
  if (detailTexture) return detailTexture
  const S = 256
  const data = new Uint8Array(S * S * 4)
  const n = (seed: number, f: number) => valueNoise(seed, f)
  const g128 = n(12, 128)
  const g32 = n(2, 32)
  const g8 = n(3, 8)
  const r4 = n(4, 4)
  const stones = cells(5, 40)
  const grit = cells(6, 128)
  const w8 = n(7, 8)
  const w32 = n(8, 32)
  const leaves = cells(9, 64)
  const a128 = n(10, 128)
  const a32 = n(11, 32)
  const ridged = (v: number) => 1 - Math.abs(2 * v - 1)
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S
      const v = y / S
      const h = hash01(y * S + x + 99)
      const blade = h > 0.93 ? 0.2 : h < 0.06 ? -0.2 : 0
      const grass = 0.5 + 0.4 * (g128(u, v) - 0.5) + 0.35 * (g32(u, v) - 0.5) + 0.3 * (g8(u, v) - 0.5) + blade
      // stones: lit in the middle, dark in the gaps between them, each a shade of its own
      const [sd, sv] = stones(u, v)
      const [gd, gv] = grit(u, v)
      const rock = 0.5 + 0.3 * (ridged(r4(u, v)) - 0.55) + 0.4 * (0.45 - sd) + 0.22 * (sv - 0.5) + 0.12 * (gv - 0.5) - (gd > 0.62 ? 0.08 : 0)
      const [ld, lv] = leaves(u, v)
      const wood = 0.5 + 0.4 * (w8(u, v) - 0.5) + 0.3 * (w32(u, v) - 0.5) + (ld < 0.35 ? 0.25 * (lv - 0.5) : -0.06)
      const chip = h > 0.985 ? 0.22 : h < 0.01 ? -0.15 : 0
      const asphalt = 0.5 + 0.35 * (a128(u, v) - 0.5) + 0.15 * (a32(u, v) - 0.5) + chip
      const i = (y * S + x) * 4
      data[i] = byte(grass)
      data[i + 1] = byte(rock)
      data[i + 2] = byte(wood)
      data[i + 3] = byte(asphalt)
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  detailTexture = t
  return t
}

const vertexShader = /* glsl */ `
attribute vec3 tri;
attribute vec2 maskUv;
uniform vec3 eye;
uniform float depthBiasM;
varying vec3 vTri;
varying vec2 vMask;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vTri = tri;
  vMask = maskUv;
  vNormal = normal;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vec4 clip = projectionMatrix * viewMatrix * w;
  // the same point moved toward the camera: its depth is used, the point's own place on screen kept
  vec4 nearer = projectionMatrix * viewMatrix * vec4(w.xyz + normalize(eye - w.xyz) * depthBiasM, 1.0);
  gl_Position = vec4(clip.xy, nearer.z / nearer.w * clip.w, clip.w);
}
`

const fragmentShader = /* glsl */ `
uniform sampler2D detail;
uniform sampler2D mask;
uniform vec3 rider;
uniform float tileM;
varying vec3 vTri;
varying vec2 vMask;
varying vec3 vNormal;
varying vec3 vWorld;
// the detail texture at a size, from above on the flat and from the side on steep banks, so neither stretches
vec4 tri(float size, vec3 bw) {
  return texture2D(detail, vTri.xz / size) * bw.y + texture2D(detail, vTri.xy / size + 0.37) * bw.z + texture2D(detail, vTri.zy / size + 0.61) * bw.x;
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 bw = pow(abs(n), vec3(4.0));
  bw /= bw.x + bw.y + bw.z;
  // what the land is: red grass, green rock, blue woods, white road, some of both red and green for rough ground the map
  // says nothing about, black anything else (yards, ice, water)
  vec3 m = texture2D(mask, vMask).rgb;
  float road = min(m.r, min(m.g, m.b));
  float grass = m.r - road;
  float rock = m.g - road;
  float wood = m.b - road;
  float other = 1.0 - max(m.r, max(m.g, m.b));
  // anything steep is rock, whatever the map says
  float steep = smoothstep(0.8, 0.55, n.y);
  rock += steep * (grass + wood + other);
  grass *= 1.0 - steep;
  wood *= 1.0 - steep;
  other *= 1.0 - steep;
  float dist = distance(vWorld.xz, rider.xz);
  // off the water (cut out of the mask's alpha)
  float edge = smoothstep(0.0, 0.1, min(min(vMask.x, vMask.y), min(1.0 - vMask.x, 1.0 - vMask.y))) * texture2D(mask, vMask).a;
#ifdef FAR
  // boulders and ledges, and slabs of cliff, on rock; clumps on the forest floor; soft patches in meadows
  float v = rock * ((tri(tileM * 8.0, bw).g - 0.5) * 0.6 + (tri(tileM * 64.0, bw).g - 0.5) * 0.55)
    + wood * (tri(tileM * 4.0, bw).b - 0.5) * 0.7
    + (grass + other) * ((texture2D(detail, vTri.xz / (tileM * 16.0)).r - 0.5) * 0.45 + (texture2D(detail, vTri.xz / (tileM * 64.0) + 0.5).r - 0.5) * 0.35);
  float fade = smoothstep(110.0, 180.0, dist) * (1.0 - smoothstep(900.0, 1400.0, dist)) * edge;
  gl_FragColor = vec4(vec3(0.5 + v * fade), 1.0);
#else
  vec4 d = tri(tileM, bw) - 0.5;
  float v = grass * d.r + rock * d.g * 0.95 + wood * d.b * 0.9 + road * d.a * 0.45 + other * d.a * 0.4;
  // big soft patches, so the repeat doesn't show, and boulders among the grit
  v += (texture2D(detail, vTri.xz / (tileM * 16.0)).r - 0.5) * (grass + wood) * 0.35;
  v += (tri(tileM * 8.0, bw).g - 0.5) * rock * 0.45;
  float fade = (1.0 - smoothstep(35.0, 180.0, dist)) * edge;
  // a touch greener on grass, as meadows look from up close
  vec3 tint = vec3(-0.015, 0.02, -0.025) * grass;
  gl_FragColor = vec4(vec3(0.5 + v * fade) + tint * fade, 1.0);
#endif
}
`

// Water: the aerial photo's own colour shows through where you look down into it, the sky reflects off it more and
// more toward the horizon (Fresnel), and travelling ripples move it all: a few long swells everywhere, short chop up
// close. The sun glints off the ripples, and a thin line of foam runs along the shore.
const waterShader = /* glsl */ `
uniform sampler2D mask;
uniform vec3 rider;
uniform vec3 eye;
uniform float time;
uniform vec3 sun;
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 deep;
varying vec3 vTri;
varying vec2 vMask;
varying vec3 vWorld;
// the slope (east, north) of one travelling wave: amplitude a m, wavelength len m, at speed m/s along dir. It fades out
// with distance before it's too fine to draw (a few pixels a wavelength), or it beats against the others in moiré:
// far off, water reads as smooth, and is
float fadeFor(float len, float dist) {
  return 1.0 - smoothstep(10.0 * len, 26.0 * len, dist);
}
vec2 wave(vec2 p, vec2 dir, float len, float a, float speed, float dist) {
  float k = 6.2831853 / len;
  return dir * (a * k * cos(dot(p, dir) * k - time * speed * k)) * fadeFor(len, dist);
}
void main() {
  float m = texture2D(mask, vMask).r;
  if (m < 0.004) discard;
  float dist = distance(vWorld.xz, rider.xz);
  float edge = smoothstep(0.0, 0.08, min(min(vMask.x, vMask.y), min(1.0 - vMask.x, 1.0 - vMask.y)));
#ifdef FAR
  // from where the near patch fades out, long and soft into the photo by the far one's edge
  float lod = smoothstep(180.0, 250.0, dist) * (1.0 - smoothstep(1300.0, 2100.0, dist));
  float chop = 0.0;
#else
  float lod = 1.0 - smoothstep(180.0, 250.0, dist);
  float chop = 1.0 - smoothstep(50.0, 180.0, dist);
#endif
  vec2 p = vTri.xz;
  vec2 g = wave(p, normalize(vec2(0.6, 0.8)), 38.0, 0.16, 2.2, dist)
    + wave(p, normalize(vec2(1.0, 0.35)), 11.0, 0.05, 1.2, dist)
    + wave(p, normalize(vec2(-0.45, 1.0)), 6.3, 0.032, 0.95, dist)
    + wave(p, normalize(vec2(0.8, -0.7)), 3.4, 0.016, 0.75, dist)
    + (wave(p, normalize(vec2(-0.9, -0.25)), 1.9, 0.009, 0.55, dist) + wave(p, normalize(vec2(0.15, 0.97)), 1.15, 0.005, 0.45, dist)) * chop;
  // the surface's normal in the scene (x east, y up, z south)
  vec3 n = normalize(vec3(-g.x, 1.0, g.y));
  vec3 v = normalize(eye - vWorld);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n);
  vec3 sky = mix(horizon, zenith, clamp(r.y * 2.2, 0.0, 1.0));
  vec3 h = normalize(sun + v);
  float nh = max(dot(n, h), 0.0);
  float glint = pow(nh, 260.0) * 2.4 + pow(nh, 36.0) * 0.07;
  vec3 col = mix(deep, sky, fres) + vec3(1.0, 0.97, 0.9) * glint;
  // foam where it meets the shore
  float shore = smoothstep(0.06, 0.3, m) * (1.0 - smoothstep(0.3, 0.75, m));
  col = mix(col, vec3(0.93, 0.95, 0.96), shore * 0.5 * (0.6 + 0.4 * chop));
  float a = clamp(mix(0.42, 0.93, fres) + glint, 0.0, 1.0) * smoothstep(0.02, 0.5, m) * lod * edge;
  gl_FragColor = vec4(col, a);
}
`

interface Patch {
  lon0: number
  lat0: number
  ele0: number
  lons: Float64Array
  lats: Float64Array
  geometry: THREE.BufferGeometry
  mask: THREE.CanvasTexture
  toLon: number
  toLat: number
  /** When to paint the land cover again (it hadn't all loaded), ms, and how many times it has been tried. */
  repaintAt: number
  tries: number
  /** How many land cover shapes the last painting found. */
  drawn: number
}

/** How often, and how many times, a patch's land cover is painted again while its tiles are still loading. */
const REPAINT_MS = 1_500
const REPAINT_TRIES = 8

export class GroundDetail {
  readonly mesh: THREE.Mesh
  private readonly material: THREE.ShaderMaterial
  private patch: Patch | null = null
  private building: Generator<void, Patch> | null = null
  private refreshAt = 0
  private refreshed = false
  /** The cosine that turns longitude into metres for texture coordinates: fixed once, so every patch agrees. */
  private k: number | null = null
  private readonly canvases = [document.createElement('canvas'), document.createElement('canvas')]
  private canvasTurn = 0

  constructor(
    private readonly src: GroundSource,
    readonly level: GroundLevel,
  ) {
    const shared = {
      defines: level.far ? { FAR: '' } : {},
      vertexShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }
    this.material = level.water
      ? new THREE.ShaderMaterial({
          ...shared,
          uniforms: {
            mask: { value: null },
            rider: { value: new THREE.Vector3() },
            eye: { value: new THREE.Vector3() },
            depthBiasM: { value: level.depthBiasM },
            time: { value: 0 },
            // the scene's sun (rider-layer's light), and the sky MapLibre draws over the 3D view
            sun: { value: new THREE.Vector3(...SUN_AT).normalize() },
            zenith: { value: new THREE.Color('#4d97e0') },
            horizon: { value: new THREE.Color('#d3e6f5') },
            deep: { value: new THREE.Color('#14485a') },
          },
          fragmentShader: waterShader,
          blending: THREE.NormalBlending,
        })
      : new THREE.ShaderMaterial({
          ...shared,
          uniforms: {
            detail: { value: detail() },
            mask: { value: null },
            rider: { value: new THREE.Vector3() },
            eye: { value: new THREE.Vector3() },
            depthBiasM: { value: level.depthBiasM },
            tileM: { value: TILE_M },
          },
          fragmentShader,
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.DstColorFactor,
          blendDst: THREE.SrcColorFactor,
          blendSrcAlpha: THREE.ZeroFactor,
          blendDstAlpha: THREE.OneFactor,
        })
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    // under the riders, trees and buildings; water over the land's detail
    this.mesh.renderOrder = level.water ? 0 : -1
    for (const c of this.canvases) c.width = c.height = MASK_PX
  }

  /**
   * Once a frame: keeps a patch laid around `centre` (a little ahead of the rider), a slice of work at a
   * time, and moves it into the scene. `local` places a point in the scene; `rider` is where the rider is in it.
   */
  update(centre: LonLat, ele: number, local: (lon: number, lat: number, ele: number) => THREE.Vector3, rider: THREE.Vector3): void {
    const p = this.patch
    const drift = p ? Math.hypot((centre[0] - p.lon0) * M_PER_DEG * Math.cos((p.lat0 * Math.PI) / 180), (centre[1] - p.lat0) * M_PER_DEG) : Infinity
    if (!this.building && drift > this.level.moveM) this.building = this.build(centre[0], centre[1], ele)
    if (this.building) {
      const next = this.building.next()
      if (next.done) {
        this.building = null
        if (this.patch) {
          this.patch.geometry.dispose()
          this.patch.mask.dispose()
        }
        this.patch = next.value
        this.mesh.geometry = next.value.geometry
        this.material.uniforms.mask!.value = next.value.mask
        this.mesh.visible = true
      }
    } else if (this.patch && performance.now() > this.patch.repaintAt) this.repaint(this.patch)
    else this.refresh()
    if (this.patch) this.mesh.position.copy(local(this.patch.lon0, this.patch.lat0, this.patch.ele0))
    ;(this.material.uniforms.rider!.value as THREE.Vector3).copy(rider)
  }

  /** The patch's land cover as painted (its alpha is 0 on water), or null before there's a patch: the shadows go by it (light.ts). */
  mask(): THREE.Texture | null {
    return this.patch?.mask ?? null
  }

  /** Has the land cover painted again soon: a town's streets and gardens have come in. */
  coverChanged(): void {
    if (this.patch) this.patch.repaintAt = Math.min(this.patch.repaintAt, performance.now())
  }

  /** The clock, s: the water's ripples move with it. */
  tick(seconds: number): void {
    const t = this.material.uniforms.time
    if (t) t.value = seconds
  }

  /** Where the camera is, in the scene, this frame. */
  setEye(eye: THREE.Vector3): void {
    ;(this.material.uniforms.eye!.value as THREE.Vector3).copy(eye)
  }

  dispose(): void {
    this.patch?.geometry.dispose()
    this.patch?.mask.dispose()
    this.material.dispose()
  }

  /** Lays a patch centred on (lon0, lat0): the heights a slice per frame, then the land cover. */
  private *build(lon0: number, lat0: number, ele0: number): Generator<void, Patch> {
    this.k ??= Math.cos((lat0 * Math.PI) / 180)
    const k = this.k
    const { cells, cellM, liftM } = this.level
    const n = cells + 1
    const count = n * n
    const toLon = 1 / (M_PER_DEG * Math.cos((lat0 * Math.PI) / 180))
    const toLat = 1 / M_PER_DEG
    const lons = new Float64Array(count)
    const lats = new Float64Array(count)
    const position = new Float32Array(count * 3)
    const tri = new Float32Array(count * 3)
    const maskUv = new Float32Array(count * 2)
    const baseE = Math.floor((lon0 * M_PER_DEG * k) / WRAP_M) * WRAP_M
    const baseN = Math.floor((lat0 * M_PER_DEG) / WRAP_M) * WRAP_M
    const baseH = Math.floor(ele0 / WRAP_M) * WRAP_M
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const v = j * n + i
        const east = (i - cells / 2) * cellM
        const north = (j - cells / 2) * cellM
        const lon = lon0 + east * toLon
        const lat = lat0 + north * toLat
        lons[v] = lon
        lats[v] = lat
        const h = this.src.height(lon, lat)
        position[v * 3] = east
        position[v * 3 + 1] = h === null ? HIDDEN_M : h - ele0 + liftM
        position[v * 3 + 2] = -north
        tri[v * 3] = lon * M_PER_DEG * k - baseE
        tri[v * 3 + 1] = (h ?? ele0) - baseH
        tri[v * 3 + 2] = lat * M_PER_DEG - baseN
        maskUv[v * 2] = i / cells
        maskUv[v * 2 + 1] = j / cells
        if (v % BUILD_PER_FRAME === BUILD_PER_FRAME - 1) yield
      }
    }
    const index = new Uint16Array(cells * cells * 6)
    let o = 0
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const a = j * n + i
        index.set([a, a + 1, a + n, a + 1, a + n + 1, a + n], o)
        o += 6
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setAttribute('tri', new THREE.BufferAttribute(tri, 3))
    geometry.setAttribute('maskUv', new THREE.BufferAttribute(maskUv, 2))
    geometry.setIndex(new THREE.BufferAttribute(index, 1))
    geometry.computeVertexNormals()
    this.refreshAt = 0
    this.refreshed = false
    yield
    const { texture, drawn } = this.paint(lon0, lat0, ele0, toLon, toLat)
    return { lon0, lat0, ele0, lons, lats, geometry, mask: texture, toLon, toLat, repaintAt: performance.now() + REPAINT_MS, tries: 1, drawn }
  }

  /** The land cover as colours (see the shader), with the verge and the road on top. */
  private paint(lon0: number, lat0: number, ele0: number, toLon: number, toLat: number): { texture: THREE.CanvasTexture; drawn: number } {
    const canvas = this.canvases[this.canvasTurn]!
    this.canvasTurn = 1 - this.canvasTurn
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, MASK_PX, MASK_PX)
    const size = this.level.cells * this.level.cellM
    const px = MASK_PX / size
    const x = (lon: number) => ((lon - lon0) / toLon + size / 2) * px
    const y = (lat: number) => ((lat - lat0) / toLat + size / 2) * px
    const west = lon0 - (size / 2) * toLon
    const east = lon0 + (size / 2) * toLon
    const south = lat0 - (size / 2) * toLat
    const north = lat0 + (size / 2) * toLat
    const found = this.src.cover([west, south, east, north])
    const cover = found ?? []
    let drawn = 0
    if (this.level.water) {
      // the water in white, its shores softened a metre or two so the foam and the fade have somewhere to go
      ctx.filter = `blur(${Math.max(1, Math.round(1.5 * px))}px)`
      ctx.fillStyle = '#fff'
      for (const poly of cover) {
        if (poly.cover !== 'water') continue
        ctx.beginPath()
        for (const ring of poly.rings) {
          ring.forEach(([lon, lat], i) => (i === 0 ? ctx.moveTo(x(lon!), y(lat!)) : ctx.lineTo(x(lon!), y(lat!))))
          ctx.closePath()
        }
        ctx.fill('evenodd')
        drawn++
      }
      ctx.filter = 'none'
      const t = new THREE.CanvasTexture(canvas)
      t.flipY = false
      t.generateMipmaps = false
      t.minFilter = THREE.LinearFilter
      t.magFilter = THREE.LinearFilter
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
      return { texture: t, drawn: found === null ? -1 : drawn }
    }
    // under it all, once the map has had its say, rough ground: a stretch it has nothing for isn't left empty
    if (found) {
      const { grass, rock } = roughMix(ele0)
      ctx.fillStyle = `rgb(${Math.round(grass * 255)}, ${Math.round(rock * 255)}, 0)`
      ctx.fillRect(0, 0, MASK_PX, MASK_PX)
    }
    for (const [kind, colour] of [
      ['bare', '#000'],
      ['grass', '#f00'],
      ['rock', '#0f0'],
      ['wood', '#00f'],
    ] as const) {
      ctx.fillStyle = colour
      for (const poly of cover) {
        if (poly.cover !== kind) continue
        const outer = poly.rings[0]
        if (!outer) continue
        let w = Infinity
        let e = -Infinity
        let s = Infinity
        let nn = -Infinity
        for (const [lon, lat] of outer) {
          w = Math.min(w, lon!)
          e = Math.max(e, lon!)
          s = Math.min(s, lat!)
          nn = Math.max(nn, lat!)
        }
        if (e < west || w > east || nn < south || s > north) continue
        ctx.beginPath()
        for (const ring of poly.rings) {
          ring.forEach(([lon, lat], i) => (i === 0 ? ctx.moveTo(x(lon!), y(lat!)) : ctx.lineTo(x(lon!), y(lat!))))
          ctx.closePath()
        }
        ctx.fill('evenodd')
        drawn++
      }
    }
    // the water cut out (the mask's alpha: no detail there, the water's own surface goes over it)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = '#000'
    for (const poly of cover) {
      if (poly.cover !== 'water') continue
      ctx.beginPath()
      for (const ring of poly.rings) {
        ring.forEach(([lon, lat], i) => (i === 0 ? ctx.moveTo(x(lon!), y(lat!)) : ctx.lineTo(x(lon!), y(lat!))))
        ctx.closePath()
      }
      ctx.fill('evenodd')
    }
    ctx.globalCompositeOperation = 'source-over'
    // the gravel verge, then the tarmac
    const road = this.src.road()
    ctx.lineJoin = ctx.lineCap = 'round'
    for (const [colour, width] of [
      ['#0f0', VERGE_M],
      ['#fff', TARMAC_M],
    ] as const) {
      ctx.strokeStyle = colour
      ctx.lineWidth = width * px
      ctx.beginPath()
      for (const piece of road) piece.forEach(([lon, lat], i) => (i === 0 ? ctx.moveTo(x(lon), y(lat)) : ctx.lineTo(x(lon), y(lat))))
      ctx.stroke()
    }
    const t = new THREE.CanvasTexture(canvas)
    t.flipY = false
    t.generateMipmaps = false
    t.minFilter = THREE.LinearFilter
    t.magFilter = THREE.LinearFilter
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
    return { texture: t, drawn: found === null ? -1 : drawn }
  }

  /** Paints the patch's land cover again, now more of its tiles have loaded. */
  private repaint(p: Patch): void {
    const { texture, drawn } = this.paint(p.lon0, p.lat0, p.ele0, p.toLon, p.toLat)
    p.mask.dispose()
    p.mask = texture
    this.material.uniforms.mask!.value = texture
    p.tries++
    // done once a painting finds what the last one did: its tiles have all come in. Finding nothing can
    // be right (a town has no land cover), so that only stops it once the tries run out
    const settled = drawn > 0 && drawn === p.drawn
    p.drawn = drawn
    p.repaintAt = settled || p.tries >= REPAINT_TRIES ? Infinity : performance.now() + REPAINT_MS
  }

  /** Reads a slice of the patch's heights again, for terrain that loads (or sharpens) after it was laid. */
  private refresh(): void {
    const p = this.patch
    if (!p) return
    const pos = p.geometry.getAttribute('position') as THREE.BufferAttribute
    const tri = p.geometry.getAttribute('tri') as THREE.BufferAttribute
    const count = pos.count
    const baseH = Math.floor(p.ele0 / WRAP_M) * WRAP_M
    for (let c = 0; c < this.level.refreshPerFrame; c++) {
      const v = this.refreshAt
      const h = this.src.height(p.lons[v]!, p.lats[v]!)
      const y = h === null ? HIDDEN_M : h - p.ele0 + this.level.liftM
      if (Math.abs(pos.getY(v) - y) > 0.01) {
        pos.setY(v, y)
        tri.setY(v, (h ?? p.ele0) - baseH)
        this.refreshed = true
      }
      this.refreshAt = (v + 1) % count
      // once round the whole patch, what changed goes up to the GPU together
      if (this.refreshAt === 0 && this.refreshed) {
        this.refreshed = false
        pos.needsUpdate = true
        tri.needsUpdate = true
        p.geometry.computeVertexNormals()
      }
    }
  }
}
