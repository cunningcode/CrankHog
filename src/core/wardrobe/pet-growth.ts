// Pets that grow with every treat (December 2026, Ray's design: "every treat
// makes the pet a bit bigger, comically huge at 50, then full with a crown").
// The database keeps each pet's count (*_hogbucks_pet_growth.sql: 0 to 50, a
// treat adding one, a diet taking one off); this says what a count looks like.
// An even step a treat, +6 % of the pet's starting size, so 50 treats make it
// four times its size (Ray's call: 4×) and the first shows as clearly as the
// fiftieth. At 50 it's full: no more treats, and it wears the crown, along with
// its hat from the shop if it has one (the crown on top). Over a crowned pet,
// while the pointer moves over the picture (or after a tap on a phone), a
// banner says one of a few lines, picked per pet (Ray's pick: rotate a few).
import type { Look, PetKind } from './look'
import { hex } from '../pixel-road/color'
import { drawText, textWidth } from '../pixel-road/font'
import { Raster } from '../pixel-road/raster'

/** Treats to fill a pet. */
export const PET_FULL = 50
/** Each treat adds this much of the pet's starting size. */
export const PET_STEP = 0.06

/** A count as kept or sent (a number from the database, an avatar card): a whole number from 0 to PET_FULL, else 0. */
export function fedOf(v: unknown): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? Math.max(0, Math.min(PET_FULL, Math.round(n))) : 0
}

/** How big a pet with `fed` treats is, times its starting size: 1 at none, 4 when full. */
export const petSize = (fed: number): number => 1 + PET_STEP * fedOf(fed)

/** Whether a pet with `fed` treats is full: it can't eat another bite, and wears the crown. */
export const petFull = (fed: number): boolean => fedOf(fed) >= PET_FULL

/** Treats still to go to the crown. */
export const toCrown = (fed: number): number => PET_FULL - fedOf(fed)

/** The pets (every PetKind but none), as the database checks them (`hogbucks_pet_ok`; a test keeps them the same). */
export const PET_KINDS: readonly Exclude<PetKind, 'none'>[] = ['pigeon', 'dog', 'crab', 'goose', 'ducks', 'drone', 'ghost', 'hatchling', 'ufo', 'drake', 'geese', 'dragon', 'elder', 'phoenix', 'shark', 'croc']

/** A pet's kind as kept by the database (`dog`), from anything; null for none or one this version doesn't know. */
export const petKindOf = (v: unknown): Exclude<PetKind, 'none'> | null => (typeof v === 'string' && (PET_KINDS as readonly string[]).includes(v) ? (v as Exclude<PetKind, 'none'>) : null)

/** The counts the piggy bank sends (`pet_fed`: { pet: count }), each pet this version knows, the empty ones left out. */
export function readPetFed(v: unknown): Readonly<Record<string, number>> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const fed = fedOf(n)
    if (petKindOf(k) && fed > 0) out[k] = fed
  }
  return out
}

/** The look with its pet fed `fed` treats (none: left out), the same object when nothing changes. No pet, no count. */
export function withPetFed(look: Look, fed: number): Look {
  const n = look.pet.kind === 'none' ? 0 : fedOf(fed)
  if ((look.pet.fed ?? 0) === n) return look
  const { fed: _old, ...pet } = look.pet
  return { ...look, pet: n > 0 ? { ...pet, fed: n } : pet }
}

// ---- the crown and its banner ----

/** What the banner over a full pet says: one line a pet, the same everywhere it's seen (the crown's words are fixed, so friends see them too). */
export const CROWN_WORDS: readonly string[] = ['Who’s a hungry boy?', 'Absolute unit', 'Who ate all the treats?']

/** The line a pet's banner says. */
export function crownWords(pet: PetKind): string {
  let h = 0
  for (const ch of pet) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return CROWN_WORDS[h % CROWN_WORDS.length]!
}

/**
 * The crown a full pet wears, in pixels, standing on its head (anchored at the middle of its bottom row): three points,
 * a red and a blue stone, the band's shadow. Drawn at the pet's own size and smoothed as the pet is (pen.ts `art`'s
 * `smooth`), never pink.
 */
export const CROWN_ART = {
  rows: [
    'y.......y.......y',
    'yy.....yyy.....yy',
    'yyy...yyhyy...yyy',
    'yyyy.yyyyyyy.yyyy',
    'yhyyyyyyyyyyyyyyy',
    'yyyyyyyyyyyyyyyyy',
    'yyrryyyyyyyyybbyy',
    'yyrryyyyyyyyybbyy',
    'yyyyyyyyyyyyyyyyy',
    'ddddddddddddddddd',
  ],
  pal: { y: '#f2c230', h: '#ffe27a', r: '#e0383b', b: '#77c3ff', d: '#b8862b' },
} as const

/** How the crown's art px compare to the pet's (its hat's): drawn finer, about the size of its head, as in the mockup. */
export const CROWN_K = 0.25

/** The banner's colours: the board's cream with the night's edge, the gold tab it hangs from. */
export const BANNER = { fill: '#f6ecd0', edge: '#1b2234', ink: '#1b2234', tab: '#c9921f', shade: '#e3d3a8' } as const

/** The banner's words as its pixel font has them: capitals, the curly apostrophe straightened. */
const bannerText = (words: string): string => words.toUpperCase().replace(/[’‘]/g, "'")

/**
 * The banner a full pet's words go on, art px: a cream board edged in Night, its shade along the bottom, hanging from a
 * gold tab on the left. The renderer shows it over the picture's top right while the pointer moves over it.
 */
export function crownBanner(words: string): Raster {
  const text = bannerText(words)
  const tw = textWidth(text)
  const w = tw + 2 + 8 + 3
  const h = 13
  const r = new Raster(w, h)
  const X = 3
  // the tab it hangs from, then the board
  r.rect(0, 4, 3, 5, hex(BANNER.tab))
  r.rect(X, 0, w - X, h, hex(BANNER.edge))
  r.rect(X + 1, 1, w - X - 2, h - 2, hex(BANNER.fill))
  r.rect(X + 1, h - 3, w - X - 2, 1, hex(BANNER.shade))
  drawText(r, text, X + 5, 4, hex(BANNER.ink))
  return r
}
