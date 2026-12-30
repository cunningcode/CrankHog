import type { Verge } from './town-ground'
import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson'

// The streets round the journey's road, for the 3D view: the base map's own copy of them is hidden up close, because its
// copy of the journey's road runs a few metres off the one drawn here. So each street is cut back to where it leaves
// the journey's road, and only what's left is drawn, with its pavements; and round the houses, their gardens.

/** A street to draw: how wide, m, whether it's paved (or a track or a path), and its line. */
export interface Street {
  widthM: number
  paved: boolean
  line: [number, number][]
}
/** What's drawn on the ground of a town: streets under the journey's own road, and gardens and verges under them. */
export type TownGround = FeatureCollection<LineString | Polygon, { kind: 'street' | 'track' | 'garden'; w: number; share?: number; color?: string }>

/** How wide each class of road in the base map is, m; anything not here isn't drawn (railways, lifts, ferries, motorways on their own decks). */
const WIDTHS: Record<string, readonly [number, boolean]> = {
  trunk: [8, true],
  primary: [7, true],
  secondary: [6.5, true],
  tertiary: [6, true],
  minor: [5, true],
  service: [3.6, true],
  track: [2.6, false],
  path: [1.6, false],
}
/** This near the journey's road, m, a street is that road (the map's line of it), or has met it. */
const SAME_ROAD_M = 6
/** A street that runs alongside inside this, m, for the whole of what's left of it isn't one of its own either. */
const BESIDE_M = 9
/** Scraps left between two bends, m. */
const LEAST_M = 9
const STEP_M = 3

/** Width and surface for one of the map's roads, or null for one that isn't drawn (a tunnel, a bridge, a railway). */
export function streetKind(props: Record<string, unknown>): readonly [number, boolean] | null {
  if (props.brunnel === 'tunnel' || props.brunnel === 'bridge') return null
  return WIDTHS[String(props.class)] ?? null
}

/**
 * A street's line cut to what's clear of the journey's road, in pieces. `off` is how far a spot is from that road, m;
 * `metres` how far apart two spots are. A piece keeps going up to the road's edge, so a side street joins it.
 */
export function clearOfRoad(line: readonly (readonly [number, number])[], off: (lon: number, lat: number) => number, metres: (a: readonly [number, number], b: readonly [number, number]) => number): [number, number][][] {
  const out: [number, number][][] = []
  let piece: [number, number][] = []
  let length = 0
  let furthest = 0
  let joins: [number, number] | null = null
  const close = (end?: [number, number]) => {
    if (piece.length > 1 && length >= LEAST_M && furthest > BESIDE_M) out.push(end ? [...piece, end] : piece)
    piece = []
    length = furthest = 0
  }
  const visit = (p: [number, number]) => {
    const d = off(p[0], p[1])
    if (d <= SAME_ROAD_M) {
      if (piece.length > 0) close(p)
      joins = p
      return
    }
    // from the last spot by the road, so there's no gap between the two
    if (piece.length === 0 && joins) piece.push(joins)
    joins = null
    if (piece.length > 0) length += metres(piece[piece.length - 1]!, p)
    piece.push(p)
    furthest = Math.max(furthest, d)
  }
  for (let i = 0; i < line.length; i++) {
    const [bx, by] = line[i]!
    if (i > 0) {
      const [ax, ay] = line[i - 1]!
      const n = Math.min(400, Math.ceil(metres([ax, ay], [bx, by]) / STEP_M))
      for (let k = 1; k < n; k++) visit([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n])
    }
    visit([bx, by])
  }
  close()
  return out
}

/** The ground of a town as the map draws it. */
export function townGround(streets: readonly Street[], gardens: readonly (readonly [number, number][])[], verges: readonly Verge[] = []): TownGround {
  const garden = (ring: readonly [number, number][]): Feature<Polygon, { kind: 'garden'; w: number }> => ({
    type: 'Feature',
    properties: { kind: 'garden', w: 0 },
    geometry: { type: 'Polygon', coordinates: [ring.map((p) => [...p])] },
  })
  const verge = ({ ring, share, color }: Verge): TownGround['features'][number] => ({
    type: 'Feature',
    properties: { kind: 'garden', w: 0, share, color },
    geometry: { type: 'Polygon', coordinates: [ring] },
  })
  const street = (s: Street): Feature<LineString, { kind: 'street' | 'track'; w: number }> => ({
    type: 'Feature',
    properties: { kind: s.paved ? 'street' : 'track', w: s.widthM },
    geometry: { type: 'LineString', coordinates: s.line },
  })
  return { type: 'FeatureCollection', features: [...verges.map(verge), ...gardens.map(garden), ...streets.map(street)] }
}
