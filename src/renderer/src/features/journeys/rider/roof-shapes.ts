// Pitched roofs for buildings that aren't a plain rectangle. Most houses with a wing (an L, a T, a U, a courtyard) are
// drawn with square corners, so the outline is turned to its own axes, cut into a grid along its walls, and covered
// with a few rectangles, each as long as it can be. A gable roof on every one of them, all from the same eaves at the
// same pitch, meet in the valleys a real roof has. The outline may come in pieces, cut along the map's tile edges.

export type Pt = readonly [number, number]

/** A rectangle: its middle, its long way (`u`) and across it (`v`), and half its length and width, m. */
export interface RoofRect {
  c: [number, number]
  u: [number, number]
  v: [number, number]
  hl: number
  hw: number
}

/** One piece of an outline: closed rings, the first the outside; `cut` says whether the edge from point i is a tile's, not a wall. */
export interface RoofPart {
  rings: readonly (readonly Pt[])[]
  cut?: (ring: number, i: number) => boolean
}

/** Walls may be this far off square, as a sine (about 9 degrees), a scrap shorter than this doesn't count, m, and walls this close are one line, m. */
const SKEW = 0.16
const SCRAP_M = 0.6
const ONE_LINE_M = 0.7
/** More walls than this and it's no simple shape; more rectangles, too. */
const MOST_LINES = 14
const MOST_RECTS = 6
/** How much of its outline's area the rectangles may be out by. */
const OUT_BY = 0.12
/** A roof may stand this far out past a wall that isn't quite square, or stop this far short of one, m, besides its eaves. */
const PAST_WALL_M = 1.1
/** The widest gap where a building's pieces meet, m. */
const SEAM_M = 0.3
/** The narrowest rectangle worth a roof, m. */
const NARROW_M = 1.8

const inRing = (x: number, y: number, ring: readonly Pt[]): boolean => {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!
    const [xj, yj] = ring[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

/** Whether a spot is inside an outline in pieces, and not in one of its courtyards. */
export const insideParts = (x: number, y: number, parts: readonly RoofPart[]): boolean =>
  parts.some((p) => inRing(x, y, p.rings[0]!) && !p.rings.slice(1).some((h) => inRing(x, y, h)))

const ringArea = (ring: readonly Pt[]): number => {
  let a = 0
  for (let i = 0; i < ring.length - 1; i++) a += ring[i]![0] * ring[i + 1]![1] - ring[i + 1]![0] * ring[i]![1]
  return Math.abs(a / 2)
}

/** Sorted lines, those within `ONE_LINE_M` of each other made one. */
const lines = (at: number[]): number[] => {
  const out: number[] = []
  for (const x of at.sort((a, b) => a - b)) if (out.length === 0 || x - out[out.length - 1]! > ONE_LINE_M) out.push(x)
  return out
}

/** The rectangles covering a square-cornered outline, the biggest first; null for one with slanting walls or too many corners. */
export function roofRects(parts: readonly RoofPart[]): RoofRect[] | null {
  const walls: { a: Pt; b: Pt; len: number }[] = []
  for (const p of parts)
    for (const [r, ring] of p.rings.entries())
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i]!
        const b = ring[i + 1]!
        const len = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (len >= SCRAP_M && !p.cut?.(r, i)) walls.push({ a, b, len })
      }
  if (walls.length < 4) return null
  // its own axes: along its longest wall
  const long = walls.reduce((m, w) => (w.len > m.len ? w : m))
  const u: [number, number] = [(long.b[0] - long.a[0]) / long.len, (long.b[1] - long.a[1]) / long.len]
  const v: [number, number] = [-u[1], u[0]]
  const du = (p: Pt) => p[0] * u[0] + p[1] * u[1]
  const dv = (p: Pt) => p[0] * v[0] + p[1] * v[1]
  const us: number[] = []
  const vs: number[] = []
  for (const w of walls) {
    const alongU = Math.abs(du(w.b) - du(w.a)) / w.len
    const alongV = Math.abs(dv(w.b) - dv(w.a)) / w.len
    if (alongV < SKEW) vs.push((dv(w.a) + dv(w.b)) / 2)
    else if (alongU < SKEW) us.push((du(w.a) + du(w.b)) / 2)
    // a cut corner is let go; a real slanting wall isn't
    else if (w.len > 2) return null
  }
  const gu = lines(us)
  const gv = lines(vs)
  if (gu.length < 2 || gv.length < 2 || gu.length > MOST_LINES || gv.length > MOST_LINES) return null

  const nu = gu.length - 1
  const nv = gv.length - 1
  const world = (a: number, b: number): [number, number] => [a * u[0] + b * v[0], a * u[1] + b * v[1]]
  const inside: boolean[] = []
  let covered = 0
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const hit = underRoof(...world((gu[i]! + gu[i + 1]!) / 2, (gv[j]! + gv[j + 1]!) / 2), parts)
      inside.push(hit)
      if (hit) covered += (gu[i + 1]! - gu[i]!) * (gv[j + 1]! - gv[j]!)
    }
  const area = parts.reduce((sum, p) => sum + ringArea(p.rings[0]!) - p.rings.slice(1).reduce((s, h) => s + ringArea(h), 0), 0)
  if (area <= 0 || Math.abs(covered - area) / area > OUT_BY) return null

  // over and over, the rectangle with the most roof still to cover (the longer one when it's a tie)
  const left = [...inside]
  const out: RoofRect[] = []
  while (left.some(Boolean)) {
    if (out.length === MOST_RECTS) return null
    let best: {
      gain: number
      size: number
      i0: number
      i1: number
      j0: number
      j1: number
    } | null = null
    for (let j0 = 0; j0 < nv; j0++)
      for (let i0 = 0; i0 < nu; i0++) {
        let iMost = nu
        for (let j1 = j0; j1 < nv && iMost > i0; j1++) {
          let i1 = i0
          while (i1 < iMost && inside[j1 * nu + i1]) i1++
          iMost = i1
          if (i1 === i0) break
          let gain = 0
          for (let j = j0; j <= j1; j++) for (let i = i0; i < i1; i++) if (left[j * nu + i]) gain += (gu[i + 1]! - gu[i]!) * (gv[j + 1]! - gv[j]!)
          const size = (gu[i1]! - gu[i0]!) * (gv[j1 + 1]! - gv[j0]!)
          if (!best || gain > best.gain + 1e-6 || (gain > best.gain - 1e-6 && size > best.size)) best = { gain, size, i0, i1, j0, j1: j1 + 1 }
        }
      }
    if (!best || best.gain <= 0) break
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) left[j * nu + i] = false
    const lu = gu[best.i1]! - gu[best.i0]!
    const lv = gv[best.j1]! - gv[best.j0]!
    // a scrap (a porch, a step in a wall) isn't worth a roof of its own, but it isn't left open either
    if (Math.min(lu, lv) < NARROW_M && out.length > 0 && best.gain > area * 0.04) return null
    if (Math.min(lu, lv) < NARROW_M) continue
    const c = world((gu[best.i0]! + gu[best.i1]!) / 2, (gv[best.j0]! + gv[best.j1]!) / 2)
    out.push(lu >= lv ? { c, u, v, hl: lu / 2, hw: lv / 2 } : { c, u: v, v: [-u[0], -u[1]], hl: lv / 2, hw: lu / 2 })
  }
  return out.length > 0 && overWalls(out, parts) ? out : null
}

/** Whether a spot is inside the building, or a hair to one side of it: the pieces a tile's edge cuts it into don't quite meet. */
const underRoof = (x: number, y: number, parts: readonly RoofPart[]) =>
  insideParts(x, y, parts) || insideParts(x + SEAM_M, y, parts) || insideParts(x - SEAM_M, y, parts) || insideParts(x, y + SEAM_M, parts) || insideParts(x, y - SEAM_M, parts)

/**
 * Whether these rectangles lie over the walls and nowhere else. The areas can agree while a long wall a few degrees off
 * square leaves one end of a roof metres out in the air, with nothing under it, and the other short of the wall.
 */
function overWalls(rects: readonly RoofRect[], parts: readonly RoofPart[]): boolean {
  for (const { c, u, v, hl, hw } of rects) {
    const [l, w] = [hl - Math.min(PAST_WALL_M, hl / 2), hw - Math.min(PAST_WALL_M, hw / 2)]
    const under = (a: number, b: number) => underRoof(c[0] + u[0] * a + v[0] * b, c[1] + u[1] * a + v[1] * b, parts)
    const [nl, nw] = [Math.ceil(l * 2), Math.ceil(w * 2)]
    for (let i = 0; i <= nl; i++) for (const s of [-w, w]) if (!under(-l + (2 * l * i) / nl, s)) return false
    for (let i = 0; i <= nw; i++) for (const s of [-l, l]) if (!under(s, -w + (2 * w * i) / nw)) return false
  }
  const covered = ([x, y]: Pt) =>
    rects.some(({ c, u, v, hl, hw }) => {
      const [dx, dy] = [x - c[0], y - c[1]]
      return Math.abs(dx * u[0] + dy * u[1]) < hl + PAST_WALL_M && Math.abs(dx * v[0] + dy * v[1]) < hw + PAST_WALL_M
    })
  return parts.every((p) => p.rings[0]!.every(covered))
}

/**
 * Where the point of a tent roof goes over an outline with slanting walls: its middle, if every wall can be seen from
 * there, and how far off the nearest wall is, m; null if a roof from there would cross a wall.
 */
export function tentOver(ring: readonly Pt[]): { c: [number, number]; reach: number } | null {
  let a = 0
  let cx = 0
  let cy = 0
  // from its first point, so numbers far from the origin don't cancel badly
  const [ox, oy] = ring[0]!
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = [ring[i]![0] - ox, ring[i]![1] - oy]
    const [bx, by] = [ring[i + 1]![0] - ox, ring[i + 1]![1] - oy]
    const k = ax * by - bx * ay
    a += k
    cx += (ax + bx) * k
    cy += (ay + by) * k
  }
  if (Math.abs(a) < 1) return null
  const c: [number, number] = [ox + cx / (3 * a), oy + cy / (3 * a)]
  let reach = Infinity
  for (let i = 0; i < ring.length - 1; i++) {
    const [ax, ay] = ring[i]!
    const [bx, by] = ring[i + 1]!
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 0.05) continue
    const d = (((ax - c[0]) * (by - c[1]) - (bx - c[0]) * (ay - c[1])) * Math.sign(a)) / len
    if (d < 1) return null
    reach = Math.min(reach, d)
  }
  return { c, reach }
}
