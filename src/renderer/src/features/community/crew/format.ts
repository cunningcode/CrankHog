// Words and numbers the crew race's parts share.
import { wireLine } from '@core/hogbucks/dares'
import { chaseWireLine, readBoarTag } from '@core/hogbucks/boars'
import { readLegs, type CrewPost } from '@cloud/crew-race'
import { describeBet, formatSplit } from '@core/crew-race/book'
import { formatOdds } from '@core/crew-race/odds'
import { bribeLine, isSkipKind } from '@core/hogbucks/coach-shop'
import { crewItem } from '@core/hogbucks/crew-pot'
import { readRaceFinish } from '@core/hogbucks/race-finish'
import { friendCoach } from '../../../community/friend-coach'
import { coachLabel } from '../../../hogbucks/coach-label'

/** Hogbucks in a line: "500 Hogbucks". */
const hogs = (n: number) => `${n.toLocaleString('en-US')} Hogbucks`
/** "Dana", "Dana and Sam", "Dana, Sam and Priya". */
const sentence = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** A swim as swimmers say it: metres, or yards in imperial units. */
export const swimDistance = (m: number, imperial: boolean): string => (imperial ? `${Math.round(m / 0.9144).toLocaleString()} yd` : `${Math.round(m).toLocaleString()} m`)

/** A line's coach's note as the crew reads it, with the coach's name as this build may show it (friend-coach.ts). */
export function coachSays(line: { note: string | null; coachName: string | null; coachId?: string | null }): string {
  if (!line.note) return ''
  if (line.coachId && line.coachName && friendCoach({ id: line.coachId, name: line.coachName }).hidden) return ''
  return line.coachName ? `${line.coachName}: ${line.note}` : line.note
}

/** The crew page's tabs. */
export type CrewTab = 'home' | 'book' | 'board' | 'smack'
/** The id of a tab's panel, for aria-controls (CrewPage gives its panels these ids). */
export const crewPanelId = (t: CrewTab) => `crew-panel-${t}`

/** Play money: "$10", "$13.50". */
export const money = (x: number) => `$${Number.isInteger(x) ? x : x.toFixed(2)}`

/** A bet's stake in its own currency: "$10", or "500 Hogbucks". */
export const stakeWords = (b: { stake: number; currency?: 'usd' | 'hog' }) => (b.currency === 'hog' ? `${b.stake.toLocaleString('en-US')} Hogbucks` : money(b.stake))

/** A change in time as h:mm:ss with its sign: "−0:02:30" faster, "+0:01:00" slower (the real minus sign). */
export function signedTime(s: number): string {
  const a = Math.round(Math.abs(s))
  const t = `${Math.floor(a / 3600)}:${String(Math.floor((a % 3600) / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`
  return a === 0 ? `±${t}` : `${s < 0 ? '−' : '+'}${t}`
}

/** A short change in time with its sign, m:ss under an hour: "−6:13", "+0:45", "±0:00". */
export function signedShort(s: number): string {
  const a = Math.round(Math.abs(s))
  if (a >= 3600) return signedTime(s)
  const t = `${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`
  return a === 0 ? `±${t}` : `${s < 0 ? '−' : '+'}${t}`
}

/** Each rider's mark on a chart of the crew: the brand's series colours in their checked order, then plain ink. */
const RIDER_COLOURS = ['var(--color-power)', 'var(--color-hr)', 'var(--color-cadence)', 'var(--color-speed)', 'var(--color-wbal)'] as const
export const riderColour = (i: number): string => RIDER_COLOURS[i] ?? 'var(--color-ink-faint)'

/** The colour of a change: faster is good, slower is bad, a few seconds is nothing. */
export const changeTone = (s: number) => (s < -4 ? 'text-good' : s > 4 ? 'text-bad' : 'text-ink-faint')

/** Lines about the book and bets: left off where the book is (the iPhone build). Hog of the week, a race finish and what the pot bought show everywhere. */
export const BOOK_LINES: ReadonlySet<CrewPost['kind']> = new Set(['bet', 'took', 'bookie', 'square', 'hogbet', 'hogtook', 'bounty', 'called', 'dues'])

/** What one of the app's lines on the smack board says; null for a post, or a line out of shape. `name` names a rider inside a sentence. */
export function postLine(p: CrewPost, me: string | null, name: (id: string) => string): string | null {
  const d = p.data ?? {}
  const who = p.author === me ? 'You' : p.name
  switch (p.kind) {
    case 'joined':
      return `${who} joined the race.`
    case 'result': {
      const s = d.status
      if (s === 'finished' && typeof d.seconds === 'number') return `${who} ${d.changed ? 'changed their result to' : 'finished with'} a ${formatSplit(d.seconds, true)} bike split.`
      return `${who} ${s === 'dnf' ? 'didn’t finish' : 'didn’t start'}.`
    }
    case 'bet': {
      const legs = readLegs(d.legs)
      if (!legs.length || typeof d.stake !== 'number' || typeof d.odds !== 'number') return null
      return `${who} put ${money(d.stake)} on ${describeBet({ legs }, name)} (${formatOdds(d.odds)})${d.via === 'book' ? ' with the book' : ''}.`
    }
    case 'took': {
      const legs = readLegs(d.legs)
      if (!legs.length || typeof d.bettor !== 'string') return null
      return `${who} took ${name(d.bettor)}’s bet on ${describeBet({ legs }, name)}.`
    }
    case 'bookie':
      return `${who} ${p.author === me ? 'run' : 'runs'} the book.`
    case 'dares': {
      // a ride's dares (Hogbucks, supabase/migrations/*_hogbucks_dares.sql): "Dana grounded three bolts."
      const n = (k: unknown) => (typeof k === 'number' && Number.isInteger(k) && k >= 0 ? k : 0)
      return wireLine(who, { boltsPassed: n(d.bolts), passed: n(d.passed), failed: n(d.failed) })
    }
    case 'boars': {
      // a ride's chases (Hogbucks, supabase/migrations/*_hogbucks_boars.sql): "Jack escaped Gary the razorback."
      const tags = (x: unknown) => (Array.isArray(x) ? x.map(readBoarTag).filter((t): t is NonNullable<typeof t> => t !== null) : [])
      return chaseWireLine(who, { escaped: tags(d.escaped), caught: tags(d.caught) })
    }
    case 'square':
      return typeof d.payer === 'string' && typeof d.amount === 'number' ? `${d.payer === me ? 'You' : name(d.payer)} paid ${p.author === me ? 'you' : p.name} ${money(d.amount)}. Square.` : null
    // the coach took a bribe to skip a workout (the Hogbucks shop's, core/hogbucks/coach-shop.ts), in the coach's voice
    case 'bribe':
      return isSkipKind(d.what) ? `${coachLabel(typeof d.coach === 'string' ? d.coach : null).name}: “${bribeLine(who, d.what)}”` : null
    // Hogbucks (*_hogbucks_bets.sql)
    case 'hogbet': {
      const legs = readLegs(d.legs)
      if (!legs.length || typeof d.stake !== 'number' || typeof d.odds !== 'number') return null
      return `${who} put ${hogs(d.stake)} on ${describeBet({ legs }, name)} (${formatOdds(d.odds)})${d.via === 'book' ? ' with the book' : ''}.`
    }
    case 'hogtook': {
      const legs = readLegs(d.legs)
      if (!legs.length || typeof d.bettor !== 'string' || typeof d.stake !== 'number') return null
      return `${who} took ${name(d.bettor)}’s ${hogs(d.stake)} on ${describeBet({ legs }, name)}.`
    }
    case 'bounty': {
      const what = d.metric === 'kj' ? 'most kilojoules' : 'most zone minutes'
      if (typeof d.stake !== 'number') return null
      if (d.what === 'posted') return `${who} put up a bounty: ${what} next week, ${hogs(d.stake)} to get in.`
      if (d.what === 'entered') return `${who} ${p.author === me ? 'are' : 'is'} in the bounty for ${what}.`
      if (d.what === 'won') {
        const winners = Array.isArray(d.winners) ? d.winners.filter((x): x is string => typeof x === 'string') : []
        const names = winners.map((id) => (id === me ? 'you' : name(id)))
        // what the ledger paid them, not the pot: past the day's 1,500 from other riders, the rest went back
        const paid = typeof d.paid === 'number' ? d.paid : typeof d.pot === 'number' ? d.pot : null
        if (!names.length || paid === null) return null
        return `${capital(sentence(names))} won the bounty for ${what}: ${hogs(paid)}${d.capped === true ? ', all they could take today; the rest went back' : ''}.`
      }
      return null
    }
    case 'called': {
      if (typeof d.target !== 'number' || typeof d.got !== 'number') return null
      const unit = d.metric === 'power' ? ' W' : ' zone minutes'
      const call = `${Math.round(d.target)}${unit}`
      if (d.won === true) return `${who} called ${call} and landed it: ${Math.round(d.got)}.`
      return d.counted === false ? `${who} called ${call}, and the workout didn’t count for it.` : `${who} called ${call} and got ${Math.round(d.got)}. The stake went in the pot.`
    }
    case 'hogweek': {
      const winners = Array.isArray(d.winners) ? d.winners.filter((x): x is string => typeof x === 'string') : []
      if (!winners.length) return null
      const names = winners.map((id) => (id === me ? 'you' : name(id)))
      return `${capital(sentence(names))} ${winners.length === 1 && winners[0] !== me ? 'is' : 'are'} hog of the week: the most zone minutes in the crew.`
    }
    case 'finish': {
      const f = readRaceFinish(d)
      return f ? `${who} finished ${f.name} with a ${formatSplit(f.seconds, true)} bike split.` : null
    }
    case 'dues':
      return typeof d.amount === 'number' ? `${who} put ${hogs(d.amount)} in the crew pot.` : null
    case 'upgrade': {
      const item = typeof d.item === 'string' ? crewItem(d.item) : undefined
      return item ? `${who} bought the crew ${item.name.toLowerCase()} from the pot.` : null
    }
    default:
      return null
  }
}
