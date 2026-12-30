// The road's bends, rounded for drawing. The shipped journeys are thinned to a few hundred points (within 6 m of the
// road, 12 m on the grand tours: scripts/journeys/build.mjs), so a bend is often one point with a straight on each side,
// and up close the road turned on the spot. Here each such corner becomes an arc that leaves one straight and joins the
// next smoothly. Only what's drawn changes: every point keeps its distance along the road, so the ride's distance, its
// grade, its track and where things stand along it stay as they were.
import type { RoutePoint } from '../routes/model'

/** Metres in a degree of latitude. */
const M_PER_DEG = 111_195
/** Turns smaller than this are left as they are, degrees: the eye doesn't find them. */
const MIN_TURN_DEG = 3
/** And a road that doubles straight back on itself has no arc to make. */
const MAX_TURN_DEG = 170
/**
 * From here a corner is a hairpin, degrees: an arc between two roads so nearly side by side would be tighter than the
 * road is wide. The thinning left one point of it, so it swings out into a loop of its own instead, as the real one does.
 */
const HAIRPIN_DEG = 115
/**
 * The hairpin's loop, m: its radius, and how far down each road it begins to swing out (at least, and at most). In
 * between, it's where the two roads are as far apart as the loop is wide, so they never run into each other on the way.
 */
const LOOP_M = 6
const LOOP_FROM_M = [14, 60] as const
/** One piece of an arc turns this much at most, degrees. */
const STEP_DEG = 6

/** East and north of the corner, m, with how far through the bend each is (0 to 1). */
type Shape = [f: number, x: number, y: number][]

/** A circle's arc from the way in to the way out, each touched `reach` metres from the corner. */
function arc(inn: number, turn: number, reach: number): Shape {
  const radius = reach / Math.tan(Math.abs(turn) / 2)
  const side = Math.sign(turn)
  const cx = -Math.cos(inn) * reach - Math.sin(inn) * radius * side
  const cy = -Math.sin(inn) * reach + Math.cos(inn) * radius * side
  const steps = Math.max(2, Math.ceil((Math.abs(turn) * 180) / Math.PI / STEP_DEG))
  return Array.from({ length: steps + 1 }, (_, s) => {
    const at = inn + (turn * s) / steps
    return [s / steps, cx + Math.sin(at) * radius * side, cy - Math.cos(at) * radius * side]
  })
}

/** Out from the road in, round a half circle whose far side is at the corner, and back onto the road out. */
function hairpin(inn: number, turn: number, reach: number): Shape {
  const side = Math.sign(turn)
  // up the middle between the two roads, toward the corner
  const up = inn + turn / 2 - (side * Math.PI) / 2
  const [ux, uy] = [Math.cos(up), Math.sin(up)]
  // across it, to the side the road comes in on
  const [vx, vy] = [Math.sin(up) * side, -Math.cos(up) * side]
  const half = (Math.PI - Math.abs(turn)) / 2
  const xy: [number, number][] = []
  const at = (along: number, across: number) => xy.push([ux * along + vx * across, uy * along + vy * across])
  // the side coming in, as along and across; the way out is its mirror
  const from = [-Math.cos(half) * reach, Math.sin(half) * reach] as const
  const pull = (-LOOP_M - from[0]) * 0.45
  const swing: [number, number][] = []
  for (let s = 0; s < 12; s++) {
    const t = s / 12
    const [a, b, c, d] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3]
    swing.push([
      a * from[0] + b * (from[0] + Math.cos(half) * pull) + c * (-LOOP_M - pull) + d * -LOOP_M,
      a * from[1] + b * (from[1] - Math.sin(half) * pull) + c * LOOP_M + d * LOOP_M,
    ])
  }
  for (const [x, y] of swing) at(x, y)
  for (let s = 0; s <= 30; s++) at(-LOOP_M + Math.sin((s / 30) * Math.PI) * LOOP_M, Math.cos((s / 30) * Math.PI) * LOOP_M)
  for (const [x, y] of swing.reverse()) at(x, -y)
  // evenly by length, so nothing speeds up on the way round
  const len = [0]
  for (let i = 1; i < xy.length; i++) len.push(len[i - 1]! + Math.hypot(xy[i]![0] - xy[i - 1]![0], xy[i]![1] - xy[i - 1]![1]))
  return xy.map(([x, y], i) => [len[i]! / len[len.length - 1]!, x, y])
}

/** The line with its corners rounded, an arc never further than `offM` metres from the corner it takes the place of. */
export function roundBends(points: readonly RoutePoint[], offM: number): RoutePoint[] {
  if (points.length < 3 || offM <= 0) return [...points]
  // the corners: the points where the line turns, and its two ends
  const turnAt = (i: number): number => {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!]
    const k = Math.cos((b.lat * Math.PI) / 180)
    const inn = Math.atan2(b.lat - a.lat, (b.lon - a.lon) * k)
    const out = Math.atan2(c.lat - b.lat, (c.lon - b.lon) * k)
    return Math.atan2(Math.sin(out - inn), Math.cos(out - inn))
  }
  const corners: { i: number; turn: number }[] = [{ i: 0, turn: 0 }]
  for (let i = 1; i < points.length - 1; i++) {
    const turn = turnAt(i)
    if (Math.abs(turn) * (180 / Math.PI) >= MIN_TURN_DEG) corners.push({ i, turn })
  }
  corners.push({ i: points.length - 1, turn: 0 })

  const out: RoutePoint[] = []
  let next = 0
  for (let c = 1; c < corners.length - 1; c++) {
    const { i, turn } = corners[c]!
    const p = points[i]!
    const angle = Math.abs(turn)
    if ((angle * 180) / Math.PI > MAX_TURN_DEG) continue
    // how far each side of the corner the arc begins: as far as it may cut, and never past half way to the next corner
    const before = (p.distM - points[corners[c - 1]!.i]!.distM) / 2
    const after = (points[corners[c + 1]!.i]!.distM - p.distM) / 2
    const loop = (angle * 180) / Math.PI > HAIRPIN_DEG && Math.min(before, after) >= LOOP_FROM_M[0]
    const reach = loop ? Math.min(LOOP_FROM_M[1], Math.max(LOOP_FROM_M[0], (LOOP_M * 1.1) / Math.cos(angle / 2)), before, after) : Math.min(offM / Math.tan(angle / 4), before, after)
    if (!(reach > 0.2)) continue
    while (next < points.length && points[next]!.distM <= p.distM - reach) out.push(points[next++]!)
    const k = Math.cos((p.lat * Math.PI) / 180)
    const a = points[i - 1]!
    const inn = Math.atan2(p.lat - a.lat, (p.lon - a.lon) * k)
    const shape = loop ? hairpin(inn, turn, reach) : arc(inn, turn, reach)
    const eleAt = (d: number): number | null => {
      let j = i
      while (j > 0 && points[j]!.distM > d) j--
      while (j < points.length - 2 && points[j + 1]!.distM < d) j++
      const [u, v] = [points[j]!, points[j + 1]!]
      if (u.ele === null || v.ele === null) return null
      return u.ele + (v.ele - u.ele) * Math.min(1, Math.max(0, (d - u.distM) / Math.max(1e-6, v.distM - u.distM)))
    }
    for (const [f, x, y] of shape) {
      const distM = p.distM - reach + 2 * reach * f
      // two arcs that meet half way share that point
      if (out.length && distM - out[out.length - 1]!.distM < 0.01) continue
      out.push({ lat: p.lat + y / M_PER_DEG, lon: p.lon + x / (M_PER_DEG * k), ele: eleAt(distM), distM })
    }
    while (next < points.length && points[next]!.distM <= p.distM + reach) next++
  }
  while (next < points.length) out.push(points[next++]!)
  return out
}
