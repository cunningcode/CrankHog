import * as THREE from 'three'

// The journey's road close to the rider, as a surface of its own: worn asphalt with darker wheel tracks, patches and
// sealed cracks, a broken edge onto gravel in the country and a kerb and pavement in a town, the grade's colour down
// each edge and dashes down the middle. MapLibre draws the road further off as flat lines painted onto its ground, tile by
// tile, and up close those showed: one plain grey, with a step in its edge wherever two tiles met. This covers them
// near the rider and fades into them. All of it is worked out in the shader: no image files.

/** Half the road, and how far out from its middle the surface goes (pavement or gravel), m. */
export const SURFACE_HALF_M = 4.4
/** Half the tarmac, m. */
const TARMAC_HALF_M = 2.5
/** The most ground over the tarmac's edge, m, that it's drawn through: more than this is a bank or a wall in front of it. */
const UNDER_MAX_M = 2
/** Less than this over it is only the camber the ground's heights leave; and how far along the road either side it counts, m. */
const UNDER_LEAST_M = 0.15
const UNDER_REACH_M = 14
const BEHIND_M = 70
const AHEAD_M = 260
/** Along the road, m, between rows; and where the points of a row are, m from the middle. */
const STEP_M = 2
const ACROSS = [-SURFACE_HALF_M, -3.1, -2.5, -1, 1, 2.5, 3.1, SURFACE_HALF_M] as const
/** Laid again once the rider has gone this far, m, or after this long, ms (the ground under it sharpens as it loads). */
const AGAIN_M = 24
const AGAIN_MS = 2_500
/** A pavement shorter than this, m, isn't there. */
const LEAST_PAVED_M = 10
/** Out of sight until its ground has loaded. */
const HIDDEN_M = -500
/** Shader numbers stay small this way: how far along is counted from a multiple of this, m, which the patterns and the dashes repeat in. */
const WRAP_M = 4_200

export interface RoadSource {
  /** A spot `off` m to the right of the road's middle at `m` along it: where, and the drawn ground's height there (null while it hasn't loaded). */
  at(m: number, off: number): { lon: number; lat: number; ele: number | null }
  lengthM: number
  bridged(m: number): boolean
  /** The colour of the stripe down its edges. */
  stripeAt(m: number): string
  /** How built-up a side is at `m`, 0 to 1 (1 has a kerb and a pavement), and whether a side street comes in there. */
  side(m: number, side: 1 | -1): { town: number; joins: boolean }
}

const vertexShader = /* glsl */ `
attribute vec2 road;
attribute vec3 stripe;
attribute vec2 sides;
attribute float solid;
attribute float under;
uniform vec3 eye;
varying vec2 vRoad;
varying vec3 vStripe;
varying vec2 vSides;
varying float vSolid;
varying float vUnder;
varying vec3 vWorld;
void main() {
  vUnder = under;
  vRoad = road;
  vStripe = stripe;
  vSides = sides;
  vSolid = solid;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  // its depth pulled toward the camera so the drawn terrain doesn't hide it, its place kept (ground.ts): further where
  // that ground stands over the tarmac, as it does by a metre inside some hairpins: the legs there can be 11 m apart, and the
  // ground's heights are 6 m apart, so the upper leg's reach the lower road
  vec4 clip = projectionMatrix * viewMatrix * w;
  vec4 nearer = projectionMatrix * viewMatrix * vec4(w.xyz + (eye - w.xyz) * min(0.6, (0.6 + under * 4.5) / distance(eye, w.xyz)), 1.0);
  gl_Position = vec4(clip.xy, nearer.z / nearer.w * clip.w, clip.w);
}
`

const fragmentShader = /* glsl */ `
uniform vec3 rider;
varying vec2 vRoad;
varying vec3 vStripe;
varying vec2 vSides;
varying float vSolid;
varying float vUnder;
varying vec3 vWorld;
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// a line at x = at, w wide, as sharp as the picture allows
float band(float x, float at, float w, float px) {
  return 1.0 - smoothstep(w * 0.5 - px * 0.5, w * 0.5 + px * 0.5, abs(x - at));
}
void main() {
  float m = vRoad.x;
  float x = vRoad.y;
  float side = abs(x);
  float dist = distance(vWorld.xz, rider.xz);
  // how much of the road a pixel covers: detail finer than that is let go before it shimmers
  float px = max(fwidth(x), 0.004);
  float fine = 1.0 - smoothstep(0.05, 0.3, px);
  float town = x < 0.0 ? vSides.x : vSides.y;

  // asphalt: its own grey changes along the way, darker and smoother where wheels run, paler and dusty at the edge
  float broad = noise(vec2(m * 0.07, x * 0.35)) - 0.5;
  float mottle = noise(vec2(m * 0.9, x * 1.7)) - 0.5;
  float grain = noise(vec2(m, x) * 23.0) - 0.5;
  vec3 tar = vec3(0.335, 0.34, 0.35) + broad * 0.07 + mottle * 0.035 * fine + grain * 0.07 * fine;
  float tracks = exp(-pow((side - 1.15) / 0.38, 2.0));
  tar -= tracks * 0.032;
  tar += smoothstep(1.7, 2.5, side) * vec3(0.05, 0.045, 0.035) * (0.6 + noise(vec2(m * 0.4, x)));
  // now and then a patch, laid later and darker, its seam sealed
  float cell = floor(m / 14.0);
  float r = hash(vec2(cell, 7.0));
  if (r < 0.34) {
    float at = (cell + 0.25 + hash(vec2(cell, 3.0)) * 0.4) * 14.0;
    float lane = hash(vec2(cell, 5.0)) < 0.5 ? -1.15 : 1.15;
    vec2 q = abs(vec2(m - at, x - lane)) - vec2(1.0 + r * 5.0, 0.55 + hash(vec2(cell, 9.0)) * 0.45);
    float d = max(q.x, q.y) + (noise(vec2(m, x) * 2.6) - 0.5) * 0.14;
    tar -= (1.0 - smoothstep(-0.05 - px, 0.05 + px, d)) * 0.04;
    tar -= band(d, 0.0, 0.07, px) * 0.05 * fine * smoothstep(0.35, 0.6, noise(vec2(m, x) * 1.4 + 31.0));
  }
  // cracks: one along a lane that comes and goes, and some across
  float wander = (noise(vec2(m * 0.32, 11.0)) - 0.5) * 0.9 + (noise(vec2(m * 1.9, 4.0)) - 0.5) * 0.16;
  float along = band(x, 0.5 + wander, 0.035, px) * smoothstep(0.55, 0.7, noise(vec2(m * 0.045, 21.0)));
  float every = floor(m / 9.0);
  float acrossAt = (every + 0.5) * 9.0 + (noise(vec2(x * 1.3, every * 3.1)) - 0.5) * 1.1;
  float across = band(m, acrossAt, 0.035, max(fwidth(m), 0.004)) * step(hash(vec2(every, 13.0)), 0.3);
  tar -= max(along, across) * 0.13 * fine;
  // dashes down the middle, 3 m and 4.5 m apart, worn thin in places
  float worn = 0.62 + 0.38 * smoothstep(0.3, 0.55, noise(vec2(m * 1.3, x * 9.0) * mix(0.4, 1.0, fine)));
  float dash = band(x, 0.0, 0.13, px) * step(fract(m / 7.5), 0.4) * worn;
  vec3 c = mix(tar, vec3(0.93, 0.92, 0.88), dash * 0.86);
  // the grade's colour down each edge
  c = mix(c, vStripe, band(side, 2.3, 0.26, px) * (0.72 + 0.28 * worn));

  // the country's edge: the tarmac breaks up onto gravel, always outside the line of the grade's colour (which ends at
  // 2.43, and came out jagged where the breaks ate into it), and the gravel thins out into the grass
  float broken = 2.5 + noise(vec2(m * 1.1, x > 0.0 ? 3.0 : 17.0)) * 0.24 + noise(vec2(m * 5.0, x > 0.0 ? 9.0 : 27.0)) * 0.1 * fine;
  float stones = noise(vec2(m, x) * 9.0) - 0.5;
  vec3 gravel = vec3(0.56, 0.525, 0.46) + stones * 0.2 * fine + broad * 0.1;
  float off = smoothstep(broken - px, broken + px, side);
  // never inside the map's own pale verge under it (3.1), whose flat grey showed through the gaps
  float edge = 3.42 + noise(vec2(m * 0.55, x > 0.0 ? 41.0 : 63.0)) * 0.7 + stones * 0.12 * fine;
  // where the ground stands over the road, the foot of the bank: out over the map's own edge line, which climbs it
  edge = mix(edge, 4.7, smoothstep(0.05, 0.3, vUnder));
  vec3 country = mix(c, gravel * mix(0.78, 1.0, smoothstep(0.0, 0.2, side - broken)), off);
  float countryA = 1.0 - smoothstep(edge - 0.25, edge + 0.25, side);

  // a town's: a gutter, a kerb with its face in shade and its top in the light, and slabs of pavement
  float slabs = max(band(fract(m / 1.2) * 1.2, 0.0, 0.05, max(fwidth(m), 0.004)), band(fract((side - 2.92) / 0.72) * 0.72, 0.0, 0.05, px));
  float shade = hash(vec2(floor(m / 1.2), floor((side - 2.92) / 0.72))) - 0.5;
  vec3 paving = vec3(0.63, 0.615, 0.585) + shade * 0.05 * fine + mottle * 0.05 * fine - slabs * 0.12 * fine;
  vec3 street = mix(c, vec3(0.42, 0.415, 0.41), smoothstep(2.46 - px, 2.46 + px, side));
  street = mix(street, vec3(0.3, 0.295, 0.29), smoothstep(2.66 - px, 2.66 + px, side));
  street = mix(street, vec3(0.75, 0.74, 0.715), smoothstep(2.74 - px, 2.74 + px, side));
  street = mix(street, paving, smoothstep(2.92 - px, 2.92 + px, side));
  float t = smoothstep(0.45, 0.55, town);
  c = mix(country, street, t);
  float a = mix(countryA, 1.0 - smoothstep(4.3, 4.4, side), t);

  // into the map's own lines further off
  a *= 1.0 - smoothstep(170.0, 235.0, dist);
  gl_FragColor = vec4(c, a * vSolid);
}
`

export class RoadSurface {
  readonly mesh: THREE.Mesh
  private readonly material: THREE.ShaderMaterial
  private from: { lon: number; lat: number; ele: number } | null = null
  private laidAt = 0
  private laidM = -Infinity
  private readonly rows = Math.floor((BEHIND_M + AHEAD_M) / STEP_M) + 1

  constructor(private readonly src: RoadSource) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { rider: { value: new THREE.Vector3() }, eye: { value: new THREE.Vector3() } },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const n = this.rows * ACROSS.length
    const g = new THREE.BufferGeometry()
    for (const [name, size] of [['position', 3], ['road', 2], ['stripe', 3], ['sides', 2], ['solid', 1], ['under', 1]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size))
    const index: number[] = []
    for (let j = 0; j < this.rows - 1; j++)
      for (let i = 0; i < ACROSS.length - 1; i++) {
        const a = j * ACROSS.length + i
        const b = a + ACROSS.length
        index.push(a, a + 1, b, a + 1, b + 1, b)
      }
    g.setIndex(index)
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    // over the lifted shade, under the ground's grain (which gives the asphalt its grit)
    this.mesh.renderOrder = -1.5
  }

  /** Has it laid again at the next frame (the town's streets have come in, or the ground has moved). */
  again(): void {
    this.laidM = -Infinity
  }

  /** Once a frame. `atM` and `dir`: the rider's place and way; `local` puts a place in the scene. */
  update(atM: number, dir: 1 | -1, ele: number, now: number, local: (lon: number, lat: number, ele: number) => THREE.Vector3, rider: THREE.Vector3, eye: THREE.Vector3): void {
    if (Math.abs(atM - this.laidM) > AGAIN_M || now - this.laidAt > AGAIN_MS) this.lay(atM, dir, ele, now)
    if (this.from) this.mesh.position.copy(local(this.from.lon, this.from.lat, this.from.ele))
    ;(this.material.uniforms.rider!.value as THREE.Vector3).copy(rider)
    ;(this.material.uniforms.eye!.value as THREE.Vector3).copy(eye)
  }

  private lay(atM: number, dir: 1 | -1, ele: number, now: number): void {
    this.laidM = atM
    this.laidAt = now
    const { src } = this
    const middle = src.at(atM, 0)
    const from = { lon: middle.lon, lat: middle.lat, ele }
    this.from = from
    const kx = 111_319.49 * Math.cos((from.lat * Math.PI) / 180)
    const g = this.mesh.geometry
    const put = (name: string) => g.getAttribute(name) as THREE.BufferAttribute
    const [position, road, stripe, sides, solid, under] = [put('position'), put('road'), put('stripe'), put('sides'), put('solid'), put('under')]
    // rows at the same places along the road however far the rider has come, so nothing crawls as it's laid again
    const first = Math.ceil((dir > 0 ? atM - BEHIND_M : atM - AHEAD_M) / STEP_M) * STEP_M
    const base = Math.floor(first / WRAP_M) * WRAP_M
    const colour = new THREE.Color()
    const town = [new Float32Array(this.rows), new Float32Array(this.rows)] as const
    for (let j = 0; j < this.rows; j++) for (const [k, s] of ([-1, 1] as const).entries()) {
      const m = first + j * STEP_M
      const there = m >= 0 && m <= src.lengthM ? src.side(m, s) : { town: 0, joins: false }
      town[k]![j] = there.joins ? 0 : there.town
    }
    // no scrap of pavement on its own between two gaps
    for (const t of town)
      for (let j = 0, from = 0; j <= this.rows; j++)
        if (j === this.rows || t[j]! < 0.5) {
          if (from > 0 && j < this.rows && j - from < LEAST_PAVED_M / STEP_M) t.fill(0, from, j)
          from = j + 1
        }
    // the ground over the tarmac's edge, and for a way either side: it's drawn coarser than its heights are given
    const over = ([-1, 1] as const).map((s) => {
      const here = new Float32Array(this.rows)
      for (let j = 0; j < this.rows; j++) {
        const on = Math.max(0, Math.min(src.lengthM, first + j * STEP_M))
        const [mid, side] = [src.at(on, 0).ele, src.at(on, s * TARMAC_HALF_M).ele]
        if (mid !== null && side !== null && side - mid > UNDER_LEAST_M) here[j] = Math.min(UNDER_MAX_M, side - mid)
      }
      const reach = UNDER_REACH_M / STEP_M
      return here.map((_, j) => Math.max(...here.subarray(Math.max(0, j - reach), j + reach + 1)))
    })
    for (let j = 0; j < this.rows; j++) {
      const m = first + j * STEP_M
      const on = Math.max(0, Math.min(src.lengthM, m))
      // held down at its ends and over a bridge, whose own deck has the road
      const here = m >= 0 && m <= src.lengthM && !src.bridged(m)
      colour.set(src.stripeAt(on)).convertLinearToSRGB()
      const row = [ACROSS[0], 0, ACROSS[ACROSS.length - 1]!].map((off) => src.at(on, off!))
      for (const [i, off] of ACROSS.entries()) {
        const v = j * ACROSS.length + i
        // level across the tarmac, as the road is, however steep the bank beside it; only its margins run to the ground there
        const mid = row[1]!.ele
        const end = (off < 0 ? row[0]! : row[2]!).ele
        const t = Math.abs(off) / SURFACE_HALF_M
        const p = off < 0 ? row[0]! : row[2]!
        const lon = row[1]!.lon + (p.lon - row[1]!.lon) * t
        const lat = row[1]!.lat + (p.lat - row[1]!.lat) * t
        const y = mid === null || end === null ? HIDDEN_M : mid + (end - mid) * Math.max(0, (Math.abs(off) - TARMAC_HALF_M) / (SURFACE_HALF_M - TARMAC_HALF_M)) - from.ele + 0.04
        position.setXYZ(v, (lon - from.lon) * kx, y, -(lat - from.lat) * 111_319.49)
        road.setXY(v, m - base, off)
        stripe.setXYZ(v, colour.r, colour.g, colour.b)
        sides.setXY(v, town[0][j]!, town[1][j]!)
        under.setX(v, over[off < 0 ? 0 : 1]![j]! * Math.min(1, Math.abs(off) / TARMAC_HALF_M))
        solid.setX(v, here && mid !== null && end !== null ? 1 : 0)
      }
    }
    for (const a of [position, road, stripe, sides, solid, under]) a.needsUpdate = true
    this.mesh.visible = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
