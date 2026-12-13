// "Describe a workout" in the run and swim builder: what the AI is told about
// the session it drafts, and its answer read into a builder draft. The answer's
// steps go through the session parser like any session file, so the builder
// only ever opens a draft it can save.
import type { GeneratedSession } from '../ai/schemas'
import { draftFromText, runPer, type BuildSport, type SessionDraft } from './draft'
import type { SessionThresholds } from './estimate'
import type { PoolLength } from './model'
import { parseSession } from './parse'

const M_PER_MI = 1609.344
const M_PER_YD = 0.9144
/** A header line in the steps: CrankHog writes the header itself. */
const HEADER = /^\s*(sport|name|date|pool|duration|distance|effort|notes)\s*:/i

const POOL: Record<PoolLength, string> = {
  '25m': 'a 25 m pool: distances in metres ("100mtr"), in lengths of 25 m',
  '50m': 'a 50 m pool: distances in metres ("100mtr"), in lengths of 50 m',
  '25y': 'a 25 yd pool: distances in yards ("100y"), in lengths of 25 yd',
}

const mmss = (s: number) => {
  const r = Math.round(s)
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`
}
const oneLine = (s: string) => s.trim().replace(/\s*\n\s*/g, ' ')

/** What the builder knows when the rider asks: the sport, the pool, the rider's units and thresholds, and the request. */
export interface SessionAsk {
  /** The AI drafts runs and swims; an other session's exercises are the rider's to pick. */
  sport: Exclude<BuildSport, 'other'>
  /** Swims: the pool the builder has. */
  pool: PoolLength
  units: 'metric' | 'imperial'
  thresholds: SessionThresholds
  request: string
}

/** The user message: what the session is for, in the rider's units, then their request. */
export function sessionRequest(a: SessionAsk): string {
  const t = a.thresholds
  const lines: string[] = []
  if (a.sport === 'run') {
    const mi = a.units === 'imperial'
    lines.push(`Sport: run. The rider reads distances in ${mi ? 'miles: write distance steps in mi and paces per mile' : 'kilometres: write distance steps in km or mtr and paces per km'}.`)
    lines.push(t.runPaceSPerKm ? `Threshold run pace: ${mi ? `${mmss((t.runPaceSPerKm * M_PER_MI) / 1000)}/mi` : `${mmss(t.runPaceSPerKm)}/km`}.` : 'No threshold run pace set.')
  } else {
    lines.push(`Sport: swim, in ${POOL[a.pool]}.`)
    lines.push(t.swimCssSPer100m ? `CSS: ${a.pool === '25y' ? `${mmss(t.swimCssSPer100m * M_PER_YD)}/100y` : `${mmss(t.swimCssSPer100m)}/100m`}.` : 'No CSS set.')
  }
  lines.push(t.lthr ? `Threshold heart rate (LTHR): ${Math.round(t.lthr)} bpm.` : 'No threshold heart rate set.')
  lines.push('', `The rider's request: ${a.request.trim()}`)
  return lines.join('\n')
}

/**
 * "- 400m" on a swim is 400 minutes. From 100 up, and at a length or two of
 * the pool (25, 50, 75), it can only mean the pool's unit, so it's written
 * so; anything else stays as it is, with the parser's warning.
 */
function swimLength(line: string, pool: PoolLength): string {
  return line.replace(/^(\s*-\s*)(\d+)m(?=\s|$)/i, (all, lead: string, n: string) => (Number(n) >= 100 || [25, 50, 75].includes(Number(n)) ? `${lead}${n}${pool === '25y' ? 'y' : 'mtr'}` : all))
}

/** Pace units the parser doesn't know, written as the ones it does: "/100yd" is "/100y", "/mile" is "/mi". */
const paceUnits = (line: string) => line.replace(/\/100\s*yds?(?=[\s-]|$)/gi, '/100y').replace(/\/miles?(?=[\s-]|$)/gi, '/mi')

/** A repeat line written another way ("Main set (6x)", "Main set x6", "6 ×", "Kick 4x:"), as the parser reads one: "Main set 6x". */
function repeatLine(line: string): string {
  const t = line.trim().replace(/:$/, '').trim()
  const m = /^(.*?)\s*\(?\s*(\d+)\s*[x×]\s*\)?$/i.exec(t) ?? /^(.*?)(?:^|[\s(])[x×]\s*(\d+)\s*\)?$/i.exec(t)
  return m ? `${m[1] ? `${m[1].trim()} ` : ''}${m[2]}x` : line
}
const isRepeat = (line: string) => /^(.*?)\s*(\d+)\s*x$/i.test(line.trim())

/** A note cut to the parser's 300 characters at a word, not mid-word. */
const clip = (s: string, max = 300) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`)

/** The AI's session as a builder draft, or why it can't be one. */
export function draftFromGenerated(g: GeneratedSession, ask: Pick<SessionAsk, 'sport' | 'pool' | 'units'>): { draft: SessionDraft } | { error: string } {
  const lines: string[] = []
  for (const raw of g.steps.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*```/.test(raw) || HEADER.test(raw)) continue
    const step = raw.trim().startsWith('-')
    const line = step ? paceUnits(ask.sport === 'swim' ? swimLength(raw, ask.pool) : raw) : raw.trim() ? repeatLine(raw) : raw
    // a set starts a new block: back to back with the last one's steps, the parser would read it as a set inside a set
    if (!step && isRepeat(line) && lines.at(-1)?.trim().startsWith('-')) lines.push('')
    lines.push(line)
  }
  const steps = lines.join('\n').trim()
  const head = [`sport: ${ask.sport}`, `name: ${oneLine(g.name)}`]
  if (ask.sport === 'swim') head.push(`pool: ${ask.pool}`)
  if (g.notes.trim()) head.push(`notes: ${clip(oneLine(g.notes))}`)
  const text = `${head.join('\n')}\n\n${steps}\n`
  const parsed = parseSession('Session.txt', text)
  // the parser's own words, without line numbers: they're the composed file's, not the AI's
  const say = (errors: readonly { text: string }[]) => ({ error: errors.slice(0, 3).map((e) => e.text).join(' ') })
  const onLines = parsed.errors.filter((e) => e.line !== undefined)
  if (onLines.length > 0) return say(onLines)
  // the parser would ask for a duration header, which is CrankHog's to write
  if (!parsed.sections.some((s) => s.steps.length > 0)) return { error: 'it has no steps.' }
  if (parsed.errors.length > 0) return say(parsed.errors)
  return draftFromText(text, runPer(ask.units))
}
