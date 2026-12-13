// What Strava's upload status means for a ride sent to it: on Strava (or there
// already, sent before), still being processed, or turned down for good. The
// web and iPhone apps' upload queue reads it (platform/web-uploads.ts); the
// Mac reads the same answers in main (src/main/integrations/strava.ts).

export type StravaUploadOutcome = { kind: 'done'; activityId: string; duplicate: boolean } | { kind: 'processing' } | { kind: 'refused'; error: string }

export function stravaUploadOutcome(s: { error: string | null; activityId: string | null }): StravaUploadOutcome {
  if (s.activityId) return { kind: 'done', activityId: s.activityId, duplicate: false }
  if (s.error) {
    // the same external id, or the same file, sent before: it's on Strava already
    const dup = /duplicate of .*?(\d{5,})/i.exec(s.error)
    if (dup) return { kind: 'done', activityId: dup[1]!, duplicate: true }
    return { kind: 'refused', error: s.error }
  }
  return { kind: 'processing' }
}
