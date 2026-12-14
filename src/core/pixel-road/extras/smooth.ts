// Pixel art made bigger without getting blockier (Ray's pick for pets that
// grow, December 2026: "sharper"): Scale2x doubles the picture, each pixel
// becoming four that follow its neighbours' edges, again and again until it's
// at least as big as wanted, and then it's sampled down to the size. Edges
// round off and diagonals stay diagonal; no new detail is made up. Scale2x is
// the well-known rule set (EPX/AdvMAME2x); this is CrankHog's own code of it.

/** A picture's characters by cell, scaled: `w` × `h`, 0 for an empty cell. */
export interface Grid {
  w: number
  h: number
  cells: Uint16Array
}

/** A picture's rows as cells (any character that isn't '.' or ' ' is a colour). */
function gridOf(rows: readonly string[]): Grid {
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0)
  const h = rows.length
  const cells = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) {
    const r = rows[y]!
    for (let x = 0; x < r.length; x++) {
      const ch = r[x]!
      if (ch !== '.' && ch !== ' ') cells[y * w + x] = ch.charCodeAt(0)
    }
  }
  return { w, h, cells }
}

/** One Scale2x pass: twice as wide and as high. Outside the picture counts as empty. */
export function scale2x(g: Grid): Grid {
  const { w, h, cells } = g
  const W = w * 2
  const out = new Uint16Array(W * h * 2)
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : cells[y * w + x]!)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = cells[y * w + x]!
      const a = at(x, y - 1)
      const b = at(x + 1, y)
      const c = at(x - 1, y)
      const d = at(x, y + 1)
      const i = y * 2 * W + x * 2
      out[i] = c === a && c !== d && a !== b ? a : p
      out[i + 1] = a === b && a !== c && b !== d ? b : p
      out[i + W] = d === c && d !== b && c !== a ? c : p
      out[i + W + 1] = b === d && b !== a && d !== c ? d : p
    }
  return { w: W, h: h * 2, cells: out }
}

/** Each picture's doublings, kept: the pictures are the art's own constants, so this stays small. */
const kept = new WeakMap<readonly string[], Grid[]>()

/** `rows` doubled `n` times (0: as it is). */
export function doubled(rows: readonly string[], n: number): Grid {
  let list = kept.get(rows)
  if (!list) {
    list = [gridOf(rows)]
    kept.set(rows, list)
  }
  while (list.length <= n) list.push(scale2x(list[list.length - 1]!))
  return list[n]!
}

/** How many doublings make a picture at least `k` times its size (none at 1 or less), at most 4. */
export const doublingsFor = (k: number): number => (k <= 1 ? 0 : Math.min(4, Math.ceil(Math.log2(k) - 1e-9)))
