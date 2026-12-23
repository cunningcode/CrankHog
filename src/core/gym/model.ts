// What a rider did in the gym, set by set: the reps, the weight and how many
// more they had in them. A finished gym session is an activity like any other
// (its day, length and load); its sets are kept beside it (db/gym-repo.ts), so
// the coach can tell heavy squats from curls. Weights are kept in kg. Missing
// is not zero: a set with no weight had none written down (or was bodyweight),
// and 0 reps is a set that was tried and missed.
import { KG_PER_LB } from '../multisport/parse'
import { matchExercise } from '../workout/exercises'

export type SetKind = 'warmup' | 'max' | 'drop'
export const SET_KINDS: readonly SetKind[] = ['warmup', 'max', 'drop']
export const SET_KIND_LABEL: Record<SetKind, string> = { warmup: 'Warm-up', max: 'Max', drop: 'Drop' }

/** What a set is counted in: reps, seconds (a plank) or metres (a sled push), and the weight. */
export interface SetNumbers {
  reps?: number
  durationS?: number
  distanceM?: number
  weightKg?: number
}

export interface GymSet extends SetNumbers {
  /** warmup: not a working set. max: as many as they could. drop: straight after the one before, lighter. */
  kind?: SetKind
  /** Reps in reserve: how many more they had in them, 0 for none. */
  left?: number
  /** What was planned, for a set from a routine. */
  target?: SetNumbers
  /** Planned and not done. */
  skipped?: true
  /** The rest after it, in seconds. */
  restS?: number
}

export interface GymExercise {
  /** CrankHog's name for it when it has one (core/workout/exercises.ts), else the rider's words. */
  name: string
  sets: GymSet[]
  note?: string
  /** Exercises with the same number are done in turn, a set of each (a superset or a circuit). */
  together?: number
}

export interface GymLog {
  exercises: GymExercise[]
  /** The session in the rider's library it followed. */
  routine?: { id: string; name: string }
  /** The app that sent it, when it wasn't logged here. */
  app?: string
}

/** The most of each a log holds, and the most a number may be: past it, it's a slip of the keys. */
export const GYM_MAX = { exercises: 40, sets: 60, reps: 1000, durationS: 4 * 3600, distanceM: 50_000, weightKg: 1000, left: 10, restS: 3600 } as const

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

function numbers(o: Record<string, unknown>): SetNumbers {
  const n = (k: 'reps' | 'durationS' | 'distanceM' | 'weightKg', low: number) => (typeof o[k] === 'number' && Number.isFinite(o[k]) && o[k] >= low && o[k] <= GYM_MAX[k] ? { [k]: k === 'weightKg' ? Math.round(o[k] * 1e4) / 1e4 : Math.round(o[k]) } : {})
  // no reps is a missed set, but no seconds, metres or kilos is nothing written down
  return { ...n('reps', 0), ...n('durationS', 1), ...n('distanceM', 1), ...n('weightKg', 0.01) }
}

function readSet(v: unknown): GymSet | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const target = o.target && typeof o.target === 'object' ? numbers(o.target as Record<string, unknown>) : {}
  const set: GymSet = {
    ...numbers(o),
    ...((SET_KINDS as readonly unknown[]).includes(o.kind) ? { kind: o.kind as SetKind } : {}),
    ...(typeof o.left === 'number' && Number.isFinite(o.left) && o.left >= 0 && o.left <= GYM_MAX.left ? { left: Math.round(o.left) } : {}),
    ...(Object.keys(target).length > 0 ? { target } : {}),
    ...(o.skipped === true ? { skipped: true as const } : {}),
    ...(typeof o.restS === 'number' && o.restS > 0 && o.restS <= GYM_MAX.restS ? { restS: Math.round(o.restS) } : {}),
  }
  const counted = set.reps !== undefined || set.durationS !== undefined || set.distanceM !== undefined
  return counted || (set.skipped && set.target) ? set : null
}

/** The name CrankHog has for an exercise, however it was written ("RDL", "pushups"), or the words as they came. */
export function exerciseName(words: string): string {
  const said = clean(words, 80)
  // as written, or without its plural ("RDLs", "pushups")
  for (const w of [said, said.replace(/s$/i, '')]) {
    const m = matchExercise(w, 'gym') ?? matchExercise(w, 'mat')
    if (m && !m.rest) return m.exercise.label
  }
  return said.charAt(0).toUpperCase() + said.slice(1)
}

/** A log as it was kept, anything odd left out; null when there's no set left. */
export function readGymLog(v: unknown): GymLog | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const exercises = (Array.isArray(o.exercises) ? o.exercises : []).slice(0, GYM_MAX.exercises).flatMap((e: unknown): GymExercise[] => {
    if (!e || typeof e !== 'object') return []
    const x = e as Record<string, unknown>
    // another app's name for it ("Pushups") as CrankHog's, so its last time and its muscles are found
    const name = clean(x.name, 80) && exerciseName(x.name as string)
    const sets = (Array.isArray(x.sets) ? x.sets : []).slice(0, GYM_MAX.sets).map(readSet).filter((s): s is GymSet => s !== null)
    if (!name || sets.length === 0) return []
    const note = clean(x.note, 200)
    return [{ name, sets, ...(note ? { note } : {}), ...(typeof x.together === 'number' && Number.isInteger(x.together) ? { together: x.together } : {}) }]
  })
  if (exercises.length === 0) return null
  const r = o.routine as Record<string, unknown> | undefined
  const app = clean(o.app, 40)
  return { exercises, ...(r && typeof r.id === 'string' && typeof r.name === 'string' ? { routine: { id: r.id, name: r.name } } : {}), ...(app ? { app } : {}) }
}

export const doneSets = (e: Pick<GymExercise, 'sets'>): GymSet[] => e.sets.filter((s) => !s.skipped)
/** The sets that count as training: done, not warm-ups, and not missed outright. */
export const workingSets = (e: Pick<GymExercise, 'sets'>): GymSet[] => doneSets(e).filter((s) => s.kind !== 'warmup' && s.reps !== 0)

export type WeightUnit = 'kg' | 'lb'
/** A weight as the rider reads it: "84 kg", "185 lb", to the half. */
export function weightText(kg: number, unit: WeightUnit): string {
  return `${weightValue(kg, unit)} ${unit}`
}
/** The number alone, in the rider's unit, rounded so 185 lb kept as 83.9146 kg reads as 185 again. */
export const weightValue = (kg: number, unit: WeightUnit): number => Math.round((unit === 'lb' ? kg / KG_PER_LB : kg) * 10) / 10
export const toKg = (v: number, unit: WeightUnit): number => Math.round((unit === 'lb' ? v * KG_PER_LB : v) * 1e4) / 1e4

const clock = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`)
/** What a set was counted in, without its weight: "8", "45 s", "20 m". */
export function countText(s: SetNumbers): string {
  if (s.reps !== undefined) return String(s.reps)
  if (s.durationS !== undefined) return clock(s.durationS)
  if (s.distanceM !== undefined) return `${s.distanceM} m`
  return '–'
}

/**
 * Sets in a line: "3 × 8 @ 185 lb", "8, 8, 6 @ 185 lb", "5 @ 100 kg, 3 × 3 @ 110 kg (1 left)". Sets of one weight go
 * together; the reps left are the last set's, which is the one that says how hard it was.
 */
export function setsText(sets: readonly GymSet[], unit: WeightUnit): string {
  const groups: GymSet[][] = []
  for (const s of sets) {
    const last = groups.at(-1)
    if (last && last[0]!.weightKg === s.weightKg && last[0]!.kind === s.kind) last.push(s)
    else groups.push([s])
  }
  return groups
    .map((g) => {
      const counts = g.map(countText)
      const same = g.length > 1 && counts.every((c) => c === counts[0])
      const left = g.at(-1)!.left
      const kind = g[0]!.kind
      return [same ? `${g.length} × ${counts[0]}` : counts.join(', '), g[0]!.weightKg !== undefined ? `@ ${weightText(g[0]!.weightKg, unit)}` : '', left !== undefined ? `(${left} left)` : '', kind ? SET_KIND_LABEL[kind].toLowerCase() : ''].filter(Boolean).join(' ')
    })
    .join('; ')
}

/** Kilos lifted over the working sets with a weight and reps; null when none had both. */
export function volumeKg(log: GymLog): number | null {
  let kg = 0
  let any = false
  for (const e of log.exercises)
    for (const s of workingSets(e))
      if (s.reps && s.weightKg) {
        kg += s.reps * s.weightKg
        any = true
      }
  return any ? Math.round(kg) : null
}

/** An exercise as the coach gets it: "Back squat 8, 8, 6 @ 84 kg (0 left), 1 of 4 planned sets skipped. Knee felt fine". */
export function exerciseFact(e: GymExercise): string {
  const done = doneSets(e)
  const missed = e.sets.length - done.length
  const words = [done.length > 0 ? `${e.name} ${setsText(done, 'kg')}` : e.name]
  if (missed > 0) words.push(done.length === 0 ? 'skipped' : `${missed} of ${e.sets.length} planned sets skipped`)
  return `${words.join(', ')}${e.note ? `. ${e.note}` : ''}`
}

/** A log as the coach gets it, a line an exercise. */
export function gymFacts(log: GymLog) {
  return { routine: log.routine?.name, app: log.app, volumeKg: volumeKg(log) ?? undefined, exercises: log.exercises.slice(0, 20).map((e) => exerciseFact(e).slice(0, 200)) }
}
