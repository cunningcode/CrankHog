// Puts the rider's Garmin activities in front of their friends (December 2026, Ray: "it should be showing all data to
// friends (visibility can be edited in settings)"), a step of each publish pass (publish.ts): for each activity of the
// feed's five weeks, a copy of what its own page shows, less what Settings → Community leaves out
// (core/community/garmin-share.ts: the route cut or left off here, before anything goes up), read from the server's
// private files and put in the rider's own folder, then its row: a ride's feed card (activities, kind 'garmin'), or a
// run, swim or anything else on their profile (sport_shares). Changes are found by hash against what this device put
// up, as the rides are; a copy that couldn't be read in full goes up with what could (never more than the settings
// allow) and is tried again the next day. Taking down (an activity gone here, the page turned off) comes down here too.
import { gzipSync, strToU8 } from 'fflate'
import { activityFromSynced, powerTrace, shouldShareSynced, type ActivityPush } from '@core/community/activity'
import { activityFromGarmin, garminShareFile, garminShareId, garminSharePath, GARMIN_SHARE_VERSION, isGarminShare, sharedGarmin, shouldShareGarmin, sportShareFrom, type GarminSharePrefs, type SportSharePush } from '@core/community/garmin-share'
import { hashValue } from '@core/cloud/hash'
import { activityGroup } from '@core/sport/group'
import type { OtherActivity, SyncStateRow } from '../db/db'
import type { GarminDetail } from '../plan/garmin-detail'
import type { ChartBlobs } from './publish'

/** The state key prefix for a Garmin activity this device put up (publish.ts '#community' rows). */
export const GARMIN_STATE = 'garmin:'


export interface GarminPass {
  /** Ride cards to put up (over whatever is there: the full row takes its totals' place). */
  rides: ActivityPush[]
  sports: SportSharePush[]
  /** A ride's totals from before the rider made their account, put up only where nothing is (`keep`) or over themselves (`refresh`). */
  keepTotals: ActivityPush[]
  refreshTotals: ActivityPush[]
  /** State rows to keep once they're up. */
  next: SyncStateRow[]
  /** Copies to take out: the page turned off, or an older activity's after a change. */
  dropCopies: string[]
  /** Up as a ride's totals from before, and no longer a ride (its sport changed in Garmin Connect): take it down. */
  gone: string[]
}

/** A copy read in part is tried again once a day, not on every pass. */
const partial = (h: string, now: number) => `${h}:partial:${new Date(now).toISOString().slice(0, 10)}`

/** What a Garmin ride's totals from 2.3.2 or before (`synced:garmin-…`, kind 'synced') are kept as once they're past the feed's weeks: as they are. */
export const LEGACY = 'legacy'
const TOTALS = 'totals:'

/**
 * The Garmin activities to put up this pass, their copies already in the rider's folder. `had` is what this device put
 * up before (hash by share id; a ride's totals from before as LEGACY).
 *
 * The feed's five weeks go up in full. Whatever went up stays up as it ages, as CrankHog's rides do (it counts in boards,
 * challenges, duels, crew hours and year totals), its copy as it was: a switch turned off reaches it through what its
 * row says it was made under (publish.ts, garmin-share.ts narrowerNow), from whichever device, never by reading old
 * activities again. A ride from before the rider made their account, inside the hours' reach, goes up as its totals
 * (activity.ts shouldShareSynced), as before, and a ride's totals are put back once a day where nothing is (an older
 * build turning intervals.icu off takes them down).
 */
export async function garminPass(deps: {
  activities: readonly OtherActivity[]
  had: ReadonlyMap<string, string>
  prefs: GarminSharePrefs
  /** Where the rider's five heart-rate zones start, as Hogbucks pays them (null: not known). */
  zones: readonly number[] | null
  detail: (a: OtherActivity) => Promise<GarminDetail>
  /** Whether the server keeps any detail file of it (plan/garmin-detail.ts hasGarminDetail). */
  hasDetail: (a: OtherActivity) => boolean
  blobs: Pick<ChartBlobs, 'put'>
  stateId: (key: string) => string
  kind: string
  now: number
  /** When the rider made their account (ms; null: not known). */
  joinedAt: number | null
  /** Ids whose LEGACY state is still under `synced:` and moves to `garmin:` this pass. */
  legacyToMove?: ReadonlySet<string>
  /** Put a ride's totals back where nothing is, this pass (once a day). */
  reassert?: boolean
}): Promise<GarminPass> {
  const { prefs: p, now } = deps
  const out: GarminPass = { rides: [], sports: [], keepTotals: [], refreshTotals: [], next: [], dropCopies: [], gone: [] }
  const keep = (id: string, hash: string) => {
    const key = GARMIN_STATE + id
    out.next.push({ id: deps.stateId(key), kind: deps.kind, key, hash, rev: 0 })
  }
  for (const [id, a] of oneGarminPerId(deps.activities)) {
    const zones = p.share.heartRate ? deps.zones : null
    const ride = activityGroup(a) === 'ride'
    const had = deps.had.get(id)
    const h = hashValue({ v: GARMIN_SHARE_VERSION, a: sharedGarmin(a, p), files: a.garmin?.files ?? null, parent: a.garminParentId ?? null, p, zones })
    if (!shouldShareGarmin(a, now)) {
      // a ride's totals from before stay as they are (written down under garmin: once), unless it's no longer a ride
      if (had === LEGACY) {
        if (!ride) {
          out.gone.push(id)
          continue
        }
        if (deps.legacyToMove?.has(id)) keep(id, LEGACY)
        if (deps.reassert) out.keepTotals.push(activityFromSynced(a))
        continue
      }
      // a ride's totals whose sport changed in Garmin Connect (a ride edited into a run): no ride to count
      if (!ride && had?.startsWith(TOTALS)) {
        out.gone.push(id)
        continue
      }
      // from before the rider made their account: its totals, while inside the hours' reach
      if (ride && (had === undefined || had.startsWith(TOTALS))) {
        if (!shouldShareSynced(a, now, deps.joinedAt)) {
          if (had !== undefined && deps.reassert) out.keepTotals.push(activityFromSynced(a))
          continue
        }
        const totals = activityFromSynced(a)
        const th = TOTALS + hashValue(totals)
        if (had === th) {
          if (deps.reassert) out.keepTotals.push(totals)
          continue
        }
        ;(had === undefined ? out.keepTotals : out.refreshTotals).push(totals)
        keep(id, th)
        continue
      }
      // up in full and past the feed's weeks: left as it is (its row's shape answers to a switch, publish.ts)
      continue
    }
    if (had === h || had === partial(h, now)) continue
    let path: string | null = null
    let trace: number[] | null = null
    let complete = true
    // a ride's card carries its power trace whatever the page's switch says, as a CrankHog ride's does
    let detail: GarminDetail | null = null
    if ((p.share.details || ride) && deps.hasDetail(a)) {
      detail = await deps.detail(a).catch(() => null)
      if (!detail || detail.problem) complete = false
    }
    if (ride && detail?.streams?.power) trace = powerTrace(detail.streams.power)
    if (p.share.details) {
      const built = garminShareFile(a, detail ? { streams: detail.streams, fit: detail.fit } : null, zones, p)!
      path = garminSharePath(id)
      await deps.blobs.put(path, gzipSync(strToU8(JSON.stringify(built.file))) as Uint8Array<ArrayBuffer>)
    } else if (had !== undefined) {
      out.dropCopies.push(garminSharePath(id))
    }
    if (ride) out.rides.push(activityFromGarmin(a, p, { powerTrace: trace, streamsPath: path }))
    else out.sports.push(sportShareFrom(a, path, p))
    keep(id, complete ? h : partial(h, now))
  }
  return out
}

/** One activity per share id, the longer one, as rides are (two starting the same millisecond would be one row twice). */
function oneGarminPerId(activities: readonly OtherActivity[]): Map<string, OtherActivity> {
  const byId = new Map<string, OtherActivity>()
  for (const a of activities) {
    if (!isGarminShare(a)) continue
    const id = garminShareId(a)
    const was = byId.get(id)
    if (!was || a.movingS > was.movingS || (a.movingS === was.movingS && a.id < was.id)) byId.set(id, a)
  }
  return byId
}

/**
 * Every share id of the rider's Garmin activities here, whatever their age: what was up and isn't among them has gone
 * (deleted here, a CrankHog ride's twin, the connection dropped). Never the feed's weeks alone: an older one stays up.
 */
export const garminShareIds = (activities: readonly OtherActivity[]): Set<string> => new Set(activities.filter((a) => isGarminShare(a)).map(garminShareId))
