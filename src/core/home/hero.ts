// The Home page hero's words: a time-of-day line and a headline that reads
// the rider's week and form. It goes by the day's call (day-call.ts), so
// it never says go hard over a readiness card that says go easy. Plain interface voice (the coach gets the jokes,
// and Sir Loin gets a mention when the week is empty).
import { HOG } from '../mascot/hog'
import { dayCall, planWords, type DayCall, type PlannedToday } from './day-call'

export interface HeroInput {
  now: Date
  /** Non-simulated rides since Monday. */
  ridesThisWeek: number
  /** Non-simulated rides ever. */
  ridesEver: number
  /** Form (TSB) today, when there is any history. */
  tsb: number | null
  /** Today's call (day-call.ts), shared with the suggestion and the readiness card; from form alone when left out. */
  day?: DayCall | null
  /** Today's session, not done yet: the words are about it, in place of a spin. */
  plan?: PlannedToday | null
  /** Last night's recovery is still being read, so nothing says go hard yet. */
  reading?: boolean
}

export interface HeroWords {
  eyebrow: string
  title: string
  sub: string
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export function partOfDay(h: number): string {
  if (h < 5) return 'night'
  if (h < 12) return 'morning'
  if (h < 17) return 'afternoon'
  if (h < 22) return 'evening'
  return 'night'
}

export function heroWords(i: HeroInput): HeroWords {
  const eyebrow = `${DAYS[i.now.getDay()]} ${partOfDay(i.now.getHours())}`
  const n = i.ridesThisWeek
  if (i.ridesEver === 0) return { eyebrow, title: "You're not on the track yet.", sub: `Your first ride puts you on it. ${HOG.name} is already out there.` }
  const form = i.tsb === null ? null : Math.round(i.tsb)
  const fresh = i.tsb !== null && i.tsb > 5
  const day = i.day ?? dayCall({ tsb: i.tsb })
  const laps = n === 0 ? '' : `${n} ride${n === 1 ? '' : 's'} on the track this week. `
  const plan = i.plan ? planWords(day.call, i.plan) : null
  if (day.why === 'recovery') {
    if (day.call === 'easy') return { eyebrow, title: 'Go easy today.', sub: `${fresh ? `Form is +${form}, but last night's recovery was low` : "Last night's recovery was low"}${plan ? `. ${plan}` : ': spin, or take the day off.'}` }
    return { eyebrow, title: 'Keep it steady today.', sub: `${fresh ? `Form is +${form}, but last night took something out of you` : 'Last night took something out of you'}${plan ? `. ${plan}` : ': save the hard stuff for another day.'}` }
  }
  if (day.call === 'easy') return { eyebrow, title: "You've earned an easy one.", sub: `${laps}${day.why === 'fatigue' ? `Your form is ${form}` : 'Your last ride felt close to all-out'}${plan ? `. ${plan}` : ": spin, don't sprint."}` }
  if (n === 0) return { eyebrow, title: "You're not on the track this week.", sub: plan ?? `Lap one is the hardest one. ${HOG.name} is on about his eleventh.` }
  // fresh legs aren't for spending on a session that's meant to be easy
  if (fresh && day.call === 'open' && !i.reading && i.plan && plan) return { eyebrow, title: i.plan.effort === 'hard' || i.plan.effort === 'max' ? 'Fresh legs. Spend them.' : 'Fresh legs.', sub: `${laps}Form is +${form}. ${plan}` }
  if (fresh && day.call === 'open' && !i.reading) return { eyebrow, title: 'Fresh legs. Spend them.', sub: `${laps}Form is +${form}, which is a polite way of saying go hard.` }
  return { eyebrow, title: n >= 4 ? 'The track is getting crowded.' : 'Keep the wheels turning.', sub: `${laps}${plan ?? ''}`.trimEnd() }
}
