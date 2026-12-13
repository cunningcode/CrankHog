// Hogbucks: flair, the shop's profile shelf as friends see it. A title under
// the rider's name, a frame round their face (round round a photo, square
// round the avatar), the way their wave looks, and a gold name for 30 days.
// The rider wears what they own (hogbucks_wear); friends read it only from the
// database, which works it out from what the rider owns now (friends_now,
// crew_avatars, waves_since: supabase/migrations/*_hogbucks_shop_coach.sql), so
// a gold name goes when its time does and nothing a rider's app writes passes
// for flair. Item ids are persisted keys: never rename one.
import type { Emote } from '../avatar/animate'

export interface Title {
  /** The shop item (a persisted key). */
  id: string
  text: string
}

/** The titles the shop sells. */
export const TITLES: readonly Title[] = [
  { id: 'title-duke', text: 'Duke of Zone 2' },
  { id: 'title-certified', text: 'Certified Hog' },
  { id: 'title-sir', text: 'Sir Pedals-a-Lot' },
]

/**
 * Titles that can only be earned, never bought. The database grants each the moment its own counts reach it (a price row
 * never for sale, owned once earned) and it's worn like any title (hogbucks_wear): Arsonist at 10,000 burned in all
 * (*_hogbucks_social.sql, worn from the burn pile), Boar Whisperer at 25 boars escaped and Lightning Rod at 10 bolts
 * grounded (*_hogbucks_boars.sql, worn from the tusk trophies). Ids are persisted keys.
 */
export const EARNED_TITLES: readonly (Title & { earnedBy: string })[] = [
  { id: 'title-whisperer', text: 'Boar Whisperer', earnedBy: 'Escape 25 boars.' },
  { id: 'title-lightning', text: 'Lightning Rod', earnedBy: 'Ground 10 lightning bolts.' },
  { id: 'title-arsonist', text: 'Arsonist', earnedBy: 'Burn 10,000 Hogbucks.' },
]
const ALL_TITLES: readonly Title[] = [...TITLES, ...EARNED_TITLES]

export type FrameKind = 'gold' | 'wood' | 'fire'
export const FRAMES: Readonly<Record<string, FrameKind>> = { 'frame-gold': 'gold', 'frame-wood': 'wood', 'frame-fire': 'fire' }

/** The wave styles, as the avatar's emotes (core/avatar/animate.ts). */
export const WAVE_STYLES: Readonly<Record<string, Emote>> = {
  'wave-dab': 'dab',
  'wave-salute': 'salute',
  'wave-flex': 'flex',
  'wave-moonwalk': 'moonwalk',
  'wave-fingerguns': 'finger-guns',
}

/** What friends see of a rider's flair. */
export interface Flair {
  /** The title's words, or null. */
  title: string | null
  frame: FrameKind | null
  /** How their wave looks: an emote, or null for the plain wave. */
  wave: Emote | null
  /** When their gold name runs out, ms; null with none. */
  goldUntil: number | null
}

export const NO_FLAIR: Flair = { title: null, frame: null, wave: null, goldUntil: null }

const own = <T>(m: Readonly<Record<string, T>>, k: unknown): T | null => (typeof k === 'string' && Object.hasOwn(m, k) ? m[k]! : null)

/** The title's words for its shop id, or null for one this build doesn't know. */
export const titleText = (id: unknown): string | null => ALL_TITLES.find((t) => t.id === id)?.text ?? null

/**
 * Flair as the database sent it (`{ title, frame, wave, gold }`); anything this build doesn't know (a newer item, or
 * nonsense) is left off, one field at a time. The same object as NO_FLAIR when there's none.
 */
export function readFlair(raw: unknown): Flair {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return NO_FLAIR
  const r = raw as Record<string, unknown>
  const gold = typeof r.gold === 'string' ? Date.parse(r.gold) : NaN
  const f: Flair = { title: titleText(r.title), frame: own(FRAMES, r.frame), wave: own(WAVE_STYLES, r.wave), goldUntil: Number.isFinite(gold) ? gold : null }
  return f.title === null && f.frame === null && f.wave === null && f.goldUntil === null ? NO_FLAIR : f
}

/** Whether the name shows in gold now. */
export const goldNow = (f: Flair, now: number): boolean => f.goldUntil !== null && f.goldUntil > now

/** Which slot a shop item is worn in, if it's flair the rider wears (a gold name isn't: it's on while it runs). */
export function flairSlot(item: string): 'title' | 'frame' | 'wave' | null {
  if (ALL_TITLES.some((t) => t.id === item)) return 'title'
  if (Object.hasOwn(FRAMES, item)) return 'frame'
  if (Object.hasOwn(WAVE_STYLES, item)) return 'wave'
  return null
}

/** The shop id of what's worn in a slot, from the rider's own flair. */
export function wornIn(f: Flair, slot: 'title' | 'frame' | 'wave'): string | null {
  if (slot === 'title') return ALL_TITLES.find((t) => t.text === f.title)?.id ?? null
  const m = slot === 'frame' ? FRAMES : WAVE_STYLES
  const v = slot === 'frame' ? f.frame : f.wave
  return v === null ? null : (Object.keys(m).find((k) => m[k] === v) ?? null)
}
