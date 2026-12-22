// Persisting finished rides: one Dexie transaction for summary + streams,
// then the FIT file goes to the export folder (main) and, if enabled, into
// the Strava / intervals.icu upload outbox. The journal is deleted only once
// all of that has succeeded, so a crash at any step is recoverable.
import { MIN_RIDE_S, finalizeRide, type FinalizeInput } from '@core/ride/finalize'
import { parseJournal } from '@core/ride/journal'
import type { RideSummary } from '@core/ride/types'
import { normalizeRide } from '@core/ride/normalize'
import { MIN_UPLOAD_S, STRAVA_BACKFILL_DAYS, stravaBackfill, uploadSkipReason, type UploadSkip } from '@core/ride/upload-policy'
import { uploadDescription } from '@core/ride/upload-text'
import type { Journey } from '@core/journeys/progress'
import type { SavedJourney } from '../journeys/ride'
import type { SavedMoment } from '../moments/store'
import type { InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'
import { hasStashedFit } from '../platform/fit-stash'
import { isNative } from '../platform/native'
import { settingsStore } from '../stores/settings'
import { db } from './db'

export interface SaveResult {
  summary: RideSummary
  fitPath: string | null
  uploads: string[]
  /** Why the ride wasn't queued for Strava, or null if it was. */
  stravaSkip: UploadSkip | null
  /** Pictures of the ride's best moments, saved next to the FIT file (added once they're written). */
  moments?: SavedMoment[]
  /** Where the ride went, when it went on a journey. */
  journey?: SavedJourney
  /** The saved journey this ride finished, for the finish card. */
  finishedJourney?: Journey
}

export async function saveFinishedRide(
  { descriptionExtra, ...input }: Omit<FinalizeInput, 'now' | 'utcOffsetMin' | 'softwareVersion'> & { /** A journey's line, for the description when the rider ticked Journey. */ descriptionExtra?: string },
): Promise<SaveResult> {
  const fin = finalizeRide({
    ...input,
    now: Date.now(),
    utcOffsetMin: -new Date(input.startedAt).getTimezoneOffset(),
    softwareVersion: 10,
  })

  let fitPath: string | null = null
  if (fin.fit && fin.summary.fit) {
    const saved = await bridge().invoke('files.saveFit', { fileName: fin.summary.fit.fileName, bytes: new Uint8Array(fin.fit) })
    fitPath = saved.path
    fin.summary.fit = { ...fin.summary.fit, fileName: saved.fileName, path: saved.path }
  }

  const uploads: string[] = []
  const auto = settingsStore.getState().autoUpload
  const stravaConnected = auto.strava ? await bridge().invoke('strava.status', {}).then((st) => st.connected, () => false) : false
  const stravaSkip = uploadSkipReason({ simulated: fin.summary.simulated, movingS: fin.summary.movingS, hasFit: fitPath !== null, autoOn: auto.strava, connected: stravaConnected })
  // Auto-upload to intervals.icu is on from the start, but only a rider who saved a key has anywhere to send it: the web
  // and iPhone apps' sign-in there reads activities and never uploads (platform/web-intervals.ts).
  const intervalsConfigured = auto.intervals && !__CRANKHOG_WEB__ ? await bridge().invoke('intervals.status', {}).then((st) => st.configured, () => false) : false
  if (fitPath && !fin.summary.simulated && fin.summary.movingS >= MIN_UPLOAD_S) {
    const description = rideUploadDescription(fin.summary, descriptionExtra)
    for (const provider of ['strava', 'intervals'] as const) {
      if (!auto[provider] || (provider === 'strava' && stravaSkip !== null) || (provider === 'intervals' && !intervalsConfigured)) continue
      await bridge().invoke('uploads.enqueue', uploadRequest(fin.summary, provider, fitPath, description))
      uploads.push(provider)
      fin.summary.uploads = { ...fin.summary.uploads, [provider]: { status: 'queued', at: Date.now() } }
    }
  }

  await db().transaction('rw', db().rides, db().rideStreams, async () => {
    await db().rides.put(fin.summary)
    await db().rideStreams.put(fin.streams)
  })
  await bridge().invoke('journal.remove', { rideId: input.rideId }).catch(() => undefined)
  return { summary: fin.summary, fitPath, uploads, stravaSkip }
}

/** The description under an uploaded ride, from the rider's text in Settings → Connections; a journey's line only with Journey ticked there. */
function rideUploadDescription(ride: RideSummary, extra?: string): string {
  const { text, stats, journey } = settingsStore.getState().rideDescription
  return uploadDescription({ text, stats, numbers: ride, ...(journey && extra ? { extra } : {}) })
}

/** What goes in the upload queue for a ride; the external id main gives it, `freegaz-<rideId>`, is what keeps Strava from taking it twice. */
function uploadRequest(ride: RideSummary, provider: 'strava' | 'intervals', fitPath: string, description: string): InvokeReq<'uploads.enqueue'> {
  return {
    rideId: ride.id,
    provider,
    fitPath,
    fileName: ride.fit?.fileName ?? fitPath.split('/').pop()!,
    name: [...ride.name].slice(0, 200).join(''),
    description: description.slice(0, 5000),
  }
}

/**
 * Sends a saved ride to Strava from History: a ride finished before Strava was
 * connected, or one auto-upload skipped. It goes through the same queue, with
 * the same name and description, as a ride uploaded when it's saved, except
 * for a journey's line, which only the ride itself knew. The queue never sends
 * a ride twice; one that failed goes again.
 */
export async function sendRideToStrava(ride: RideSummary): Promise<InvokeRes<'uploads.enqueue'>> {
  const fitPath = ride.fit?.path
  if (!fitPath || ride.simulated || ride.imported) throw new Error('This ride can’t go to Strava from CrankHog.')
  const res = await bridge().invoke('uploads.enqueue', uploadRequest(ride, 'strava', fitPath, rideUploadDescription(ride)))
  if (res.status !== 'error') await db().rides.update(ride.id, { uploads: { ...ride.uploads, strava: { status: 'queued', at: Date.now() } }, updatedAt: Date.now() })
  return res
}

/** The rides to offer for Strava right after it's connected, newest first (`stravaBackfill`). */
export async function stravaBackfillRides(now = Date.now()): Promise<RideSummary[]> {
  const rides = (await db().rides.where('startedAt').aboveOrEqual(now - STRAVA_BACKFILL_DAYS * 86_400_000).toArray()).map(normalizeRide)
  const { items } = await bridge()
    .invoke('uploads.list', {})
    .catch(() => ({ items: [] }))
  const queuedHere = new Set(items.filter((i) => i.provider === 'strava').map((i) => i.rideId))
  const candidates = rides.map((r) => ({ id: r.id, startedAt: r.startedAt, simulated: r.simulated, imported: !!r.imported, hasFit: !!r.fit?.path, movingS: r.movingS, queuedForStrava: !!r.uploads?.strava }))
  const byId = new Map(rides.map((r) => [r.id, r]))
  const offered = stravaBackfill(candidates, queuedHere, now).map((id) => byId.get(id)!)
  // a browser has only the files it kept a copy of (fit-stash.ts); the Mac and the iPhone have their own files
  if (!__CRANKHOG_WEB__ || isNative()) return offered
  const kept = await Promise.all(offered.map((r) => (r.fit?.path ? hasStashedFit(r.fit.path) : false)))
  return offered.filter((_, i) => kept[i])
}

/** Sends rides to Strava one after another; one the queue won't take doesn't stop the rest. */
export async function sendRidesToStrava(rides: readonly RideSummary[]): Promise<{ queued: number; failed: number }> {
  let queued = 0
  let failed = 0
  for (const ride of rides) {
    const ok = await sendRideToStrava(ride).then(
      (r) => r.status !== 'error',
      () => false,
    )
    if (ok) queued++
    else failed++
  }
  return { queued, failed }
}

export interface PendingRecovery {
  rideId: string
  name: string | null
  startedAt: number | null
  records: number
  simulated: boolean
}

export async function pendingRecoveries(): Promise<PendingRecovery[]> {
  const { journals } = await bridge().invoke('journal.pending', {})
  // Skip journals whose ride was already saved (crash between save and journal removal).
  const out: PendingRecovery[] = []
  for (const j of journals) {
    if (await db().rides.get(j.rideId)) {
      await bridge().invoke('journal.remove', { rideId: j.rideId })
      continue
    }
    // the rule finishing a ride uses: a few seconds is a press of Start, not a ride
    if (j.records >= MIN_RIDE_S) out.push(j)
    else await bridge().invoke('journal.remove', { rideId: j.rideId })
  }
  return out
}

/** Rebuilds a crashed ride from its journal and saves it like a normal ride. */
export async function recoverRide(rideId: string): Promise<SaveResult | null> {
  const { text } = await bridge().invoke('journal.read', { rideId })
  const j = parseJournal(text)
  if (!j.meta || j.records.length < MIN_RIDE_S) return null
  return saveFinishedRide({
    rideId,
    name: j.meta.name,
    kind: j.meta.kind,
    simulated: j.meta.simulated,
    startedAt: j.meta.startedAt,
    // the zones come back from beside the athlete (JournalMeta.hrZones); a journal from before kept them inside it
    athlete: { ...j.meta.athlete, ...(j.meta.hrZones ? { hrZones: j.meta.hrZones } : {}), ftpW: j.meta.ftpW, weightKg: j.meta.weightKg },
    records: j.records,
    workoutId: j.meta.workoutId,
    workoutJson: j.meta.workoutJson,
    recovered: true,
  })
}

export async function discardRecovery(rideId: string): Promise<void> {
  await bridge().invoke('journal.remove', { rideId })
}

/** Edits the rider's own fields on a saved ride (notes, RPE, name). */
export async function updateRide(rideId: string, patch: Partial<Pick<RideSummary, 'notes' | 'rpe' | 'name' | 'feel'>>): Promise<void> {
  await db().rides.update(rideId, { ...patch, updatedAt: Date.now() })
}

export async function deleteRide(rideId: string): Promise<void> {
  await db().transaction('rw', db().rides, db().rideStreams, db().rideScores, async () => {
    await db().rides.delete(rideId)
    await db().rideStreams.delete(rideId)
    await db().rideScores.delete(rideId)
  })
}
