// A rider's card in a crew race: what their own device puts up for the crew
// after each sync. Their line (the predicted bike split the book's odds come
// from), how training's going, and the lines before it. Never their rides,
// power, FTP or weight: what the line was worked out from goes up only as a
// fingerprint (`fed`), and only with a move of the line.
//
// The line follows everything it's worked out from: a ride that syncs
// (CrankHog's own, or one intervals.icu brings in from outdoors or another
// trainer), an FTP or weight change, the bike and drag, the race-day heat,
// and once a day what time changes (the 90 days of power it reads). The
// model's prediction is worked out again then, and the line moves when it
// comes out 10 s or more off (Ray's decision, December 2026). The AI coach
// looks once a week, on Monday, and their take rides on every line that week.
// Each bet keeps the line and odds it was taken at, so a move never changes a
// bet already made. The database holds every move to the band around its
// anchor, the line the last week's move set: a twentieth until six days on,
// then a tenth, and the first move after that is the next week's move and
// the new anchor (Monday's line, or a change on the sixth day, which then
// holds Monday's to a twentieth of it). A change to the race itself (its
// course, its kind) sets a fresh line at once.
import type { PmcRow } from '../metrics/pmc'
import { mondayOf } from '../plan-import/model'
import { addDays, dateKey, dateKeyToMs, type DateKey } from '../workout/schedule'
import type { Line } from './types'

export const RACE_CARD_VERSION = 1
/**
 * The line model (core/crew-race/predict.ts and calibrate.ts) this version sets lines with. 2: race roads, the course's
 * overhead, a training stress budget for a triathlon's pacing, an FTP checked against recent power, and the rider's own
 * past races. 3: intervals.icu's eFTP as one more estimate of that power, and a past race's own day left out of the FTP
 * it's graded with (renderer community/crew-race.ts `estimatedFtpAt`). 4: the rider's own races set the effort the line is
 * ridden at rather than stretching its time, one effort equation for every kind of race (about 68 % of FTP for a three-hour 70.3, 61 % for a seven-hour full), drafting as a share of drag, and the
 * rider's own numbers (core/crew-race/inputs.ts). 5: outdoor rides from Garmin Connect count among the rides the FTP
 * estimate and the past races read, as intervals.icu's do (core/community/activity.ts `isSyncedRide`). A line set by
 * an older model is set again at
 * once, inside the week's band, so a better model doesn't wait for Monday; an older device never sets again a newer
 * model's line, so two devices never take turns. So anything that changes a line or its tuning for the same rider and
 * race (what feeds `riderAt`, the race finder, the model) is a new model: two versions working it out differently would
 * otherwise retune each other's lines, at any distance, on every sync.
 */
export const LINE_MODEL = 5
/** How many weeks of lines the card keeps. */
export const CARD_WEEKS = 16
/** The database takes a card up to this, bytes of jsonb text (supabase/migrations/*_crew_races.sql). */
export const RACE_CARD_DB_BYTES = 16_384
/**
 * How far a line may move from its anchor (the line a week's move set) six days or more after it, and sooner (the
 * coach's take in the same week): a little under the database's 10 % and 5 %, which it holds every line to (supabase
 * save_race_card).
 */
export const WEEKLY_MOVE = 0.099
export const RETAKE_MOVE = 0.049
/** How far a line's spread may move from the anchor's within the week: a little under the database's quarter. */
export const SPREAD_MOVE = 0.24
/** A line's spread, as a share of its centre: a little inside the database's 2 % to 16 %. */
export const SPREAD_MIN = 0.021
export const SPREAD_MAX = 0.159
/** The lines the database takes, s. */
export const LINE_MIN_S = 60
export const LINE_MAX_S = 172_800
/** Six days: an anchor this old lets the line move by WEEKLY_MOVE, and the line then is the new anchor. */
export const WEEK_GAP_MS = 6 * 86_400_000
/** A change that moves the model by less than this, s, leaves the line where it is, so it doesn't flicker. */
export const LIVE_MIN_MOVE_S = 10
/**
 * How long after a line is set no change moves it: a device that hasn't synced what set it would only move it back,
 * and the device that set it already matches it. A change in that time moves it at the next sync after.
 */
export const LAG_HOLD_MS = 5 * 60_000

/** A rider's anchor as the database keeps it: the line a week's move set, s, and when, ms. */
export interface HeldLine {
  centerS: number
  sigmaS: number
  at: number
}

/** Whether two instants fall in the same Monday-to-Sunday week on this device. */
export const sameWeek = (a: number, b: number): boolean => mondayOf(dateKey(a)) === mondayOf(dateKey(b))
/** How long a take carries over to a device without AI. */
const TAKE_KEEP_MS = 14 * 86_400_000
/** The most the coach may move the model's prediction, %, and widen or narrow its spread. */
export const AI_SHIFT_MAX_PCT = 5
export const AI_SPREAD = { min: 0.8, max: 1.5 } as const
export const NOTE_MAX = 160

export type TrainingStatus = 'building' | 'on-track' | 'behind' | 'tapering' | 'fresh' | 'raced'

export const STATUS_LABEL: Record<TrainingStatus, string> = {
  building: 'Building',
  'on-track': 'On track',
  behind: 'Behind',
  tapering: 'Tapering',
  fresh: 'Fresh',
  raced: 'Raced',
}

/** The coach's view of the line, from the Monday they looked. */
export interface CoachTake {
  /** How far the coach moved the model's prediction, % (+ slower). */
  shiftPct: number
  /** What the coach did to the spread (×). */
  spread: number
  note: string | null
  coachName: string | null
  /** The coach's persona id, so a build that leaves a coach out (the iPhone's parodies) shows "Their coach" instead. */
  coachId: string | null
  at: number
}

export interface RaceLine {
  centerS: number
  sigmaS: number
  note: string | null
  coachName: string | null
  coachId: string | null
  /** When it was set, ms. */
  at: number
  /** The line as last week left it, s (null for none): how far it has moved this week. */
  prevS: number | null
  /** Set again because the races tuning it changed: any distance from the last, without waiting for Monday. */
  retuned?: boolean
}

export interface RaceCard {
  v: typeof RACE_CARD_VERSION
  at: number
  line: RaceLine | null
  /** The line each week, by the week's Monday, oldest first. */
  weeks: { week: DateKey; s: number }[]
  status: TrainingStatus | null
  /** The coach's last look. */
  coach: CoachTake | null
  /** What the line was set against (the race as it was then): a change to the race sets a fresh line. */
  basis: string | null
  /** The line model that set it (LINE_MODEL); cards from before it say none, and count as model 1. */
  model?: number
  /** Which of the rider's past races tuned the line (calibrate.ts `tuningKey`); cards from before it say none. */
  tuned?: string | null
  /** When a retune last recalculated the weeks before it, ms: the chart's earlier lines are the model's with what's known now. */
  rebuiltAt?: number
  /**
   * How many past races' ride summaries (pace.ts) the device that set the line held, when it rode on the rider's past
   * race pace, and its fingerprint without them (`tunedBase`): a device with everything else the same but fewer
   * summaries (ones that haven't synced to it yet) leaves the line alone for a while (`pacesHeld`).
   */
  paces?: number
  tunedBase?: string
  /**
   * A fingerprint of what the line was worked out from, besides the race and what tunes it (renderer `lineFeed`): a
   * device whose own differs works it out again (`followDue`). Changed only when the line moves; cards from before it
   * say none.
   */
  fed?: string
  /**
   * The first week the chart's weeks before the rider's first line were filled from (`earlierWeeks`): a rider who joins
   * late still shows how their training moved the line. Cards from before it say none, and are filled once.
   */
  filledFrom?: DateKey
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

/** How training's going, from the fitness chart (CTL, ATL, TSB) up to today, with the race `days` away. */
export function trainingStatus(pmc: readonly PmcRow[], days: number): TrainingStatus | null {
  if (days < 0) return 'raced'
  const now = pmc.at(-1)
  if (!now) return null
  const then = pmc.at(-29) ?? pmc[0]!
  const week = pmc.at(-8) ?? pmc[0]!
  const rampPerWeek = (now.ctl - then.ctl) / 4
  if (days <= 3 && now.tsb >= 0) return 'fresh'
  // fatigue coming down ahead of the race while fitness holds
  if (days <= 21 && now.atl < week.atl - 3 && now.ctl >= week.ctl - 3) return 'tapering'
  if (rampPerWeek >= 2.5) return 'building'
  if (rampPerWeek >= -1) return 'on-track'
  return 'behind'
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const str = (x: unknown, max: number): string | null => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null)

/** A note cut to the card's length at a word, with an ellipsis when it was cut. */
export function clipNote(note: string, max = NOTE_MAX): string {
  const t = note.trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`
}

/** The coach's take as a card carries it, with anything out of shape dropped. */
function readTake(x: unknown): CoachTake | null {
  if (!x || typeof x !== 'object') return null
  const c = x as Record<string, unknown>
  const shiftPct = num(c.shiftPct)
  const spread = num(c.spread)
  if (shiftPct === null || spread === null) return null
  const note = str(c.note, NOTE_MAX * 2)
  return { ...boundTake({ shiftPct, spread }), note: note ? clipNote(note) : null, coachName: str(c.coachName, 60), coachId: str(c.coachId, 80), at: num(c.at) ?? 0 }
}

/** A card read back from the database, or null. */
export function readRaceCard(raw: unknown): RaceCard | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<RaceCard> & { line?: Partial<RaceLine> | null }
  if (c.v !== RACE_CARD_VERSION) return null
  const l = c.line
  const center = num(l?.centerS)
  const sigma = num(l?.sigmaS)
  const line: RaceLine | null =
    l && center !== null && sigma !== null && center > 0 && sigma > 0
      ? {
          centerS: center,
          sigmaS: sigma,
          note: typeof l.note === 'string' && l.note.trim() ? clipNote(l.note) : null,
          coachName: str(l.coachName, 60),
          coachId: str(l.coachId, 80),
          at: num(l.at) ?? 0,
          prevS: num(l.prevS),
          ...(l.retuned === true ? { retuned: true } : {}),
        }
      : null
  const weeks = Array.isArray(c.weeks) ? c.weeks.filter((w) => w && typeof w.week === 'string' && typeof w.s === 'number').slice(-CARD_WEEKS) : []
  return {
    v: RACE_CARD_VERSION,
    at: num(c.at) ?? 0,
    line,
    weeks,
    status: typeof c.status === 'string' && c.status in STATUS_LABEL ? c.status : null,
    coach: readTake(c.coach),
    basis: typeof c.basis === 'string' ? c.basis : null,
    model: num(c.model) ?? 1,
    tuned: str(c.tuned, 40),
    ...(num(c.rebuiltAt) !== null ? { rebuiltAt: num(c.rebuiltAt)! } : {}),
    ...(typeof c.filledFrom === 'string' && DAY_KEY.test(c.filledFrom) ? { filledFrom: c.filledFrom } : {}),
    ...(num(c.paces) !== null && num(c.paces)! > 0 ? { paces: Math.round(num(c.paces)!) } : {}),
    ...(str(c.tunedBase, 40) ? { tunedBase: str(c.tunedBase, 40)! } : {}),
    ...(str(c.fed, 40) ? { fed: str(c.fed, 40)! } : {}),
  }
}

/** How long a device leaves a line set from summaries it hasn't got: they sync in minutes, so one never coming can't freeze it. */
export const PACES_WAIT_MS = 86_400_000

/**
 * A line on past race pace set by a device that held more ride summaries than this one, with everything else the
 * same (`tunedBase`): this device is waiting for them to sync, so it leaves the line to that device, for a day after
 * it was last set at most. Never when this device's line isn't on race pace (`own` null), or anything else differs (a
 * race turned off, a number set): then this device's line is the rider's choice, and goes up.
 */
export function pacesHeld(card: RaceCard | null, own: { base: string; paces: number } | null, now: number): boolean {
  if (!card?.paces || !card.tunedBase || !own) return false
  return card.tunedBase === own.base && card.paces > own.paces && now - card.at < PACES_WAIT_MS
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

/** The coach's numbers kept inside their bounds. */
export function boundTake(t: { shiftPct: number; spread: number }): { shiftPct: number; spread: number } {
  return { shiftPct: clamp(Number.isFinite(t.shiftPct) ? t.shiftPct : 0, -AI_SHIFT_MAX_PCT, AI_SHIFT_MAX_PCT), spread: clamp(Number.isFinite(t.spread) ? t.spread : 1, AI_SPREAD.min, AI_SPREAD.max) }
}

/**
 * Whether the line is set afresh now, with this week's coach's take: none yet, a new week since it was set, a changed
 * race, or a line an older model set. Between those, any change in what it's worked out from moves it (`followDue`).
 */
export function lineDue(card: RaceCard | null, now: number, basis: string): boolean {
  if (!card?.line) return true
  if (card.basis !== basis) return true
  if ((card.model ?? 1) < LINE_MODEL) return true
  return mondayOf(dateKey(now)) !== mondayOf(dateKey(card.line.at))
}

/**
 * Whether what this device would work the line out from (`fed`, renderer `lineFeed`) differs from what it was set
 * from: then the model is worked out again and the line follows it, inside the band around its anchor. Never in the
 * first `LAG_HOLD_MS` after the line was set (its own time, so a save of the training word alone doesn't push that
 * out). A card from before `fed` is worked out again once.
 */
export function followDue(card: RaceCard | null, fed: string | null, now: number): boolean {
  return !!card?.line && fed !== null && card.fed !== fed && now - card.line.at >= LAG_HOLD_MS
}

/**
 * Whether the line is set again at once, any distance from the last, because the past races tuning it changed
 * (`tuned`, calibrate.ts `tuningKey`): a rider connecting intervals.icu, adding a race or turning one off. A card from
 * before tuning says none, so its line is set again too. The database takes it through retune_race_line.
 */
export function retuneDue(card: RaceCard | null, basis: string, tuned: string): boolean {
  return !!card?.line && card.basis === basis && (card.tuned ?? null) !== tuned
}

/** Whether this week's line went up without a take from this week's coach: a device with AI may still give one. */
export function takeDue(card: RaceCard | null, now: number): boolean {
  const l = card?.line
  if (!l) return false
  const week = mondayOf(dateKey(now))
  return mondayOf(dateKey(l.at)) === week && (!card.coach || mondayOf(dateKey(card.coach.at)) !== week)
}

/**
 * The card after this sync. When the line is due (`lineDue`), a new line from the model's prediction with the coach's
 * take, noting the line before it and this week's value; after a change in what it's worked out from (`follow`), the
 * same, with the coach's take as the week has it, unless the line would move by less than `LIVE_MIN_MOVE_S` (then the
 * card keeps the `fed` it had); otherwise the line stays as it is and only the training word changes. No
 * prediction (no course yet) drops the line.
 *
 * `coach` is this device's take; a device without AI passes null and keeps the last take there was (an iPhone
 * syncing first on a Monday doesn't wipe the Mac's coach). With no prediction, the last line on the same race holds. `retake` replaces this week's line with one that has this
 * device's take, keeping the line before it: a device with AI coming in after one without.
 */
export function nextRaceCard(
  prev: RaceCard | null,
  model: { seconds: number; sigmaS: number } | null,
  status: TrainingStatus | null,
  coach: CoachTake | null,
  at: {
    today: DateKey
    now: number
    basis: string
    retake?: boolean
    /** The database's record of this rider's anchor on this race as it is now (it outlasts a card with no line, and leaving), which the next line is held to. */
    last?: HeldLine | null
    /** Hold to the in-week band whatever the clocks say (after the database refused a week's move, a device clock being fast). */
    tight?: boolean
    /** Which past races tune the line now (calibrate.ts `tuningKey`), kept on the card. */
    tuned?: string
    /** Set the line again from the model at once and at any distance: the races tuning it changed (`retuneDue`). */
    retune?: boolean
    /**
     * On a retune, the model's line for each earlier week the device could ride again (the rider as they were that
     * Monday, tuned as now), s, by week; a week left out is scaled as the line is.
     */
    history?: Readonly<Record<DateKey, number | null>>
    /** The rider turned off the coach moving their line: the take's note and spread stand, its move is none. */
    noShift?: boolean
    /** How many past races' ride summaries this device holds, and its fingerprint without them (`RaceCard.paces`, `tunedBase`), when the line rides on their pace. */
    paces?: number
    tunedBase?: string
    /** What the line is worked out from changed (`followDue`): the line follows the model now. */
    follow?: boolean
    /** What this device works the line out from (`RaceCard.fed`). */
    fed?: string
  },
): RaceCard {
  const hold = (): RaceCard =>
    prev?.line && prev.basis === at.basis
      ? { ...prev, at: at.now, status }
      : { v: RACE_CARD_VERSION, at: at.now, line: null, weeks: prev?.weeks ?? [], status, coach: prev?.coach ?? null, basis: at.basis }
  // no prediction now (the FTP or weight gone from this device): the last line on the same race holds, as it does
  // all week (the database keeps a rider with bets on them in the book); none to hold, or the race changed: no line
  if (!model) return hold()
  const retake = !!(at.retake && coach && prev?.line && prev.basis === at.basis && takeDue(prev, at.now))
  const retune = !!(at.retune && prev?.line && prev.basis === at.basis)
  const due = !prev?.line || retake || retune || lineDue(prev, at.now, at.basis)
  const fed = at.fed ?? prev?.fed
  const withFed = fed !== undefined ? { fed } : {}
  if (!due && !at.follow) return { ...prev!, at: at.now, status }
  // a take carries over from a device with AI for two weeks at most: after that the line goes on the model alone
  const kept = prev?.coach && at.now - prev.coach.at <= TAKE_KEEP_MS ? prev.coach : null
  const taken = coach ?? kept
  const used = taken && at.noShift ? { ...taken, shiftPct: 0 } : taken
  const take = used ? boundTake(used) : { shiftPct: 0, spread: 1 }
  // on the same race a line moves from its anchor by a tenth at most six days or more after the anchor was set, by
  // the coach's take before then, its spread by a quarter (the database holds it to that, from its own record:
  // supabase/migrations/*_crew_race_fixes.sql save_race_card); in whole seconds inside the bounds, so rounding never
  // takes it past them
  // a retune isn't held to anything: it's the new anchor
  const held = retune ? null : (at.last ?? (prev?.line && prev.basis === at.basis ? { centerS: prev.line.centerS, sigmaS: prev.line.sigmaS, at: prev.line.at } : null))
  const weekly = !!held && !at.tight && at.now - held.at >= WEEK_GAP_MS
  const most = weekly ? WEEKLY_MOVE : RETAKE_MOVE
  const target = Math.round(model.seconds * (1 + take.shiftPct / 100))
  const centerS = held === null ? target : clamp(target, Math.ceil(held.centerS * (1 - most)), Math.floor(held.centerS * (1 + most)))
  // a line the database wouldn't take (a course a few hundred metres long) isn't put up: the last one holds
  if (!(centerS >= LINE_MIN_S && centerS <= LINE_MAX_S)) return hold()
  const spread = model.sigmaS * take.spread
  const inWeek = held && !weekly ? clamp(spread, held.sigmaS * (1 - SPREAD_MOVE), held.sigmaS * (1 + SPREAD_MOVE)) : spread
  const sigmaS = Math.max(1, Math.round(clamp(inWeek, centerS * SPREAD_MIN, centerS * SPREAD_MAX)))
  // a change that hardly moves the model leaves the line (and its spread) as it is, and what it was worked out from: a
  // card never says something changed without its line moving (the device keeps that to itself, renderer `workedOut`)
  if (!due && Math.abs(centerS - prev!.line!.centerS) < LIVE_MIN_MOVE_S) return { ...prev!, at: at.now, status }
  const week = mondayOf(at.today)
  // a retune recalculates the weeks before it with what's known now (`history`, the coach's take as now; a week the
  // device couldn't ride again scaled as the line is), so the chart shows the training rather than the correction
  const scale = retune && prev?.line ? centerS / prev.line.centerS : 1
  const before = (prev?.weeks ?? [])
    .filter((w) => w.week !== week)
    .map((w) => {
      if (!retune) return w
      const h = at.history?.[w.week]
      return { week: w.week, s: h != null && h > 0 ? Math.round(h * (1 + take.shiftPct / 100)) : Math.round(w.s * scale) }
    })
  const weeks = [...before, { week, s: centerS }].sort((a, b) => a.week.localeCompare(b.week)).slice(-CARD_WEEKS)
  // how far it has moved this week: from the line last week left. A line already set this week (a change's move, a
  // retake) carries the week's start along; the week's first line moved from the last one; a retune moved from last
  // week's line as it's recalculated (none: no move to show)
  const lastWeek = before.filter((w) => w.week < week).sort((a, b) => a.week.localeCompare(b.week)).at(-1)
  const prevS = retune ? (lastWeek?.s ?? null) : prev?.line && sameWeek(prev.line.at, at.now) ? prev.line.prevS : (prev?.line?.centerS ?? null)
  return {
    v: RACE_CARD_VERSION,
    at: at.now,
    line: { centerS, sigmaS, note: used?.note ?? null, coachName: used?.coachName ?? null, coachId: used?.coachId ?? null, at: at.now, prevS, ...(retune ? { retuned: true } : {}) },
    weeks,
    status,
    coach: used,
    basis: at.basis,
    model: LINE_MODEL,
    tuned: at.tuned ?? prev?.tuned ?? null,
    ...(retune ? { rebuiltAt: at.now } : prev?.rebuiltAt !== undefined ? { rebuiltAt: prev.rebuiltAt } : {}),
    ...(prev?.filledFrom !== undefined ? { filledFrom: prev.filledFrom } : {}),
    ...(at.paces ? { paces: at.paces, ...(at.tunedBase ? { tunedBase: at.tunedBase } : {}) } : {}),
    ...withFed,
  }
}

/** How many weeks Road to race day shows: the twelve up to the race, or up to this week while it's further off (crew_race_hours). */
export const CHART_WEEKS = 12

/**
 * The chart's first week as this device's Monday, a week early: the hours are UTC weeks, and a device's Monday can
 * start a few hours either side of UTC's.
 */
export const chartFrom = (raceOn: DateKey, today: DateKey): DateKey => addDays(mondayOf(raceOn < today ? raceOn : today), -7 * CHART_WEEKS)

/**
 * The chart's weeks before the rider's first line, for the device to ride again (the rider as they were each Monday,
 * tuned as now) so a rider who joins late still shows how their training moved the line; null when there are none, or
 * they were filled from this far back already.
 */
export function earlierWeeks(card: RaceCard | null, raceOn: DateKey, today: DateKey): { from: DateKey; weeks: DateKey[] } | null {
  if (!card?.line) return null
  const from = chartFrom(raceOn, today)
  if (card.filledFrom !== undefined && card.filledFrom <= from) return null
  const first = card.weeks.reduce((m, w) => (w.week < m ? w.week : m), mondayOf(today))
  const weeks: DateKey[] = []
  for (let w = from; w < first; w = addDays(w, 7)) weeks.push(w)
  return weeks.length > 0 ? { from, weeks } : null
}

/**
 * The card with the weeks before its first line filled in (`earlierWeeks`), each the model's line for that Monday with
 * the coach's take as the line has it, so joining shows no step of its own; a week the device couldn't ride (no FTP or
 * weight in CrankHog then) stays empty rather than guessed. The line itself and how far it last moved stay as they are.
 */
export function withEarlierWeeks(card: RaceCard, history: Readonly<Record<DateKey, number | null>>, from: DateKey): RaceCard {
  const shift = 1 + (card.coach?.shiftPct ?? 0) / 100
  const first = card.weeks.reduce<DateKey | null>((m, w) => (m === null || w.week < m ? w.week : m), null)
  const added = Object.entries(history)
    .filter((e): e is [DateKey, number] => e[1] != null && e[1] > 0 && e[0] >= from && (first === null || e[0] < first))
    .map(([week, s]) => ({ week, s: Math.round(s * shift) }))
  const weeks = [...added, ...card.weeks].sort((a, b) => a.week.localeCompare(b.week)).slice(-CARD_WEEKS)
  return { ...card, weeks, filledFrom: from }
}

/** How far the line has moved this week, s (negative is faster), or null for a first line. */
export function lineMove(card: RaceCard | null): number | null {
  const l = card?.line
  return l && l.prevS !== null ? l.centerS - l.prevS : null
}

/**
 * What the wire says about a rider's line set within `withinMs`: a retune (a correction of the model, not a move the
 * rider made, so no move is given; `toRaces` when past races of theirs tune it, else it was only worked out again on
 * a newer model), this week's move when it's 5 s or more, or nothing.
 */
export function lineNews(card: RaceCard | null, now: number, withinMs: number): { retuned: true; toRaces: boolean; centerS: number } | { retuned: false; centerS: number; move: number } | null {
  const line = card?.line
  if (!line || now - line.at > withinMs) return null
  if (line.retuned) return { retuned: true, toRaces: !!card.tuned && card.tuned !== 'none', centerS: line.centerS }
  const move = lineMove(card)
  return move === null || Math.abs(move) < 5 ? null : { retuned: false, centerS: line.centerS, move }
}

/** The line as it was before its last move, for the odds it had then; null for a first line. */
export function previousLine(userId: string, card: RaceCard | null): Line | null {
  const l = card?.line
  return l && l.prevS !== null ? { userId, centerS: l.prevS, sigmaS: l.sigmaS } : null
}

/** The book's line from a rider's card, or null when they aren't in the book. */
export function lineOf(userId: string, card: RaceCard | null): Line | null {
  return card?.line ? { userId, centerS: card.line.centerS, sigmaS: card.line.sigmaS } : null
}

/** Whole weeks from today to the race, never negative. */
export const weeksOut = (today: DateKey, raceOn: DateKey): number => Math.max(0, Math.floor((dateKeyToMs(raceOn) - dateKeyToMs(today)) / (7 * 86_400_000)))

/** Days from today to the race (negative once it's gone). */
export const daysOut = (today: DateKey, raceOn: DateKey): number => Math.round((dateKeyToMs(raceOn) - dateKeyToMs(today)) / 86_400_000)

/** When results are due: a week after the race. A rider with no result by then counts as not starting. */
export const resultsDueAt = (raceOn: DateKey): number => dateKeyToMs(addDays(raceOn, 8))

/** When the database calls a race's results final for Hogbucks (race day + 8, a UTC date, as SQL's `race_on + 8`). */
export const resultsFinalUtcAt = (raceOn: DateKey): number => Date.parse(`${addDays(raceOn, 8)}T00:00:00Z`)
