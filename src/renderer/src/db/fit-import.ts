// Imports FIT activities (Garmin, Wahoo, other apps, or CrankHog's own files)
// into the local history, so fitness charts and bests include them.
import { FitImportError, garminHrNumbers, importFitActivity, importOtherActivity, splitMultisport, type DecodedFit } from '@core/fit/import'
import { activityName } from '@core/fit/sport'
import { hrLoad, lthrFor } from '@core/metrics/hr-load'
import { groupOfFitSport } from '@core/sport/group'
import { finalizeRide } from '@core/ride/finalize'
import { athleteSnapshot } from './athlete-repo'
import { db } from './db'
import { rememberGarminZones } from './hr-zones'
import { restoreHandCopies } from './hand-copies'
import { foldConfirmed } from '../plan/session-done'

export interface FitImportReport {
  imported: { name: string; rideId: string }[]
  /** Runs, swims and strength sessions, kept for the calendar. */
  activities: { name: string; id: string }[]
  skipped: { name: string; reason: string }[]
}

/** "2 rides and 1 other activity", for the import messages. */
export function describeImport(r: Pick<FitImportReport, 'imported' | 'activities'>): string {
  const rides = `${r.imported.length} ride${r.imported.length === 1 ? '' : 's'}`
  const others = `${r.activities.length} other activit${r.activities.length === 1 ? 'y' : 'ies'}`
  if (r.activities.length === 0) return rides
  return r.imported.length === 0 ? others : `${rides} and ${others}`
}

/** A FIT time (a Date, a string or ms) as epoch ms, or null. */
const whenMs = (w: Date | string | number | undefined): number | null => {
  if (w === undefined || w === null) return null
  const ms = w instanceof Date ? w.getTime() : typeof w === 'number' ? w : Date.parse(w)
  return Number.isFinite(ms) ? ms : null
}

/** Two rides that start within this long of each other are the same ride. */
const SAME_RIDE_MS = 90_000

export async function importFitFiles(files: { name: string; bytes: Uint8Array }[], onProgress?: (done: number, total: number) => void): Promise<FitImportReport> {
  const { default: FitParser } = await import('fit-file-parser')
  const starts = (await db().rides.orderBy('startedAt').keys()) as number[]
  // a session only marked done by hand keeps no file out: the file takes its place (plan/session-done.ts)
  const otherStarts = (await db().activities.filter((a) => !a.confirms).toArray()).map((a) => a.startedAt)
  const report: FitImportReport = { imported: [], activities: [], skipped: [] }
  let done = 0
  for (const f of files) {
    try {
      const ab = f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength) as ArrayBuffer
      let decoded: DecodedFit
      try {
        decoded = (await new FitParser({ mode: 'list', force: true }).parseAsync(ab)) as unknown as DecodedFit
      } catch {
        throw new FitImportError('no-records', 'Not a readable FIT file.')
      }
      // a Garmin's own heart-rate zones and max: where the rider's zones come from first
      const watch = garminHrNumbers(decoded)
      const fileAt = decoded.sessions?.[0]?.start_time
      if (watch) await rememberGarminZones({ ...watch, at: whenMs(fileAt) ?? Date.now() }).catch(() => undefined)
      // a triathlon's swim, bike and run come in on their own
      for (const leg of splitMultisport(decoded)) {
        try {
          await importLeg(f.name, leg, { starts, otherStarts, report })
        } catch (e) {
          report.skipped.push({ name: f.name, reason: e instanceof Error ? e.message : String(e) })
        }
      }
    } catch (e) {
      report.skipped.push({ name: f.name, reason: e instanceof Error ? e.message : String(e) })
    } finally {
      onProgress?.(++done, files.length)
    }
  }
  await foldConfirmed()
  return report
}

/** One activity: a ride into the history, anything else onto the calendar. Throws to skip it. */
async function importLeg(fileName: string, decoded: DecodedFit, into: { starts: number[]; otherStarts: number[]; report: FitImportReport }): Promise<void> {
  const { starts, report } = into
  let imp
  try {
    imp = importFitActivity(decoded)
  } catch (e) {
    if (!(e instanceof FitImportError) || e.code !== 'not-cycling') throw e
    report.activities.push(await saveOtherActivity(fileName, decoded, into.otherStarts))
    return
  }
  if (starts.some((s) => Math.abs(s - imp.startedAt) < SAME_RIDE_MS)) throw new FitImportError('no-records', 'Already in your history.')
  const athlete = await athleteSnapshot(imp.startedAt)
  const rideId = `fit-${imp.startedAt.toString(36)}`
  const name = rideName(fileName, imp.indoor, imp.startedAt)
  const fin = finalizeRide({
    rideId,
    name,
    kind: 'free',
    simulated: false,
    startedAt: imp.startedAt,
    athlete,
    records: imp.records,
    utcOffsetMin: -new Date(imp.startedAt).getTimezoneOffset(),
    softwareVersion: 10,
    now: Date.now(),
    imported: { fileName, device: imp.device ?? undefined },
    elevationGainM: imp.elevationGainM,
  })
  const replaced = await db().transaction('rw', db().rides, db().rideStreams, db().activities, async () => {
    // the same ride synced from intervals.icu or brought in from Garmin Connect earlier: the ride, with its streams,
    // takes its place (the Garmin sync's own rules keep Garmin's copy out after this)
    const twins = await db()
      .activities.where('startedAt')
      .between(imp.startedAt - SAME_RIDE_MS, imp.startedAt + SAME_RIDE_MS)
      .filter((a) => a.source === 'intervals' || a.source === 'garmin')
      .toArray()
    // a file without power gives no TSS: the twin's load (from heart rate, say) keeps the ride in fitness
    const icuLoad = fin.summary.tss === null ? (twins.find((t) => t.icuLoad != null)?.icuLoad ?? null) : null
    await db().rides.put(icuLoad !== null ? { ...fin.summary, icuLoad } : fin.summary)
    await db().rideStreams.put(fin.streams)
    const gone = twins.map((t) => t.id)
    await db().activities.bulkDelete(gone)
    return gone
  })
  // typed in before the twin came: back, for the ride to take its place (foldConfirmed, once all are in)
  await restoreHandCopies(replaced)
  starts.push(imp.startedAt)
  report.imported.push({ name, rideId })
}

/**
 * A run, swim or strength session: a summary with its hrTSS, for the
 * calendar. One already imported from a FIT file is read again and replaced,
 * keeping its id, so importing a file again picks up a better reading (a
 * squash game once cut to its samples). One synced from intervals.icu or
 * logged by hand is left alone.
 */
async function saveOtherActivity(fileName: string, decoded: DecodedFit, starts: number[]): Promise<{ name: string; id: string }> {
  const a = importOtherActivity(decoded)
  const near = await db().activities.where('startedAt').between(a.startedAt - SAME_RIDE_MS, a.startedAt + SAME_RIDE_MS).toArray()
  const fromFile = near.find((x) => x.source === 'fit')
  if (!fromFile && starts.some((s) => Math.abs(s - a.startedAt) < SAME_RIDE_MS)) throw new FitImportError('no-records', 'Already on your calendar.')
  const athlete = await athleteSnapshot(a.startedAt)
  const id = fromFile?.id ?? `act-${a.startedAt.toString(36)}`
  const name = fromFile?.name ?? activityName(a.sport, a.startedAt, a.subSport)
  await db().activities.put({
    id,
    startedAt: a.startedAt,
    sport: a.sport,
    subSport: a.subSport,
    name,
    movingS: a.movingS,
    distanceM: a.distanceM,
    avgHr: a.avgHr,
    maxHr: a.maxHr,
    hrLoad: hrLoad(a.hr, lthrFor(athlete)),
    trainingEffect: a.trainingEffect,
    garminLoad: a.garminLoad,
    device: a.device,
    fileName,
    source: 'fit',
    group: groupOfFitSport(a.sport, a.subSport),
  })
  if (!fromFile) starts.push(a.startedAt)
  return { name, id }
}

/** "2026-09-29 0712 - Sweet Spot 3x15.fit" (CrankHog) keeps its name; others get a time-of-day name. */
export function rideName(fileName: string, indoor: boolean, startedAt: number): string {
  const ours = /^\d{4}-\d{2}-\d{2} \d{4} - (.+)\.fit$/i.exec(fileName)
  if (ours?.[1]) return ours[1]
  const h = new Date(startedAt).getHours()
  const part = h < 5 ? 'Night' : h < 11 ? 'Morning' : h < 14 ? 'Lunch' : h < 18 ? 'Afternoon' : 'Evening'
  return `${part} ${indoor ? 'indoor ride' : 'ride'}`
}
