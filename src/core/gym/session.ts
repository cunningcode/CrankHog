// A gym session as it's done. It starts from a session in the library (its
// steps written out as sets to tick off) or from nothing, takes what the rider
// types, ticks or says, and ends as a log (model.ts). What they changed on the
// way can go back into the routine, which stays an ordinary session file.
import { draftText, type DraftSection, type DraftStep, type WeightUnit } from '../multisport/draft'
import type { SessionSection } from '../multisport/model'
import { matchExercise, type SessionKind } from '../workout/exercises'
import { countText, weightText, weightValue, type GymExercise, type GymLog, type GymSet, type SetNumbers } from './model'

export interface LiveSet extends GymSet {
  done: boolean
}
export interface LiveExercise extends Omit<GymExercise, 'sets'> {
  sets: LiveSet[]
}

const numbersOf = (s: SetNumbers): SetNumbers => ({
  ...(s.reps !== undefined ? { reps: s.reps } : {}),
  ...(s.durationS !== undefined ? { durationS: s.durationS } : {}),
  ...(s.distanceM !== undefined ? { distanceM: s.distanceM } : {}),
  ...(s.weightKg !== undefined ? { weightKg: s.weightKg } : {}),
})

/** What a step's words name, and what's left of them. */
function named(note: string | undefined, title: string | undefined): { name: string; note?: string } {
  const find = (words: string | undefined) => matchExercise(words, 'gym') ?? matchExercise(words, 'mat')
  const own = find(note)
  if (own) return { name: own.exercise.label, ...(own.rest ? { note: own.rest } : {}) }
  // "Back squat 3x" over "- 8 reps slow": the title names it, and the step's words are how to do it
  const head = find(title)
  if (head) return { name: head.exercise.label, ...(note ? { note } : {}) }
  return { name: (note || title || 'Exercise').slice(0, 80) }
}

/** A session's steps as sets to do, one exercise after another; a repeat of several exercises is done in turn. */
export function setsToDo(sections: readonly SessionSection[]): LiveExercise[] {
  const out: LiveExercise[] = []
  let turns = 0
  for (const section of sections) {
    const steps = section.steps
    const here: LiveExercise[] = []
    for (let round = 0; round < section.repeat; round++) {
      let last: LiveSet | null = null
      let at = -1
      for (const st of steps) {
        if (st.rest) {
          if (last && st.durationS) last.restS = st.durationS
          continue
        }
        const n = named(st.note, section.title)
        const target = numbersOf({ reps: st.reps, durationS: st.durationS, distanceM: st.distanceM !== undefined ? Math.round(st.distanceM) : undefined, weightKg: st.weightKg })
        const set: LiveSet = { ...target, target, done: false }
        // the same exercise again in the round (written out, or a heavier set after) is the same exercise's next set
        let e = here.find((x) => x.name === n.name)
        if (!e) {
          e = { ...n, sets: [] }
          here.push(e)
        }
        e.sets.push(set)
        last = set
        at++
      }
      if (at < 0) break
    }
    if (here.length > 1 && section.repeat > 1) {
      turns++
      for (const e of here) e.together = turns
    }
    for (const e of here) {
      // sets written out in sections of their own ("Back squat" at 60, then at 80) carry on the exercise before
      // the odd set left over after a superset's rounds is still that exercise's
      const turn = out.at(-1)?.together
      const before = turn === undefined ? out.at(-1) : out.findLast((x) => x.together === turn && x.name === e.name)
      if (before && before.name === e.name && e.together === undefined) before.sets.push(...e.sets)
      else out.push(e)
    }
  }
  return out
}

/** The log of what was done. Planned sets not done are kept as skipped; empty ones the rider added are dropped. Null when nothing was done. */
export function logOf(exercises: readonly LiveExercise[], routine?: GymLog['routine']): GymLog | null {
  if (!exercises.some((e) => e.sets.some((s) => s.done))) return null
  const kept = exercises
    .map((e): GymExercise => {
      const sets = e.sets.flatMap(({ done, ...s }): GymSet[] => {
        if (done) return [s]
        return s.target ? [{ target: s.target, ...(s.kind ? { kind: s.kind } : {}), skipped: true }] : []
      })
      return { ...e, sets }
    })
    .filter((e) => e.sets.length > 0)
  return { exercises: kept, ...(routine ? { routine } : {}) }
}

/** A log opened again to change it: its done sets ticked. */
export const reopen = (log: GymLog): LiveExercise[] => log.exercises.map((e) => ({ ...e, sets: e.sets.map(({ skipped, ...s }) => ({ ...(skipped ? { ...s.target } : {}), ...s, done: !skipped })) }))

// ---- back into the routine --------------------------------------------------

/**
 * What a set says the routine should be from now on: the weight that was
 * lifted, and the reps planned unless they did more. A set cut short isn't a
 * change of plan, and neither is one skipped.
 */
function routineSet(s: LiveSet): SetNumbers & { restS?: number } {
  const t = s.target
  const rest = s.restS ? { restS: s.restS } : {}
  if (!t) return { ...numbersOf(s), ...rest }
  if (!s.done) return { ...t, ...rest }
  const more = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.max(a, b))
  // counted another way than planned (a time in place of reps): as it was done
  if ((t.reps !== undefined && s.reps === undefined) || (t.durationS !== undefined && s.durationS === undefined) || (t.distanceM !== undefined && s.distanceM === undefined)) return { ...numbersOf(s), ...rest }
  return { ...numbersOf({ reps: more(t.reps, s.reps), durationS: more(t.durationS, s.durationS), distanceM: more(t.distanceM, s.distanceM), weightKg: s.weightKg }), ...rest }
}

const draftStep = (name: string, note: string | undefined, s: SetNumbers, unit: WeightUnit): DraftStep => {
  const base = { target: 'none' as const, value: '', rest: false, note: [name, note].filter(Boolean).join(' '), ...(s.weightKg !== undefined ? { weight: String(weightValue(s.weightKg, unit)), weightUnit: unit } : {}) }
  if (s.reps !== undefined) return { ...base, amount: String(Math.max(1, s.reps)), unit: 'reps' }
  if (s.distanceM !== undefined) return { ...base, amount: String(s.distanceM), unit: 'mtr' }
  const t = s.durationS ?? 30
  return t % 60 === 0 ? { ...base, amount: String(t / 60), unit: 'min' } : { ...base, amount: String(t), unit: 'sec' }
}
const draftRest = (s: number): DraftStep => ({ amount: s % 60 === 0 ? String(s / 60) : String(s), unit: s % 60 === 0 ? 'min' : 'sec', target: 'none', value: '', rest: true, note: '' })

/** The exercises as a session's sections: sets alike as a repeat, and exercises done in turn as one repeat of them all. */
export function routineSections(exercises: readonly LiveExercise[], unit: WeightUnit): DraftSection[] {
  const groups: LiveExercise[][] = []
  for (const e of exercises) {
    if (e.sets.length === 0) continue
    const last = groups.at(-1)
    if (last && e.together !== undefined && last[0]!.together === e.together) last.push(e)
    else groups.push([e])
  }
  return groups.flatMap((group) => {
    const title = group.length === 1 ? group[0]!.name : group.map((e) => e.name).join(' + ')
    const out: DraftSection[] = []
    for (let round = 0; round < Math.max(...group.map((e) => e.sets.length)); round++) {
      const steps = group.flatMap((e) => {
        const set = e.sets[round]
        if (!set) return []
        const s = routineSet(set)
        return [draftStep(e.name, e.note, s, unit), ...(s.restS ? [draftRest(s.restS)] : [])]
      })
      const last = out.at(-1)
      if (last && JSON.stringify(last.steps) === JSON.stringify(steps)) last.repeat++
      else out.push({ title: title.slice(0, 78), repeat: 1, steps })
    }
    return out
  })
}

/** The exercises as a session file: what the library keeps (docs/WORKOUT-FORMAT.md). */
export function routineText(o: { name: string; kind?: SessionKind; notes?: string; exercises: readonly LiveExercise[]; unit: WeightUnit }): string {
  return draftText({ sport: 'other', name: o.name, pool: '25m', kind: o.kind ?? 'strength', notes: o.notes ?? '', sections: routineSections(o.exercises, o.unit) }).text
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** What saving would change in the routine, a line each ("Back squat: 80 kg to 85 kg"); empty when nothing would. */
export function routineChanges(before: readonly LiveExercise[], after: readonly LiveExercise[], unit: WeightUnit): string[] {
  const lines: string[] = []
  const was = new Map(before.map((e) => [e.name, e]))
  const is = new Map(after.filter((e) => e.sets.length > 0).map((e) => [e.name, e]))
  for (const [name] of was) if (!is.has(name)) lines.push(`${name}: taken out`)
  for (const [name, e] of is) {
    const old = was.get(name)
    if (!old) {
      lines.push(`${name}: added, ${plural(e.sets.length, 'set')}`)
      continue
    }
    const a = old.sets.map(routineSet)
    const b = e.sets.map(routineSet)
    const parts: string[] = []
    if (a.length !== b.length) parts.push(`${plural(a.length, 'set')} to ${b.length}`)
    const top = (sets: SetNumbers[]) => Math.max(0, ...sets.map((s) => s.weightKg ?? 0))
    const weight = (kg: number) => (kg > 0 ? weightText(kg, unit) : 'no weight')
    const same = (k: keyof SetNumbers | 'restS') => a.every((s, i) => b[i] === undefined || (k === 'weightKg' ? Math.abs((s[k] ?? 0) - (b[i]![k] ?? 0)) < 0.01 : s[k] === b[i]![k]))
    if (!same('weightKg')) parts.push(Math.abs(top(a) - top(b)) < 0.01 ? 'new weights' : `${weight(top(a))} to ${weight(top(b))}`)
    if (!same('reps') || !same('durationS') || !same('distanceM')) parts.push(`${countText(a[0]!)} to ${countText(b[0]!)}${b.every((s) => countText(s) === countText(b[0]!)) ? '' : ' and more'}`)
    if (!same('restS')) parts.push('new rests')
    if ((old.note ?? '') !== (e.note ?? '')) parts.push('new note')
    if (parts.length > 0) lines.push(`${name}: ${parts.join(', ')}`)
  }
  const order = (m: Map<string, unknown>, other: Map<string, unknown>) => [...m.keys()].filter((k) => other.has(k)).join('|')
  if (lines.length === 0 && order(was, is) !== order(is, was)) lines.push('A new order')
  return lines
}

// ---- what was said, put in its place -----------------------------------------

export interface SaidExercise {
  /** Null: whatever the rider is on now. */
  name: string | null
  sets: GymSet[]
  note?: string
}

/**
 * What the rider said they did, ticked off: each set fills that exercise's
 * next one to do, more are added after, and an exercise that isn't in the
 * session goes at the end. `current` is the exercise they're on, for words
 * that don't name one ("185 for 8").
 */
export function addSaid(exercises: readonly LiveExercise[], said: readonly SaidExercise[], current: number | null): LiveExercise[] {
  const out = exercises.map((e) => ({ ...e, sets: [...e.sets] }))
  for (const s of said) {
    const i = s.name === null ? (current ?? -1) : out.findIndex((e) => e.name.toLowerCase() === s.name!.toLowerCase())
    let e = out[i]
    if (!e) {
      if (s.name === null) continue
      e = { name: s.name, sets: [] }
      out.push(e)
    }
    for (const set of s.sets) {
      const next = e.sets.findIndex((x) => !x.done)
      const plan = next >= 0 ? e.sets[next]! : null
      // words that leave the weight out mean the one on the bar
      const weightKg = set.weightKg ?? plan?.weightKg ?? e.sets.at(-1)?.weightKg
      const restS = plan?.restS ?? e.sets.at(-1)?.restS
      const done: LiveSet = { ...set, ...(weightKg !== undefined ? { weightKg } : {}), ...(plan?.target ? { target: plan.target } : {}), ...(restS ? { restS } : {}), done: true }
      if (next >= 0) e.sets[next] = done
      else e.sets.push(done)
    }
    if (s.note) e.note = [e.note, s.note].filter(Boolean).join('. ').slice(0, 200)
  }
  return out
}

/** The exercise the rider is on: the first with a set to do; null when all are done. */
export function currentExercise(exercises: readonly LiveExercise[]): number | null {
  // in a superset, the one with the fewest sets done goes next
  const i = exercises.findIndex((e) => e.sets.some((s) => !s.done))
  if (i < 0) return null
  const turn = exercises[i]!.together
  if (turn === undefined) return i
  const done = (e: LiveExercise) => e.sets.filter((s) => s.done).length
  let best = i
  exercises.forEach((e, k) => {
    if (e.together === turn && e.sets.some((s) => !s.done) && done(e) < done(exercises[best]!)) best = k
  })
  return best
}

