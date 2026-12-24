// The readiness card's one-tap swap (features/home/ReadinessCard.tsx): on a low day, today's first hard planned
// session made easier, with the rule core/health/swap.ts decides, applied and undone the way a coach card is
// (ai/coach-actions.ts). No AI is involved, so a session already done on the watch counts as done. What it did, and
// how to undo it, is kept (kv `readiness.swap`), so Undo is still there after leaving Home, but only while the session
// is as the swap left it: Undo never reverts a later edit or brings back a session deleted since.
import type { CoachAction } from '@core/coach-actions/actions'
import { hashValue } from '@core/cloud/hash'
import { easierAction, type TodaySession } from '@core/health/swap'
import type { ReadinessLevel } from '@core/health/readiness'
import { workoutStats } from '@core/workout/stats'
import { dateKey, entrySport, type ScheduledWorkout } from '@core/workout/schedule'
import { actionWorld, applyProposal, undoSteps, type Applied } from '../ai/coach-actions'
import { currentFtp, DEFAULT_FTP_W } from '../db/athlete-repo'
import { db } from '../db/db'
import { getWorkout } from '../workouts/library'

export const SWAP_KEY = 'readiness.swap'

export interface SwapOffer {
  /** The calendar entry it changes (the same entry afterwards: a plan's keeps its id through the re-lay). */
  entryId: string
  name: string
  sport: TodaySession['sport']
  action: CoachAction
}

export interface SwapDone {
  day: string
  name: string
  /** What it became, in words ("an easy spin"). */
  to: string
  undo: Applied['undo']
  /** The session as the swap left it, by id and what it holds (`swapShape`): Undo only while it still is. */
  left?: { id: string; hash: string }
}

/** Undo found the session changed or gone since the swap: it's left as it is, and the swap forgotten. */
export class SwapChanged extends Error {
  constructor() {
    super('That session was changed or removed since, so it’s left as it is.')
    this.name = 'SwapChanged'
  }
}

/**
 * What a session holds, the way an edit would change it: its day, name, sport and workout or session. Never what a send
 * to intervals.icu or Garmin writes back (their ids and hashes), so the swap's own follow-up sends don't count as edits.
 */
export const swapShape = (e: ScheduledWorkout): string =>
  hashValue({ date: e.date, name: e.name, sport: e.sport ?? null, workoutId: e.workoutId, workout: e.workout, session: e.session ?? null, planId: e.planId ?? null, planItemId: e.planItemId ?? null })

/**
 * Today's first hard planned session (in the day's own order), with what it would become; null when there's none. Never
 * one imported from intervals.icu (the next import would undo it, and coach cards refuse them) or one already done.
 */
export async function hardToday(level: ReadinessLevel, now = Date.now(), tired = false): Promise<SwapOffer | null> {
  if (level === 'ready') return null
  const today = dateKey(now)
  const world = await actionWorld(now, { garmin: true })
  const open = new Set(world.entries.filter((e) => e.date === today && !e.done && !e.fromIntervals).map((e) => e.id))
  const ftp = (await currentFtp(now))?.ftpW ?? DEFAULT_FTP_W
  const entries = (await db().schedule.where('date').equals(today).toArray()).filter((e) => open.has(e.id)).sort((a, b) => a.createdAt - b.createdAt)
  for (const e of entries) {
    const sport = entrySport(e)
    let s: TodaySession = { id: e.id, name: e.name, sport, durationS: e.session?.durationS ?? null, effort: e.session?.effort }
    if (sport === 'ride') {
      const w = e.workout ?? (e.workoutId ? await getWorkout(e.workoutId) : null)
      if (w) {
        const st = workoutStats(w, ftp)
        s = { ...s, intensity: st.if, durationS: st.durationS }
      }
    }
    const action = easierAction(s, level, tired)
    if (action) return { entryId: e.id, name: e.name, sport, action }
  }
  return null
}

/** Makes the swap and keeps how to undo it. Throws the coach card's words when it can't be done. */
export async function swapToday(offer: SwapOffer, now = Date.now()): Promise<SwapDone> {
  const done = await applyProposal({ summary: `${offer.name} made easier for today`, actions: [offer.action] }, now, { garmin: true })
  const after = await db().schedule.get(offer.entryId)
  const kept: SwapDone = {
    day: dateKey(now),
    name: offer.name,
    to: offer.action.type === 'replace' ? offer.action.name.toLowerCase() : 'an easier session',
    undo: done.undo,
    ...(after ? { left: { id: after.id, hash: swapShape(after) } } : {}),
  }
  await db().kv.put({ key: SWAP_KEY, value: kept })
  return kept
}

/** Whether the session is still as the swap left it (a swap kept without a record of that is taken as it is). */
async function stillAsLeft(v: SwapDone): Promise<boolean> {
  if (!v.left) return true
  const e = await db().schedule.get(v.left.id)
  return !!e && swapShape(e) === v.left.hash
}

/** Today's swap, if one was made and the session is still as it left it (to show Undo); a stale one is forgotten. */
export async function swapMade(now = Date.now()): Promise<SwapDone | null> {
  const v = (await db().kv.get(SWAP_KEY))?.value as SwapDone | undefined
  if (!v || v.day !== dateKey(now)) return null
  if (await stillAsLeft(v)) return v
  await db().kv.delete(SWAP_KEY)
  return null
}

/**
 * Puts today's session back. Throws SwapChanged, forgetting the swap, when the session was edited or removed since
 * (Undo would revert that edit, or bring a deleted session back); throws anything else when it can't be undone, and the
 * swap stays kept to try again.
 */
export async function undoSwap(): Promise<void> {
  const v = (await db().kv.get(SWAP_KEY))?.value as SwapDone | undefined
  if (!v) return
  if (!(await stillAsLeft(v))) {
    await db().kv.delete(SWAP_KEY)
    throw new SwapChanged()
  }
  await undoSteps(v.undo)
  await db().kv.delete(SWAP_KEY)
}

/** The day the rider said to keep the plan as it is, so the card stops offering until tomorrow. */
export const KEPT_KEY = 'readiness.kept'

export async function keepPlan(now = Date.now()): Promise<void> {
  await db().kv.put({ key: KEPT_KEY, value: dateKey(now) })
}

export async function keptToday(now = Date.now()): Promise<boolean> {
  return (await db().kv.get(KEPT_KEY))?.value === dateKey(now)
}
