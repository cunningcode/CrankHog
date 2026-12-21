// Early warnings about training load: plain comparisons with what the rider
// has done lately, each in words that show the numbers behind it. Never a
// score or a chance of injury, which nobody can work out for one person.
//
// - A long run ahead (planned in the next week) well past the longest of the
//   last 30 days: one run that's a big step up is what runners get hurt on.
// - Running time over the last 7 days well up on the 4 weeks before.
// - Load over the last 7 days well up on the 4 weeks before while recovery
//   falls: HRV under its own normal all week, or red WHOOP recoveries.
//
// Running gets rules of its own since it's the sport that load hurts; a big
// swim or ride week shows in the third. A rider with little to compare with
// (starting out, back from a break) gets none: every week would be "up".
// Pure; days are the rider's own calendar days.
import type { HealthDay } from '../health/readiness'
import { hm } from '../health/readiness'
import { addDays, type DateKey } from '../workout/schedule'

export type LoadWarningKind = 'long-run' | 'run-volume' | 'load-recovery'

export interface LoadWarning {
  kind: LoadWarningKind
  /** One sentence with its numbers. */
  text: string
}

export interface LoadWatchInput {
  today: DateKey
  /** Runs done (never walks or hikes). */
  runs: readonly { day: DateKey; movingS: number }[]
  /** Runs planned from today on. */
  plannedRuns: readonly { day: DateKey; durationS: number; name: string }[]
  /** Load from every sport, any number of entries a day. */
  load: readonly { date: DateKey; tss: number }[]
  /** Sleep and recovery, from one source, any order. */
  health?: readonly HealthDay[]
}

/** A long run this far past the longest lately (and by at least ten minutes) is a big step. */
const LONG_RUN_STEP = 1.15
const LONG_RUN_MIN_S = 600
/** Under this, no run is a long one. */
const LONG_RUN_FLOOR_S = 45 * 60
/** A week's running this far up (and by at least half an hour). */
const RUN_WEEK_STEP = 1.3
const RUN_WEEK_MIN_S = 1800
/** A week's load this far up counts once recovery is falling too. */
const LOAD_STEP = 1.2
/** At least this much running, or load, a week before anything is compared with it, in at least 3 of the 4 weeks. */
const RUN_BASE_S = 3600
const LOAD_BASE = 100
const WEEKS_NEEDED = 3
/** WHOOP's red, and how many of the last seven mornings of it say recovery is falling. */
const RED = 34
const RED_DAYS = 3
/** Nights of HRV wanted this week, and before it for the rider's normal. */
const HRV_WEEK = 4
const HRV_BASE = 10

export function loadWarnings(i: LoadWatchInput): LoadWarning[] {
  return [longRun(i), runVolume(i), loadAndRecovery(i)].filter((w): w is LoadWarning => w !== null)
}

const pct = (now: number, before: number) => Math.round((now / before - 1) * 100)

function longRun({ today, runs, plannedRuns }: LoadWatchInput): LoadWarning | null {
  const from = addDays(today, -30)
  const longest = Math.max(0, ...runs.filter((r) => r.day >= from && r.day <= today).map((r) => r.movingS))
  if (longest < LONG_RUN_FLOOR_S) return null
  const until = addDays(today, 7)
  const next = plannedRuns
    .filter((p) => p.day >= today && p.day < until && p.durationS >= longest * LONG_RUN_STEP && p.durationS - longest >= LONG_RUN_MIN_S)
    .sort((a, b) => b.durationS - a.durationS)[0]
  return next ? { kind: 'long-run', text: `${next.name} is ${hm(next.durationS)}, ${pct(next.durationS, longest)} % past your longest run of the last 30 days (${hm(longest)}).` } : null
}

/** The last 7 days' total and the average of the 4 weeks before; null with too little before to compare with. */
function weekAgainstUsual(today: DateKey, entries: readonly { day: DateKey; v: number }[], base: number): { now: number; usual: number } | null {
  const weeks = [0, 0, 0, 0, 0]
  const starts = weeks.map((_, k) => addDays(today, -7 * (k + 1) + 1))
  for (const e of entries) {
    if (e.day > today) continue
    const k = starts.findIndex((s) => e.day >= s)
    if (k >= 0) weeks[k]! += e.v
  }
  const before = weeks.slice(1)
  const usual = before.reduce((a, b) => a + b, 0) / before.length
  return usual >= base && before.filter((w) => w > 0).length >= WEEKS_NEEDED ? { now: weeks[0]!, usual } : null
}

function runVolume({ today, runs }: LoadWatchInput): LoadWarning | null {
  const w = weekAgainstUsual(today, runs.map((r) => ({ day: r.day, v: r.movingS })), RUN_BASE_S)
  if (!w || w.now < w.usual * RUN_WEEK_STEP || w.now - w.usual < RUN_WEEK_MIN_S) return null
  return { kind: 'run-volume', text: `You’ve run ${hm(w.now)} in the last 7 days, ${pct(w.now, w.usual)} % more than your last four weeks’ ${hm(w.usual)}.` }
}

function loadAndRecovery({ today, load, health = [] }: LoadWatchInput): LoadWarning | null {
  const w = weekAgainstUsual(today, load.map((l) => ({ day: l.date, v: l.tss })), LOAD_BASE)
  if (!w || w.now < w.usual * LOAD_STEP) return null
  const falling = recoveryFalling(today, health)
  return falling ? { kind: 'load-recovery', text: `Your load is up ${pct(w.now, w.usual)} % on the last four weeks while ${falling}.` } : null
}

/** How recovery is falling, in words that follow "while"; null when it isn't, or there's too little to tell. */
function recoveryFalling(today: DateKey, health: readonly HealthDay[]): string | null {
  const week = addDays(today, -6)
  const lately = health.filter((d) => d.day >= week && d.day <= today)
  const red = lately.filter((d) => typeof d.recovery === 'number' && d.recovery < RED).length
  if (red >= RED_DAYS) return `WHOOP had you in the red on ${red} of the last 7 mornings`
  const hrv = (days: readonly HealthDay[]) => days.map((d) => d.hrv).filter((v): v is number => typeof v === 'number' && v > 0)
  const now = hrv(lately)
  const from = addDays(today, -34)
  const before = hrv(health.filter((d) => d.day >= from && d.day < week))
  if (now.length < HRV_WEEK || before.length < HRV_BASE) return null
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  const usual = mean(before)
  const sd = Math.sqrt(mean(before.map((v) => (v - usual) ** 2)))
  // the week's middle night, so one bad one never does it: half a spread down, and at least 5 %
  const middle = [...now].sort((a, b) => a - b)[Math.floor(now.length / 2)]!
  return middle < usual - sd / 2 && middle <= usual * 0.95 ? `your HRV has been around ${Math.round(middle)} ms this week, under your usual ${Math.round(usual)}` : null
}
