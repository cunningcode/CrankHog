// A training plan's blocks (Base, Build, Taper) and its volume week by week,
// for the Calendar's plan overview. A plan carries the blocks it was written
// with, or the ones the rider set. A plan with none gets them worked out from
// its own shape: a lighter week closes a block, and the weeks that ease off
// before the race are the taper. Weeks run Monday to Sunday.
import { DISCIPLINES, type Discipline } from '../sport/discipline'
import { weekdayOf } from './plan'
import { addDays, type DateKey } from './schedule'

/** A block runs from its Monday to the next block's. */
export interface PlanBlock {
  name: string
  start: DateKey
}

export type PlanPhase = 'base' | 'build' | 'specialty' | 'peak' | 'taper' | 'recovery'

const PHASE_NAME: Record<PlanPhase, string> = { base: 'Base', build: 'Build', specialty: 'Specialty', peak: 'Peak', taper: 'Taper', recovery: 'Recovery' }

export const BLOCK_NAME_MAX = 40
export const MAX_BLOCKS = 30

const mondayOf = (d: DateKey): DateKey => addDays(d, -weekdayOf(d))

/** Names used more than once get a number: Base 1, Base 2. */
function numbered(blocks: readonly PlanBlock[]): PlanBlock[] {
  const total = new Map<string, number>()
  for (const b of blocks) total.set(b.name, (total.get(b.name) ?? 0) + 1)
  const seen = new Map<string, number>()
  return blocks.map((b) => {
    if (total.get(b.name) === 1) return b
    const n = (seen.get(b.name) ?? 0) + 1
    seen.set(b.name, n)
    return { ...b, name: `${b.name} ${n}` }
  })
}

/** Blocks in order, one a Monday, with their names tidied: what a plan keeps, whoever wrote them. */
export function tidyBlocks(blocks: readonly PlanBlock[]): PlanBlock[] {
  const byStart = new Map<DateKey, PlanBlock>()
  for (const b of blocks) {
    const name = b.name.replace(/\s+/g, ' ').trim().slice(0, BLOCK_NAME_MAX)
    if (name) byStart.set(mondayOf(b.start), { name, start: mondayOf(b.start) })
  }
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start)).slice(0, MAX_BLOCKS)
}

/**
 * Blocks from the phase each week was written for. A recovery week belongs to
 * the block it closes, and the week after it starts the next one, so three
 * weeks and a recovery week of base, twice over, are Base 1 and Base 2.
 */
export function blocksFromPhases(start: DateKey, phases: readonly PlanPhase[]): PlanBlock[] {
  const out: PlanBlock[] = []
  let current: PlanPhase | null = null
  let closed = false
  phases.forEach((phase, i) => {
    if (phase === 'recovery') {
      closed = current !== null
      if (current === null) {
        out.push({ name: PHASE_NAME.recovery, start: addDays(mondayOf(start), 7 * i) })
        current = 'recovery'
        closed = true
      }
      return
    }
    if (phase !== current || closed) out.push({ name: PHASE_NAME[phase], start: addDays(mondayOf(start), 7 * i) })
    current = phase
    closed = false
  })
  return numbered(out)
}

/** A week this much under the weeks before it is a lighter one. */
const LIGHT = 0.8
/** The shortest block worth naming. */
const MIN_BLOCK_WEEKS = 3
const MAX_TAPER_WEEKS = 3

/** Blocks for a plan that names none, from how much each week asks for. `race`: the plan ends in one, so it may taper. */
export function deriveBlocks(weeks: readonly { start: DateKey; plannedS: number }[], race: boolean): PlanBlock[] {
  if (weeks.length === 0) return []
  const n = weeks.length
  const at = (i: number) => weeks[i]!.plannedS
  let taperAt = n
  if (race) {
    // back from the race while each week is well under the plan's biggest of the six before the taper could start
    const peak = Math.max(...weeks.slice(Math.max(0, n - 6 - MAX_TAPER_WEEKS)).map((w) => w.plannedS))
    while (taperAt > 1 && n - taperAt < MAX_TAPER_WEEKS && at(taperAt - 1) < peak * LIGHT) taperAt--
  }
  const starts = [0]
  for (let i = 1; i < taperAt - 1; i++) {
    const from = starts.at(-1)!
    if (i - from + 1 < MIN_BLOCK_WEEKS) continue
    const before = weeks.slice(Math.max(from, i - 3), i).map((w) => w.plannedS)
    const usual = before.reduce((s, x) => s + x, 0) / before.length
    // the lighter week closes its block once the next week picks up again
    if (usual > 0 && at(i) < usual * LIGHT && at(i + 1) > at(i) && taperAt - (i + 1) >= 2) starts.push(i + 1)
  }
  const blocks = starts.map((i, k) => ({ name: `Block ${k + 1}`, start: weeks[i]!.start }))
  if (taperAt < n) blocks.push({ name: 'Taper', start: weeks[taperAt]!.start })
  return blocks
}

export type DisciplineSeconds = Record<Discipline, number>

export interface PlanWeek {
  start: DateKey
  end: DateKey
  /** Time planned for the week, done or not. */
  planned: DisciplineSeconds
  done: DisciplineSeconds
  /** Planned for today or later and not done yet. */
  ahead: DisciplineSeconds
  plannedS: number
  doneS: number
  aheadS: number
  /** Sessions planned with nothing to say how long they are: in no bar, so they're counted. */
  untimed: number
}

export interface PlanWeeksInput {
  today: DateKey
  planned: readonly { date: DateKey; durationS: number | null; done: boolean; discipline: Discipline }[]
  done: readonly { date: DateKey; movingS: number; discipline: Discipline }[]
}

const zero = (): DisciplineSeconds => ({ ride: 0, run: 0, swim: 0, strength: 0, other: 0 })
export const sumSeconds = (d: DisciplineSeconds): number => DISCIPLINES.reduce((s, k) => s + d[k], 0)

/** Every week from the one `from` is in to the one `to` is in, empty ones too. */
export function planWeeks(from: DateKey, to: DateKey, input: PlanWeeksInput): PlanWeek[] {
  const weeks: PlanWeek[] = []
  const byStart = new Map<DateKey, PlanWeek>()
  for (let start = mondayOf(from); start <= to; start = addDays(start, 7)) {
    const w: PlanWeek = { start, end: addDays(start, 6), planned: zero(), done: zero(), ahead: zero(), plannedS: 0, doneS: 0, aheadS: 0, untimed: 0 }
    weeks.push(w)
    byStart.set(start, w)
  }
  for (const p of input.planned) {
    const w = byStart.get(mondayOf(p.date))
    if (!w) continue
    if (!p.durationS) {
      w.untimed++
      continue
    }
    w.planned[p.discipline] += p.durationS
    if (!p.done && p.date >= input.today) w.ahead[p.discipline] += p.durationS
  }
  for (const d of input.done) {
    const w = byStart.get(mondayOf(d.date))
    if (w) w.done[d.discipline] += d.movingS
  }
  for (const w of weeks) {
    w.plannedS = sumSeconds(w.planned)
    w.doneS = sumSeconds(w.done)
    w.aheadS = sumSeconds(w.ahead)
  }
  return weeks
}

export interface BlockWeeks extends PlanBlock {
  weeks: PlanWeek[]
  /** The plan's number for the block's first week, from 1. */
  firstWeek: number
  planned: DisciplineSeconds
  done: DisciplineSeconds
  plannedS: number
  doneS: number
}

/** The weeks under their blocks. Weeks before the first block's start go with it; a block with no weeks left is dropped. */
export function groupWeeks(weeks: readonly PlanWeek[], blocks: readonly PlanBlock[]): BlockWeeks[] {
  const out: BlockWeeks[] = []
  let last: PlanBlock | null = null
  weeks.forEach((w, i) => {
    const block = blocks.findLast((b) => b.start <= w.start) ?? blocks[0] ?? { name: 'Plan', start: w.start }
    if (block !== last) {
      out.push({ name: block.name, start: w.start, weeks: [], firstWeek: i + 1, planned: zero(), done: zero(), plannedS: 0, doneS: 0 })
      last = block
    }
    const g = out.at(-1)!
    g.weeks.push(w)
    for (const d of DISCIPLINES) {
      g.planned[d] += w.planned[d]
      g.done[d] += w.done[d]
    }
    g.plannedS += w.plannedS
    g.doneS += w.doneS
  })
  return out
}
