// The facts about a crew race: what the swim is, the terrain, the weather to
// expect, cutoffs and aid stations. The owner's AI reads them from the race's
// own page or athlete guide (src/renderer/src/community/race-info.ts), the
// owner checks them, and the crew sees them on the Race tab. The bike's and
// run's heights (start, finish, climbing) are the guide's when it gives them;
// otherwise The course card works them out from the course itself (course.ts).
import { cleanText, hasBlockedWords } from '../community/filter'
import { stravaRouteId } from './strava'
import { knownZone } from './zone'

export interface RaceInfo {
  location: string | null
  /** The race's own web page, https only (`raceWebsite`): the poster links to it. */
  website?: string | null
  /** When the race starts, local to it: 'HH:MM'. */
  startTime: string | null
  /** The race's time zone ('America/Chicago'): the start is that wall-clock time there (core/crew-race/zone.ts). */
  timeZone?: string | null
  swim: { distanceM: number | null; venue: string | null; wetsuit: string | null } | null
  bike: ({ distanceM: number | null; terrain: string | null; aidStationsKm: number[]; cutoff: string | null } & CourseHeights) | null
  run: ({ distanceM: number | null; terrain: string | null; cutoff: string | null } & CourseHeights) | null
  weather: { highC: number | null; lowC: number | null; waterC: number | null; wind: string | null } | null
  /** Anything else worth knowing, a short line each. */
  notes: string[]
  /** What racers do on the days before and on race day (packet pickup, bike check-in, the briefing), by date. */
  schedule: { on: string; text: string }[]
  /**
   * Each leg's course as a public Strava route (strava.ts): read from the course file Strava exported, or a link the
   * owner gave. The course card shows Strava's own card for it. Kept with the facts, so a race held back while
   * reported holds these back too, and the moderator's clearing takes them.
   */
  strava?: StravaRoutes | null
}

/** Each leg's Strava route id, null where it has none. */
export interface StravaRoutes {
  swim: string | null
  bike: string | null
  run: string | null
}

/** A leg's heights as the race's guide gives them, m: where it starts and finishes, and how much it climbs. */
export interface CourseHeights {
  startElevM?: number | null
  finishElevM?: number | null
  gainM?: number | null
}

/** What the database takes for the facts, bytes of jsonb text (supabase/migrations/*_crew_races.sql). */
export const RACE_INFO_DB_BYTES = 16_384

export const EMPTY_INFO: RaceInfo = { location: null, startTime: null, swim: null, bike: null, run: null, weather: null, notes: [], schedule: [] }

const MAX_TEXT = 120
const MAX_NOTES = 8
export const MAX_SCHEDULE = 16
const DAY = /^\d{4}-\d{2}-\d{2}$/

const text = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim().slice(0, MAX_TEXT) : null)
const num = (x: unknown, lo: number, hi: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? Math.round(x * 10) / 10 : null)
/** A distance, m: none at all is no distance, not one of 0. */
const dist = (x: unknown, hi: number): number | null => {
  const m = num(x, 0, hi)
  return m && m > 0 ? m : null
}
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const time = (x: unknown): string | null => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.trim()) ? x.trim() : null)

/** A leg's heights from anywhere, m: on the earth (the Dead Sea to the high passes), and climbing no more than 20 km. */
const heights = (o: Record<string, unknown>): Required<CourseHeights> => ({
  startElevM: num(o.startElevM, -500, 9000),
  finishElevM: num(o.finishElevM, -500, 9000),
  gainM: num(o.gainM, 0, 20_000),
})

/** Whether the guide gave any of a leg's heights. */
export const hasHeights = (h: CourseHeights | null | undefined): boolean => h?.startElevM != null || h?.finishElevM != null || h?.gainM != null

/** Host names that only mean something on someone's own network: never a race's page. */
const LOCAL_NAMES = /\.(local|lan|internal|localhost|home\.arpa)$/i
/** How long a race's address may be, characters, as stored (written out in full, with anything non-ASCII encoded). */
const MAX_WEBSITE = 300

/**
 * A race's web page as the crew may follow it: an https address on a real host name (not an IP address, not a name
 * from a home network), no login in it, not over 300 characters as stored, written out in full ('ironman.com/race'
 * becomes 'https://ironman.com/race'; a look-alike name in another script becomes its punycode); anything else is
 * none.
 */
export function raceWebsite(x: unknown): string | null {
  if (typeof x !== 'string') return null
  const typed = x.trim()
  if (!typed || typed.length > MAX_WEBSITE || /\s/.test(typed)) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`)
    if (u.protocol !== 'https:' || u.username || u.password || u.href.length > MAX_WEBSITE) return null
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return null
    // an IP address in any spelling (the parser writes 0x7f000001 and 127.1 as 127.0.0.1) ends in a number
    if (/^\d+$/.test(u.hostname.split('.').at(-1)!) || LOCAL_NAMES.test(u.hostname)) return null
    return u.href
  } catch {
    return null
  }
}

/** A race's web page as its link shows it: the host (with a port it names), without a leading www ('ironman.com'). */
export const websiteHost = (url: string): string => new URL(url).host.replace(/^www\./, '')

/** Each leg's Strava route from anywhere, or null when no leg has one. */
export function readStravaRoutes(raw: unknown): StravaRoutes | null {
  const o = obj(raw)
  if (!o) return null
  const r = { swim: stravaRouteId(o.swim), bike: stravaRouteId(o.bike), run: stravaRouteId(o.run) }
  return r.swim || r.bike || r.run ? r : null
}

/** Race facts from anywhere (the database, an AI's answer), with anything out of shape left out. */
export function readInfo(raw: unknown): RaceInfo {
  const o = obj(raw)
  if (!o) return { ...EMPTY_INFO }
  const swim = obj(o.swim)
  const bike = obj(o.bike)
  const run = obj(o.run)
  const weather = obj(o.weather)
  const strava = readStravaRoutes(o.strava)
  const aid = Array.isArray(bike?.aidStationsKm) ? bike.aidStationsKm.map((k) => num(k, 0, 1000)).filter((k): k is number => k !== null) : []
  return {
    location: text(o.location),
    website: raceWebsite(o.website),
    startTime: time(o.startTime),
    timeZone: knownZone(o.timeZone) ? o.timeZone : null,
    swim: swim ? { distanceM: dist(swim.distanceM, 20_000), venue: text(swim.venue), wetsuit: text(swim.wetsuit) } : null,
    bike: bike
      ? { distanceM: dist(bike.distanceM, 1_000_000), terrain: text(bike.terrain), aidStationsKm: [...new Set(aid)].sort((a, b) => a - b).slice(0, 30), cutoff: text(bike.cutoff), ...heights(bike) }
      : null,
    run: run ? { distanceM: dist(run.distanceM, 200_000), terrain: text(run.terrain), cutoff: text(run.cutoff), ...heights(run) } : null,
    weather: weather ? { highC: num(weather.highC, -40, 60), lowC: num(weather.lowC, -40, 60), waterC: num(weather.waterC, -5, 40), wind: text(weather.wind) } : null,
    notes: Array.isArray(o.notes) ? o.notes.map(text).filter((n): n is string => n !== null).slice(0, MAX_NOTES) : [],
    schedule: Array.isArray(o.schedule)
      ? o.schedule
          .map((x) => {
            const e = obj(x)
            const on = typeof e?.on === 'string' && DAY.test(e.on) ? e.on : typeof e?.date === 'string' && DAY.test(e.date) ? e.date : null
            const t = text(e?.text)
            return on && t ? { on, text: t } : null
          })
          .filter((e): e is { on: string; text: string } => e !== null)
          .sort((a, b) => a.on.localeCompare(b.on))
          .slice(0, MAX_SCHEDULE)
      : [],
    strava,
  }
}

/** Every piece of text in the facts: what the word filter checks before they go up. */
export function infoTexts(i: RaceInfo): string[] {
  return [i.location, i.website, i.swim?.venue, i.swim?.wetsuit, i.bike?.terrain, i.bike?.cutoff, i.run?.terrain, i.run?.cutoff, i.weather?.wind, ...i.notes, ...i.schedule.map((e) => e.text)].filter((t): t is string => !!t)
}

export const infoHasBlockedWords = (i: RaceInfo): boolean => infoTexts(i).some(hasBlockedWords)

/** The facts with listed words masked, as they come down. */
export function cleanInfo(i: RaceInfo): RaceInfo {
  const c = (t: string | null) => (t === null ? null : cleanText(t))
  return {
    location: c(i.location),
    // an address can't be masked and still go anywhere: one with a listed word goes
    website: i.website && !hasBlockedWords(i.website) ? i.website : null,
    startTime: i.startTime,
    timeZone: i.timeZone ?? null,
    swim: i.swim && { ...i.swim, venue: c(i.swim.venue), wetsuit: c(i.swim.wetsuit) },
    bike: i.bike && { ...i.bike, terrain: c(i.bike.terrain), cutoff: c(i.bike.cutoff) },
    run: i.run && { ...i.run, terrain: c(i.run.terrain), cutoff: c(i.run.cutoff) },
    weather: i.weather && { ...i.weather, wind: c(i.weather.wind) },
    notes: i.notes.map(cleanText),
    schedule: i.schedule.map((e) => ({ on: e.on, text: cleanText(e.text) })),
    // ids, digits only: nothing to mask
    strava: i.strava ?? null,
  }
}

/** True when the facts say nothing at all. */
export const infoEmpty = (i: RaceInfo): boolean => infoTexts(i).length === 0 && !i.startTime && !i.swim?.distanceM && !i.bike?.distanceM && !i.run?.distanceM && i.weather?.highC == null && i.weather?.lowC == null && i.weather?.waterC == null && !i.bike?.aidStationsKm.length
