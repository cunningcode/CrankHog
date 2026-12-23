// Where intervals.icu got the activities it passes on: it labels each one
// ("GARMIN_CONNECT", "COROS", "WAHOO", "UPLOAD", "OAUTH_CLIENT"…). With Garmin
// Connect connected, Garmin's come straight from Garmin, so Settings →
// Connections folds the intervals.icu card away; these say what else it still
// brings in, so a rider on a COROS or Wahoo, or uploading files there, can see
// that folding it away isn't turning anything off.

/** How intervals.icu labels activities Garmin Connect sends it. */
export const GARMIN_SOURCE = 'GARMIN_CONNECT'

/**
 * Whether intervals.icu had an activity from somewhere other than Garmin's servers: a file the rider uploaded there, a
 * COROS, a Wahoo. Garmin's agreement follows its data through intervals.icu, so only these may go to Claude when Garmin
 * Connect has the same activity (core/sport/intervals-activity.ts `copies`). "OAUTH_CLIENT" is an app that could itself
 * have had it from Garmin, and no label says nothing, so neither counts.
 */
export const notFromGarmin = (source: string | null | undefined): boolean => {
  const s = source?.trim()
  return !!s && s !== GARMIN_SOURCE && s !== 'OAUTH_CLIENT'
}

const NAMES: Record<string, string> = {
  GARMIN_CONNECT: 'Garmin',
  COROS: 'COROS',
  WAHOO: 'Wahoo',
  POLAR: 'Polar',
  SUUNTO: 'Suunto',
  ZWIFT: 'Zwift',
  ZEPP: 'Zepp',
  CONCEPT2: 'Concept2',
  DROPBOX: 'Dropbox',
  UPLOAD: 'files you upload',
  MANUAL: 'activities you enter',
  OAUTH_CLIENT: 'other apps',
}

/** A source's name in a sentence; one CrankHog doesn't know is its label in words ("HAMMERHEAD" → "Hammerhead"). */
export function sourceName(source: string): string {
  const known = NAMES[source]
  if (known) return known
  const words = source.toLowerCase().replace(/[_-]+/g, ' ').trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'other apps'
}

/** How many of each source's activities a sync saw (a missing label counts as an upload). Strava's never reach here. */
export function countSources(activities: readonly { source: string | null }[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const a of activities) {
    const s = a.source?.trim() || 'UPLOAD'
    out[s] = (out[s] ?? 0) + 1
  }
  return out
}

/**
 * The sources besides Garmin, most activities first, as names to list ("COROS", "Wahoo", "files you upload"): what
 * intervals.icu still brings in that Garmin Connect doesn't.
 */
export function otherSources(counts: Readonly<Record<string, number>> | undefined): string[] {
  if (!counts) return []
  const names = Object.entries(counts)
    .filter(([s, n]) => s !== GARMIN_SOURCE && n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([s]) => sourceName(s))
  return [...new Set(names)]
}

/** "COROS", "COROS and Wahoo", "COROS, Wahoo and files you upload". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
