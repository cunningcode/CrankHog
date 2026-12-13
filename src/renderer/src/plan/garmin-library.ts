// Library workouts to the rider's Garmin Connect, with no day: Send to Garmin in
// the builder and on the Workouts page. Garmin keeps it in the rider's workouts
// there, from where they send it to a watch or bike computer, or put it on a day
// (a session planned here goes from the calendar instead, plan/garmin-push.ts,
// which follows its moves). Any kind of workout: a bike workout with its power
// in watts from the FTP when sent, a run, a swim, a strength, cardio, yoga or
// pilates session by exercise (core/workout/garmin-workout.ts).
//
// Sent again, it replaces the copy there, from whichever of the rider's devices:
// the server keeps one Garmin workout per key, `library:<workout id>`, and what
// went is kept as a kv record of its own (`garmin.library.<workout id>`, synced),
// so every device can say it's there and whether it has changed since. Nothing
// goes again by itself after an edit: the builder says Garmin's copy is out of
// date. Deleting the workout here takes it out of Garmin Connect too, after the
// delete and without holding it up: what can't go then (offline, signed out,
// another device sending it) waits on the later-list Garmin removals already use
// (plan/garmin-later.ts, `retryRemovals`). Only when the rider presses Send, with
// Garmin's notice and privacy link beside the button (agreement §4.5).
import { garminBikeWorkout, garminSessionWorkout, otherGoesToGarmin, type GarminWorkoutResult } from '@core/workout/garmin-workout'
import { parseSession } from '@core/multisport/parse'
import { isSessionKind } from '@core/workout/exercises'
import { hashValue } from '@core/cloud/hash'
import { currentFtp, DEFAULT_FTP_W } from '../db/athlete-repo'
import { db } from '../db/db'
import { getWorkout } from '../workouts/library'
import { getSessionWorkout, sessionThresholds } from '../workouts/sessions-repo'
import { bridge } from '../platform/bridge'
import { addLater, LIBRARY_SENT_PREFIX, REMOVE_LATER_PREFIX, type RemoveLater } from './garmin-later'

/** A Training API call for a library workout: a send into the rider's Garmin workouts, never onto a day, or a removal. */
async function garmin<T>(op: { op: 'sendWorkout'; workout: Record<string, unknown>; key: string; replace?: number } | { op: 'removeWorkout'; workoutId: number; key: string }): Promise<T> {
  const r = await bridge().invoke('garmin', op)
  if (!r.ok) throw new Error(r.error ?? 'Garmin Connect didn’t answer.')
  return r.data as T
}

/** A workout in the rider's library: a bike workout (the builder's Bike tab), or a run, swim or other session. */
export type LibraryWorkoutRef = { kind: 'bike'; id: string } | { kind: 'session'; id: string }

export { LIBRARY_SENT_PREFIX }

export interface LibrarySent {
  /** Garmin's id for the copy there. */
  workoutId: number
  /** What went (`sentHash`), to tell whether the workout has changed since. */
  hash: string
  at: number
}

/** The key the server keeps the workout's one Garmin copy under. */
const serverKey = (id: string) => `library:${id}`

/** What a send is the same as: the workout as Garmin gets it, and the version of the rules that made it. */
const sentHash = (made: { workout: unknown; version: number }) => hashValue({ v: made.version, workout: made.workout })

/** A library workout as Garmin takes it. */
export async function libraryGarminWorkout(ref: LibraryWorkoutRef): Promise<GarminWorkoutResult> {
  if (ref.kind === 'bike') {
    const w = await getWorkout(ref.id)
    if (!w) return { ok: false, problem: 'That workout is no longer in your library.' }
    const ftp = await currentFtp()
    return garminBikeWorkout(w, ftp?.ftpW ?? DEFAULT_FTP_W)
  }
  const w = await getSessionWorkout(ref.id)
  if (!w) return { ok: false, problem: 'That session is no longer in your library.' }
  const parsed = parseSession(`${w.name}.txt`, w.text)
  if (parsed.errors.length > 0) return { ok: false, problem: 'Fix the problems marked in red first.' }
  const kind = w.sport === 'other' ? (parsed.header.kind ?? (isSessionKind(w.kind) ? w.kind : null)) : null
  if (w.sport === 'other' && !otherGoesToGarmin(w.name, parsed.sections, kind)) return { ok: false, problem: 'Open it in the builder to say which kind of session it is: strength, cardio, yoga or pilates.' }
  if (w.sport === 'swim' && !parsed.sections.some((s) => s.steps.length > 0)) return { ok: false, problem: 'A swim goes to Garmin with its steps: add some in the builder.' }
  return garminSessionWorkout({
    sport: w.sport,
    name: w.name,
    notes: parsed.header.notes ?? w.notes ?? null,
    sections: parsed.sections,
    pool: parsed.header.pool ?? w.pool ?? null,
    thresholds: await sessionThresholds(),
    durationS: parsed.header.durationS ?? w.durationS ?? null,
    effort: parsed.header.effort ?? w.effort ?? null,
    kind,
  })
}

/** What went to Garmin for a library workout, or null when nothing has. */
export async function librarySent(id: string): Promise<LibrarySent | null> {
  return ((await db().kv.get(`${LIBRARY_SENT_PREFIX}${id}`))?.value as LibrarySent | undefined) ?? null
}

/** Whether the workout would go to Garmin differently now than when it was sent: edited here, or a new FTP for a bike workout's watts. */
export async function libraryChangedSince(ref: LibraryWorkoutRef, sent: LibrarySent): Promise<boolean> {
  const made = await libraryGarminWorkout(ref)
  return made.ok && sentHash(made) !== sent.hash
}

/** Sends a library workout into the rider's Garmin Connect workouts, in place of the copy sent before. */
export async function sendLibraryToGarmin(ref: LibraryWorkoutRef, now = Date.now()): Promise<LibrarySent> {
  const made = await libraryGarminWorkout(ref)
  if (!made.ok) throw new Error(made.problem)
  const before = await librarySent(ref.id)
  const r = await garmin<{ workoutId: number }>({ op: 'sendWorkout', workout: made.workout as unknown as Record<string, unknown>, key: serverKey(ref.id), ...(before ? { replace: before.workoutId } : {}) })
  const sent: LibrarySent = { workoutId: r.workoutId, hash: sentHash(made), at: now }
  await db().kv.put({ key: `${LIBRARY_SENT_PREFIX}${ref.id}`, value: sent })
  return sent
}

/**
 * A workout gone from the library takes its Garmin copy with it. Call it after the delete, without waiting: what was sent
 * is forgotten here at once, and a removal Garmin can't take now (offline, signed out, the key busy with another
 * device's send) goes on the later-list, tried again with the other removals while connected. Never throws.
 */
export async function removeLibraryFromGarmin(id: string): Promise<void> {
  const sent = await librarySent(id).catch(() => null)
  if (!sent) return
  await db().kv.delete(`${LIBRARY_SENT_PREFIX}${id}`).catch(() => undefined)
  try {
    await garmin({ op: 'removeWorkout', workoutId: sent.workoutId, key: serverKey(id) })
  } catch {
    await addLater<RemoveLater>(REMOVE_LATER_PREFIX, String(sent.workoutId), { workoutId: sent.workoutId }).catch(() => undefined)
  }
}
