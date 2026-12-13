// Hogbucks: each rank's pixel badge, a 16 × 16 coin in the trophy case's metals
// (awards/medal-art.ts) with a boar's head struck into it. Bronze for Piglet
// and Shoat, silver for Porker and Hog, gold for Boar and Razorback, and gold
// with tusks (War Hog) and a crown as well (Hog God). The second rank of each
// metal has two pips under the head. No pink: the boar is the metal's own
// shade, since only Sir Loin is pink.
import { METALS, type Metal, type MetalName } from '../awards/medal-art'
import type { Rank } from './ranks'

export const BADGE_SIZE = 16

const TUSK = '#f4f1e6'
const CROWN = { o: '#5d3c05', y: '#ffef5c', r: '#de5a1e' } as const

/** The boar's head, 10 × 8, centred on the coin: d the metal's dark shade, o its outline, l its light. */
const HEAD = ['dd......dd', 'ddd....ddd', '.dddddddd.', 'ddoddddodd', 'dddddddddd', '.ddllllld.', '.dlollold.', '..dlllld..']
const HEAD_AT = { x: 3, y: 4 }
const CROWN_ROWS = ['y.y.y', 'yryry', 'yyyyy']
const CROWN_AT = { x: 5, y: 0 }

const RANK_LOOK: Record<Rank['id'], { metal: MetalName; pips: boolean; tusks: boolean; crown: boolean }> = {
  piglet: { metal: 'bronze', pips: false, tusks: false, crown: false },
  shoat: { metal: 'bronze', pips: true, tusks: false, crown: false },
  porker: { metal: 'silver', pips: false, tusks: false, crown: false },
  hog: { metal: 'silver', pips: true, tusks: false, crown: false },
  boar: { metal: 'gold', pips: false, tusks: false, crown: false },
  razorback: { metal: 'gold', pips: true, tusks: false, crown: false },
  'war-hog': { metal: 'gold', pips: false, tusks: true, crown: false },
  'hog-god': { metal: 'gold', pips: false, tusks: true, crown: true },
}

const inDisc = (x: number, y: number) => Math.hypot(x + 0.5 - 8, y + 0.5 - 8) <= 7.6
const near = (x: number, y: number) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const

/** A rank's badge as rows of hex colours (null where it's transparent). */
export function rankBadgePixels(rank: Rank['id']): (string | null)[][] {
  const look = RANK_LOOK[rank]
  const m: Metal = METALS[look.metal]
  const px: (string | null)[][] = Array.from({ length: BADGE_SIZE }, () => Array.from({ length: BADGE_SIZE }, () => null as string | null))
  for (let y = 0; y < BADGE_SIZE; y++) {
    for (let x = 0; x < BADGE_SIZE; x++) {
      if (!inDisc(x, y)) continue
      const edge = near(x, y).some(([a, b]) => !inDisc(a, b))
      const rim = !edge && near(x, y).some(([a, b]) => near(a, b).some(([c, d]) => !inDisc(c, d)))
      // light from the top left
      px[y]![x] = edge ? m.outline : rim ? (x + y < 15 ? m.light : m.dark) : m.mid
    }
  }
  const ink = (k: string): string | null => (k === 'd' ? m.dark : k === 'o' ? m.outline : k === 'l' ? m.light : null)
  HEAD.forEach((row, j) => [...row].forEach((k, i) => {
    const c = ink(k)
    if (c) px[HEAD_AT.y + j]![HEAD_AT.x + i] = c
  }))
  if (look.tusks) {
    px[HEAD_AT.y + 6]![HEAD_AT.x] = TUSK
    px[HEAD_AT.y + 6]![HEAD_AT.x + 9] = TUSK
    px[HEAD_AT.y + 7]![HEAD_AT.x + 1] = TUSK
    px[HEAD_AT.y + 7]![HEAD_AT.x + 8] = TUSK
  }
  if (look.pips) {
    px[13]![6] = m.light
    px[13]![9] = m.light
  }
  if (look.crown) {
    CROWN_ROWS.forEach((row, j) => [...row].forEach((k, i) => {
      if (k === '.') return
      px[CROWN_AT.y + j]![CROWN_AT.x + i] = k === 'y' ? CROWN.y : k === 'r' ? CROWN.r : CROWN.o
    }))
  }
  return px
}
