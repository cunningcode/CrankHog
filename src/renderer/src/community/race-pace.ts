// A past race's pace by grade, on this device (core/crew-race/pace.ts): its
// bike leg's ride, from intervals.icu's FIT file of it (the Mac app, which
// keeps the API key), from the FIT file Garmin Connect sent CrankHog's server
// for a ride (kept 30 days in the rider's own storage, `garmin/<id>.fit`:
// supabase/functions/garmin-oauth), or from its own FIT file imported into the history,
// summed by grade and kept as a small summary in kv, which syncs to the
// rider's own account (so the iPhone and the web app have it too). The ride
// itself is never kept, and nothing of it is ever shared: only the line is.
import { FitImportError, importFitActivity, splitMultisport, type DecodedFit } from '@core/fit/import'
import type { PastRace } from '@core/crew-race/calibrate'
import { isPaceProfile, matchesRace, profileFromRecords, type PaceProfile, type PaceRecord } from '@core/crew-race/pace'
import { db } from '../db/db'
import { bridge } from '../platform/bridge'
import { ipcErrorText } from '../platform/ipc-error'

/** Where a past race's summary is kept (kv, synced): a persisted key, never renamed. */
export const paceKey = (raceId: string) => `crewRace.pace.${raceId}`

/** The summaries kept for these past races, by race id. */
export async function savedPaces(raceIds: readonly string[]): Promise<Map<string, PaceProfile>> {
  const rows = await db().kv.bulkGet(raceIds.map(paceKey))
  const out = new Map<string, PaceProfile>()
  rows.forEach((row, i) => {
    if (row && isPaceProfile(row.value)) out.set(raceIds[i]!, row.value)
  })
  return out
}

/** Where a past race's ride can come from: intervals.icu (its activity id there), Garmin's file of it, a FIT file in the history, or nowhere (one added by hand). */
export type PaceFrom = { kind: 'intervals'; activityId: string } | { kind: 'garmin'; activityId: string; parentId?: string } | { kind: 'fit'; rideId: string } | { kind: 'none' }

/** Where the server keeps Garmin's file of a ride, under the rider's own storage folder. */
export const garminFitPath = (activityId: string) => `garmin/${activityId}.fit`

/** How long the server keeps Garmin's file of a ride (supabase garmin-oauth `keepRideFile`). */
const GARMIN_FILE_KEPT_MS = 30 * 86_400_000

/**
 * Where this past race's ride can come from: Garmin's file while the server keeps it, intervals.icu when the activity
 * is matched there (a Garmin row keeps the id of the intervals.icu copy it replaced, so an older Garmin race reads from
 * there), else its ride file in the history.
 */
export async function paceFrom(race: Pick<PastRace, 'id' | 'from'>, now = Date.now()): Promise<PaceFrom> {
  if (race.from === 'added') return { kind: 'none' }
  const activity = await db().activities.get(race.id)
  const garmin = activity?.source === 'garmin' && activity.garminId ? { kind: 'garmin' as const, activityId: activity.garminId, ...(activity.garminParentId ? { parentId: activity.garminParentId } : {}) } : null
  if (garmin && (!activity!.externalId || now - activity!.startedAt < GARMIN_FILE_KEPT_MS)) return garmin
  if (activity?.externalId) return { kind: 'intervals', activityId: activity.externalId }
  if (await db().rideStreams.get(race.id)) return { kind: 'fit', rideId: race.id }
  return { kind: 'none' }
}

/**
 * A race's ride that can't be had, whenever it's asked for (intervals.icu won't pass it on, it has no heights, there's
 * nothing to read): worth asking again only much later. Anything else (the network, intervals.icu busy) is worth
 * asking again next time.
 */
export class PaceRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaceRefused'
  }
}

/**
 * A ride that couldn't be had just now for a reason that has nothing to do with it (the network down, intervals.icu
 * asking CrankHog to slow down): the next sync asks again, and nothing after it is asked for until then.
 */
export class PaceHiccup extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PaceHiccup'
  }
}

/** intervals.icu's own refusal, as main words it (integrations/intervals.ts `activityFit`). */
const REFUSED = /won’t pass this ride’s file on/
/** A file over the size main reads (integrations/http.ts `requestBytes`). */
const TOO_BIG = /sent more than \d+ bytes/
/** intervals.icu asking CrankHog to slow down, or no network: nothing to do with this ride. A download that timed out is this ride's (a big file on a slow link). */
const HICCUP = /busy with too many requests|^Network error calling/
const TIMED_OUT = /time ?out|timed out/i

/** A FIT file's bike's moving seconds, as the history imports them: a triathlon's whole file gives its bike leg. */
async function recordsFromFit(bytes: Uint8Array): Promise<PaceRecord[]> {
  const { default: FitParser } = await import('fit-file-parser')
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  let decoded: DecodedFit
  try {
    decoded = (await new FitParser({ mode: 'list', force: true }).parseAsync(ab)) as unknown as DecodedFit
  } catch {
    throw new PaceRefused('This ride’s file couldn’t be read.')
  }
  for (const leg of splitMultisport(decoded)) {
    try {
      return importFitActivity(leg).records
    } catch (e) {
      if (!(e instanceof FitImportError)) throw e
    }
  }
  throw new PaceRefused('This ride’s file has no bike ride in it to read.')
}

/** A ride in the history's moving seconds, from its stored streams. */
async function recordsFromHistory(rideId: string): Promise<PaceRecord[]> {
  const s = await db().rideStreams.get(rideId)
  if (!s) throw new Error('That ride’s file isn’t in your history any more.')
  return Array.from(s.distance, (d, i) => {
    const h = s.altitude[i]
    return { distance: d, altitude: h === undefined || Number.isNaN(h) ? null : h }
  })
}

/** How long after a Garmin race a missing file is still on its way rather than gone. */
const GARMIN_FILE_GRACE_MS = 2 * 86_400_000

/**
 * Fetches a past race's ride, sums it by grade and keeps the summary; returns it. Throws with words for the rider when
 * it can't (intervals.icu refusing it, a ride with no heights, the web app without the API key).
 */
export async function fetchRacePace(race: Pick<PastRace, 'id' | 'from' | 'distanceM'>, now = Date.now(), only?: PaceFrom): Promise<PaceProfile> {
  const from = only ?? (await paceFrom(race, now))
  if (from.kind === 'none')
    throw new PaceRefused(race.from === 'added' ? 'No ride to read: a race added by hand has only its time. Import its FIT file into your history and it’s found there.' : 'This race’s ride isn’t anywhere CrankHog can read it. Import its FIT file into your history and it’s found there.')
  let bytes: Uint8Array | null = null
  if (from.kind === 'intervals') {
    try {
      bytes = (await bridge().invoke('intervals.activityFit', { id: from.activityId })).bytes
    } catch (e) {
      const text = ipcErrorText(e)
      if (REFUSED.test(text)) throw new PaceRefused(text)
      if (TOO_BIG.test(text)) throw new PaceRefused('This ride’s file is too big to read (over 30 MB).')
      if (HICCUP.test(text) && !TIMED_OUT.test(text)) throw new PaceHiccup(text, { cause: e })
      throw new Error(text, { cause: e })
    }
  }
  if (from.kind === 'garmin') {
    // the leg's own file, else (a triathlon) the whole race's under its multisport parent
    let r = await bridge().invoke('cloud.getBlob', { path: garminFitPath(from.activityId) })
    if ((!r.ok || !r.bytes) && from.parentId && r.code !== 'offline') r = await bridge().invoke('cloud.getBlob', { path: garminFitPath(from.parentId) })
    if (!r.ok || !r.bytes) {
      if (r.code === 'offline' || r.code === 'rate') throw new PaceHiccup(r.error ?? 'No network', {})
      // Garmin sends a ride's file a little after its summary: a race of the last two days whose file isn't here yet
      // is asked for again in hours (the round's own six), not parked for a week
      const startedAt = (await db().activities.get(race.id))?.startedAt ?? 0
      if (now - startedAt < GARMIN_FILE_GRACE_MS) throw new Error('Garmin hasn’t sent this ride’s file yet.')
      // never sent (the ride came before CrankHog took Garmin's files): the intervals.icu copy the Garmin row replaced
      // can be read instead, on the Mac
      const act = await db().activities.get(race.id)
      if (act?.externalId && !__CRANKHOG_WEB__) return fetchRacePace(race, now, { kind: 'intervals', activityId: act.externalId })
      // gone after its 30 days with nothing else to read: ask again much later
      throw new PaceRefused('Garmin’s file of this ride isn’t in your account: CrankHog keeps them 30 days. Import its FIT file into your history and it’s found there.')
    }
    bytes = r.bytes
  }
  const records = bytes ? await recordsFromFit(bytes) : await recordsFromHistory((from as { rideId: string }).rideId)
  // a Garmin file is a FIT file: the summary says so (its shape stays as older versions read it)
  const profile = profileFromRecords(records, from.kind === 'garmin' ? 'fit' : from.kind, now)
  if (!profile) throw new PaceRefused('This ride has no heights to read grades from (or is under 5 km).')
  // the race's own length, and its moving time where it's known: a file of something else isn't kept
  const movingS = (await db().activities.get(race.id))?.movingS ?? (await db().rides.get(race.id))?.movingS ?? null
  if (!matchesRace(profile, { distanceM: race.distanceM, movingS })) throw new PaceRefused('This ride’s file doesn’t match the race (its distance or time is more than a tenth off), so it isn’t used.')
  await db().kv.put({ key: paceKey(race.id), value: profile })
  return profile
}

/** Forgets a past race's summary (it's read again next time it's asked for). */
export async function forgetRacePace(raceId: string): Promise<void> {
  await db().kv.delete(paceKey(raceId))
}
