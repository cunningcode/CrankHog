// Hogbucks: the shop's silly shelf, the parts friends see (Ray's picks,
// December 2026; supabase/migrations/*_hogbucks_shop_silly.sql). A named star
// in the Pixel Road's night sky, a statue of the rider by a journey's road, a
// name for one of a journey's climbs, a billboard on a friend's road, and the
// golden toilet in the trophy case. The database decides what a reader sees
// (only what its owner owns now, only between friends nobody has kept apart,
// never what a report holds back); this reads its answers, holds what riders
// write to the word filter (going up, refused; coming down, masked), and works
// out where things go.
import { cleanText, hasBlockedWords } from '../community/filter'
import { readAvatar, type AvatarCard } from '../avatar/card'
import type { Climb } from '../journeys/climbs'

/** The database holds a star's name to the same (`hogbucks_names`), a hill's to HILL_NAME_MAX. */
export const STAR_NAME_MAX = 20
export const HILL_NAME_MAX = 24
export const BOARD_WORDS_MAX = 32

export interface NamedStar {
  id: string
  user: string
  name: string
  mine: boolean
}

export interface HillName {
  id: string
  user: string
  name: string
  course: string
  climb: string
  /** When it was named, ms: the first friend to name a climb keeps it. */
  at: number
  mine: boolean
}

export interface Statue {
  user: string
  course: string
  atM: number
  /** The owner's name as a profile has it ("Rider" while a report holds it back). */
  name: string
  avatar: AvatarCard | null
  mine: boolean
}

/** A friend's billboard on the reader's road. */
export interface FriendBoard {
  id: string
  user: string
  words: string
  name: string
  avatar: AvatarCard | null
  until: number
}

export interface SillyRoad {
  stars: NamedStar[]
  hills: HillName[]
  statues: Statue[]
  boards: FriendBoard[]
}

export const NO_SILLY: SillyRoad = { stars: [], hills: [], statues: [], boards: [] }

/** What a profile shows from the shop. */
export interface Showcase {
  toilet: boolean
  statue: { course: string; atM: number } | null
  star: { id: string; name: string } | null
  hill: { id: string; name: string; course: string; climb: string } | null
}

/** A board the rider put on a friend's road, and whether it's still up. */
export interface MyBoard {
  id: string
  friend: string
  friendName: string
  words: string
  until: number
  up: boolean
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])
/** A rider's words as they come down: masked where the filter lists a word, as everywhere else in Community. */
const down = (v: unknown, max: number): string | null => {
  const s = str(v)
  return s ? cleanText(tidy(s)).slice(0, max) : null
}

/** Reads hogbucks_silly_road's answer; anything that isn't one is left out, one by one. */
export function readSillyRoad(raw: unknown): SillyRoad {
  if (!raw || typeof raw !== 'object') return NO_SILLY
  const o = raw as Record<string, unknown>
  const stars = list(o.stars).flatMap((r) => {
    const id = str(r.id)
    const user = str(r.user)
    const name = down(r.name, STAR_NAME_MAX)
    return id && user && name ? [{ id, user, name, mine: r.mine === true }] : []
  })
  const hills = list(o.hills).flatMap((r) => {
    const id = str(r.id)
    const user = str(r.user)
    const name = down(r.name, HILL_NAME_MAX)
    const course = str(r.course)
    const climb = str(r.climb)
    return id && user && name && course && climb ? [{ id, user, name, course, climb, at: ms(r.at) ?? 0, mine: r.mine === true }] : []
  })
  const statues = list(o.statues).flatMap((r) => {
    const user = str(r.user)
    const course = str(r.course)
    const atM = num(r.at_m)
    return user && course && atM !== null && atM >= 0 ? [{ user, course, atM, name: down(r.name, 60) ?? 'Rider', avatar: readAvatar(r.avatar), mine: r.mine === true }] : []
  })
  const boards = list(o.boards).flatMap((r) => {
    const id = str(r.id)
    const user = str(r.user)
    const words = down(r.words, BOARD_WORDS_MAX)
    const until = ms(r.until)
    return id && user && words && until !== null ? [{ id, user, words, name: down(r.name, 60) ?? 'Rider', avatar: readAvatar(r.avatar), until }] : []
  })
  return { stars, hills, statues, boards }
}

/** Reads hogbucks_showcase's answer (null: nothing to show, or not someone the reader may see). */
export function readShowcase(raw: unknown): Showcase | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const s = o.statue as Record<string, unknown> | null
  const star = o.star as Record<string, unknown> | null
  const hill = o.hill as Record<string, unknown> | null
  const atM = s ? num(s.at_m) : null
  const starName = star ? down(star.name, STAR_NAME_MAX) : null
  const hillName = hill ? down(hill.name, HILL_NAME_MAX) : null
  return {
    toilet: o.toilet === true,
    statue: s && str(s.course) && atM !== null ? { course: str(s.course)!, atM } : null,
    star: star && str(star.id) && starName ? { id: str(star.id)!, name: starName } : null,
    hill: hill && str(hill.id) && hillName && str(hill.course) && str(hill.climb) ? { id: str(hill.id)!, name: hillName, course: str(hill.course)!, climb: str(hill.climb)! } : null,
  }
}

/** Reads hogbucks_boards_mine's rows. */
export function readMyBoards(rows: unknown): MyBoard[] {
  return list(rows).flatMap((r) => {
    const id = str(r.id)
    const friend = str(r.friend)
    const words = down(r.words, BOARD_WORDS_MAX)
    const until = ms(r.until)
    return id && friend && words && until !== null ? [{ id, friend, friendName: down(r.friend_name, 60) ?? 'Rider', words, until, up: r.up === true }] : []
  })
}

/** What riders write, as it's kept: no invisible or direction-changing characters, trimmed, single-spaced. */
export const tidy = (text: string): string =>
  text
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, '')
    .replace(/\p{Cc}/gu, ' ')
    .trim()
    .replace(/\s+/gu, ' ')

/**
 * What's wrong with something a rider writes for friends to see (a star's or hill's name, a board's words), or null.
 * The road draws it in its own lettering (`pixelWords`), which leaves out what it can't draw and so can close gaps the
 * word filter read as breaks ("f_u_c_k" is drawn FUCK): the filter reads the drawn words too. Words with nothing the
 * road can draw (another script) are refused before they're paid for.
 */
export function sillyTextProblem(text: string, max: number): string | null {
  const t = tidy(text)
  if (t.length === 0) return 'Write something first.'
  if ([...t].length > max) return `Keep it to ${max} characters.`
  if (hasBlockedWords(t) || hasBlockedWords(pixelWords(t))) return "That has a word Community doesn't allow."
  if (pixelWords(t).length === 0) return DRAWN_LETTERS
  return null
}

/** What the road's lettering can draw, for a name that has none of it. */
export const DRAWN_LETTERS = 'The road’s lettering has only the letters A to Z (accents come off), numbers, spaces and . , ’ ? -'

/**
 * The name a climb goes by for this reader: their own, else the first friend's to name it (one name a climb, Ray's
 * call), else none. Keyed `<course>|<climb>`.
 */
export function hillNames(hills: readonly HillName[]): Map<string, HillName> {
  const out = new Map<string, HillName>()
  for (const h of hills) {
    const key = `${h.course}|${h.climb}`
    const had = out.get(key)
    if (!had || (h.mine && !had.mine) || (h.mine === had.mine && h.at < had.at)) out.set(key, h)
  }
  return out
}

/** Where a statue may stand on a journey: near the start, at the top of each of its climbs, near the finish. */
export function statueSpots(lengthM: number, climbs: readonly Pick<Climb, 'name' | 'toM'>[]): { atM: number; label: string }[] {
  const end = Math.max(0, Math.round(lengthM))
  const spots = [{ atM: Math.min(200, end), label: 'Near the start' }]
  for (const c of climbs) if (c.toM > 200 && c.toM < end - 300) spots.push({ atM: Math.round(c.toM), label: `At the top of ${c.name}` })
  if (end > 1000) spots.push({ atM: end - 300, label: 'Near the finish' })
  return spots
}

/** Words as the Pixel Road's little font draws them: capitals, accents off, only what it has. */
export function pixelWords(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[‘’]/gu, "'")
    .replace(/[^A-Z0-9 '.,?-]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

/**
 * Words as the road really draws them, with any word the filter lists in that drawn form taken out (the asterisks it
 * would mask them with aren't in the lettering either). The one way rider text reaches the Pixel Road's letters.
 */
export function drawnWords(text: string): string {
  return cleanText(pixelWords(text)).replace(/\*+/gu, ' ').replace(/\s+/gu, ' ').trim()
}

/** A board's words as drawn (`drawnWords`), in lines, each line held to the filter again once it's cut and wrapped. */
export function drawnLines(text: string, per: number, lines: number): string[] {
  return wrapWords(drawnWords(text), per, lines)
    .map(drawnWords)
    .filter((l) => l.length > 0)
}

/** A board's words in lines of at most `per` characters, at most `lines` of them (a long word is cut). */
export function wrapWords(text: string, per: number, lines: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(' ').filter(Boolean)) {
    const w = word.slice(0, per)
    if (!line) line = w
    else if (line.length + 1 + w.length <= per) line += ` ${w}`
    else {
      out.push(line)
      line = w
    }
    if (out.length === lines) break
  }
  if (line && out.length < lines) out.push(line)
  return out
}

/** A small stable number from a string, 0 to 1 (where a rider's star sits in the sky). */
export function spotOf(id: string, salt = 0): number {
  let h = 2166136261 ^ salt
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 10007) / 10007
}

// ---- the wishing well ----

/** The coach's fortunes for a coin in the well: a toss and a wish, nothing more (no luck, no Hogbucks back). */
export const FORTUNES: readonly string[] = [
  'You will find a headwind. It will find you first.',
  'A long climb is coming. You will survive it, eventually.',
  'Your next interval will hurt exactly as much as you think.',
  'Someone will wave at you this week. Wave back.',
  'Your chain needs oil. It has needed oil for a while.',
  'A great ride lies ahead, right after the warm-up you keep skipping.',
  'The hog sees you. The hog approves.',
  'You will set a personal best at something. Possibly snacking.',
  'Rest days are training days. Your legs agree.',
  'A friend will drop you on a climb. Forgive them slowly.',
  'Your future holds Zone 2. Lots of Zone 2.',
  'Cadence up, worries down.',
  'The road will rise to meet you. Then keep rising.',
  'You will buy something silly in the shop. You already did.',
  'Today is a good day for a long one.',
  'Your FTP is closer than it appears.',
  'Beware the coffee stop that turns into lunch.',
  'Fortune favours the well fuelled.',
  'You will ride into the sunset. Fit a light.',
  'The wind is at your back. For about four minutes.',
  'Your coach believes in you. Mostly.',
  'Something good is waiting at the top.',
  'You will pass someone today. It might be a pedestrian.',
  'Hydrate. That is the whole fortune.',
]

/** The fortune for a toss (its tap's key), the same every time it's read. */
export const fortuneFor = (key: string): string => FORTUNES[Math.floor(spotOf(key, 7) * FORTUNES.length)] ?? FORTUNES[0]!
