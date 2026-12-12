// A crew race's courses on Strava. Race sites publish each course as a public
// Strava route, and a course file exported from one (GPX, "Export GPX" on the
// route) names its route in a <link>. The route's id is all CrankHog keeps,
// in the race's facts (info.ts `strava`), so the course card can show Strava's
// own card for it (renderer crew/StravaRouteCard.tsx). Ids are kept as strings:
// newer ones run to 19 digits, past what a number holds exactly.

/** A Strava route id: digits only. */
const ID = /^\d{1,20}$/
/** A route's address, with or without https:// and www., and anything after the id. */
const LINK = /^(?:https?:\/\/)?(?:www\.)?strava\.com\/routes\/(\d{1,20})(?:[/?#].*)?$/i
/** A route's address inside a course file (StravaGPX puts it in <metadata> and <trk> as <link href="…">). */
const IN_FILE = /<link\s+href="https:\/\/www\.strava\.com\/routes\/(\d{1,20})"/

/** A Strava route's id from its address or the id itself, or null for anything else. */
export function stravaRouteId(x: unknown): string | null {
  if (typeof x !== 'string') return null
  const t = x.trim()
  if (ID.test(t)) return t
  return LINK.exec(t)?.[1] ?? null
}

/** The route a course file was exported from on Strava, or null when it names none (or it isn't a Strava export). */
export function stravaRouteInFile(text: string): string | null {
  return IN_FILE.exec(text)?.[1] ?? null
}

/** A route's address on Strava, as the setup shows it. */
export const stravaRouteLink = (id: string): string => `https://www.strava.com/routes/${id}`
