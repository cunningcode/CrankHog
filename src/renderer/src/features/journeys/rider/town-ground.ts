import { minRect, nearBuildings, type Footprint } from './buildings'

// What the buildings say about the ground between them: where the road runs through a town (it gets a kerb, pavements,
// lamps and trees there), and the garden round each house.

const M_PER_DEG = 111_319.49
/** The road is in a town on a side where a building stands within this, m, of a spot this far off the road's middle. */
const REACH_M = 14
const LOOK_M = 10
/** How far along the road each way it looks, m, and how finely: a gap between two houses is still the town. */
const ALONG_M = 30
const STEP_M = 10

/** How built-up each side of the road is at `m` along it, 0 to 1. `beside` is where a spot `off` m to its right is. */
export function builtUp(footprints: readonly Footprint[], beside: (m: number, off: number) => readonly [number, number]): (m: number, side: 1 | -1) => number {
  const near = nearBuildings(footprints, REACH_M)
  const spots = new Map<number, boolean>()
  const spot = (i: number, side: 1 | -1) => {
    const key = i * 2 + (side > 0 ? 1 : 0)
    let hit = spots.get(key)
    if (hit === undefined) {
      const [lon, lat] = beside(i * STEP_M, side * LOOK_M)
      spots.set(key, (hit = near(lon, lat)))
    }
    return hit
  }
  const n = ALONG_M / STEP_M
  return (m, side) => {
    const at = Math.round(m / STEP_M)
    let on = 0
    for (let i = -n; i <= n; i++) if (spot(at + i, side)) on++
    // half of it built-up is a town
    return Math.min(1, on / (n + 1))
  }
}

/** A house with a garden: up to this floor area, m2, and no taller than this, m; and how far the garden goes from its walls, m. */
const HOUSE_M2 = 380
const HOUSE_TALL_M = 14
const GARDEN_M = 6

/** Nothing grows wild round a building without a garden: this many times its height from its walls, m, and never more or less than these. */
const YARD_OF_HEIGHT = 1.4
const YARD_MIN_M = 7
const YARD_MAX_M = 24

/** The gardens round the houses: each the house's own rectangle grown, as a ring of [lon, lat]. */
export function gardens(footprints: readonly Footprint[]): [number, number][][] {
  return grounds(footprints).gardens
}

/** The yards round everything too big or tall to have a garden (blocks, halls, towers): as rings, like the gardens. */
export function yards(footprints: readonly Footprint[]): [number, number][][] {
  return grounds(footprints).yards
}

/** What's drawn over the photo along a town's pavements: bands out from the pavement's edge, m off the road's middle, and how much of the photo each covers. */
const VERGE_ROWS = [
  [4.2, 9, 0.8],
  [9, 14, 0.62],
  [14, 20, 0.36],
  [20, 26, 0.16],
] as const
const VERGE_STEP_M = 6
/** How many steps it takes to come in where it starts from nothing, and to go out again. */
const VERGE_FADE = 3
/** Shorter than this it's a scrap between two gates, m. */
const VERGE_LEAST_M = 12

export interface Verge {
  ring: [number, number][]
  color: string
  /** How much of the photo under it it covers, 0 to 1. */
  share: number
}

/**
 * The verge along each side of the road through a town, green or paved: up close the aerial photo there is a
 * blur of whatever roofs, cars and awnings were by the road that day, in red and white patches under the grass.
 * `color` is what a spot is there, null for nothing (water); `off` how far a spot is from the road, m.
 */
export function verges(from: number, to: number, town: (m: number, side: 1 | -1) => number, beside: (m: number, off: number) => readonly [number, number], color: (lon: number, lat: number) => string | null, off: (lon: number, lat: number) => number): Verge[] {
  const out: Verge[] = []
  for (const side of [-1, 1] as const)
    for (const [near, far, share] of VERGE_ROWS) {
      const middle = (near + far) / 2
      let run: number[] = []
      let of: string | null = null
      // whether another band carries on from its start
      let joined = false
      const close = (carriedOn: boolean) => {
        const steps = run.length - 1
        if (of && steps * VERGE_STEP_M >= VERGE_LEAST_M) {
          const strength = (k: number) => Math.min(1, joined ? 1 : (k + 1) / VERGE_FADE, carriedOn ? 1 : (steps - k) / VERGE_FADE)
          for (let k = 0; k < steps; ) {
            let end = k + 1
            while (end < steps && strength(end) === strength(k)) end++
            const edge = (at: number) => run.slice(k, end + 1).map((m): [number, number] => [...beside(m, side * at)])
            const inner = edge(near)
            out.push({ ring: [...inner, ...edge(far).reverse(), inner[0]!], color: of, share: share * strength(k) })
            k = end
          }
        }
        run = []
        joined = carriedOn
      }
      for (let i = Math.ceil(from / VERGE_STEP_M); i * VERGE_STEP_M <= to; i++) {
        const m = i * VERGE_STEP_M
        const [lon, lat] = beside(m, side * middle)
        // inside a tight bend the bands would fold over each other, and over the road
        const here = town(m, side) >= 0.5 && off(lon, lat) > middle - 1 ? color(lon, lat) : null
        if (here !== of) {
          // the next band starts where this one ends
          if (here && of) run.push(m)
          close(!!here && !!of)
          of = here
        }
        if (here) run.push(m)
      }
      close(false)
    }
  return out
}

function grounds(footprints: readonly Footprint[]): { gardens: [number, number][][]; yards: [number, number][][] } {
  const out = { gardens: [] as [number, number][][], yards: [] as [number, number][][] }
  for (const fp of footprints) {
    const [lon0 = 0, lat0 = 0] = fp.parts[0]?.rings[0]?.[0] ?? []
    const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180)
    const r = minRect(fp.parts.flatMap((p) => p.rings[0]!.map(([lon = 0, lat = 0]): [number, number] => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG])))
    if (!r) continue
    const house = fp.height <= HOUSE_TALL_M && r.hl * r.hw * 4 <= HOUSE_M2
    const reach = house ? GARDEN_M : Math.max(YARD_MIN_M, Math.min(YARD_MAX_M, fp.height * YARD_OF_HEIGHT))
    const corner = (a: number, b: number): [number, number] => {
      const along = a * (r.hl + reach)
      const across = b * (r.hw + reach)
      return [lon0 + (r.c[0] + r.u[0] * along + r.v[0] * across) / kx, lat0 + (r.c[1] + r.u[1] * along + r.v[1] * across) / M_PER_DEG]
    }
    out[house ? 'gardens' : 'yards'].push([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)])
  }
  return out
}
