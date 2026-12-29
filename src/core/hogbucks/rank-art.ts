// Hogbucks: each rank's pixel badge, a 16 × 16 coin in the trophy case's metals
// (awards/medal-art.ts) with a boar's head struck into it. Every rank has to be
// told from the others at 18 px, beside a name, so each differs in its colours
// and not only in a detail. Bronze for Piglet and Shoat, silver for Porker and
// Hog, gold for Boar and Razorback: the first of each metal a dark head on a
// bright coin, the second a bright head on a dark one, and Razorback's with its
// bristles up. War Hog is gold on deep red with tusks, Hog God gold on deep
// blue with tusks and a crown. No pink: only Sir Loin is pink.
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

/** Bristles between the ears, over the head: Razorback's. */
const BRISTLES_ROWS = ['.d.dd.d.', '.dddddd.']
const BRISTLES_AT = { x: 4, y: 2 }

/** The fields that aren't the metal's own: a deep brick red, well clear of his rose, and a night blue. */
const FIELD = { red: '#8a2212', blue: '#1a3474' } as const

interface RankLook {
  metal: MetalName
  /** The coin's field: the metal bright (a dark head on it) or dark (a bright head), or a colour of its own (a bright head). */
  field: 'bright' | 'dark' | keyof typeof FIELD
  bristles?: boolean
  tusks?: boolean
  crown?: boolean
}
const RANK_LOOK: Record<Rank['id'], RankLook> = {
  piglet: { metal: 'bronze', field: 'bright' },
  shoat: { metal: 'bronze', field: 'dark' },
  porker: { metal: 'silver', field: 'bright' },
  hog: { metal: 'silver', field: 'dark' },
  boar: { metal: 'gold', field: 'bright' },
  razorback: { metal: 'gold', field: 'dark', bristles: true },
  'war-hog': { metal: 'gold', field: 'red', tusks: true },
  'hog-god': { metal: 'gold', field: 'blue', tusks: true, crown: true },
}

const inDisc = (x: number, y: number) => Math.hypot(x + 0.5 - 8, y + 0.5 - 8) <= 7.6
const near = (x: number, y: number) => [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const

/** A rank's badge as rows of hex colours (null where it's transparent). */
export function rankBadgePixels(rank: Rank['id']): (string | null)[][] {
  const look = RANK_LOOK[rank]
  const m: Metal = METALS[look.metal]
  const bright = look.field === 'bright'
  const field = look.field === 'bright' ? m.mid : look.field === 'dark' ? m.outline : FIELD[look.field]
  const px: (string | null)[][] = Array.from({ length: BADGE_SIZE }, () => Array.from({ length: BADGE_SIZE }, () => null as string | null))
  for (let y = 0; y < BADGE_SIZE; y++) {
    for (let x = 0; x < BADGE_SIZE; x++) {
      if (!inDisc(x, y)) continue
      const edge = near(x, y).some(([a, b]) => !inDisc(a, b))
      const rim = !edge && near(x, y).some(([a, b]) => near(a, b).some(([c, d]) => !inDisc(c, d)))
      // light from the top left
      px[y]![x] = edge ? m.outline : rim ? (bright ? (x + y < 15 ? m.light : m.dark) : x + y < 15 ? m.mid : m.dark) : field
    }
  }
  // struck dark into a bright coin, raised bright from a dark one, or raised in the metal itself where it has tusks to show
  const [face, snout] = bright ? [m.dark, m.light] : look.tusks ? [m.mid, m.light] : [m.light, m.mid]
  const ink = (k: string): string | null => (k === 'd' ? face : k === 'o' ? m.outline : k === 'l' ? snout : null)
  const strike = (rows: readonly string[], at: { x: number; y: number }) =>
    rows.forEach((row, j) => [...row].forEach((k, i) => {
      const c = ink(k)
      if (c) px[at.y + j]![at.x + i] = c
    }))
  if (look.bristles) strike(BRISTLES_ROWS, BRISTLES_AT)
  strike(HEAD, HEAD_AT)
  if (look.tusks) {
    px[HEAD_AT.y + 6]![HEAD_AT.x] = TUSK
    px[HEAD_AT.y + 6]![HEAD_AT.x + 9] = TUSK
    px[HEAD_AT.y + 7]![HEAD_AT.x + 1] = TUSK
    px[HEAD_AT.y + 7]![HEAD_AT.x + 8] = TUSK
  }
  if (look.crown) {
    CROWN_ROWS.forEach((row, j) => [...row].forEach((k, i) => {
      if (k === '.') return
      px[CROWN_AT.y + j]![CROWN_AT.x + i] = k === 'y' ? CROWN.y : k === 'r' ? CROWN.r : CROWN.o
    }))
  }
  return px
}
