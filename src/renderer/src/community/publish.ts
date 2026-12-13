// Puts this rider's profile and recent rides in front of their friends, after
// each cloud sync. A ride goes up as its feed card and, unless the rider
// turned them off (Settings → Community), its full page and a small copy of
// its charts; all of it comes down again when the ride is deleted here. Older
// rides that never went up (a rider new to Community) go up as totals only,
// for the boards and their crew race's hours, never the feed. Like
// sync, it finds changes by hash, kept in syncState under its own
// '#community' kind (never synced).
import { gzipSync, strToU8 } from 'fflate'
import { activityFromRide, activityFromSynced, activityTotalsFromRide, isSyncedRide, oneRidePerId, powerTrace, shouldShare, shouldShareSynced, shouldShareTotals, syncedRideId, type ActivityPush } from '@core/community/activity'
import { DEFAULT_SHARE, sharedStreams, sharedStreamsPath, type SharePrefs } from '@core/community/share'
import { hashValue } from '@core/cloud/hash'
import type { ProfilePush } from '@cloud/community'
import { encodeStreams } from '../db/backup'
import type { CrankHogDb, SyncStateRow } from '../db/db'
import type { CommunityClient } from './client'

const KIND = '#community'
const stateId = (key: string) => `${KIND}|${key}`
const RIDE = 'ride:'
/** A ride synced from intervals.icu, shared as its totals (core/community/activity.ts activityFromSynced). */
const SYNCED = 'synced:'
/** Set once synced rides were all taken down for being kept back, so it's done once each time. */
const SYNCED_OFF = 'synced-off'
/** Rides from Garmin turned off and Garmin Connect's totals taken down: kept until the switch is on again. */
const GARMIN_OFF = 'garmin-off'
/** A ride from before the feed's window that never went up in full, shared as its totals (activityTotalsFromRide). */
const TOTALS = 'older:'

export interface PublishResult {
  published: number
  removed: number
}

/** Where the charts' copies go: this rider's own Storage folder (cloud.putBlob / removeBlobs). */
export interface ChartBlobs {
  put(path: string, bytes: Uint8Array<ArrayBuffer>): Promise<void>
  remove(paths: string[]): Promise<void>
}

/** What PostgREST and Postgres say for a profiles table with no avatar (or findable) column. */
const NO_AVATAR_COLUMN = /PGRST204|42703|avatar|findable/i

export async function publishCommunity(deps: {
  db: CrankHogDb
  client: Pick<CommunityClient, 'saveProfile' | 'publish' | 'unpublish' | 'unpublishSynced' | 'unpublishGarmin'>
  blobs: ChartBlobs
  profile: () => Promise<ProfilePush>
  prefs?: () => SharePrefs
  /** Whether rides synced from intervals.icu go up as totals (Settings → Community, `community.shareSyncedRides`). */
  syncedRides?: () => boolean
  /** Whether rides from Garmin Connect go up with them (Settings → Community → Rides from Garmin, `community.shareGarminRides`). */
  garminRides?: () => boolean
  /** Whether the coach's shout-outs go with rides (Settings → Community). */
  shoutouts?: () => boolean
  /** When the rider made their account, ms: rides from before it, past the feed's weeks, go up as totals. */
  joinedAt?: () => Promise<number | null>
  now?: () => number
}): Promise<PublishResult> {
  const { db, client, blobs } = deps
  const now = (deps.now ?? Date.now)()
  const prefs = deps.prefs?.() ?? DEFAULT_SHARE
  const syncedOn = deps.syncedRides?.() ?? true
  const garminOn = deps.garminRides?.() ?? true
  // not known (an older main process, a blip): the feed's five weeks only
  const joinedAt = deps.joinedAt ? await deps.joinedAt().catch(() => null) : null
  const state = new Map(((await db.syncState.where('kind').equals(KIND).toArray()) as SyncStateRow[]).map((s) => [s.key, s]))
  const next: SyncStateRow[] = []
  // intervals.icu's rides kept back: every synced row comes down, whichever device put it up (this device only knows
  // its own), once each time it's turned off; a device that never saw it on (a cleared web app, say) takes them down on
  // its first pass. That takes Garmin Connect's down too, so this pass forgets what it put up and they go up again below
  // while Rides from Garmin is on.
  const wipeSynced = !syncedOn && !state.has(SYNCED_OFF)
  // Rides from Garmin turned off: the same for Garmin Connect's, whichever device put them up (and the server takes them
  // down itself when the rider disconnects); this pass forgets what it put up, so intervals.icu's go up again below
  const wipeGarmin = !garminOn && !state.has(GARMIN_OFF)
  if (wipeSynced || wipeGarmin) {
    if (wipeSynced) await client.unpublishSynced()
    else await client.unpublishGarmin()
    for (const k of [...state.keys()]) if (k.startsWith(SYNCED)) state.delete(k)
    await db.syncState.bulkDelete((await db.syncState.where('kind').equals(KIND).toArray()).filter((r) => r.key.startsWith(SYNCED)).map((r) => r.id))
  }

  // the profile first: a ride needs its rider
  const profile = await deps.profile()
  // the card is worked out afresh each time: only a change in what it says sends it again
  const ph = hashValue(profile.card ? { ...profile, card: { ...profile.card, updatedAt: 0 } } : profile)
  if (state.get('profile')?.hash !== ph) {
    try {
      await client.saveProfile(profile)
      next.push({ id: stateId('profile'), kind: KIND, key: 'profile', hash: ph, rev: 0 })
    } catch (e) {
      // A database from before avatars (or before riders could be found by name) turns the avatar (or the switch)
      // down: the rest of the profile goes without them, card and all (or the card taken down, with awards off), and
      // its hash is kept so it isn't sent twice on every pass; they go when anything in the profile changes. Anything else (no network, a card the cloud won't take)
      // keeps no hash, so the next pass sends the whole profile again; a card too big mustn't keep the rides back.
      if ((profile.avatar !== undefined || profile.findable !== undefined) && NO_AVATAR_COLUMN.test(e instanceof Error ? e.message : String(e))) {
        try {
          await client.saveProfile({ ...profile, avatar: undefined, findable: undefined })
          next.push({ id: stateId('profile'), kind: KIND, key: 'profile', hash: ph, rev: 0 })
        } catch (again) {
          if (!profile.card) throw again
          await client.saveProfile({ ...profile, card: undefined, avatar: undefined, findable: undefined })
        }
      } else {
        if (!profile.card) throw e
        await client.saveProfile({ ...profile, card: undefined })
      }
    }
  }

  const rides = await db.rides.toArray()
  const ups: ActivityPush[] = []
  /** Totals that never take the place of a ride already up in full (a device with no record of it, say): put up only where none is. */
  const keepUps: ActivityPush[] = []
  /** Totals this device put up before and that changed since: written only over a row that's still those totals. */
  const refreshUps: ActivityPush[] = []
  const dropCharts: string[] = []
  for (const ride of rides) {
    // a ride too old for the feed, from before the rider made their account, that never went up from here: its totals,
    // so a rider new to Community has their hours in their crew's race (Road to race day) from the start; one that went
    // up in full stays as it is
    if (!shouldShare(ride, now)) {
      if (!shouldShareTotals(ride, now, joinedAt) || state.has(RIDE + ride.id)) continue
      const shared = activityTotalsFromRide(ride)
      const h = hashValue(shared)
      const key = TOTALS + ride.id
      const had = state.get(key)
      if (had?.hash === h) continue
      ;(had ? refreshUps : keepUps).push(shared)
      next.push({ id: stateId(key), kind: KIND, key, hash: h, rev: 0 })
      continue
    }
    const shared = activityFromRide(ride, null, prefs, { shoutouts: deps.shoutouts?.() ?? true })
    const h = hashValue({ shared, charts: prefs.charts, heartRate: prefs.heartRate })
    const key = RIDE + ride.id
    if (state.get(key)?.hash === h) continue
    const streams = await db.rideStreams.get(ride.id)
    const charts = streams ? sharedStreams(streams, prefs) : null
    let streamsPath: string | null = null
    if (charts) {
      streamsPath = sharedStreamsPath(ride.id)
      await blobs.put(streamsPath, gzipSync(strToU8(JSON.stringify(encodeStreams(charts)))) as Uint8Array<ArrayBuffer>)
    } else if (state.has(key)) {
      dropCharts.push(sharedStreamsPath(ride.id))
    }
    ups.push({ ...shared, powerTrace: streams ? powerTrace(streams.power) : null, streamsPath })
    next.push({ id: stateId(key), kind: KIND, key, hash: h, rev: 0 })
  }
  // rides done outside CrankHog and synced from intervals.icu or Garmin Connect: their time, distance and climbing, for
  // the boards and crew hours (never the feed), unless the rider keeps them back (each on its own switch; Garmin's kept
  // back come down as gone ones do, from each device that put them up)
  const synced = oneRidePerId((await db.activities.toArray()).filter((a) => isSyncedRide(a) && (a.source === 'garmin' ? garminOn : syncedOn)))
  for (const a of synced) {
    if (!shouldShareSynced(a, now, joinedAt)) continue
    const shared = activityFromSynced(a)
    const h = hashValue(shared)
    const key = SYNCED + shared.rideId
    if (state.get(key)?.hash === h) continue
    ups.push(shared)
    next.push({ id: stateId(key), kind: KIND, key, hash: h, rev: 0 })
  }
  for (let i = 0; i < ups.length; i += 50) await client.publish(ups.slice(i, i + 50))
  for (let i = 0; i < keepUps.length; i += 50) await client.publish(keepUps.slice(i, i + 50), 'keep')
  for (let i = 0; i < refreshUps.length; i += 50) await client.publish(refreshUps.slice(i, i + 50), 'refresh')
  if (dropCharts.length > 0) await blobs.remove(dropCharts).catch(() => undefined)

  // rides deleted here come off the feed, charts and all; synced rides gone here, or kept back now, come off too
  const here = new Set(rides.map((r) => r.id))
  const gone = [...state.keys()].filter((k) => k.startsWith(RIDE) && !here.has(k.slice(RIDE.length))).map((k) => k.slice(RIDE.length))
  const totalsGone = [...state.keys()].filter((k) => k.startsWith(TOTALS) && !here.has(k.slice(TOTALS.length))).map((k) => k.slice(TOTALS.length))
  const syncedHere = new Set(synced.map((a) => syncedRideId(a)))
  const syncedGone = [...state.keys()].filter((k) => k.startsWith(SYNCED) && !syncedHere.has(k.slice(SYNCED.length))).map((k) => k.slice(SYNCED.length))
  if (gone.length > 0) {
    await client.unpublish(gone)
    await blobs.remove(gone.map(sharedStreamsPath)).catch(() => undefined)
  }
  if (wipeSynced) next.push({ id: stateId(SYNCED_OFF), kind: KIND, key: SYNCED_OFF, hash: '', rev: 0 })
  if (wipeGarmin) next.push({ id: stateId(GARMIN_OFF), kind: KIND, key: GARMIN_OFF, hash: '', rev: 0 })
  if (syncedGone.length > 0) await client.unpublish(syncedGone)
  // (a ride up in full and as totals from another device is one row: taken off once)
  const totalsOnlyGone = totalsGone.filter((id) => !gone.includes(id))
  if (totalsOnlyGone.length > 0) await client.unpublish(totalsOnlyGone)

  await db.syncState.bulkPut(next)
  if (gone.length > 0) await db.syncState.bulkDelete(gone.map((id) => stateId(RIDE + id)))
  if (syncedGone.length > 0) await db.syncState.bulkDelete(syncedGone.map((id) => stateId(SYNCED + id)))
  if (syncedOn && state.has(SYNCED_OFF)) await db.syncState.delete(stateId(SYNCED_OFF))
  if (garminOn && state.has(GARMIN_OFF)) await db.syncState.delete(stateId(GARMIN_OFF))
  if (totalsGone.length > 0) await db.syncState.bulkDelete(totalsGone.map((id) => stateId(TOTALS + id)))
  return { published: ups.length + keepUps.length + refreshUps.length, removed: gone.length + syncedGone.length + totalsOnlyGone.length }
}
