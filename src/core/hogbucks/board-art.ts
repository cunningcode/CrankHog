// Hogbucks with friends, in pixels: a 16 × 16 badge for each of the just-for-fun
// boards (a boar, a lightning bolt, the burn pile's fire, a gift) and the year
// in review's gold piggy bank with a coin going in. A few rows of ASCII each,
// like the trophy case's motifs (awards/medal-art.ts), so a change is easy to
// review. The lifetime meter's board wears the rank badges (rank-art.ts). The
// boar is brown and grey, never pink: only Sir Loin is pink. Pure.
import type { HogBoardId } from './social'

export const BOARD_BADGE_SIZE = 16

/** Art as rows of hex colours (null where it's clear). */
export type PixelRows = (string | null)[][]

const paint = (rows: readonly string[], pal: Readonly<Record<string, string>>): PixelRows => rows.map((r) => [...r].map((k) => pal[k] ?? null))

const BOAR = paint(
  [
    '................',
    '.dd...g..g...dd.',
    '.dbd.gdggdg.dbd.',
    '.dbbddddddddbbd.',
    '..dbbbbbbbbbbd..',
    '.dbbbbbbbbbbbbd.',
    '.dbbkbbbbbbkbbd.',
    '.dbbbbbbbbbbbbd.',
    '.dbbbllllllbbbd.',
    '.tdbllkllkllbdt.',
    '.tdbllllllllbdt.',
    '..tdbllllllbdt..',
    '...ddbbbbbbdd...',
    '.....dddddd.....',
    '................',
    '................',
  ],
  { d: '#4a3020', b: '#7a5232', l: '#a87a4e', g: '#6f6a64', k: '#1b1410', t: '#f4f1e6' },
)

const BOLT = paint(
  [
    '........oooooo..',
    '.......oyyyyyo..',
    '......oyywyyo...',
    '.....oyywyyo....',
    '....oyywyyo.....',
    '...oyywyyooooo..',
    '..oyyywyyyyyyo..',
    '..ooooooyywyo...',
    '.......oyywo....',
    '......oyywo.....',
    '.....oyywo......',
    '....oyywo.......',
    '...oyyo.........',
    '..oyo...........',
    '..oo............',
    '................',
  ],
  { o: '#7a5200', y: '#f5d33a', w: '#fffbe0' },
)

const FIRE = paint(
  [
    '................',
    '.......kk.......',
    '......krrk......',
    '......krrk......',
    '.....kroork.....',
    '..k..kroork..k..',
    '.krk.kroork.krk.',
    '.krrkrooyorkrrk.',
    '.krooooyyoooork.',
    '.krooyyyyyyoork.',
    '.kroyywwwwyyork.',
    '.kroyywwwwyyork.',
    '..kroyywwyyork..',
    '..krooyyyyoork..',
    '...krroooorrk...',
    '....kkkkkkkk....',
  ],
  { k: '#6a2408', r: '#d8481c', o: '#ff9a3a', y: '#f5d33a', w: '#fff3b0' },
)

const GIFT = paint(
  [
    '................',
    '...nnn....nnn...',
    '..nyyyn..nyyyn..',
    '..nyggynnyggyn..',
    '...nnnnyynnnn...',
    '.nnnnnnyynnnnnn.',
    '.nbbbbbyybbbbbn.',
    '.nbbbbbyybbbbbn.',
    '.nyyyyyyyyyyyyn.',
    '.nbbbbbyybbbbbn.',
    '.nbbbbbyybbbbbn.',
    '.nbbbbbyybbbbbn.',
    '.ndddddyydddddn.',
    '.nnnnnnnnnnnnnn.',
    '................',
    '................',
  ],
  { n: '#10203a', b: '#3a8fd6', d: '#1f5a94', y: '#f5d33a', g: '#b8861a' },
)

/** Each just-for-fun board's badge (the meter's board wears rank badges). */
export const BOARD_BADGES: Readonly<Record<Exclude<HogBoardId, 'meter'>, PixelRows>> = { boars: BOAR, bolts: BOLT, burned: FIRE, given: GIFT }

/** The year in review's picture: a gold piggy bank on its trotters, a coin dropping into its slot. 28 × 20. */
export const PIGGY_BANK: PixelRows = paint(
  [
    '.............ooo............',
    '............oyyyo...........',
    '............oywyo...........',
    '............oyyyo...........',
    '.............ooo............',
    '............................',
    '....kk.....kkkkkkk..........',
    '...kbbk..kkbbbsssbkkk.......',
    '...kbdbkkbbllbbbbbbbbkk.....',
    '....kbbbllbbbbbbbbbbbbbkk.kk',
    '...kbbbbbbbbbbbbbbbbbbbbbk.k',
    '..kbbbbbbbbbbbbbbbbbbbbbbkk.',
    '.kbbbebbbbbbbbbbbbbbbbbbbbk.',
    'kkkbbbbbbbbbbbbbbbbbbbbbbbk.',
    'kpspbbbbbbbbbbbbbbbbbbbbbbk.',
    'kspsbbbbbbbbbbbbbbbbbbbbbbk.',
    'kkkkbbbbbbbbbbbbbbbbbbbbbk..',
    '...kddbbbbbbbbbbbbbbbbddk...',
    '....kddk.kddk..kddk.kddk....',
    '....kkkk.kkkk..kkkk.kkkk....',
  ],
  // its own golds, never the coin's brand constants; the snout's p is gold too (pink is Sir Loin's alone)
  { o: '#7a5200', y: '#f5d33a', w: '#fffbe0', k: '#5d3c05', b: '#e3aa2a', l: '#fff0a8', d: '#b07e14', s: '#2a1a04', e: '#1b1410', p: '#c9921c' },
)
