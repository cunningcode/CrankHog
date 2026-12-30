import * as THREE from 'three'
import { joshuaCountry, TURF, type Country } from './country'
import type { Planted, Site } from './planting'
import type { Placed } from './roadside'
import { hash } from './scatter'

// What lies about in the country, decided: boulders where it's rocky, fallen trunks and stumps in the woods, round bales
// on the fields, Joshua trees in the Mojave. Like the rest of the planting it comes from where along the road it is.

type Kind = 'boulder' | 'log' | 'stump' | 'bale' | 'joshua'

/** What's looked for: a spot every so many metres along the road, in rows out from it, and how likely it is there. */
interface Scatter {
  kind: Kind
  every: number
  rows: readonly number[]
  stray: number
  /** 0 to 1, at a spot `r` into its row's stray. */
  chance(land: string | null, country: Country, site: Site, lon: number, lat: number, highM: number, m: number, side: number): number
  /** How big one is, from a random number; `reach` is how far it needs to be clear of the road beyond its spot, m for each of its size. */
  size(r: number): number
  reach: number
  /** The steepest ground it lies on, rise over run. */
  slope: number
}

const BOULDERS: Record<Country, number> = { alpine: 0.2, temperate: 0.05, heath: 0.14, mediterranean: 0.16, desert: 0.2, prairie: 0.02, northwest: 0.07, humid: 0.05, tropical: 0.06 }
/** Hay is made on farmland up to about here, m. */
const HAY_TO_M = 1_100
/** A field with bales in it runs this far along the road, m. */
const FIELD_M = 170

const SCATTER: readonly Scatter[] = [
  {
    kind: 'boulder',
    every: 11,
    rows: [7, 20, 40, 66],
    stray: 16,
    chance: (land, country) => (land === 'rock' ? 0.4 : land === 'rough' ? BOULDERS[country] : land === 'wood' ? BOULDERS[country] * 0.5 : land === 'grass' ? BOULDERS[country] * 0.22 : 0),
    // most of them knee high, a few as big as a car
    size: (r) => 0.35 + r ** 5 * 2.6 + r * 0.45,
    reach: 1.1,
    slope: 1.2,
  },
  { kind: 'log', every: 17, rows: [6.5, 14], stray: 7, chance: (land, country) => (land === 'wood' && country !== 'desert' ? 0.22 : 0), size: (r) => 0.75 + r * 0.6, reach: 2.6, slope: 0.6 },
  { kind: 'stump', every: 15, rows: [5.5, 12], stray: 6, chance: (land, country) => (land === 'wood' && country !== 'desert' ? 0.16 : 0), size: (r) => 0.7 + r * 0.7, reach: 0.6, slope: 0.8 },
  {
    kind: 'bale',
    every: 24,
    rows: [15, 34, 53],
    stray: 5,
    chance: (_land, country, site, lon, lat, highM, m, side) =>
      highM < HAY_TO_M && country !== 'desert' && country !== 'tropical' && hash(Math.floor(m / FIELD_M) * 2 + (side > 0 ? 1 : 0) + 5_100) < 0.3 && site.farmed?.(lon, lat) ? 0.6 : 0,
    size: (r) => 0.95 + r * 0.1,
    reach: 1.2,
    slope: 0.16,
  },
  {
    kind: 'joshua',
    every: 19,
    rows: [9, 26, 46, 70],
    stray: 16,
    chance: (land, country, _site, lon, lat, highM) => (country === 'desert' && highM > 600 && highM < 1_900 && joshuaCountry(lon, lat) && land !== 'water' && land !== null ? 0.26 : 0),
    size: (r) => 0.65 + r * 0.75,
    reach: 1.6,
    slope: 0.6,
  },
]

/** Nothing wild lies this near the road, m off its middle, where there are houses along it: that's pavement and front gardens. */
const TIDY_M = 40
/** What's kept between a stone and the edge of another road, m. */
const OTHER_ROAD_M = 2

/** Whether something reaching `r` m from its middle comes on or up against another road or path. */
const onOtherRoad = (site: Site, x: number, z: number, r: number): boolean => {
  if (site.otherRoad(x, z)) return true
  for (const d of [r / 2, r]) for (let a = 0; a < 2 * Math.PI; a += Math.PI / 4) if (site.otherRoad(x + Math.cos(a) * d, z + Math.sin(a) * d)) return true
  return false
}

export function strew(site: Site, from: number, to: number, out: Planted): void {
  SCATTER.forEach((s, which) => {
    for (const [row, near] of s.rows.entries())
      for (let i = Math.floor(from / s.every); i * s.every <= to; i++)
        for (const side of [-1, 1] as const) {
          const k = ((i * 2 + (side > 0 ? 1 : 0)) * s.rows.length + row) * SCATTER.length + which + 700_000
          const m = (i + hash(k + 1)) * s.every
          if (m > site.lengthM || site.bridged(m)) continue
          const off = near + hash(k + 2) * s.stray
          if (off < TIDY_M && (site.town?.(m, side) ?? 0) > 0) continue
          const at = site.beside(m, side * off)
          const y = site.ground(at.lon, at.lat)
          if (y === null) continue
          const highM = site.above(y)
          const country = site.country?.(at.lon, at.lat, highM) ?? 'temperate'
          if (hash(k) >= s.chance(site.land(at.lon, at.lat), country, site, at.lon, at.lat, highM, m, side)) continue
          const size = s.size(hash(k + 3))
          if (site.offRoad(at.x, at.z) < 4 + size * s.reach || onOtherRoad(site, at.x, at.z, size * s.reach + OTHER_ROAD_M) || site.built(at.lon, at.lat, 'among')) continue
          // which way it lies, and whether the ground there will hold it
          const by = site.beside(m, side * (off + 2))
          const next = site.ground(by.lon, by.lat)
          if (next === null || Math.abs(next - y) / 2 > s.slope) continue
          const placed: Placed = { x: at.x, y, z: at.z, yaw: hash(k + 4) * Math.PI * 2, slope: 0, seed: k, size }
          if (s.kind === 'boulder') {
            const light = 0.8 + hash(k + 5) * 0.35
            const [r, g, b] = TURF[country].stone
            placed.tint = [r * light, g * light, b * light]
          }
          // bales lie the way the field was worked: along the road, give or take
          if (s.kind === 'bale') placed.yaw = -((site.headingAt(m) * Math.PI) / 180) + (hash(k + 4) - 0.5) * 0.7
          out.roadside[s.kind].push(placed)
        }
  })
}

type P3 = readonly [number, number, number]
const paint = (g: THREE.BufferGeometry, shade: (x: number, y: number, z: number, up: number) => P3): THREE.BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g
  if (flat !== g) g.dispose()
  flat.computeVertexNormals()
  const p = flat.getAttribute('position')
  const n = flat.getAttribute('normal')
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) col.set(shade(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)), i * 3)
  flat.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return flat
}
/** Parts in one mesh, plain: position, normal and colour. */
const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry()
  for (const a of ['position', 'normal', 'color'] as const) {
    const all = parts.map((p) => p.getAttribute(a).array)
    const whole = new Float32Array(all.reduce((n, x) => n + x.length, 0))
    let o = 0
    for (const x of all) {
      whole.set(x, o)
      o += x.length
    }
    g.setAttribute(a, new THREE.BufferAttribute(whole, 3))
  }
  for (const p of parts) p.dispose()
  return g
}

/** A boulder about a unit across, bedded in, its faces broken flat and lichen on its top. */
export function boulderGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3)
  const p = g.getAttribute('position')
  // flats knocked off a round stone
  const cuts = Array.from({ length: 13 }, (_, k) => {
    const y = 1 - (2 * (k + 0.5)) / 13
    const a = k * 2.39996 + hash(k + 3) * 0.7
    const f = Math.sqrt(1 - y * y)
    return { n: new THREE.Vector3(Math.cos(a) * f, y, Math.sin(a) * f), d: 0.66 + hash(k + 11) * 0.2 }
  })
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const { n, d } of cuts) {
      const over = v.dot(n) - d
      if (over > 0) v.addScaledVector(n, -over)
    }
    const bump = 1 + 0.05 * Math.sin(v.x * 9 + v.z * 5) * Math.sin(v.y * 8 + v.x * 3)
    p.setXYZ(i, v.x * bump * 1.08, v.y * bump * 0.72 + 0.22, v.z * bump * 0.86)
  }
  return paint(g, (x, y, z, up) => {
    const grain = 0.86 + hash(Math.round(x * 23) + Math.round(y * 31) * 5 + Math.round(z * 27) * 11) * 0.22
    const lichen = up > 0.45 && Math.sin(x * 7 + z * 4) + Math.sin(z * 9 - x * 3) > 0.7
    const foot = Math.min(1, 0.55 + (y + 0.2) * 0.9)
    const c: P3 = lichen ? [0.36, 0.37, 0.26] : [0.36, 0.345, 0.32]
    return [c[0] * grain * foot, c[1] * grain * foot, c[2] * grain * foot]
  })
}

const bark = (x: number, y: number, z: number): P3 => {
  const l = 0.7 + hash(Math.round(Math.atan2(y, z) * 6) * 3 + Math.round(x * 5) * 17) * 0.5
  return [0.155 * l, 0.115 * l, 0.08 * l]
}
const cutWood = (d: number): P3 => {
  const ring = 0.85 + 0.2 * Math.sin(d * 90)
  return [0.52 * ring, 0.37 * ring, 0.21 * ring]
}

/** A fallen trunk, 4 m long, moss along its top and a broken branch or two. */
export function logGeometry(): THREE.BufferGeometry {
  const limb = (r0: number, r1: number, l: number) => new THREE.CylinderGeometry(r0, r1, l, 11, 5)
  const trunk = paint(limb(0.2, 0.27, 4).rotateZ(Math.PI / 2).translate(0, 0.17, 0), (x, y, z, up) => {
    if (Math.abs(x) > 1.99) return cutWood(Math.hypot(y - 0.17, z))
    const b = bark(x, y - 0.17, z)
    return up > 0.55 && Math.sin(x * 3.1) + Math.sin(x * 7.3 + z * 9) > -0.35 ? [0.09, 0.15, 0.035] : b
  })
  const stub = (x: number, turn: number, l: number) => paint(limb(0.03, 0.07, l).translate(0, l / 2, 0).rotateX(turn).translate(x, 0.24, 0), bark)
  return merge([trunk, stub(-0.7, 0.9, 0.6), stub(0.6, -1.1, 0.45), stub(1.2, 0.35, 0.7)])
}

/** A sawn stump, spreading at its roots. */
export function stumpGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.27, 0.32, 0.62, 13, 4).translate(0, 0.21, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
    const root = Math.max(0, 0.18 - y) * (1.4 + 1.3 * Math.sin(Math.atan2(z, x) * 5))
    p.setXYZ(i, x * (1 + root), y, z * (1 + root))
  }
  return paint(g, (x, y, z, up) => (up > 0.9 && y > 0.5 ? cutWood(Math.hypot(x, z)) : up > 0.2 ? [0.1, 0.16, 0.04] : bark(y, x, z)))
}

/** A round bale on its side, a little settled, its ends wound and its face stripy with straw. */
export function baleGeometry(): THREE.BufferGeometry {
  const R = 0.72
  const g = new THREE.CylinderGeometry(R, R, 1.25, 26, 5).rotateZ(Math.PI / 2).translate(0, R * 0.93, 0)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, -0.03)
  return paint(g, (x, y, z) => {
    const d = Math.hypot(y - R * 0.93, z)
    const end = Math.abs(x) > 0.62
    const straw = end ? 0.8 + 0.18 * Math.sin(d * 46 + Math.atan2(y - R, z)) : 0.86 + 0.24 * hash(Math.round(x * 8) * 7 + Math.round(Math.atan2(y - R, z) * 9))
    return [0.6 * straw, 0.43 * straw, 0.17 * straw]
  })
}

/** A Joshua tree about 4 m tall: a shaggy trunk that forks and forks again, a ball of spikes on each end. */
export function joshuaGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
    const d = b.clone().sub(a)
    const g = new THREE.CylinderGeometry(r1, r0, d.length(), 7, 4)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
    parts.push(
      paint(g, (x, y, z) => {
        const l = 0.75 + hash(Math.round(y * 12) * 5 + Math.round(x * 14 + z * 9)) * 0.55
        return [0.25 * l, 0.19 * l, 0.13 * l]
      }),
    )
  }
  const tuft = (at: THREE.Vector3, out: THREE.Vector3) => {
    const spike = new THREE.Vector3()
    const across = new THREE.Vector3()
    const pos: number[] = []
    const col: number[] = []
    for (let k = 0; k < 46; k++) {
      const y = 1 - (1.7 * (k + 0.5)) / 46
      const a = k * 2.39996
      const f = Math.sqrt(1 - y * y)
      spike.set(Math.cos(a) * f, y, Math.sin(a) * f).addScaledVector(out, 0.35).normalize()
      across.set(-Math.sin(a), 0.1, Math.cos(a)).multiplyScalar(0.03)
      const l = 0.36 + hash(k + 60) * 0.08
      const [bx, by, bz] = [at.x + spike.x * 0.05, at.y + spike.y * 0.05, at.z + spike.z * 0.05]
      pos.push(bx - across.x, by - across.y, bz - across.z, bx + across.x, by + across.y, bz + across.z, at.x + spike.x * l, at.y + spike.y * l, at.z + spike.z * l)
      // last year's leaves hang dead beneath
      const dead = y < -0.25
      const c: P3 = dead ? [0.3, 0.23, 0.13] : [0.13, 0.19, 0.08]
      const tip: P3 = dead ? [0.4, 0.31, 0.18] : [0.33, 0.4, 0.18]
      col.push(...c, ...c, ...tip)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    // lit as a ball, whichever way each spike faces
    const nor: number[] = []
    for (let i = 0; i < pos.length; i += 3) {
      const n = new THREE.Vector3(pos[i]! - at.x, pos[i + 1]! - at.y + 0.15, pos[i + 2]! - at.z).normalize()
      nor.push(n.x, n.y, n.z)
    }
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    parts.push(g)
  }
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
  const fork = v(0.08, 1.7, 0)
  limb(v(0, -0.3, 0), fork, 0.2, 0.15)
  const arms: [THREE.Vector3, THREE.Vector3[]][] = [
    [v(-0.6, 2.5, 0.2), [v(-1.1, 3.1, 0.1), v(-0.55, 3.35, 0.65)]],
    [v(0.65, 2.45, -0.3), [v(1.25, 2.95, -0.2), v(0.7, 3.4, -0.75)]],
    [v(0.15, 2.8, 0.35), [v(0.1, 3.85, 0.3)]],
  ]
  for (const [elbow, ends] of arms) {
    limb(fork, elbow, 0.13, 0.11)
    for (const end of ends) {
      limb(elbow, end, 0.1, 0.09)
      tuft(end, end.clone().sub(elbow).normalize())
    }
  }
  return merge(parts)
}

