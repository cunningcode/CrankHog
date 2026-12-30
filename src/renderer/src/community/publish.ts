// Puts this rider's profile and recent rides in front of their friends, after
// each cloud sync. A ride goes up as its feed card and, unless the rider
// turned them off (Settings → Community), its full page and a small copy of
// its charts; all of it comes down again when the ride is deleted here. Older
// rides that never went up (a rider new to Community) go up as totals only,
// for the boards and their crew race's hours, never the feed. Garmin Connect's
// activities go up in full, each with its page (garmin-publish.ts). Like
// sync, it finds changes by hash, kept in syncState under its own
// '#community' kind (never synced).
import { gzipSync, strToU8 } from 'fflate'
import { activityFromRide, activityFromSynced, activityTotalsFromRide, GARMIN_RIDE_PREFIX, isSyncedRide, oneRidePerId, powerTrace, shouldShare, shouldShareSynced, shouldShareTotals, syncedRideId, type ActivityPush } from '@core/community/activity'
import { garminShapeOf, garminShareId, HIDE_ROUTE_ENDS_DEFAULT, narrowerNow, shouldShareGarmin } from '@core/community/garmin-share'
import { isLoggedSession, ownShareId, sessionShareFrom, shouldShareSession } from '@core/community/session-share'
import { DEFAULT_SHARE, sharedStreams, sharedStreamsPath, type SharePrefs } from '@core/community/share'
import { hashValue } from '@core/cloud/hash'
import type { ProfilePush } from '@cloud/community'
import { encodeStreams } from '../db/backup'
import type { CrankHogDb, OtherActivity, SyncStateRow } from '../db/db'
import { hasGarminDetail, loadGarminDetail, type GarminDetail } from '../plan/garmin-detail'
import type { CommunityClient } from './client'
import { GARMIN_STATE, garminPass, garminShareIds, LEGACY } from './garmin-publish'

const KIND = '#community'
const stateId = (key: string) => `${KIND}|${key}`
const RIDE = 'ride:'
/** A ride synced from intervals.icu, shared as its totals (core/community/activity.ts activityFromSynced). */
const SYNCED = 'synced:'
/** The Gym page's sets, kept beside an activity (db/gym-repo.ts). */
const GYM_LOG = 'gym.log.'
/** Set once synced rides were all taken down for being kept back, so it's done once each time. */
const SYNCED_OFF = 'synced-off'
/** The UTC day a Garmin ride's totals were last put back where nothing was (an older build may have taken them down). */
const GARMIN_TOTALS_DAY = 'garmin-totals-day'
/** Activities from Garmin turned off and Garmin Connect's taken down: kept until the switch is on again. */
const GARMIN_OFF = 'garmin-off'
/** A session the rider logged themselves (core/community/session-share.ts). */
const OWN = 'own:'
/** Sessions they logged turned off, and taken down: kept until the switch is on again. */
const OWN_OFF = 'own-off'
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
const NO_AVATAR_COLUMN = /PGRST204|42703|avatar|findable|every_sport/i

export async function publishCommunity(deps: {
  db: CrankHogDb
  client: Pick<CommunityClient, 'saveProfile' | 'publish' | 'unpublish' | 'unpublishSynced' | 'unpublishGarmin' | 'publishSports' | 'unpublishSports' | 'garminRows' | 'dropGarminCopies' | 'unpublishSessions'>
  blobs: ChartBlobs
  profile: () => Promise<ProfilePush>
  prefs?: () => SharePrefs
  /** Whether rides synced from intervals.icu go up as totals (Settings → Community, `community.shareSyncedRides`). */
  syncedRides?: () => boolean
  /** Whether Garmin Connect's activities go up (Settings → Community → Activities from Garmin, `community.shareGarminRides`). */
  garminRides?: () => boolean
  /** Whether sessions the rider logged themselves go up (Settings → Community → Sessions I log myself, `community.shareSessions`). */
  sessions?: () => boolean
  /** Their routes: Show my routes to friends, Hide where I start and finish (`community.garminShare`). */
  garminRoutes?: () => { routes: boolean; hideEnds: boolean }
  /** Where the rider's five heart-rate zones start, for the time in each on a Garmin activity's page. */
  zones?: () => Promise<number[] | null>
  /** Reads a Garmin activity's private files (plan/garmin-detail.ts; tests give their own). */
  garminDetail?: (a: OtherActivity) => Promise<GarminDetail>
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
  // its first pass. Never Garmin's: a Garmin ride's totals (garmin-…) answer to Activities from Garmin alone.
  const wipeSynced = !syncedOn && !state.has(SYNCED_OFF)
  // Activities from Garmin turned off: the same for Garmin Connect's, whichever device put them up (and the server takes them
  // down itself when the rider disconnects); this pass forgets what it put up, so intervals.icu's go up again below
  const wipeGarmin = !garminOn && !state.has(GARMIN_OFF)
  if (wipeSynced || wipeGarmin) {
    if (wipeSynced) await client.unpublishSynced()
    if (wipeGarmin) await client.unpublishGarmin()
    // what came down is forgotten here, so it goes up again once its switch is back on: intervals.icu's with its
    // switch; Garmin's own (garmin-publish.ts), rows, copies and totals from before, with Activities from Garmin
    const garminKey = (k: string) => k.startsWith(GARMIN_STATE) || k.startsWith(SYNCED + GARMIN_RIDE_PREFIX)
    const forget = (k: string) => (wipeSynced && k.startsWith(SYNCED) && !garminKey(k)) || (wipeGarmin && garminKey(k))
    for (const k of [...state.keys()]) if (forget(k)) state.delete(k)
    await db.syncState.bulkDelete((await db.syncState.where('kind').equals(KIND).toArray()).filter((r) => forget(r.key)).map((r) => r.id))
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
      if ((profile.avatar !== undefined || profile.findable !== undefined || profile.everySport !== undefined) && NO_AVATAR_COLUMN.test(e instanceof Error ? e.message : String(e))) {
        try {
          await client.saveProfile({ ...profile, avatar: undefined, findable: undefined, everySport: undefined })
          next.push({ id: stateId('profile'), kind: KIND, key: 'profile', hash: ph, rev: 0 })
        } catch (again) {
          if (!profile.card) throw again
          await client.saveProfile({ ...profile, card: undefined, avatar: undefined, findable: undefined, everySport: undefined })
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
  // rides done outside CrankHog and synced from intervals.icu: their time, distance and climbing, for the boards and
  // crew hours (never the feed), unless the rider keeps them back
  const allActivities = await db.activities.toArray()
  const synced = oneRidePerId(allActivities.filter((a) => isSyncedRide(a) && a.source !== 'garmin' && syncedOn))
  for (const a of synced) {
    if (!shouldShareSynced(a, now, joinedAt)) continue
    const shared = activityFromSynced(a)
    const h = hashValue(shared)
    const key = SYNCED + shared.rideId
    if (state.get(key)?.hash === h) continue
    ups.push(shared)
    next.push({ id: stateId(key), kind: KIND, key, hash: h, rev: 0 })
  }
  // Garmin Connect's activities in full, each with its page (garmin-publish.ts), unless the rider keeps them back
  const garminHad = new Map<string, string>()
  // a Garmin ride's totals from before (synced:garmin-…) are Garmin's now: in the feed's weeks its full row takes their
  // place under the same id, past them they stay as they are, kept under garmin: from now on
  const legacyGarmin = [...state.keys()].filter((k) => k.startsWith(SYNCED + GARMIN_RIDE_PREFIX)).map((k) => k.slice(SYNCED.length))
  for (const id of legacyGarmin) garminHad.set(id, LEGACY)
  for (const [k, s] of state) if (k.startsWith(GARMIN_STATE)) garminHad.set(k.slice(GARMIN_STATE.length), s.hash)
  const garminOwn = garminOn ? allActivities.filter((a) => a.source === 'garmin') : []
  const gp = { share: prefs, ...(deps.garminRoutes?.() ?? { routes: true, hideEnds: HIDE_ROUTE_ENDS_DEFAULT }) }
  // Every row of the rider's still showing friends something says what it was made under. One that shows more than the
  // settings allow now (a switch turned off here or on another device, a device that made it before it heard, another
  // layout) is made again from the feed's weeks, and left as its card past them, whoever put it up (below). Showing
  // less never counts: turning something on drops nothing. A failed look throws, so nothing is taken for done.
  const shape = garminShapeOf(gp)
  const narrowed = garminOn ? (await client.garminRows()).filter((r) => narrowerNow(r.shape, shape)) : []
  const inWindow = new Set(garminOwn.filter((a) => shouldShareGarmin(a, now)).map(garminShareId))
  for (const r of narrowed) if (inWindow.has(r.id)) garminHad.delete(r.id)
  const today = new Date(now).toISOString().slice(0, 10)
  const reassert = garminOn && state.get(GARMIN_TOTALS_DAY)?.hash !== today
  const garmin = await garminPass({
    activities: garminOwn,
    had: garminHad,
    prefs: gp,
    zones: deps.zones ? await deps.zones().catch(() => null) : null,
    detail: deps.garminDetail ?? loadGarminDetail,
    hasDetail: hasGarminDetail,
    blobs,
    stateId,
    kind: KIND,
    now,
    joinedAt,
    legacyToMove: new Set(legacyGarmin),
    reassert,
  })
  if (reassert) next.push({ id: stateId(GARMIN_TOTALS_DAY), kind: KIND, key: GARMIN_TOTALS_DAY, hash: today, rev: 0 })
  ups.push(...garmin.rides)
  keepUps.push(...garmin.keepTotals)
  refreshUps.push(...garmin.refreshTotals)
  next.push(...garmin.next)
  // an activity whose sport changed in Garmin Connect (a run edited into a ride) leaves the other table first: the
  // database never lets a run's id stand beside a ride's
  const garminRideIds = garmin.rides.map((r) => r.rideId)
  const garminSportIds = garmin.sports.map((r) => r.shareId)
  if (garminRideIds.length > 0) await client.unpublishSports(garminRideIds)
  if (garminSportIds.length > 0) await client.unpublish(garminSportIds)
  // what the database wrote (an older main process answering nothing: all of it)
  const written = new Set<string>()
  for (let i = 0; i < ups.length; i += 50) {
    const some = ups.slice(i, i + 50)
    for (const id of (await client.publish(some)) ?? some.map((a) => a.rideId)) written.add(id)
  }
  for (let i = 0; i < garmin.sports.length; i += 50) {
    const some = garmin.sports.slice(i, i + 50)
    for (const id of (await client.publishSports(some)) ?? some.map((r) => r.shareId)) written.add(id)
  }
  if (garmin.dropCopies.length > 0) await blobs.remove(garmin.dropCopies).catch(() => undefined)
  // a Garmin row the database wouldn't take (an activity it no longer holds: its start edited in Garmin Connect, a
  // permission lapsing) is no row to stand behind: whatever was there under its id goes, its copy with it, and its
  // record stays, so it isn't made again every pass for nothing
  const refusedRides = garminRideIds.filter((id) => !written.has(id))
  const refusedSports = garminSportIds.filter((id) => !written.has(id))
  if (refusedRides.length > 0) await client.unpublish(refusedRides)
  if (refusedSports.length > 0) await client.unpublishSports(refusedSports)
  if (refusedRides.length + refusedSports.length > 0) await blobs.remove([...refusedRides, ...refusedSports].map(sharedStreamsPath)).catch(() => undefined)
  for (let i = 0; i < keepUps.length; i += 50) await client.publish(keepUps.slice(i, i + 50), 'keep')
  for (let i = 0; i < refreshUps.length; i += 50) await client.publish(refreshUps.slice(i, i + 50), 'refresh')
  if (dropCharts.length > 0) await blobs.remove(dropCharts).catch(() => undefined)

  // rides deleted here come off the feed, charts and all; synced rides gone here, or kept back now, come off too
  const here = new Set(rides.map((r) => r.id))
  const gone = [...state.keys()].filter((k) => k.startsWith(RIDE) && !here.has(k.slice(RIDE.length))).map((k) => k.slice(RIDE.length))
  const totalsGone = [...state.keys()].filter((k) => k.startsWith(TOTALS) && !here.has(k.slice(TOTALS.length))).map((k) => k.slice(TOTALS.length))
  const syncedHere = new Set(synced.map((a) => syncedRideId(a)))
  const syncedGone = [...state.keys()].filter((k) => k.startsWith(SYNCED) && !k.startsWith(SYNCED + GARMIN_RIDE_PREFIX) && !syncedHere.has(k.slice(SYNCED.length))).map((k) => k.slice(SYNCED.length))
  // Garmin's gone here (deleted, a CrankHog ride's twin, the connection dropped) come down, rows and copies, from both tables
  const garminHere = garminShareIds(garminOwn)
  const garminGone = [...new Set([...[...garminHad.keys()].filter((id) => !garminHere.has(id)), ...garmin.gone])]
  if (garminGone.length > 0) {
    await client.unpublish(garminGone)
    await client.unpublishSports(garminGone)
    await blobs.remove(garminGone.map(sharedStreamsPath)).catch(() => undefined)
  }
  if (gone.length > 0) {
    await client.unpublish(gone)
    await blobs.remove(gone.map(sharedStreamsPath)).catch(() => undefined)
  }
  // the rows showing more than the settings allow and not made afresh with a copy just now: the card alone, as the
  // settings allow it (no average heart rate with heart rate kept back), the copy gone. Nothing is put up for an
  // activity that isn't up already, and a ride's totals stay.
  const madeAgain = new Set([...garmin.rides.filter((r) => r.streamsPath).map((r) => r.rideId), ...garmin.sports.filter((r) => r.path).map((r) => r.shareId)].filter((id) => written.has(id)))
  const stale = narrowed.map((r) => r.id).filter((id) => !madeAgain.has(id))
  for (let i = 0; i < stale.length; i += 1000) await client.dropGarminCopies(stale.slice(i, i + 1000), shape, !gp.share.heartRate)
  if (wipeSynced) next.push({ id: stateId(SYNCED_OFF), kind: KIND, key: SYNCED_OFF, hash: '', rev: 0 })
  if (wipeGarmin) next.push({ id: stateId(GARMIN_OFF), kind: KIND, key: GARMIN_OFF, hash: '', rev: 0 })
  if (syncedGone.length > 0) await client.unpublish(syncedGone)
  // (a ride up in full and as totals from another device is one row: taken off once)
  const totalsOnlyGone = totalsGone.filter((id) => !gone.includes(id))
  if (totalsOnlyGone.length > 0) await client.unpublish(totalsOnlyGone)

  await publishSessions(db, client, allActivities, state, deps.sessions?.() ?? false, now)

  await db.syncState.bulkPut(next)
  if (gone.length > 0) await db.syncState.bulkDelete(gone.map((id) => stateId(RIDE + id)))
  if (syncedGone.length > 0) await db.syncState.bulkDelete(syncedGone.map((id) => stateId(SYNCED + id)))
  if (legacyGarmin.length > 0) await db.syncState.bulkDelete(legacyGarmin.map((id) => stateId(SYNCED + id)))
  if (garminGone.length > 0) await db.syncState.bulkDelete(garminGone.map((id) => stateId(GARMIN_STATE + id)))
  if (syncedOn && state.has(SYNCED_OFF)) await db.syncState.delete(stateId(SYNCED_OFF))
  if (garminOn && state.has(GARMIN_OFF)) await db.syncState.delete(stateId(GARMIN_OFF))
  if (totalsGone.length > 0) await db.syncState.bulkDelete(totalsGone.map((id) => stateId(TOTALS + id)))
  return { published: ups.length + keepUps.length + refreshUps.length + garmin.sports.length, removed: gone.length + syncedGone.length + totalsOnlyGone.length + garminGone.length }
}

/**
 * The sessions the rider logged themselves, up or down (core/community/session-share.ts). Last, and on its own: a
 * database from before it takes them (*_every_sport_social.sql) refuses, which keeps no record and holds nothing else
 * back; the next pass tries again. What went up stays as it ages, as Garmin's does, and comes down when it's deleted
 * here or a watch's recording takes its place. Turned off, everything comes down once, whichever device put it up.
 */
async function publishSessions(db: CrankHogDb, client: Pick<CommunityClient, 'publishSports' | 'unpublishSports' | 'unpublishSessions'>, activities: readonly OtherActivity[], state: ReadonlyMap<string, SyncStateRow>, on: boolean, now: number): Promise<void> {
  const had = [...state.keys()].filter((k) => k.startsWith(OWN))
  try {
    if (!on) {
      if (state.has(OWN_OFF)) return
      await client.unpublishSessions()
      await db.syncState.bulkDelete(had.map(stateId))
      await db.syncState.put({ id: stateId(OWN_OFF), kind: KIND, key: OWN_OFF, hash: '', rev: 0 })
      return
    }
    const mine = activities.filter(isLoggedSession)
    // sets logged on the Gym page say it was a gym session, whatever the rider called it
    const gym = new Set((await db.kv.where('key').startsWith(GYM_LOG).primaryKeys()).map((k) => String(k).slice(GYM_LOG.length)))
    const ups = mine
      .filter((a) => shouldShareSession(a, now))
      .map((a) => sessionShareFrom(a, gym.has(a.id)))
      .map((row) => ({ row, hash: hashValue(row) }))
      .filter((u) => state.get(OWN + u.row.shareId)?.hash !== u.hash)
    for (let i = 0; i < ups.length; i += 50) {
      const some = ups.slice(i, i + 50)
      await client.publishSports(some.map((u) => u.row))
      await db.syncState.bulkPut(some.map((u) => ({ id: stateId(OWN + u.row.shareId), kind: KIND, key: OWN + u.row.shareId, hash: u.hash, rev: 0 })))
    }
    const here = new Set(mine.map(ownShareId))
    const gone = had.filter((k) => !here.has(k.slice(OWN.length)))
    if (gone.length > 0) {
      await client.unpublishSports(gone.map((k) => k.slice(OWN.length)))
      await db.syncState.bulkDelete(gone.map(stateId))
    }
    if (state.has(OWN_OFF)) await db.syncState.delete(stateId(OWN_OFF))
  } catch (e) {
    console.warn('CrankHog: logged sessions not shared this time', e)
  }
}
