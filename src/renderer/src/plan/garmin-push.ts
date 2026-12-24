// Planned sessions sent to the rider's Garmin Connect calendar, and from there
// to their watch or bike computer (Garmin's Training API, through CrankHog's
// server: src/cloud/garmin.ts). Bike workouts go too (for a ride outdoors on a
// Garmin Edge), with their power in watts from the FTP as it is when sent; runs
// and swims with their steps (core/workout/garmin-workout.ts), a run with no
// steps as one step of its length, strength, yoga and pilates sessions with
// theirs (or as one timed step). A day with two sports or more (a brick, a
// triathlon day) can go as one multisport workout, with transitions, which
// every part then remembers as its Garmin workout. A session sent once follows
// changes made here, as one sent to intervals.icu does: moved, it goes again
// on its new day (in place of the first copy); removed, it goes there too; a
// part of a multisport moved or removed breaks it up, and the parts left on
// the day go again together, or alone; edited (a coach card, a plan change,
// Claude), it goes again, found by a hash of what was sent (`garminSentHash`).
// Every send names what it's for (`key`: the calendar entry, or a multisport
// day's entries), and the server keeps one Garmin workout per key, so two
// devices sending the same session never leave two on the watch. Each send
// keeps the version of the rules that made it (`garminSentVersion`, the
// result's `version`), so an older app leaves a newer one's sends alone.
// (Library workouts go with no day: plan/garmin-library.ts.) Nothing is
// sent without the rider pressing Send or turning on Send my week, consent
// kept as a record of its own (plan/garmin-consent.ts; Garmin's agreement
// §4.5; the notice is in the planned workout dialog and by the switch).
import { liveQuery } from 'dexie'
import { GARMIN_WORKOUT_VERSION, garminBikeWorkout, garminMultisport, garminSessionWorkout, otherGoesToGarmin, type GarminWorkout, type GarminWorkoutResult } from '@core/workout/garmin-workout'
import { parseSession } from '@core/multisport/parse'
import { isSessionKind } from '@core/workout/exercises'
import { hashValue } from '@core/cloud/hash'
import { addDays, dateKey, entrySport, type GarminChanges, type ScheduledWorkout } from '@core/workout/schedule'
import { currentFtp, DEFAULT_FTP_W } from '../db/athlete-repo'
import { db } from '../db/db'
import { bridge } from '../platform/bridge'
import { getWorkout } from '../workouts/library'
import { getSessionWorkout, sessionSteps, sessionThresholds } from '../workouts/sessions-repo'
import { cloudStore } from '../cloud/runtime'
import { GARMIN_AUTOSEND_KEY, garminConsent } from './garmin-consent'
import { addLater, laterDue, listLater, REMOVE_LATER_PREFIX, SEND_LATER_PREFIX, triedLater, type RemoveLater, type SendLater } from './garmin-later'

async function garmin<T>(op: { op: 'status' } | { op: 'sendWorkout'; workout: Record<string, unknown>; date: string; replace?: number; key?: string } | { op: 'removeWorkout'; workoutId: number; key?: string }): Promise<T> {
  const r = await bridge().invoke('garmin', op)
  if (!r.ok) throw new Error(r.error ?? 'Garmin Connect didn’t answer.')
  return r.data as T
}

/** Whether this rider can send workouts to Garmin now: connected, and Garmin lets CrankHog import workouts. Never throws. */
export async function garminTakesWorkouts(): Promise<boolean> {
  try {
    const s = await garmin<{ connected: boolean; permissions: string[] }>({ op: 'status' })
    return s.connected && s.permissions.includes('WORKOUT_IMPORT')
  } catch {
    return false
  }
}

/**
 * Whether a session can go to Garmin, for its window: 'off' without Garmin Connect (nothing to say about it there), 'ok',
 * or 'no' with why in the rider's words. Never throws.
 */
export async function garminSendState(entryId: string): Promise<{ state: 'off' | 'ok' } | { state: 'no'; why: string }> {
  try {
    const s = await garmin<{ connected: boolean; permissions: string[] }>({ op: 'status' })
    if (!s.connected) return { state: 'off' }
    if (!s.permissions.includes('WORKOUT_IMPORT')) return { state: 'no', why: 'Garmin Connect is connected, but isn’t letting CrankHog send workouts. Allow it in Settings → Connections.' }
    const made = await garminWorkoutFor(entryId)
    return made.ok ? { state: 'ok' } : { state: 'no', why: made.problem }
  } catch {
    return { state: 'off' }
  }
}

/**
 * The Garmin workout for a calendar entry: a bike workout, a run or a swim with steps, a strength, yoga or pilates
 * session. With `stepsOnly` (Send my week), a session with no steps of its own stays out.
 */
export async function garminWorkoutFor(entryId: string, opts: { stepsOnly?: boolean } = {}): Promise<GarminWorkoutResult> {
  const e = await db().schedule.get(entryId)
  if (!e) return { ok: false, problem: 'That session is no longer on the calendar.' }
  return workoutOf(e, opts)
}

async function workoutOf(e: ScheduledWorkout, opts: { stepsOnly?: boolean } = {}): Promise<GarminWorkoutResult> {
  const sport = entrySport(e)
  if (sport === 'ride') {
    const w = e.workout ?? (e.workoutId ? await getWorkout(e.workoutId) : null)
    if (!w) return { ok: false, problem: 'This ride has no workout steps to send.' }
    const ftp = await currentFtp()
    return garminBikeWorkout({ ...w, name: e.name || w.name }, ftp?.ftpW ?? DEFAULT_FTP_W)
  }
  const s = e.session
  const text = s ? await sessionSteps(e.name, s) : null
  const library = s?.sessionWorkoutId ? await getSessionWorkout(s.sessionWorkoutId) : null
  // another sport's kind: the planned session's, else its library workout's (a plan item that planned only its id)
  const kind = sport !== 'other' ? null : isSessionKind(s?.kind) ? s.kind : isSessionKind(library?.kind) ? library.kind : library ? (parseSession(`${library.name}.txt`, library.text).header.kind ?? null) : null
  // a planned session's steps are its body, without the header, read as they always were; another sport's written by
  // exercise (a kind, reps, weights) is read as another sport's, which reps and weights need. A body from before keeps
  // its old reading word for word, so it comes out as it did and isn't sent again
  const plain = text ? parseSession(e.name, text) : null
  const asOther = text && sport === 'other' ? parseSession(e.name, `sport: other\n\n${text}`) : null
  const parsed = asOther && (kind || asOther.sections.some((sec) => sec.steps.some((st) => st.reps !== undefined || st.weightKg !== undefined))) ? asOther : plain
  // another sport goes only as a strength, cardio, yoga or pilates session (a squash game has nothing for a watch to guide)
  if (sport === 'other' && !otherGoesToGarmin(`${e.name} ${s?.label ?? ''}`, parsed?.sections ?? [], kind)) return { ok: false, problem: 'Only bike workouts, runs, swims, and strength, cardio, yoga or pilates sessions go to Garmin. Open it in the builder to say which kind it is.' }
  const bare = !text && (sport === 'run' || sport === 'other') && !opts.stepsOnly && (s?.durationS ?? 0) > 0
  if (!text && !bare) return { ok: false, problem: 'It has no steps to send.' }
  return garminSessionWorkout({
    sport: sport === 'swim' ? 'swim' : sport === 'other' ? 'other' : 'run',
    name: sport === 'other' && !kind && s?.label && !/\b(strength|gym|yoga|pilates)\b/i.test(e.name) ? `${s.label}: ${e.name}` : e.name,
    notes: s?.notes,
    sections: parsed?.sections ?? [],
    pool: parsed?.header.pool ?? library?.pool ?? null,
    thresholds: await sessionThresholds(),
    durationS: s?.durationS ?? null,
    effort: s?.effort ?? null,
    kind,
  })
}

/** Garmin workout ids held by the calendar: which entries hold each (a multisport's parts share one). */
async function holdersOf(workoutId: number): Promise<ScheduledWorkout[]> {
  return (await db().schedule.toArray()).filter((e) => e.garminWorkoutId === workoutId)
}

/** The order a multisport day goes in: swim, bike, run (a triathlon, a brick), then the rest, each as planned. */
const LEG_ORDER: Record<string, number> = { swim: 0, ride: 1, run: 2, other: 3 }
const byLeg = (a: ScheduledWorkout, b: ScheduledWorkout) => LEG_ORDER[entrySport(a)]! - LEG_ORDER[entrySport(b)]! || a.createdAt - b.createdAt

/**
 * The sessions on a day that can go to Garmin together as one multisport workout: a bike, run or swim each that can
 * go on its own, not imported from intervals.icu, two sports or more. Empty when the day has no such pair.
 */
export async function garminDayParts(date: string): Promise<ScheduledWorkout[]> {
  const day = (await db().schedule.where('date').equals(date).toArray()).filter((e) => e.source !== 'intervals' && entrySport(e) !== 'other').sort(byLeg)
  const parts: ScheduledWorkout[] = []
  for (const e of day) if ((await workoutOf(e)).ok) parts.push(e)
  return new Set(parts.map(entrySport)).size >= 2 ? parts : []
}

/** What a send is the same as: the workout as Garmin gets it, its day, and the version of the rules that made it. */
const sentHash = (made: { workout: unknown; version: number }, date: string) => hashValue({ v: made.version, workout: made.workout, date })

/** A multisport day's key on the server: its entries, so it's one Garmin workout however many devices send it. */
const togetherKey = (parts: readonly ScheduledWorkout[]) => parts.map((e) => e.id).sort().join(',')

/** Sessions as one multisport workout, in leg order. */
async function multisportOf(entries: readonly ScheduledWorkout[]): Promise<{ parts: ScheduledWorkout[]; result: GarminWorkoutResult }> {
  const parts = [...entries].sort(byLeg)
  const made: GarminWorkout[] = []
  let version = 1
  for (const e of parts) {
    const w = await workoutOf(e)
    if (!w.ok) return { parts, result: { ok: false, problem: `${e.name}: ${w.problem}` } }
    made.push(w.workout)
    version = Math.max(version, w.version)
  }
  return { parts, result: garminMultisport(parts.map((e) => e.name).join(' + '), made, version) }
}

/** Sends sessions together as one multisport workout, in place of any copies of them sent before. Returns its id. */
async function sendTogether(entries: readonly ScheduledWorkout[]): Promise<number> {
  const { parts, result: multi } = await multisportOf(entries)
  if (!multi.ok) throw new Error(multi.problem)
  const before = [...new Set(parts.map((e) => e.garminWorkoutId).filter((id): id is number => !!id))]
  // one copy sent before is replaced by the send; any others (each part sent alone) go first
  for (const id of before.slice(1)) await garmin({ op: 'removeWorkout', workoutId: id, key: parts.find((e) => e.garminWorkoutId === id)!.id })
  const r = await garmin<{ workoutId: number }>({ op: 'sendWorkout', workout: multi.workout as unknown as Record<string, unknown>, date: parts[0]!.date, key: togetherKey(parts), ...(before[0] ? { replace: before[0] } : {}) })
  const hash = sentHash(multi, parts[0]!.date)
  await db().transaction('rw', db().schedule, async () => {
    for (const e of parts) await db().schedule.update(e.id, { garminWorkoutId: r.workoutId, garminSentHash: hash, garminSentVersion: multi.version })
  })
  return r.workoutId
}

/** Sends a day's sessions as one multisport workout (`garminDayParts`). Returns Garmin's workout id. */
export async function sendDayToGarmin(date: string): Promise<number> {
  const parts = await garminDayParts(date)
  if (parts.length < 2) throw new Error('There’s no second sport on this day to send with it.')
  return sendTogether(parts)
}

/** The sessions sent with this one as a multisport workout (the same day, the same Garmin workout), not counting it. */
export async function garminSentWith(entry: Pick<ScheduledWorkout, 'id' | 'date' | 'garminWorkoutId'>): Promise<ScheduledWorkout[]> {
  if (!entry.garminWorkoutId) return []
  return (await holdersOf(entry.garminWorkoutId)).filter((e) => e.id !== entry.id && e.date === entry.date).sort(byLeg)
}

/**
 * Sends a planned session to Garmin Connect, or sends it again after a change; a part of a multisport sent before goes
 * again with the rest of it. Returns Garmin's workout id.
 */
export async function sendToGarmin(entryId: string): Promise<number> {
  const e = await db().schedule.get(entryId)
  if (!e) throw new Error('That session is no longer on the calendar.')
  const sentWith = await garminSentWith(e)
  if (sentWith.length > 0) return sendTogether([e, ...sentWith])
  const made = await workoutOf(e)
  if (!made.ok) throw new Error(made.problem)
  const r = await garmin<{ workoutId: number }>({ op: 'sendWorkout', workout: made.workout as unknown as Record<string, unknown>, date: e.date, key: e.id, ...(e.garminWorkoutId ? { replace: e.garminWorkoutId } : {}) })
  await db().schedule.update(e.id, { garminWorkoutId: r.workoutId, garminSentHash: sentHash(made, e.date), garminSentVersion: made.version })
  return r.workoutId
}

/**
 * Sends again each sent session whose workout changed here since (a coach card, a plan edit, Claude, its library
 * workout edited, the FTP its watts come from): today and the next four weeks, a multisport day as a whole. Best effort,
 * as moves are. Returns how many went.
 */
export async function followGarminEdits(now = Date.now()): Promise<number> {
  const from = dateKey(now)
  // a newer build's send is left to the newer build: two versions never re-send each other's sessions
  const sent = (await db().schedule.where('date').between(from, addDays(from, 27), true, true).toArray()).filter((e) => e.garminWorkoutId && (e.garminSentVersion ?? 1) <= GARMIN_WORKOUT_VERSION)
  if (sent.length === 0 || !(await garminTakesWorkouts())) return 0
  const fails = { ...(((await db().kv.get(EDIT_FAILS_KEY))?.value as Record<string, { at: number; n: number }> | undefined) ?? {}) }
  const done = new Set<string>()
  let n = 0
  for (const e of sent) {
    if (done.has(e.id)) continue
    const withIt = await garminSentWith(e)
    for (const p of withIt) done.add(p.id)
    const made = withIt.length > 0 ? (await multisportOf([e, ...withIt])).result : await workoutOf(e)
    if (!made.ok || sentHash(made, e.date) === e.garminSentHash) continue
    const f = fails[e.id]
    if (f && now - f.at < Math.min(RETRY_FIRST_MS * 2 ** (f.n - 1), RETRY_MOST_MS)) continue
    try {
      await sendToGarmin(e.id)
      delete fails[e.id]
      n++
    } catch {
      // offline, Garmin busy or refusing: tried again later, after a longer wait each time
      fails[e.id] = { at: now, n: (f?.n ?? 0) + 1 }
    }
  }
  for (const id of Object.keys(fails)) if (!sent.some((e) => e.id === id)) delete fails[id]
  await db().kv.put({ key: EDIT_FAILS_KEY, value: fails })
  return n
}

/** Edited sessions Garmin wouldn't take again, by calendar entry: tried again after a wait that doubles, as Send my week's are. */
const EDIT_FAILS_KEY = 'garmin.edits.fails'

/**
 * Brings Garmin Connect in line after sent sessions moved or went here. Best effort: without a connection the change
 * waits for the next send, and is never a reason to refuse the change here.
 */
export async function followGarmin(changes: GarminChanges): Promise<void> {
  // a multisport with a part moved or gone is broken up: Garmin's copy goes, and its parts go again by the day they're
  // on now, together where a day still has two sports of them, else each alone
  const gone = new Set(changes.removed.map((r) => r.workoutId))
  for (const m of changes.moved) if ((await holdersOf(m.workoutId)).some((e) => e.id !== m.entryId)) gone.add(m.workoutId)
  const parts = new Map<number, ScheduledWorkout[]>()
  for (const id of gone) parts.set(id, await holdersOf(id))
  for (const id of gone) {
    try {
      const held = parts.get(id) ?? []
      const key = held.length > 1 ? togetherKey(held) : (held[0]?.id ?? changes.removed.find((r) => r.workoutId === id)?.entryId)
      await garmin({ op: 'removeWorkout', workoutId: id, ...(key ? { key } : {}) })
    } catch {
      // offline, or Garmin busy: Garmin's copy is kept on a list and removed later (runGarminSends), so a multisport
      // broken up here never stays on the watch beside its parts sent again
      await addLater<RemoveLater>(REMOVE_LATER_PREFIX, String(id), { workoutId: id })
    }
  }
  // nothing holds a removed workout any more, so the sends below go fresh
  await db().transaction('rw', db().schedule, async () => {
    for (const held of parts.values()) for (const e of held) await db().schedule.update(e.id, { garminWorkoutId: undefined })
  })
  for (const m of changes.moved) {
    if (gone.has(m.workoutId)) continue
    try {
      await sendToGarmin(m.entryId)
    } catch {
      // as above
    }
  }
  // the parts no longer have a Garmin workout, so nothing else would send them again (Send my week may be off): one
  // that can't go now is kept on a list and sent later (runGarminSends)
  for (const held of parts.values()) {
    const byDay = new Map<string, ScheduledWorkout[]>()
    for (const e of held) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
    for (const day of byDay.values()) {
      if (new Set(day.map(entrySport)).size >= 2) {
        try {
          await sendTogether(day.map((e) => ({ ...e, garminWorkoutId: undefined })))
        } catch {
          const together = day.map((e) => e.id)
          for (const e of day) await addLater<SendLater>(SEND_LATER_PREFIX, e.id, { entryId: e.id, together })
        }
      } else
        for (const e of day) {
          try {
            await sendToGarmin(e.id)
          } catch {
            await addLater<SendLater>(SEND_LATER_PREFIX, e.id, { entryId: e.id })
          }
        }
    }
  }
}

/** How far ahead the automatic send looks: today and the six days after. */
export const AUTO_SEND_DAYS = 7

/** Send my week's last run, for its switch to say: when, how many went, and the first refusal Garmin gave. */
export const AUTO_SEND_LAST_KEY = 'garmin.autoSend.last'
export interface AutoSendLast {
  at: number
  sent: number
  failed: number
  problem: string | null
}
/** Sessions Send my week couldn't get through, by calendar entry: tried again after a wait that doubles, up to a day. */
const AUTO_SEND_FAILS_KEY = 'garmin.autoSend.fails'
const RETRY_FIRST_MS = 30 * 60_000
const RETRY_MOST_MS = 24 * 3_600_000

/**
 * With Settings → Connections → Garmin Connect → Send my week on (consent `garmin.consent.autoSend`): sends each planned
 * session of the coming week that has steps and isn't there yet. One that can't go (no steps, another sport) is passed
 * over without asking Garmin; a send that fails waits, longer each time (so a session Garmin refuses isn't sent every
 * half hour forever), and the last run's outcome is kept for the switch to show. Sessions imported from intervals.icu
 * stay out (intervals.icu may be putting them on the watch already). Returns how many went.
 */
export async function autoSendWeek(now = Date.now()): Promise<number> {
  if (!(await garminConsent(GARMIN_AUTOSEND_KEY)) || !(await garminTakesWorkouts())) return 0
  const from = dateKey(now)
  const to = addDays(from, AUTO_SEND_DAYS - 1)
  const due = (await db().schedule.where('date').between(from, to, true, true).toArray()).filter((e) => !e.garminWorkoutId && e.source !== 'intervals')
  const fails = { ...(((await db().kv.get(AUTO_SEND_FAILS_KEY))?.value as Record<string, { at: number; n: number }> | undefined) ?? {}) }
  let sent = 0
  let failed = 0
  let problem: string | null = null
  for (const e of due) {
    const f = fails[e.id]
    if (f && now - f.at < Math.min(RETRY_FIRST_MS * 2 ** (f.n - 1), RETRY_MOST_MS)) continue
    if (!(await garminWorkoutFor(e.id, { stepsOnly: true })).ok) continue
    try {
      await sendToGarmin(e.id)
      delete fails[e.id]
      sent++
    } catch (err) {
      fails[e.id] = { at: now, n: (f?.n ?? 0) + 1 }
      failed++
      problem ??= `${e.name}: ${err instanceof Error ? err.message : String(err)}`
    }
  }
  // what's past or gone needs no more tries
  for (const id of Object.keys(fails)) if (!due.some((e) => e.id === id)) delete fails[id]
  await db().kv.put({ key: AUTO_SEND_FAILS_KEY, value: fails })
  if (sent > 0 || failed > 0) await db().kv.put({ key: AUTO_SEND_LAST_KEY, value: { at: now, sent, failed, problem } satisfies AutoSendLast })
  return sent
}

/** The coming week's sessions Send my week passes over, and why, for its switch to say. Those from intervals.icu are its own to send. */
export async function autoSendSkips(now = Date.now()): Promise<{ id: string; name: string; date: string; problem: string }[]> {
  const from = dateKey(now)
  const week = (await db().schedule.where('date').between(from, addDays(from, AUTO_SEND_DAYS - 1), true, true).sortBy('date')).filter((e) => !e.garminWorkoutId && e.source !== 'intervals')
  const out: { id: string; name: string; date: string; problem: string }[] = []
  for (const e of week) {
    const made = await workoutOf(e, { stepsOnly: true })
    if (!made.ok) out.push({ id: e.id, name: e.name, date: e.date, problem: made.problem })
  }
  return out
}

/** How often the sends look again while the app is open (only sessions not sent yet, or edited, cost a call). */
const AUTO_SEND_EVERY_MS = 30 * 60_000
let autoRunning: Promise<number> | null = null
/**
 * Takes out of Garmin Connect what a move or removal couldn't at the time. By the Garmin workout's id alone: what the
 * server keeps for its calendar entries may be a newer copy sent since (a multisport's parts that went again together
 * under the same key), which must stay. Only while connected with the Workouts permission. Returns how many went.
 */
export async function retryRemovals(now = Date.now()): Promise<number> {
  const items = await listLater<RemoveLater>(REMOVE_LATER_PREFIX)
  if (items.length === 0 || !(await garminTakesWorkouts())) return 0
  let n = 0
  for (const { key, item } of items) {
    const due = laterDue(item, now)
    if (due === 'drop') await db().kv.delete(key)
    if (due !== 'try') continue
    try {
      await garmin({ op: 'removeWorkout', workoutId: item.workoutId })
      await db().kv.delete(key)
      n++
    } catch {
      await triedLater(key, item, now)
    }
  }
  return n
}

/**
 * Sends again the parts of a broken-up multisport that couldn't go at the time: together where they went together and
 * still make a day of two sports or more, else each alone. One gone from the calendar, past, or sent since (by hand,
 * Send my week, another device) comes off the list. Only while connected with the Workouts permission. Returns how
 * many went.
 */
export async function retrySends(now = Date.now()): Promise<number> {
  const items = await listLater<SendLater>(SEND_LATER_PREFIX)
  if (items.length === 0 || !(await garminTakesWorkouts())) return 0
  let n = 0
  for (const { key, item } of items) {
    const e = await db().schedule.get(item.entryId)
    const due = laterDue(item, now)
    if (!e || e.garminWorkoutId || e.date < dateKey(now) || due === 'drop') {
      await db().kv.delete(key)
      continue
    }
    if (due === 'wait') continue
    try {
      const day = item.together ? (await db().schedule.bulkGet(item.together)).filter((x): x is ScheduledWorkout => !!x && x.date === e.date && !x.garminWorkoutId) : []
      if (day.length >= 2 && new Set(day.map(entrySport)).size >= 2) await sendTogether(day)
      else await sendToGarmin(e.id)
      await db().kv.delete(key)
      n++
    } catch {
      await triedLater(key, item, now)
    }
  }
  return n
}

/**
 * Send my week now (it was just turned on, say), unless a run is under way: first what's waiting to be removed or sent
 * again, then the week, and sent sessions that were edited go again too.
 */
export function runGarminSends(): Promise<number> {
  autoRunning ??= retryRemovals()
    .catch(() => 0)
    .then(() => retrySends().catch(() => 0))
    .then(() => Promise.all([autoSendWeek().catch(() => 0), followGarminEdits().catch(() => 0)]))
    .then(([a, b]) => a + b)
    .finally(() => {
      autoRunning = null
    })
  return autoRunning
}

/** A change to the plan goes this long after the last one, so a plan being put down or dragged about goes once. */
const AFTER_CHANGE_MS = 15_000
/** Back in the app after this long away, the sends look again: a phone runs no timers meanwhile. */
const RETURN_AFTER_MS = 2 * 60_000

/** What the week's sends go by: its sessions, less what a send itself writes on them. */
async function weekKey(): Promise<string> {
  const from = dateKey(Date.now())
  const week = await db().schedule.where('date').between(from, addDays(from, AUTO_SEND_DAYS - 1), true, true).toArray()
  return hashValue([(await db().kv.get(GARMIN_AUTOSEND_KEY))?.value === true, week.map((e) => ({ ...e, garminWorkoutId: null, garminSentHash: null, garminSentVersion: null }))])
}

/**
 * While signed in: at launch, on signing in (the web and iPhone apps have the sign-in back only a moment after they
 * open), soon after the coming week changes here or by sync, on coming back to the app, and every half hour (Settings
 * runs it when Send my week is turned on).
 */
export function startGarminAutoSend({ afterChangeMs = AFTER_CHANGE_MS }: { afterChangeMs?: number } = {}): () => void {
  const signedIn = () => cloudStore.getState().status.signedIn
  let lastAt = 0
  const run = () => {
    if (!signedIn()) return
    lastAt = Date.now()
    void runGarminSends()
  }
  run()
  const off = cloudStore.subscribe((s, was) => {
    if (s.status.signedIn && !was.status.signedIn) run()
  })
  let soon: ReturnType<typeof setTimeout> | undefined
  let known: string | null = null
  const week = liveQuery(weekKey).subscribe({
    next: (key) => {
      const first = known === null
      const same = known === key
      known = key
      if (first || same) return
      clearTimeout(soon)
      // a run under way may have read the week before this: it goes after that one
      soon = setTimeout(() => void (autoRunning ?? Promise.resolve()).then(run), afterChangeMs)
    },
    error: () => undefined,
  })
  const back = () => {
    if (document.visibilityState !== 'hidden' && Date.now() - lastAt > RETURN_AFTER_MS) run()
  }
  window.addEventListener('focus', back)
  document.addEventListener('visibilitychange', back)
  const timer = window.setInterval(run, AUTO_SEND_EVERY_MS)
  return () => {
    off()
    week.unsubscribe()
    clearTimeout(soon)
    window.removeEventListener('focus', back)
    document.removeEventListener('visibilitychange', back)
    window.clearInterval(timer)
  }
}
