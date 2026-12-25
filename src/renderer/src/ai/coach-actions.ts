// The coach's proposed changes, applied and undone. What a proposal would do
// is worked out in @core/coach-actions from a snapshot of the calendar read
// here; applying it goes through the same repos the calendar, the library and
// Settings use, so plans re-lay, intervals.icu and Google Calendar follow, and
// nothing is written any other way. Each change applied leaves an undo step
// (plain data, kept with the chat's card), so Undo works after a restart too.
import { describeOp, groupOfSport, relayNotes, resolveProposal, type ActionWorld, type NewSession, type Op, type Proposal, type ResolvedProposal, type WorldWorkout } from '@core/coach-actions/actions'
import { describeSession } from '@core/multisport/build'
import type { ImportItem } from '@core/plan-import/model'
import type { SessionThresholds } from '@core/multisport/estimate'
import type { SessionWorkout } from '@core/multisport/model'
import { activityGroup, type SportGroup } from '@core/sport/group'
import { effortLoad } from '@core/sport/load'
import { contentId } from '@core/workout/ids'
import type { Workout } from '@core/workout/model'
import type { DayMark, PlanItem } from '@core/workout/plan'
import { addDays, completions, dateKey, dateKeyToMs, isBikeWorkout, type DateKey, type PlannedSession, type ScheduledWorkout } from '@core/workout/schedule'
import { currentFtp, DEFAULT_FTP_W, recordFtp, updateProfile } from '../db/athlete-repo'
import { saveGymLog } from '../db/gym-repo'
import { db } from '../db/db'
import { doneByHand } from '../db/hand-copies'
import { withOwnCopies } from '../db/icu-copies'
import { addManualActivity } from '../plan/activities-repo'
import { addMark, addMarks, removeMark, removeMarks, restoreMark, updateMark } from '../plan/day-marks-repo'
import { checkItem } from '../plan/doc-import'
import { updatePlan } from '../plan/plans-repo'
import { followPushed, sendToIntervals } from '../plan/intervals-push'
import { moveScheduled, removeScheduled, scheduleSession, scheduleWorkout } from '../plan/schedule-repo'
import { BUILTINS, deleteWorkout, describeWorkout, getWorkout, plannedStatsOf, saveWorkout } from '../workouts/library'
import { sendToGarmin } from '../plan/garmin-push'
import { removeLibraryFromGarmin } from '../plan/garmin-library'
import { deleteSessionWorkout, planSessionWorkout, plannedFrom, saveSessionWorkout, sessionThresholds } from '../workouts/sessions-repo'

/** One way to take back a change, as plain data. */
export type UndoStep =
  | { do: 'delete-entry'; id: string }
  | { do: 'move-entry'; id: string; date: DateKey }
  /**
   * A calendar entry as it was, or a plan item, and its entry. A copy on
   * intervals.icu follows: sent again with the old content, or, with
   * `resend`, sent anew where the copy went with a removal.
   */
  | { do: 'put-entry'; entry: ScheduledWorkout; resend?: boolean }
  | { do: 'plan-item'; planId: string; item: PlanItem; entryId?: string; resend?: boolean }
  | { do: 'delete-workout'; id: string }
  | { do: 'delete-session-workout'; id: string }
  | { do: 'remove-marks'; ids: string[] }
  | { do: 'put-mark'; mark: DayMark }
  | { do: 'update-mark'; id: string; patch: Partial<Omit<DayMark, 'id'>> }
  | { do: 'remove-activity'; id: string }
  /**
   * A row numbered by the device that made it, so another device's (Claude's changes sync, and its cloud calls number
   * their own: mcp/hosted.ts) goes by when it's from, `at`. Missing on steps from before December 2026.
   */
  | { do: 'delete-ftp'; id: number; at?: number }
  | { do: 'delete-profile'; id: number; at?: number }

/** What applying left behind: how to undo it, and the workouts it made, for "Open in builder". */
export interface Applied {
  undo: UndoStep[]
  /** Workouts and sessions made or changed, for the card's "Open in builder". */
  workouts: { id: string; name: string; sport: SportGroup }[]
}

/** How far back the snapshot reads the calendar: what the coach's data shows, and a margin. */
const PAST_DAYS = 60

/**
 * The calendar, events, days off and library as they are now, for resolving a proposal. Garmin Connect's activities
 * mark sessions done only with `garmin` (the coach chat with the rider's say-so): Claude over MCP never learns of them.
 */
export async function actionWorld(now = Date.now(), opts: { garmin?: boolean } = {}): Promise<ActionWorld> {
  const today = dateKey(now)
  const from = addDays(today, -PAST_DAYS)
  const [schedule, marks, own, sessions] = await Promise.all([db().schedule.where('date').aboveOrEqual(from).toArray(), db().dayMarks.toArray(), db().workouts.toArray(), db().sessionWorkouts.toArray()])
  const start = dateKeyToMs(from)
  const [rides, all] = await Promise.all([db().rides.where('startedAt').aboveOrEqual(start).toArray(), db().activities.where('startedAt').aboveOrEqual(start).toArray()])
  const activities = opts.garmin === true ? all : await withOwnCopies(all.filter((a) => a.source !== 'garmin'), start)
  const done = completions(
    await doneByHand(schedule, [...rides, ...activities]),
    rides.map((r) => ({ id: r.id, startedAt: r.startedAt, workoutId: r.workoutId, simulated: r.simulated })),
    activities.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a) })),
  )
  const workouts: WorldWorkout[] = [
    ...own.map((w) => ({ id: w.id, name: w.name, sport: 'ride' as const })),
    ...sessions.map((w) => ({ id: w.id, name: w.name, sport: w.sport })),
    ...BUILTINS.map((w) => ({ id: w.id, name: w.name, sport: 'ride' as const })),
  ]
  return {
    today,
    entries: schedule.map((e) => ({
      id: e.id,
      date: e.date,
      name: e.name,
      sport: e.sport ?? 'ride',
      ...(e.planId ? { planId: e.planId } : {}),
      ...(done.has(e.id) ? { done: true } : {}),
      ...(e.source === 'intervals' ? { fromIntervals: true } : {}),
    })),
    marks,
    workouts,
  }
}

/** A session as the card shows it: what it is, how long, how far, how hard. */
export interface Side {
  name: string
  sport: SportGroup
  durationS: number | null
  distanceM: number | null
  /** TSS for a bike workout, the planned load for any other session. */
  load: number | null
}

/** One change on the card: what it does, the coach's reason, and the session before and after. */
export interface CardItem {
  line: string
  why?: string
  before?: Side
  after?: Side
  /** The session before goes (a removal), rather than moving. */
  removed?: true
}

/** A proposal resolved now, with every new session's steps read by CrankHog's importers: what it would do, and what can't be done. */
export interface CheckedProposal extends ResolvedProposal {
  items: CardItem[]
  /** What it does to plans that the calendar diff can't show (re-lays). */
  notes: string[]
}

interface Ctx {
  ftpW: number
  thresholds: SessionThresholds
  now: number
}

async function ctxNow(now = Date.now()): Promise<Ctx> {
  return { ftpW: (await currentFtp(now))?.ftpW ?? DEFAULT_FTP_W, thresholds: await sessionThresholds(), now }
}

const asItem = (s: NewSession): ImportItem => ({ where: '', sport: s.sport, name: s.name, steps: s.steps, ...(s.minutes ? { minutes: s.minutes } : {}), ...(s.effort ? { effort: s.effort } : {}), ...(s.notes ? { notes: s.notes } : {}) })

/** The session an op makes, read as the plan import reads one; a string says why it can't be made. */
function made(s: NewSession, ctx: Ctx): { kind: 'bike'; workout: Workout } | { kind: 'session'; workout: SessionWorkout } | string {
  const checked = checkItem(asItem(s), { ftpW: ctx.ftpW, thresholds: ctx.thresholds, now: ctx.now })
  if (typeof checked === 'string') return checked
  // tagged coach, so the rider can find what the coach made in the library
  const tags = [...new Set([...checked.workout.tags, 'coach'])]
  if (checked.kind === 'bike') return { kind: 'bike', workout: { ...checked.workout, id: contentId('coach', `${s.name}\n${s.steps}`), source: 'ai', tags } }
  return { kind: 'session', workout: { ...checked.workout, tags } }
}

/** A calendar entry as the card shows it, at today's FTP and thresholds. */
async function entrySide(id: string, ctx: Ctx): Promise<Side | undefined> {
  const e = await db().schedule.get(id)
  if (!e) return undefined
  const base = { name: e.name, sport: e.sport ?? ('ride' as const) }
  if (isBikeWorkout(e)) {
    const w = e.workout ?? (e.workoutId ? await getWorkout(e.workoutId) : null)
    const stats = w ? plannedStatsOf(w, describeWorkout(w, ctx.ftpW).stats) : null
    return { ...base, durationS: stats?.durationS ?? null, distanceM: null, load: stats?.tss ?? null }
  }
  return { ...base, durationS: e.session?.durationS ?? null, distanceM: e.session?.distanceM ?? null, load: e.session?.load ?? null }
}

/** A new session as the card shows it. */
function newSide(s: NewSession, ctx: Ctx): Side {
  const sport = groupOfSport(s.sport)
  if (!s.steps) {
    const durationS = (s.minutes ?? 0) * 60
    return { name: s.name, sport, durationS, distanceM: null, load: effortLoad(durationS, s.effort) }
  }
  const m = made(s, ctx)
  if (typeof m === 'string') return { name: s.name, sport, durationS: null, distanceM: null, load: null }
  if (m.kind === 'bike') {
    const stats = plannedStatsOf(m.workout, describeWorkout(m.workout, ctx.ftpW).stats)
    return { name: s.name, sport, durationS: stats.durationS, distanceM: null, load: stats.tss }
  }
  const est = describeSession(m.workout, ctx.thresholds).estimate
  return { name: s.name, sport, durationS: est?.durationS ?? null, distanceM: est?.distanceM ?? null, load: est?.load ?? null }
}

/** A library workout as the card shows it. */
async function workoutSide(w: WorldWorkout, ctx: Ctx): Promise<Side> {
  const session = await db().sessionWorkouts.get(w.id)
  if (session) {
    const est = describeSession(session, ctx.thresholds).estimate
    return { name: w.name, sport: w.sport, durationS: est?.durationS ?? null, distanceM: est?.distanceM ?? null, load: est?.load ?? null }
  }
  const bike = await getWorkout(w.id)
  const stats = bike ? plannedStatsOf(bike, describeWorkout(bike, ctx.ftpW).stats) : null
  return { name: w.name, sport: w.sport, durationS: stats?.durationS ?? null, distanceM: null, load: stats?.tss ?? null }
}

/** The sessions a change touches, before and after. */
async function sidesOf(o: Op, ctx: Ctx): Promise<Pick<CardItem, 'before' | 'after' | 'removed'>> {
  switch (o.op) {
    case 'create':
      return o.date ? { after: newSide(o.session, ctx) } : {}
    case 'add-session':
      return { after: newSide(o.session, ctx) }
    case 'schedule':
      return { after: await workoutSide(o.workout, ctx) }
    case 'move':
    case 'remove': {
      const before = await entrySide(o.entry.id, ctx)
      return before ? { before, ...(o.op === 'remove' ? { removed: true as const } : {}) } : {}
    }
    case 'replace': {
      const before = await entrySide(o.entry.id, ctx)
      return { ...(before ? { before } : {}), after: newSide(o.entry.planId ? rideSteps(o.session) : o.session, ctx) }
    }
    default:
      return {}
  }
}

/** The steps a ride without steps gets when it has to be a workout (in a plan): one steady block at the effort's power. */
const RIDE_POWER: Record<NonNullable<NewSession['effort']>, number> = { easy: 60, moderate: 72, hard: 85, max: 95 }
const rideSteps = (s: NewSession): NewSession => (s.sport === 'bike' && !s.steps && s.minutes ? { ...s, steps: `- ${s.minutes}m ${RIDE_POWER[s.effort ?? 'easy']}%` } : s)

/** A proposal as the card shows it: resolved against the calendar now, and each new session's steps checked. */
export async function checkProposal(p: Proposal, day: (d: DateKey) => string, now = Date.now(), opts: { garmin?: boolean } = {}): Promise<CheckedProposal> {
  const world = await actionWorld(now, opts)
  const r = resolveProposal(p, world)
  const ctx = await ctxNow(now)
  const problems = [...r.problems]
  for (const o of r.ops) {
    const s = o.op === 'create' ? o.session : o.op === 'replace' ? (o.entry.planId ? rideSteps(o.session) : o.session) : null
    if (!s || !s.steps) continue
    const m = made(s, ctx)
    if (typeof m === 'string') problems.push(`${s.name}: ${m}`)
  }
  const items: CardItem[] = []
  for (const o of r.ops) items.push({ line: describeOp(o, day), ...(o.why ? { why: o.why } : {}), ...(await sidesOf(o, ctx)) })
  return { ...r, problems, diff: problems.length === 0 ? r.diff : [], items, notes: relayNotes(r.ops, world) }
}

/**
 * Applies a proposal: resolved again now (the calendar may have changed
 * since the card was shown), then each change in order. If one fails, the
 * ones before it are undone and the error thrown, so it's all or nothing.
 */
export async function applyProposal(p: Proposal, now = Date.now(), opts: { garmin?: boolean } = {}): Promise<Applied> {
  const r = await checkProposal(p, (d) => d, now, opts)
  if (r.problems.length > 0) throw new Error(r.problems.join(' '))
  const ctx = await ctxNow(now)
  const out: Applied = { undo: [], workouts: [] }
  try {
    for (const o of r.ops) await applyOp(o, ctx, out)
  } catch (e) {
    await undoSteps(out.undo).catch(() => undefined)
    throw e
  }
  return out
}

/** A new session saved in the library (if it's new there): a bike workout in Custom workouts, or in the plan given. */
async function keep(m: Exclude<ReturnType<typeof made>, string>, ctx: Ctx, out: Applied, plan?: string): Promise<void> {
  if (m.kind === 'bike') {
    if (!(await db().workouts.get(m.workout.id))) out.undo.push({ do: 'delete-workout', id: m.workout.id })
    await saveWorkout(plan ? { ...m.workout, folder: 'plan', planId: plan } : m.workout, ctx.ftpW)
    out.workouts.push({ id: m.workout.id, name: m.workout.name, sport: 'ride' })
  } else {
    if (!(await db().sessionWorkouts.get(m.workout.id))) out.undo.push({ do: 'delete-session-workout', id: m.workout.id })
    await saveSessionWorkout(m.workout)
    out.workouts.push({ id: m.workout.id, name: m.workout.name, sport: m.workout.sport })
  }
}

/** A session put on a day by hand (not through a plan). */
async function plan(date: DateKey, s: NewSession, ctx: Ctx, out: Applied): Promise<void> {
  if (!s.steps) {
    const durationS = (s.minutes ?? 0) * 60
    const e = await scheduleSession(date, groupOfSport(s.sport), s.name, { label: s.name, durationS, effort: s.effort, load: effortLoad(durationS, s.effort), ...(s.notes ? { notes: s.notes } : {}) })
    out.undo.push({ do: 'delete-entry', id: e.id })
    return
  }
  const m = made(s, ctx)
  if (typeof m === 'string') throw new Error(`${s.name}: ${m}`)
  await keep(m, ctx, out)
  const e = m.kind === 'bike' ? await scheduleWorkout(date, m.workout) : await planSessionWorkout(date, m.workout)
  out.undo.push({ do: 'delete-entry', id: e.id })
}

/** What a calendar entry holds for a new session: a bike workout kept in the library, a session with its steps, or a length and effort. */
async function contentOf(s: NewSession, ctx: Ctx, out: Applied): Promise<Pick<ScheduledWorkout, 'workoutId' | 'workout' | 'name' | 'sport' | 'session'>> {
  if (!s.steps) {
    const durationS = (s.minutes ?? 0) * 60
    const session: PlannedSession = { label: s.name, durationS, effort: s.effort, load: effortLoad(durationS, s.effort), ...(s.notes ? { notes: s.notes } : {}) }
    return { workoutId: null, workout: null, name: s.name, sport: groupOfSport(s.sport), session }
  }
  const m = made(s, ctx)
  if (typeof m === 'string') throw new Error(`${s.name}: ${m}`)
  await keep(m, ctx, out)
  if (m.kind === 'bike') return { workoutId: m.workout.id, workout: null, name: m.workout.name }
  return { workoutId: null, workout: null, name: m.workout.name, sport: m.workout.sport, session: plannedFrom(m.workout, ctx.thresholds) }
}

/**
 * After an entry's content changed, or it came back: a session sent to
 * intervals.icu is sent again (`resend` sends one whose copy there went with
 * it), and one that became a bike workout, which isn't sent, is taken off
 * there. Best effort, as moves are: the change here stands either way.
 */
async function follow(entryId: string, resend = false): Promise<void> {
  const e = await db().schedule.get(entryId)
  // sent to Garmin before: its watch copy follows the edit too (garmin-push.ts; the server keeps one per session)
  if (e?.garminWorkoutId) await sendToGarmin(entryId).catch(() => undefined)
  if (!e || (!e.pushedEventId && !resend)) return
  try {
    if (!isBikeWorkout(e)) await sendToIntervals(entryId)
    else if (e.pushedEventId) {
      await followPushed({ moved: [], removed: [{ eventId: e.pushedEventId }] })
      const { pushedEventId: _p, ...rest } = e
      await db().schedule.put(rest)
    }
  } catch {
    // offline, or no intervals.icu key: the next send catches up
  }
}

/** The plan item behind a calendar entry, when the entry is a plan's and the plan is on the calendar. */
async function planItemOf(id: string): Promise<{ planId: string; item: PlanItem } | null> {
  const e = await db().schedule.get(id)
  if (!e?.planId || !e.planItemId) return null
  const p = await db().plans.get(e.planId)
  const item = p?.onCalendar ? p.items.find((i) => i.id === e.planItemId) : undefined
  return item ? { planId: p!.id, item } : null
}

async function applyOp(o: Op, ctx: Ctx, out: Applied): Promise<void> {
  switch (o.op) {
    case 'create': {
      const m = made(o.session, ctx)
      if (typeof m === 'string') throw new Error(`${o.session.name}: ${m}`)
      await keep(m, ctx, out)
      if (o.date) {
        const e = m.kind === 'bike' ? await scheduleWorkout(o.date, m.workout) : await planSessionWorkout(o.date, m.workout)
        out.undo.push({ do: 'delete-entry', id: e.id })
      }
      return
    }
    case 'add-session':
      return plan(o.date, o.session, ctx, out)
    case 'schedule': {
      const session = await db().sessionWorkouts.get(o.workout.id)
      const e = session ? await planSessionWorkout(o.date, session) : await scheduleWorkout(o.date, o.workout)
      out.undo.push({ do: 'delete-entry', id: e.id })
      return
    }
    case 'move': {
      const owner = await planItemOf(o.entry.id)
      out.undo.push(owner ? { do: 'plan-item', ...owner } : { do: 'move-entry', id: o.entry.id, date: o.entry.date })
      await moveScheduled(o.entry.id, o.to)
      return
    }
    case 'remove': {
      const owner = await planItemOf(o.entry.id)
      const row = await db().schedule.get(o.entry.id)
      if (!row) throw new Error(`${o.entry.name} is no longer on the calendar.`)
      // a removed session's intervals.icu copy goes too, so the one put back is sent there again
      const { pushedEventId: _p, ...kept } = row
      const resend = !!row.pushedEventId
      out.undo.push(owner ? { do: 'plan-item', ...owner, entryId: row.id, resend } : { do: 'put-entry', entry: kept, resend })
      await removeScheduled(o.entry.id)
      return
    }
    case 'replace': {
      const owner = await planItemOf(o.entry.id)
      if (owner) {
        // a plan's session is changed in the plan, so it stays the plan's and re-lays with it
        const m = made(rideSteps(o.session), ctx)
        if (typeof m === 'string') throw new Error(`${o.session.name}: ${m}`)
        await keep(m, ctx, out, m.kind === 'bike' ? owner.planId : undefined)
        out.undo.push({ do: 'plan-item', ...owner, entryId: o.entry.id })
        const p = (await db().plans.get(owner.planId))!
        const { sport: _s, ...rest } = owner.item
        const item: PlanItem = { ...rest, workoutId: m.workout.id, ...(m.kind === 'session' ? { sport: m.workout.sport } : {}) }
        await updatePlan(owner.planId, { items: p.items.map((i) => (i.id === item.id ? item : i)) })
        // the re-lay keeps an intervals.icu copy's event; the new content goes there too
        await follow(o.entry.id)
        return
      }
      // a session planned by hand changes in place: the same entry, so an intervals.icu copy follows
      const row = await db().schedule.get(o.entry.id)
      if (!row) throw new Error(`${o.entry.name} is no longer on the calendar.`)
      // made first, so its undo (taking the new workout back out of the library) comes after the entry is put back
      const content = await contentOf(o.session, ctx, out)
      out.undo.push({ do: 'put-entry', entry: row })
      const { sport: _s, session: _x, ...kept } = row
      await db().schedule.put({ ...kept, ...content })
      await follow(row.id)
      return
    }
    case 'days-off': {
      const marks = await addMarks(o.dates.map((date) => ({ date, kind: o.kind, ...(o.note ? { note: o.note } : {}) })))
      out.undo.push({ do: 'remove-marks', ids: marks.map((m) => m.id) })
      return
    }
    case 'add-event': {
      const m = await addMark({ date: o.date, kind: 'event', name: o.name, priority: o.priority })
      out.undo.push({ do: 'remove-marks', ids: [m.id] })
      return
    }
    case 'change-event': {
      const now = await db().dayMarks.get(o.mark.id)
      if (!now) throw new Error(`${o.mark.name ?? 'The event'} is no longer on the calendar.`)
      out.undo.push({ do: 'update-mark', id: now.id, patch: { date: now.date, name: now.name, priority: now.priority } })
      await updateMark(o.mark.id, o.patch)
      return
    }
    case 'remove-mark': {
      const now = await db().dayMarks.get(o.mark.id)
      if (!now) throw new Error('That event or day off is no longer on the calendar.')
      out.undo.push({ do: 'put-mark', mark: now })
      await removeMark(o.mark.id)
      return
    }
    case 'log': {
      const a = await addManualActivity(
        { date: o.date, group: groupOfSport(o.session.sport), label: o.session.name, durationS: o.session.minutes * 60, distanceM: o.distanceM, effort: o.session.effort, notes: o.session.notes },
        ctx.now,
      )
      if (o.sets) await saveGymLog(a.id, o.sets)
      out.undo.push({ do: 'remove-activity', id: a.id })
      return
    }
    case 'thresholds': {
      if (o.ftpW !== undefined) {
        const id = await recordFtp({ date: ctx.now, ftpW: o.ftpW, source: 'manual' })
        out.undo.push({ do: 'delete-ftp', id, at: ctx.now })
      }
      if (Object.keys(o.profile).length > 0) {
        const row = await updateProfile(o.profile)
        if (row.id !== undefined) out.undo.push({ do: 'delete-profile', id: row.id, at: row.from })
      }
      return
    }
  }
}

/** Takes changes back, last first. */
export async function undoSteps(steps: readonly UndoStep[]): Promise<void> {
  const errors: string[] = []
  for (const s of [...steps].reverse()) {
    try {
      await undoStep(s)
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e))
    }
  }
  if (errors.length > 0) throw new Error(`Some of it couldn't be undone: ${errors.join(' ')}`)
}

async function undoStep(s: UndoStep): Promise<void> {
  switch (s.do) {
    case 'delete-entry':
      await removeScheduled(s.id)
      return
    case 'move-entry':
      if (await db().schedule.get(s.id)) await moveScheduled(s.id, s.date)
      return
    case 'put-entry': {
      // a copy on intervals.icu that went in the meantime (the session became a ride) is sent anew, not to its old event
      const now = await db().schedule.get(s.entry.id)
      const gone = !!s.entry.pushedEventId && !now?.pushedEventId
      const { pushedEventId: _p, ...fresh } = s.entry
      await db().schedule.put(gone ? fresh : s.entry)
      await follow(s.entry.id, !!s.resend || gone)
      return
    }
    case 'plan-item': {
      const p = await db().plans.get(s.planId)
      if (!p) return
      await updatePlan(s.planId, { items: p.items.map((i) => (i.id === s.item.id ? s.item : i)) })
      if (s.entryId) await follow(s.entryId, !!s.resend)
      return
    }
    case 'delete-workout':
      // only if nothing else uses it now
      if (!(await db().schedule.toArray()).some((e) => e.workoutId === s.id) && !(await db().plans.toArray()).some((p) => p.items.some((i) => i.workoutId === s.id))) {
        await deleteWorkout(s.id)
        // sent to Garmin from the builder since: its copy there goes with it, without holding the undo up
        void removeLibraryFromGarmin(s.id)
      }
      return
    case 'delete-session-workout':
      if (!(await db().plans.toArray()).some((p) => p.items.some((i) => i.workoutId === s.id)) && !(await db().schedule.toArray()).some((e) => e.session?.sessionWorkoutId === s.id)) {
        await deleteSessionWorkout(s.id)
        void removeLibraryFromGarmin(s.id)
      }
      return
    case 'remove-marks':
      await removeMarks(s.ids)
      return
    case 'put-mark':
      await restoreMark(s.mark)
      return
    case 'update-mark':
      if (await db().dayMarks.get(s.id)) await updateMark(s.id, s.patch)
      return
    case 'remove-activity':
      await db().activities.delete(s.id)
      await saveGymLog(s.id, null)
      return
    case 'delete-ftp':
      if (s.at === undefined) await db().ftpHistory.delete(s.id)
      else await db().ftpHistory.where('date').equals(s.at).delete()
      return
    case 'delete-profile':
      if (s.at === undefined) await db().profile.delete(s.id)
      else await db().profile.where('from').equals(s.at).delete()
      return
  }
}
