import type { Grazer } from './animals'
import { herdsAlong } from './animals'
import { DROP_M, emptyRoadside, LENGTH_M, RAIL_OFF_M, railAt, sharpBends, type Roadside } from './roadside'
import type { Country } from './country'
import { strew } from './rocks-and-logs'
import { hash } from './scatter'
import { BIRCH, BROADLEAF, CYPRESS, MAX_TREES, PALM, PINE, SPRUCE, type Tree, type TreeKind } from './trees'

// What stands beside the road, decided: which trees, animals, walls and signs go where from a little behind
// the rider to a good way ahead. It asks the map only what it must (the land, heights, buildings, other
// roads), all through `Site`, and every choice comes from where along the road it is, so a stretch looks the
// same each time it's ridden and each time it's laid again.

/** What the map says the land is; `rough` is open country it says nothing about, and null is ground where nothing grows (ice, a yard). */
export type Land = 'wood' | 'grass' | 'rock' | 'water' | 'rough'

/** What the planting needs to know of the place. */
export interface Site {
  /** The rider's place along the journey, m, and the way they go. */
  atM: number
  dir: 1 | -1
  lengthM: number
  /** A spot `off` m to the right of the road (left if negative) at `m` along it. */
  beside(m: number, off: number): { lon: number; lat: number; x: number; z: number }
  headingAt(m: number): number
  /** The drawn ground's height in the scene, m, or null where it hasn't loaded. */
  ground(lon: number, lat: number): number | null
  /** The same in metres above the sea, from a height in the scene. */
  above(y: number): number
  land(lon: number, lat: number): Land | null
  /** Whether a spot is in or right by a building, or in among them. */
  built(lon: number, lat: number, how: 'by' | 'among'): boolean
  /** How far a spot is from the journey's own road, m. */
  offRoad(x: number, z: number): number
  /** Whether another road or path runs there. */
  otherRoad(x: number, z: number): boolean
  bridged(m: number): boolean
  /** Whether there are woods anywhere near: with none (a desert), rough ground gets bushes, and no trees, walls or fences. */
  wooded?: boolean
  /** What kind of country a spot is, by how high it is too (country.ts); left out, a green and temperate one. */
  country?(lon: number, lat: number, highM: number): Country
  /** Whether a spot is a farmer's field. */
  farmed?(lon: number, lat: number): boolean
  /** How built-up a side of the road is at `m`, 0 to 1 (town-ground.ts); left out, there's no town. */
  town?(m: number, side: 1 | -1): number
}

export interface Planted {
  trees: Tree[]
  grazers: Grazer[]
  roadside: Roadside
  /** How many spots had no ground yet: with many, it's done again soon. */
  missing: number
}

const BEHIND_M = 150
const AHEAD_M = 1_400
/** Walls, fences and signs are small: they go up this far ahead, m, and behind. */
const ROADSIDE_AHEAD_M = 700
const ROADSIDE_BEHIND_M = 90
/** Half the road with its verge, m, and the clearance a crown keeps from it. */
const ROAD_HALF_M = 3.1
/** Above this height, m, it's mostly spruce; above the next, no tree stands alone in a field. */
const SPRUCE_FROM_M = 1_300
const LONE_TREES_TO_M = 1_900
/** Bushes stand out in open ground up to this height, m. */
const BUSHES_TO_M = 2_350
/** Rows of bushes out in the fields and on rough ground: how far off the road, m, how much each may stray, and how far apart along it. */
const BUSH_ROWS = [0, 1, 2, 3, 4, 5].map((row) => ({ off: 11 + row * 13, stray: 12, every: 13 + row * 2 }))
/** How many of them there are, of all there could be, by the land. */
const BUSHES: Partial<Record<Land, number>> = { grass: 0.1, rough: 0.3 }

/** Rows of trees either side: how far off the row is, m, how much each may stray, how far apart along the road, and how many of them there are. */
const ROWS = [
  ...[0, 1, 2].map((row) => ({ off: 6.5 + row * 13, stray: 11, every: 6, share: 0.75 })),
  // deeper into the woods, up the hillside
  ...[0, 1, 2, 3, 4, 5, 6].map((row) => ({ off: 46 + row * 27, stray: 25, every: 9, share: 0.72 })),
]

export function plant(site: Site): Planted {
  const out: Planted = { trees: [], grazers: [], roadside: emptyRoadside(), missing: 0 }
  const lo = Math.max(0, Math.min(site.atM - site.dir * BEHIND_M, site.atM + site.dir * AHEAD_M))
  const hi = Math.min(site.lengthM, Math.max(site.atM - site.dir * BEHIND_M, site.atM + site.dir * AHEAD_M))
  growWoods(site, lo, hi, out)
  graze(site, lo, hi, out)
  const from = Math.max(0, Math.min(site.atM - site.dir * ROADSIDE_BEHIND_M, site.atM + site.dir * ROADSIDE_AHEAD_M))
  const to = Math.min(site.lengthM, Math.max(site.atM - site.dir * ROADSIDE_BEHIND_M, site.atM + site.dir * ROADSIDE_AHEAD_M))
  lineRoad(site, from, to, out)
  plantTown(site, from, to, out)
  strew(site, from, to, out)
  return out
}

function growWoods(site: Site, lo: number, hi: number, out: Planted): void {
  for (const [row, r] of ROWS.entries()) {
    for (let i = Math.floor(lo / r.every); i * r.every <= hi && out.trees.length < MAX_TREES - 2; i++) {
      for (const side of [-1, 1] as const) {
        const k = (i * 2 + (side > 0 ? 1 : 0)) * ROWS.length + row
        const m = i * r.every + hash(k + 7) * r.every
        const at = site.beside(m, side * (r.off + hash(k + 13) * r.stray))
        const land = site.land(at.lon, at.lat)
        // a tree here and there in the fields near the road, the woods where the map has them, none anywhere else
        const lone = (land === 'grass' || (land === 'rough' && !!site.wooded)) && row < 5 && hash(k + 71) < (row === 0 ? 0.035 : 0.05)
        if (!lone && (land !== 'wood' || hash(k) > r.share)) continue
        if (site.built(at.lon, at.lat, 'by') || site.otherRoad(at.x, at.z)) continue
        const y = site.ground(at.lon, at.lat)
        if (y === null) {
          out.missing++
          continue
        }
        const high = site.above(y)
        if (lone && high > LONE_TREES_TO_M) continue
        const country = site.country?.(at.lon, at.lat, high)
        const species = speciesAt(country, high, lone, hash(k + 31))
        const [least, more, crown] = SPECIES[species]
        const small = country === 'desert' ? 0.4 : country === 'alpine' ? 0.7 : 1
        const heightM = (lone && species === 'broadleaf' ? 7 + hash(k + 21) * 6 : least + hash(k + 21) * more) * small
        // clear of the road (this bend, or the one above on a hairpin), crown and all
        if (site.offRoad(at.x, at.z) < ROAD_HALF_M + 1 + heightM * crown) continue
        out.trees.push(tree(at.x, y - 0.1, at.z, heightM, k, species, country))
      }
    }
  }
  // the woods' edge: bushes low down by the road, a few along the fields too
  for (let i = Math.floor(lo / 5); i * 5 <= hi && out.trees.length < MAX_TREES - 2; i++) {
    for (const side of [-1, 1] as const) {
      const k = i * 2 + (side > 0 ? 1 : 0) + 50_000
      const at = site.beside(i * 5 + hash(k) * 5, side * (6 + hash(k + 1) * 4))
      const land = site.land(at.lon, at.lat)
      if (hash(k + 2) > (land === 'wood' ? 0.5 : land === 'grass' ? 0.06 : land === 'rough' ? 0.16 : 0)) continue
      const heightM = 1.6 + hash(k + 3) * 2.2
      if (site.offRoad(at.x, at.z) < ROAD_HALF_M + 1 + heightM * 0.36 || site.built(at.lon, at.lat, 'by') || site.otherRoad(at.x, at.z)) continue
      const y = site.ground(at.lon, at.lat)
      if (y === null) out.missing++
      // sunk to its lowest leaves
      else if (land !== 'rough' || site.above(y) <= BUSHES_TO_M) out.trees.push(tree(at.x, y - heightM * 0.26, at.z, heightM, k, 'broadleaf', site.country?.(at.lon, at.lat, site.above(y))))
    }
  }
  scrub(site, lo, hi, out)
}

/** Bushes out in open country, a few together more often than one alone, so no stretch of it lies empty. */
function scrub(site: Site, lo: number, hi: number, out: Planted): void {
  for (const [row, r] of BUSH_ROWS.entries())
    for (let i = Math.floor(lo / r.every); i * r.every <= hi; i++)
      for (const side of [-1, 1] as const) {
        const k = (i * 2 + (side > 0 ? 1 : 0)) * BUSH_ROWS.length + row + 130_000
        const m = i * r.every + hash(k + 1) * r.every
        const off = side * (r.off + hash(k + 2) * r.stray)
        const mid = site.beside(m, off)
        if (hash(k) > (BUSHES[site.land(mid.lon, mid.lat) ?? 'water'] ?? 0)) continue
        const many = 1 + Math.floor(hash(k + 3) * 3)
        for (let n = 0; n < many && out.trees.length < MAX_TREES - 2; n++) {
          const kn = k * 3 + n + 400_000
          const at = n === 0 ? mid : site.beside(m + (hash(kn) - 0.5) * 7, off + (hash(kn + 1) - 0.5) * 6)
          const land = site.land(at.lon, at.lat)
          if (land !== 'grass' && land !== 'rough') continue
          const heightM = 0.9 + hash(kn + 2) * 1.5
          if (site.offRoad(at.x, at.z) < ROAD_HALF_M + 2 + heightM * 0.36 || site.built(at.lon, at.lat, 'by') || site.otherRoad(at.x, at.z)) continue
          const y = site.ground(at.lon, at.lat)
          if (y === null) out.missing++
          else if (site.above(y) <= BUSHES_TO_M) out.trees.push(tree(at.x, y - heightM * 0.26, at.z, heightM, kn, 'broadleaf', site.country?.(at.lon, at.lat, site.above(y))))
        }
      }
}

type Species = 'broadleaf' | 'spruce' | 'pine' | 'cypress' | 'palm' | 'birch'
/** Each one's height: the least, and how much more it may be, m; and how far its crown reaches, of its height. */
const SPECIES: Record<Species, readonly [number, number, number]> = {
  broadleaf: [9, 9, 0.27],
  spruce: [12, 13, 0.2],
  pine: [10, 8, 0.34],
  cypress: [8, 6, 0.1],
  palm: [8, 6, 0.36],
  birch: [8, 7, 0.2],
}
/** How the woods are mixed in each kind of country, and what stands alone in its fields; what's left of 1 is broadleaves. */
type Mix = Partial<Record<Species, number>>
const MIX: Record<Country, { wood: Mix; lone: Mix }> = {
  alpine: { wood: { spruce: 0.72, pine: 0.23, birch: 0.05 }, lone: { spruce: 0.5, pine: 0.5 } },
  temperate: { wood: { spruce: 0.2, pine: 0.1, birch: 0.14 }, lone: { spruce: 0.06, birch: 0.14 } },
  heath: { wood: { pine: 0.44, birch: 0.32, spruce: 0.14 }, lone: { pine: 0.5, birch: 0.3 } },
  mediterranean: { wood: { pine: 0.5, cypress: 0.07 }, lone: { cypress: 0.36, pine: 0.28 } },
  desert: { wood: { pine: 0.6 }, lone: { pine: 0.5 } },
  prairie: { wood: { pine: 0.08 }, lone: {} },
  northwest: { wood: { spruce: 0.82, pine: 0.08 }, lone: { spruce: 0.5 } },
  humid: { wood: { pine: 0.22, spruce: 0.12 }, lone: { pine: 0.3 } },
  tropical: { wood: { palm: 0.24 }, lone: { palm: 0.55 } },
}
/** The high woods of a temperate country: nearly all conifers. */
const HIGH_WOOD: Mix = { spruce: 0.76, pine: 0.12, birch: 0.05 }

/** Which tree grows at a spot, `r` its throw of the dice. */
function speciesAt(country: Country | undefined, high: number, lone: boolean, r: number): Species {
  if (!country) return r < (high > SPRUCE_FROM_M ? 0.88 : lone ? 0.08 : 0.3) ? 'spruce' : 'broadleaf'
  const mix = country === 'temperate' && high > SPRUCE_FROM_M ? HIGH_WOOD : MIX[country][lone ? 'lone' : 'wood']
  let sum = 0
  for (const [species, share] of Object.entries(mix) as [Species, number][]) if (r < (sum += share)) return species
  return 'broadleaf'
}

/** What a country's leaves are multiplied by: olive and evergreen oak in the south, creosote and sage in the desert, deep green in the tropics. */
const LEAVES: Partial<Record<Country, readonly [number, number, number]>> = {
  mediterranean: [1.16, 0.96, 1.5],
  desert: [1.75, 0.98, 2.3],
  tropical: [0.8, 1.02, 0.75],
  humid: [0.9, 1, 0.9],
  heath: [1.08, 0.94, 1],
}
const KIND: Partial<Record<Species, TreeKind>> = { pine: PINE, cypress: CYPRESS, palm: PALM, birch: BIRCH }

function tree(x: number, y: number, z: number, heightM: number, k: number, species: Species, country?: Country): Tree {
  const light = 0.84 + hash(k + 9) * 0.34
  const warm = hash(k + 5)
  const needles = species !== 'broadleaf' && species !== 'birch'
  const [r, g, b] = (species === 'broadleaf' && country && LEAVES[country]) || (species === 'palm' ? [1.25, 1.25, 0.9] : species === 'birch' ? [1.1, 1.08, 1] : [1, 1, 1])
  const tint: Tree['tint'] = needles ? [light * (0.85 + warm * 0.2), light, light * (1.08 - warm * 0.16)] : [light * (0.86 + warm * 0.36), light, light * (0.95 - warm * 0.2)]
  return {
    x,
    y,
    z,
    heightM,
    turn: hash(k + 3) * Math.PI * 2,
    kind: KIND[species] ?? (species === 'spruce' ? SPRUCE : BROADLEAF)[hash(k + 41) < 0.5 ? 0 : 1]!,
    tint: [tint[0] * r!, tint[1] * g!, tint[2] * b!],
  }
}

/** A herd stays on ground that's no steeper than this, rise over run. */
const GRAZE_SLOPE = 0.45

function graze(site: Site, lo: number, hi: number, out: Planted): void {
  for (const herd of herdsAlong(lo, hi))
    for (let i = 0; i < herd.size; i++) {
      const k = herd.seed * 17 + i * 5 + 7_000
      const m = herd.atM + (hash(k) - 0.5) * 26
      if (m < 0 || m > site.lengthM) continue
      const at = site.beside(m, herd.side * (herd.offM + (hash(k + 1) - 0.5) * 16))
      if (site.land(at.lon, at.lat) !== 'grass' || site.built(at.lon, at.lat, 'among') || site.otherRoad(at.x, at.z) || site.offRoad(at.x, at.z) < 7) continue
      const y = site.ground(at.lon, at.lat)
      const by = site.beside(m, herd.side * (herd.offM + (hash(k + 1) - 0.5) * 16 + 2))
      const next = site.ground(by.lon, by.lat)
      if (y === null || next === null) {
        out.missing++
        continue
      }
      if (Math.abs(next - y) / 2 > GRAZE_SLOPE) continue
      out.grazers.push({ animal: herd.animal, x: at.x, y: y - 0.03, z: at.z, yaw: hash(k + 2) * Math.PI * 2, size: 0.9 + hash(k + 3) * 0.2 })
    }
}

/** A town's things: trees and lamps by the pavement's edge, m off the road's middle, and a garden's hedge or wall behind them. */
const STREET_TREE_OFF_M = 5.5
const LAMP_OFF_M = 4.65
const HEDGE_OFF_M = 5.2
/** How built-up it is there to count, and how far apart its trees and lamps are, m. */
const TOWN_FROM = 0.5
const STREET_TREE_M = 13
const LAMP_M = 34
/** A garden's front, m: each has a hedge, a low wall or nothing. */
const FRONT_M = 15

/** What stands along the road through a town: lamps, street trees, and hedges and low walls along the gardens. */
function plantTown(site: Site, from: number, to: number, out: Planted): void {
  if (!site.town) return
  const town = site.town
  const { roadside } = out
  /** The ground at a spot where something can stand, or null: in the town, off this bend and the next, off streets, clear of the houses. */
  const spot = (m: number, side: 1 | -1, off: number) => {
    if (site.bridged(m) || town(m, side) < TOWN_FROM) return null
    const at = site.beside(m, side * off)
    if (site.offRoad(at.x, at.z) < off - 0.5 || site.otherRoad(at.x, at.z) || site.built(at.lon, at.lat, 'by')) return null
    const y = site.ground(at.lon, at.lat)
    if (y === null) out.missing++
    return y === null ? null : { x: at.x, y, z: at.z }
  }
  for (const side of [-1, 1] as const) {
    for (let i = Math.ceil(from / LAMP_M); i * LAMP_M <= to; i++) {
      // the two sides take turns
      if ((i % 2 === 0) !== side > 0) continue
      const at = spot(i * LAMP_M, side, LAMP_OFF_M)
      const h = (site.headingAt(i * LAMP_M) * Math.PI) / 180
      if (at) roadside.lamp.push({ ...at, yaw: Math.atan2(-side * Math.cos(h), -side * Math.sin(h)), slope: 0, seed: i })
    }
    for (let i = Math.ceil(from / STREET_TREE_M); i * STREET_TREE_M <= to && out.trees.length < MAX_TREES - 2; i++) {
      const k = i * 2 + (side > 0 ? 1 : 0) + 90_000
      // a row of trees along some stretches, gaps along others
      const row = hash(Math.floor((i * STREET_TREE_M) / 120) * 2 + side + 1_700)
      if (hash(k) > (row < 0.45 ? 0.9 : 0.3)) continue
      const at = spot(i * STREET_TREE_M + (hash(k + 1) - 0.5) * 2, side, STREET_TREE_OFF_M + 0.4)
      if (!at) continue
      const spotAt = site.beside(i * STREET_TREE_M, side * STREET_TREE_OFF_M)
      const country = site.country?.(spotAt.lon, spotAt.lat, site.above(at.y))
      out.trees.push(tree(at.x, at.y - 0.1, at.z, 4.6 + hash(k + 2) * 2.6, k, country === 'tropical' && row < 0.6 ? 'palm' : 'broadleaf', country))
    }
    for (let i = Math.floor(from / LENGTH_M); (i + 1) * LENGTH_M <= to; i++) {
      const m = (i + 0.5) * LENGTH_M
      const front = Math.floor(m / FRONT_M) * 2 + (side > 0 ? 1 : 0)
      const r = hash(front + 2_300)
      // the gate
      if (r > 0.72 || i % Math.round(FRONT_M / LENGTH_M) === 2) continue
      if (!spot(m, side, HEDGE_OFF_M)) continue
      const a = site.beside(m - LENGTH_M / 2, side * HEDGE_OFF_M)
      const b = site.beside(m + LENGTH_M / 2, side * HEDGE_OFF_M)
      const ya = site.ground(a.lon, a.lat)
      const yb = site.ground(b.lon, b.lat)
      if (ya === null || yb === null) continue
      const run = Math.max(0.5, Math.hypot(b.x - a.x, b.z - a.z))
      const yaw = side > 0 ? Math.atan2(-(a.z - b.z), a.x - b.x) : Math.atan2(-(b.z - a.z), b.x - a.x)
      roadside[r < 0.46 ? 'hedge' : 'wall'].push({ x: (a.x + b.x) / 2, y: (ya + yb) / 2, z: (a.z + b.z) / 2, yaw, slope: (side > 0 ? ya - yb : yb - ya) / run, seed: i })
    }
  }
}

function lineRoad(site: Site, from: number, to: number, out: Planted): void {
  const { roadside } = out
  const free = (m: number, side: 1 | -1, off: number) => {
    const at = site.beside(m, side * off)
    // off this bend and the next, off side roads, out of the towns
    return !site.bridged(m) && site.offRoad(at.x, at.z) > off - 0.7 && !site.otherRoad(at.x, at.z) && !site.built(at.lon, at.lat, 'among')
  }
  /** The yaw of something along the road at `m` with its face (+z) toward the road. */
  const faceRoad = (m: number, side: 1 | -1) => {
    const h = (site.headingAt(m) * Math.PI) / 180
    return Math.atan2(-side * Math.cos(h), -side * Math.sin(h))
  }
  for (let i = Math.floor(from / LENGTH_M); (i + 1) * LENGTH_M <= to; i++) {
    const m = (i + 0.5) * LENGTH_M
    for (const side of [-1, 1] as const) {
      const road = site.beside(m, 0)
      const out8 = site.beside(m, side * 8.5)
      const roadY = site.ground(road.lon, road.lat)
      const outY = site.ground(out8.lon, out8.lat)
      if (roadY === null || outY === null) {
        out.missing++
        continue
      }
      const land = site.land(out8.lon, out8.lat)
      const rail = railAt(m, side, { land: land === 'water' || (land === 'rough' && !site.wooded) ? null : land, dropM: roadY - outY })
      if (!rail || !free(m, side, RAIL_OFF_M[rail])) continue
      const a = site.beside(m - LENGTH_M / 2, side * RAIL_OFF_M[rail])
      const b = site.beside(m + LENGTH_M / 2, side * RAIL_OFF_M[rail])
      const ya = site.ground(a.lon, a.lat)
      const yb = site.ground(b.lon, b.lat)
      if (ya === null || yb === null) continue
      // from end to end, whatever the bend does to its length; its own x runs against the road on the right, with it on the left
      const yaw = side > 0 ? Math.atan2(-(a.z - b.z), a.x - b.x) : Math.atan2(-(b.z - a.z), b.x - a.x)
      const run = Math.max(0.5, Math.hypot(b.x - a.x, b.z - a.z))
      roadside[rail].push({ x: (a.x + b.x) / 2, y: (ya + yb) / 2, z: (a.z + b.z) / 2, yaw, slope: (side > 0 ? ya - yb : yb - ya) / run, seed: i })
    }
  }
  for (let i = Math.ceil(from / 50); i * 50 <= to; i++)
    for (const side of [-1, 1] as const) {
      const m = i * 50
      const at = site.beside(m, side * 3.7)
      if (!free(m, side, 3.7)) continue
      const y = site.ground(at.lon, at.lat)
      if (y !== null) roadside.post.push({ x: at.x, y, z: at.z, yaw: faceRoad(m, side) + Math.PI / 2, slope: 0, seed: i })
    }
  // boards on the outside of the sharp bends, turned to whoever's coming
  for (const bend of sharpBends((m) => site.headingAt(m), from, to))
    for (const step of [-7, 0, 7]) {
      const m = bend.atM + step
      if (m < 0 || m > site.lengthM || !free(m, bend.outside, 5.6)) continue
      const at = site.beside(m, bend.outside * 5.6)
      const road = site.beside(m, 0)
      const y = site.ground(at.lon, at.lat)
      const roadY = site.ground(road.lon, road.lat)
      if (y === null || roadY === null || roadY - y > DROP_M) continue
      const coming = site.beside(Math.max(0, Math.min(site.lengthM, m - site.dir * 26)), 0)
      // a bend to the left has its outside on the right as the road is measured; ridden the other way it's a right-hander
      const left = bend.outside * site.dir > 0
      roadside[left ? 'left' : 'right'].push({ x: at.x, y: Math.max(y, roadY - 0.6), z: at.z, yaw: Math.atan2(coming.x - at.x, coming.z - at.z), slope: 0, seed: m })
    }
}
