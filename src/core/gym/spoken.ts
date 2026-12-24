// Sets as people say or jot them: "back squat 3x8 at 185", "bench 185 for 8,
// 8, 6", "plank 3 sets of 45 seconds", "RDLs, three sets of ten, two left".
// Read here without an AI, so it's instant, free and works offline; words this
// can't account for are never guessed at: the whole line comes back unread,
// for the AI (or the rider) to sort out. Never drops a number quietly.
import { EXERCISES } from '../workout/exercises'
import { exerciseName, GYM_MAX, toKg, type GymSet, type SetKind, type WeightUnit } from './model'
import type { SaidExercise } from './session'

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** Number words as digits: "three" 3, "forty five" 45, "one eighty five" 185, "two twenty five" 225. */
export function digits(text: string): string {
  const words = text.split(/(\s+)/)
  const out: string[] = []
  const small = (w: string | undefined) => (w === undefined ? -1 : ONES.indexOf(w.toLowerCase()))
  const ten = (w: string | undefined) => (w === undefined ? -1 : TENS.indexOf(w.toLowerCase()) * 10)
  const tidy = (w: string | undefined) => w?.replace(/[,.;:]$/, '')
  const tail = (w: string | undefined) => /[,.;:]$/.exec(w ?? '')?.[0] ?? ''
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    // the word, then the ones after the spaces between; a comma ends a number
    const [a, b, c] = [w, words[i + 2], words[i + 4]]
    const at = tail(a) ? undefined : b
    const bt = at === undefined || tail(b) ? undefined : c
    const two = (x: string | undefined, y: string | undefined): [number, number] | null => {
      const t = ten(tidy(x))
      if (t >= 20) {
        const o = tail(x) ? -1 : small(tidy(y))
        return o >= 1 && o <= 9 ? [t + o, 2] : [t, 1]
      }
      return null
    }
    const hyphen = /^(\w+)-(\w+)([,.;:]?)$/.exec(w)
    if (hyphen && ten(hyphen[1]) >= 20 && small(hyphen[2]) >= 1 && small(hyphen[2]) <= 9) {
      out.push(`${ten(hyphen[1]) + small(hyphen[2])}${hyphen[3]}`)
      continue
    }
    const s = small(tidy(a))
    if (s >= 1 && s <= 9 && at) {
      // "one eighty five", "two hundred", "one hundred five" as lifters say weights
      const hundred = /^hundred$/i.test(tidy(at) ?? '')
      const over = hundred && bt && small(tidy(bt)) >= 1 ? ([small(tidy(bt)), 1] as [number, number]) : null
      const rest = over ?? two(hundred ? bt : at, hundred ? words[i + 6] : bt)
      if (hundred) {
        const used = rest ? 2 + rest[1] : 2
        out.push(`${s * 100 + (rest?.[0] ?? 0)}${tail(words[i + (used - 1) * 2])}`)
        i += (used - 1) * 2
        continue
      }
      if (rest) {
        out.push(`${s * 100 + rest[0]}${tail(words[i + rest[1] * 2])}`)
        i += rest[1] * 2
        continue
      }
    }
    const t = two(a, at)
    if (t) {
      out.push(`${t[0]}${tail(words[i + (t[1] - 1) * 2])}`)
      i += (t[1] - 1) * 2
      continue
    }
    if (s >= 0) out.push(`${s}${tail(a)}`)
    else out.push(w)
  }
  return out.join('')
}

const FILLER = /^(i|did|just|then|and|of|for|at|with|the|a|an|my|on|got|hit|was|were|it|that|each|done|finished|some|today|reps?|sets?|in|to|by|all)$/i

export interface Said {
  exercises: SaidExercise[]
  /** Lines this couldn't account for, as they were said. */
  unread: string[]
}

/** The clauses: lines, sentences, and "then". A decimal point or a list of reps never splits one. */
const clauses = (text: string) =>
  text
    .replace(/\r/g, '')
    .split(/\n|;|\.(?=\s|$)|,?\s+(?:and\s+)?then\s+/i)
    .map((c) => c.trim().replace(/^[-•*]\s*/, '').replace(/[,.]+$/, ''))
    .filter(Boolean)

const LABELS = new Set(EXERCISES.map((e) => e.label.toLowerCase()))

/** The exercise named in the words before the first number, and whether CrankHog knows it. Null when they're only filler. */
function nameIn(words: string): { name: string; known: boolean } | null {
  const parts = words.replace(/[,:]/g, ' ').split(/\s+/).filter(Boolean)
  while (parts.length > 0 && FILLER.test(parts[0]!)) parts.shift()
  while (parts.length > 0 && FILLER.test(parts.at(-1)!)) parts.pop()
  if (parts.length === 0) return null
  const said = parts.join(' ')
  const name = exerciseName(said)
  return { name, known: LABELS.has(name.toLowerCase()) }
}

/** One clause, or null when some of its words can't be accounted for. */
function clause(text: string, unit: WeightUnit): (SaidExercise & { known: boolean }) | null {
  const t = digits(text)
  const first = /(?:^|[\s(@])(?=@?\d)|\b(?:to failure|max(?:ed)?)\b/i.exec(t)
  if (!first || !/\d/.test(t)) return null
  // "at 185 for 8": the words before the number are the name and filler
  let named = nameIn(t.slice(0, first.index).replace(/@$/, ''))
  let rest = ` ${t.slice(first.index).trim()} `
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(rest)
    if (m) rest = `${rest.slice(0, m.index)} | ${rest.slice(m.index + m[0].length)}`
    return m
  }
  let left: number | undefined
  let kind: SetKind | undefined
  const rir = take(/\b(?:with\s+)?(\d+)\s*(?:more\s+)?(?:reps?\s+)?(?:left(?:\s+in\s+(?:the\s+tank|me))?|in\s+(?:reserve|the\s+tank)|rir)\b/i) ?? take(/\brir\s*(\d+)\b/i)
  if (rir) left = Number(rir[1])
  const rpe = left === undefined ? take(/\b(?:at\s+)?rpe\s*(\d+(?:\.\d)?)\b/i) : null
  if (rpe) {
    if (Number(rpe[1]) > 10) return null
    left = Math.max(0, Math.round(10 - Number(rpe[1])))
  }
  if (take(/\b(?:to\s+)?(?:failure|max(?:ed)?(?:\s+out)?|amrap)\b/i)) {
    kind = 'max'
    left ??= 0
  }
  if (take(/\bwarm[\s-]?ups?\b/i)) kind = 'warmup'
  take(/\b(?:at\s+)?body\s?weight\b/i)

  let weightKg: number | undefined
  const weighed = take(/(?:@|\bat\b|\bwith\b)?\s*(\d+(?:\.\d+)?)\s*(kgs?|kilos?|kilograms?|lbs?|pounds?)\b/i)
  if (weighed) weightKg = toKg(Number(weighed[1]), /^k/i.test(weighed[2]!) ? 'kg' : 'lb')
  const seconds = (n: string, u: string) => Math.round(Number(n) * (/^m/i.test(u) ? 60 : 1))
  const TIME = '(s|secs?|seconds?|m|mins?|minutes?)'

  let counts: { reps?: number; durationS?: number }[] | null = null
  const timed = take(new RegExp(`\\b(\\d+)\\s*(?:x|×|sets?\\s+of|times)\\s*(\\d+(?:\\.\\d+)?)\\s*${TIME}\\b`, 'i'))
  if (timed) counts = Array.from({ length: Number(timed[1]) }, () => ({ durationS: seconds(timed[2]!, timed[3]!) }))
  if (!counts) {
    const by = take(/\b(\d+)\s*(?:x|×|by|sets?\s*(?:of)?|times)\s*(\d+)\b/i)
    if (by) counts = Array.from({ length: Number(by[1]) }, () => ({ reps: Number(by[2]) }))
  }
  // a weight with no unit is the rider's own unit: "@185", "at 185", or "185 for 8"
  if (weightKg === undefined) {
    const bare = take(/(?:@|\bat\b|\bwith\b)\s*(\d+(?:\.\d+)?)(?![\d.]*\s*(?:x|×|reps?|sets?|s\b|sec|min))/i) ?? (counts ? null : take(/\b(\d+(?:\.\d+)?)\s*(?=for\s+\d)/i))
    if (bare) weightKg = toKg(Number(bare[1]), unit)
  }
  if (!counts) {
    const time = take(new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*${TIME}\\b`, 'i'))
    if (time) counts = [{ durationS: seconds(time[1]!, time[2]!) }]
  }
  if (!counts) {
    const list = take(/\b\d+(?:\s*(?:,\s*and|,|and|\/)\s*\d+)+\b/i) ?? take(/\b\d+\b/)
    if (list) counts = [...list[0].matchAll(/\d+/g)].map((m) => ({ reps: Number(m[0]) }))
  }
  // "3x8 back squat", "three sets of eight squats": the name after the numbers, when it's one CrankHog knows
  if (!named) {
    const after = rest.split('|').map((part) => nameIn(part)).filter((n) => n !== null)
    if (after.length === 1 && after[0]!.known) {
      named = after[0]!
      rest = ''
    }
  }
  // whatever isn't filler was meant to say something
  const over = rest.split(/[\s|,()]+/).filter((w) => w && !FILLER.test(w) && !/^[@x×]$/i.test(w))
  if (!counts || counts.length === 0 || over.length > 0) return null
  if (counts.length > GYM_MAX.sets || counts.some((c) => (c.reps ?? 0) > GYM_MAX.reps || c.durationS === 0) || (weightKg ?? 0) > GYM_MAX.weightKg || (left ?? 0) > GYM_MAX.left) return null
  const sets = counts.map((c, i): GymSet => ({
    ...c,
    ...(weightKg !== undefined && weightKg > 0 ? { weightKg } : {}),
    // "two left" and "to failure" are about the last set
    ...(kind === 'warmup' || (kind && i === counts.length - 1) ? { kind } : {}),
    ...(left !== undefined && i === counts.length - 1 ? { left } : {}),
  }))
  return { name: named?.name ?? null, known: named?.known ?? true, sets }
}

/**
 * Reads what was said or typed, in the rider's unit. A clause that names no
 * exercise is more sets of the one before it (or, first of all, of whatever
 * they're on). `strict` leaves an exercise CrankHog doesn't know unread, for an
 * AI that might.
 */
export function readSaid(text: string, unit: WeightUnit, opts: { strict?: boolean } = {}): Said {
  const exercises: SaidExercise[] = []
  const unread: string[] = []
  for (const c of clauses(text)) {
    const e = clause(c, unit)
    if (!e || (opts.strict && !e.known)) {
      unread.push(c)
      continue
    }
    const before = exercises.at(-1)
    if (before && (e.name === null || e.name === before.name)) before.sets.push(...e.sets)
    else exercises.push({ name: e.name, sets: e.sets })
  }
  return { exercises, unread }
}
