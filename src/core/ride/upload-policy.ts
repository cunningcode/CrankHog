// Whether a saved ride goes to Strava automatically, and if not, why: the
// saved-ride card says so instead of leaving the rider to guess.

/** Rides shorter than this (moving time) are never auto-uploaded. */
export const MIN_UPLOAD_S = 60

export type UploadSkip = 'simulated' | 'no-file' | 'short' | 'off' | 'not-connected'

export function uploadSkipReason(r: { simulated: boolean; movingS: number; hasFit: boolean; autoOn: boolean; connected: boolean }): UploadSkip | null {
  if (r.simulated) return 'simulated'
  if (!r.hasFit) return 'no-file'
  if (r.movingS < MIN_UPLOAD_S) return 'short'
  if (!r.autoOn) return 'off'
  if (!r.connected) return 'not-connected'
  return null
}

const SKIP_TEXT: Record<Exclude<UploadSkip, 'simulated'>, string> = {
  'no-file': 'No FIT file was written, so nothing went to Strava.',
  short: 'Under a minute of riding, so it wasn’t sent to Strava.',
  off: 'Auto-upload to Strava is off (Settings → Connections).',
  'not-connected': 'Not sent to Strava: it isn’t connected (Settings → Connections).',
}

/** The card's one-line explanation; simulated rides already say why. */
export function uploadSkipText(skip: UploadSkip | null): string | null {
  return skip === null || skip === 'simulated' ? null : SKIP_TEXT[skip]
}

/** A ride's place in the upload queue on this Mac, as far as History needs it. */
export interface QueuedUpload {
  status: 'queued' | 'uploading' | 'done' | 'error'
  attempts: number
  activityId?: string
  lastError?: string
}

/**
 * What History's ride page offers for Strava. Nothing for a ride CrankHog
 * didn't record (simulated, imported); where the upload stands once the queue
 * has it, and never a second send once it's done; the strava.com upload page,
 * as before, without a connection or a FIT file; otherwise a send, which a
 * ride saved before Strava was connected needs.
 */
export type StravaSend =
  | { kind: 'none' }
  | { kind: 'manual' }
  | { kind: 'send' }
  | { kind: 'queued'; retrying: boolean }
  | { kind: 'uploading' }
  | { kind: 'done'; activityId: string | null }
  | { kind: 'error'; reason: string | null }

export function stravaSendState(r: {
  simulated: boolean
  imported: boolean
  hasFit: boolean
  /** Null until main has said. */
  connected: boolean | null
  upload: QueuedUpload | null
  /** The queue turned the send down (it threw, or answered with an error), with why when it said. */
  refused?: { reason: string | null } | null
}): StravaSend {
  if (r.simulated || r.imported) return { kind: 'none' }
  const u = r.upload
  if (u?.status === 'done') return { kind: 'done', activityId: u.activityId ?? null }
  if (u?.status === 'uploading') return { kind: 'uploading' }
  if (u?.status === 'queued') return { kind: 'queued', retrying: u.attempts > 0 }
  // nothing until main says whether Strava is connected, rather than one button and then another
  if (r.connected === null) return { kind: 'none' }
  if (!r.connected || !r.hasFit) return { kind: 'manual' }
  if (r.refused) return { kind: 'error', reason: r.refused.reason }
  if (u?.status === 'error') return { kind: 'error', reason: u.lastError ?? null }
  return { kind: 'send' }
}

/** How far back the offer made right after connecting Strava looks. */
export const STRAVA_BACKFILL_DAYS = 30

export interface BackfillCandidate {
  id: string
  startedAt: number
  simulated: boolean
  imported: boolean
  hasFit: boolean
  movingS: number
  /** CrankHog queued it for Strava once, on this device or another (the ride's `uploads.strava`). */
  queuedForStrava: boolean
}

/**
 * The rides offered for Strava right after it's connected: what auto-upload
 * would have sent (real, recorded here, a FIT file, a minute of riding) from
 * the last 30 days, that never went to Strava's queue, here (`queuedHere`, the
 * ride ids this Mac's queue holds for Strava) or anywhere. Newest first.
 */
export function stravaBackfill(rides: readonly BackfillCandidate[], queuedHere: ReadonlySet<string>, now: number): string[] {
  const from = now - STRAVA_BACKFILL_DAYS * 86_400_000
  return rides
    .filter((r) => r.startedAt >= from && r.startedAt <= now && !r.simulated && !r.imported && r.hasFit && r.movingS >= MIN_UPLOAD_S && !r.queuedForStrava && !queuedHere.has(r.id))
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((r) => r.id)
}
