// The rider's words into sets or a routine. What core/gym/spoken.ts can read
// whole is read here and now, with no AI and nothing sent; anything else goes
// to their AI provider when they have one, and what comes back is shown for
// them to change like anything typed.
import { GymEntrySchema, gymEntryInput, routineFrom, saidFrom, type GymEntry } from '@core/gym/ai-entry'
import type { WeightUnit } from '@core/gym/model'
import { currentExercise, type LiveExercise, type SaidExercise } from '@core/gym/session'
import { readSaid } from '@core/gym/spoken'
import type { SessionKind } from '@core/workout/exercises'
import { bridge } from '../../platform/bridge'

export async function hasAi(): Promise<boolean> {
  return bridge()
    .invoke('ai.status', {})
    .then((s) => s.provider !== null && s.configured)
    .catch(() => false)
}

async function ask(input: string): Promise<{ value: GymEntry; model: string | null } | { error: string }> {
  const r = await bridge().invoke('ai.structured', { purpose: 'gym-entry', input })
  if (!r.ok) return { error: r.error ?? 'The AI didn’t answer.' }
  const parsed = GymEntrySchema.safeParse(r.value)
  return parsed.success ? { value: parsed.data, model: r.model ?? null } : { error: 'The AI’s answer couldn’t be read. Try saying it another way.' }
}

const HOW = 'Try “back squat 3x8 at 185”, one exercise a line.'

/** Sets the rider did. `now` and the exercise they're on give words like "same again" something to mean. */
export async function wordsToSets(words: string, unit: WeightUnit, now: readonly LiveExercise[]): Promise<{ said: SaidExercise[]; unclear: string | null } | { error: string }> {
  const at = currentExercise(now)
  const nameless = (s: readonly SaidExercise[]) => s.some((e) => e.name === null) && at === null
  const here = readSaid(words, unit, { strict: true })
  if (here.unread.length === 0 && here.exercises.length > 0 && !nameless(here.exercises)) return { said: here.exercises, unclear: null }
  if (await hasAi()) {
    const r = await ask(gymEntryInput({ job: 'sets', words, unit, now, current: at === null ? null : now[at]!.name }))
    if ('error' in r) return { error: r.error }
    const got = saidFrom(r.value, unit)
    if (got.said.length === 0 || nameless(got.said)) return { error: got.unclear ?? `No sets in that. ${HOW}` }
    return got
  }
  // no AI: an exercise CrankHog hasn't heard of is still an exercise, under the rider's own name for it
  const loose = readSaid(words, unit)
  if (loose.unread.length === 0 && loose.exercises.length > 0 && !nameless(loose.exercises)) return { said: loose.exercises, unclear: null }
  if (nameless(loose.exercises)) return { error: `Say which exercise first. ${HOW}` }
  return { error: `Couldn’t read “${loose.unread[0] ?? words}”. ${HOW} With AI set up in Settings, say it any way you like.` }
}

export interface Routine {
  name: string
  kind: SessionKind
  exercises: LiveExercise[]
}

/** A routine described, or (with `now`) the one open changed as they ask. */
export async function wordsToRoutine(words: string, unit: WeightUnit, now?: readonly LiveExercise[]): Promise<{ value: Routine; model: string | null; unclear: string | null } | { error: string }> {
  const r = await ask(gymEntryInput({ job: 'routine', words, unit, now }))
  if ('error' in r) return { error: r.error }
  const routine = routineFrom(r.value, unit)
  return routine ? { value: routine, model: r.model, unclear: r.value.unclear?.trim() || null } : { error: r.value.unclear?.trim() || 'There was no exercise in that. Say what you’d like to do, or how long you have.' }
}
