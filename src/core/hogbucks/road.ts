// Hogbucks: Your road, the shop's road packs (shop.ts, shelf `road`). The rider
// turns each pack they own on or off for their rides: one weather pack at a
// time (or none), plus any of the others. The choice lives in the synced kv
// (`hogbucks.road`, renderer/hogbucks/road.ts), never a settings field, and a
// pack applies only while the rider owns it and has it on. Packs are scenery:
// they never change the grade, the trainer, speed or anything physical, and
// they're drawn only on the rider's own screen, never a watcher's or a friend's.
import { owns, type Owned } from './shop'

/** The weather packs, by what they draw, and their shop ids (persisted keys). */
export type RoadWeather = 'snow' | 'rain' | 'fog' | 'sandstorm' | 'meteors'
export const ROAD_WEATHER: Readonly<Record<RoadWeather, string>> = {
  snow: 'road-snow',
  rain: 'road-rain',
  fog: 'road-fog',
  sandstorm: 'road-sandstorm',
  meteors: 'road-meteors',
}
/** The rest, any of which can be on at once. */
export const ROAD_SCENERY = ['road-sunset', 'road-crowd', 'road-mariachi', 'road-fireworks', 'road-moon'] as const
export type RoadScenery = (typeof ROAD_SCENERY)[number]

const WEATHER_IDS = Object.values(ROAD_WEATHER)
export const ROAD_PACK_IDS: readonly string[] = [...WEATHER_IDS, ...ROAD_SCENERY]

export const isRoadPack = (id: string): boolean => ROAD_PACK_IDS.includes(id)
export const isWeatherPack = (id: string): boolean => WEATHER_IDS.includes(id)

/** What the rider has on, as kept in kv: shop ids. */
export interface RoadChoice {
  /** The one weather pack on, or none. */
  weather: string | null
  /** The scenery packs on. */
  on: string[]
}

export const NO_ROAD_CHOICE: RoadChoice = { weather: null, on: [] }

/** The kept choice, whatever is in kv: anything unknown is left out, so a newer build's packs never break an older one. */
export function readRoadChoice(v: unknown): RoadChoice {
  if (!v || typeof v !== 'object') return NO_ROAD_CHOICE
  const o = v as { weather?: unknown; on?: unknown }
  const weather = typeof o.weather === 'string' && isWeatherPack(o.weather) ? o.weather : null
  const on = Array.isArray(o.on) ? [...new Set(o.on.filter((x): x is string => typeof x === 'string' && (ROAD_SCENERY as readonly string[]).includes(x)))] : []
  return { weather, on }
}

export function roadPackOn(c: RoadChoice, id: string): boolean {
  return isWeatherPack(id) ? c.weather === id : c.on.includes(id)
}

/** The choice with one pack turned on or off: turning a weather pack on turns any other weather off. */
export function withRoadPack(c: RoadChoice, id: string, on: boolean): RoadChoice {
  if (isWeatherPack(id)) return { ...c, weather: on ? id : c.weather === id ? null : c.weather }
  if (!(ROAD_SCENERY as readonly string[]).includes(id)) return c
  const rest = c.on.filter((x) => x !== id)
  return { ...c, on: on ? [...rest, id] : rest }
}

/** What the road draws on this ride. */
export interface RoadPacks {
  weather: RoadWeather | null
  /** Golden hour, whatever the clock says. */
  sunset: boolean
  /** Fans on the steep bits, holding signs. */
  crowd: boolean
  /** A band at each summit. */
  mariachi: boolean
  /** A burst over the road for each work interval finished. */
  fireworks: boolean
  /** The moon's surface, with Earth in the sky. */
  moon: boolean
}

export const NO_PACKS: RoadPacks = { weather: null, sunset: false, crowd: false, mariachi: false, fireworks: false, moon: false }

/** The packs that apply: on, and owned now. */
export function roadPacks(c: RoadChoice, owned: readonly Owned[], now: number): RoadPacks {
  const has = (id: string) => roadPackOn(c, id) && owns(owned, id, now)
  const weather = (Object.keys(ROAD_WEATHER) as RoadWeather[]).find((k) => has(ROAD_WEATHER[k])) ?? null
  return { weather, sunset: has('road-sunset'), crowd: has('road-crowd'), mariachi: has('road-mariachi'), fireworks: has('road-fireworks'), moon: has('road-moon') }
}

/** The packs one shop item turns on, alone (the shop's preview of it). */
export function packsOfItem(id: string): RoadPacks {
  const weather = (Object.keys(ROAD_WEATHER) as RoadWeather[]).find((k) => ROAD_WEATHER[k] === id) ?? null
  return { ...NO_PACKS, weather, sunset: id === 'road-sunset', crowd: id === 'road-crowd', mariachi: id === 'road-mariachi', fireworks: id === 'road-fireworks', moon: id === 'road-moon' }
}

export const anyPack = (p: RoadPacks): boolean => p.weather !== null || p.sunset || p.crowd || p.mariachi || p.fireworks || p.moon

export const samePacks = (a: RoadPacks, b: RoadPacks): boolean =>
  a.weather === b.weather && a.sunset === b.sunset && a.crowd === b.crowd && a.mariachi === b.mariachi && a.fireworks === b.fireworks && a.moon === b.moon

/** The most names the fans hold up, and the longest a sign's name can be. */
export const SIGN_NAMES_MAX = 12
export const SIGN_CHARS_MAX = 9
/** What the signs say with no friends to name. */
export const GENERIC_SIGNS = ['ALLEZ', 'GO GO GO', 'DIG DEEP', 'OINK', 'NICE LEGS', 'KOM', 'HOG ON', 'SEND IT'] as const

/**
 * The names on the fans' signs: each friend's first name, in the Pixel Road font's capitals (accents dropped, anything
 * it can't draw left out), at most SIGN_CHARS_MAX letters; any the word filter refuses are left off, and so is the
 * default "Rider". No friends to name: the generic signs.
 */
export function signNames(names: readonly string[], blocked: (s: string) => boolean): string[] {
  const out: string[] = []
  for (const n of names) {
    if (blocked(n)) continue
    const first = n.trim().split(/\s+/)[0] ?? ''
    const plain = first
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toUpperCase()
      .replace(/[^A-Z0-9'.-]/g, '')
      .slice(0, SIGN_CHARS_MAX)
    if (plain.length < 2 || plain === 'RIDER' || blocked(plain) || out.includes(plain)) continue
    out.push(plain)
    if (out.length >= SIGN_NAMES_MAX) break
  }
  return out.length > 0 ? out : [...GENERIC_SIGNS]
}

/** A workout step as the plan tick last showed it. */
export interface StepSeen {
  index: number | null
  /** The timeline's revision (extend, rescue): a change is an edit, not a finish. */
  rev: number
  remainingS: number | null
  /** A work interval (the coach's hard step), and not an FTP test's minute step. */
  hard: boolean
}

/** A step ended with less than this left was ridden to its end; more, and it was skipped. */
export const FINISH_LEFT_S = 2.5

/**
 * Whether the rider just finished a work interval: the step before was hard and ran out (not skipped, not edited, not
 * gone back from), and what follows isn't another hard step (over-unders burst once, at the end of the set).
 */
export function finishedWork(prev: StepSeen | null, cur: StepSeen, nextHard: boolean): boolean {
  if (!prev || prev.index === null || !prev.hard) return false
  if (cur.index === prev.index || cur.rev !== prev.rev) return false
  if (cur.index !== null && cur.index < prev.index) return false
  if ((prev.remainingS ?? Infinity) > FINISH_LEFT_S) return false
  return !nextHard
}

/** A road climbs this much to a summit, and falls this much after it, m, for the band to play there (the 3D view's). */
export const SUMMIT_CLIMB_M = 15
export const SUMMIT_DROP_M = 6

/**
 * The summits along a course's profile, m along it: where it tops out after climbing at least SUMMIT_CLIMB_M and then
 * falls at least SUMMIT_DROP_M (or finishes at the top). Small dips on the way up don't end a climb.
 */
export function courseSummits(profile: readonly { distM: number; ele: number }[], climbM = SUMMIT_CLIMB_M, dropM = SUMMIT_DROP_M): number[] {
  const out: number[] = []
  const first = profile[0]
  if (!first) return out
  let climbing = true
  let low = first.ele
  let high = first.ele
  let highM = first.distM
  for (const p of profile) {
    if (climbing) {
      if (p.ele > high) {
        high = p.ele
        highM = p.distM
      } else if (high - p.ele >= dropM) {
        if (high - low >= climbM) out.push(highM)
        climbing = false
        low = p.ele
      }
    } else if (p.ele < low) low = p.ele
    else if (p.ele > low) {
      climbing = true
      high = p.ele
      highM = p.distM
    }
  }
  const last = profile[profile.length - 1]!
  if (climbing && high - low >= climbM && high - last.ele < dropM) out.push(highM)
  return out
}
