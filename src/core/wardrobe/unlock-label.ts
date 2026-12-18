import { challengesFor } from '../community/boards'
import { achievementDescription } from '../metrics/achievements'
import { distanceUnit, elevationUnit, type UnitSystem } from '../units'
import { MINUTES_FROM, type Unlock } from './unlock'
import type { Progress } from './unlocks'

// How to earn an item, in a line, for its card.

const KM_PER_MI = 1.609344
const FT_PER_M = 3.28084

const group = (whole: number): string => String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
// Progress is shown rounded down and targets rounded up, so a locked item never reads as done ("621 of 621 mi").
// The nudge keeps float error from taking a whole number down (or up) by one.
const down = (n: number): string => group(Math.floor(n + 1e-9))
const up = (n: number): string => group(Math.ceil(n - 1e-9))
const toMi = (km: number, u: UnitSystem): number => (u === 'imperial' ? km / KM_PER_MI : km)
const toFt = (m: number, u: UnitSystem): number => (u === 'imperial' ? m * FT_PER_M : m)
const km = (n: number, u: UnitSystem): string => `${up(toMi(n, u))} ${distanceUnit(u)}`
const metres = (n: number, u: UnitSystem): string => `${up(toFt(n, u))} ${elevationUnit(u)}`

/** Achievements whose own description doesn't read as something to do. */
const ACHIEVEMENT_LABEL: Record<string, string> = {
  'wkg-3.5': 'Reach 3.5 W/kg',
  'wkg-4': 'Reach 4 W/kg',
  'wkg-4.5': 'Reach 4.5 W/kg',
  'week-3': 'Ride three times in seven days',
  'week-5': 'Ride five times in seven days',
}

/** The leading words two lines share ("Start a ride"). */
function sharedWords(a: string, b: string): string {
  const x = a.split(' ')
  const y = b.split(' ')
  let n = 0
  while (n < x.length && n < y.length && x[n] === y[n]) n++
  return x.slice(0, n).join(' ')
}

/**
 * Every one of some achievements, in their own words so the two never drift apart: "Start a ride before 6 am, and one
 * after 9 pm".
 */
function achievementsLabel(ids: readonly string[]): string {
  const lines = ids.map((id) => ACHIEVEMENT_LABEL[id] ?? achievementDescription(id)?.replace(/\.$/, '') ?? `Earn ${id}`)
  const [first = '', ...rest] = lines
  const more = rest.map((l) => {
    const same = sharedWords(first, l)
    return / a ride$/.test(same) ? `one ${l.slice(same.length + 1)}` : l.charAt(0).toLowerCase() + l.slice(1)
  })
  return [first, ...more].join(', and ')
}

const SOLO: Record<Extract<Unlock, { kind: 'solo' }>['id'], (u: UnitSystem) => string> = {
  journey: () => 'Finish a journey',
  'workout-2h': () => 'Finish a workout of 2 h or more',
  'climb-2000': (u) => `Climb ${metres(2000, u)} in one ride`,
  'streak-7': () => 'Ride 7 days in a row',
}

const goal = (kind: 'distance' | 'time' | 'climb'): number => challengesFor('2000-01').find((c) => c.kind === kind)!.goal

export function unlockLabel(rule: Unlock, units: UnitSystem): string {
  switch (rule.kind) {
    case 'free':
      return 'Free'
    case 'rides':
      return rule.count === 1 ? 'Finish your first ride' : `Finish ${up(rule.count)} rides`
    case 'hours':
      return `Ride ${up(rule.hours)} h in total`
    case 'minutes':
      return `${MINUTES_FROM === 'all' ? 'Train' : 'Ride'} ${up(rule.min)} min in total`
    case 'hatch':
      return `Ride ${up(rule.min)} min in total, then a ride of ${rule.rideMin} min or more`
    case 'distance':
      return `Ride ${km(rule.km, units)} in total`
    case 'climb':
      return `Climb ${metres(rule.m, units)} in total`
    case 'journeys':
      return rule.count === 1 ? 'Finish a journey' : `Finish ${up(rule.count)} journeys`
    case 'achievement':
      return achievementsLabel(rule.ids)
    case 'month-goal':
      if (rule.goal === 'distance') return `Ride ${km(goal('distance') / 1000, units)} in a month`
      if (rule.goal === 'time') return `Ride ${up(goal('time') / 3600)} h in a month`
      return `Climb ${metres(goal('climb'), units)} in a month`
    case 'solo':
      return SOLO[rule.id](units)
    case 'secret':
    case 'mission':
      return 'Hidden'
    case 'bought':
      return `In the shop for ${group(rule.price)} Hogbucks`
  }
}

/** How far along a locked item is, in a line ("36 of 100 h"), from computeUnlocks' progress (km, h, m and counts). */
export function progressLabel(rule: Unlock, p: Progress, units: UnitSystem): string {
  const of = (a: string, b: string, unit: string) => `${a} of ${b}${unit ? ` ${unit}` : ''}`
  const dist = () => of(down(toMi(p.value, units)), up(toMi(p.target, units)), distanceUnit(units))
  const climb = () => of(down(toFt(p.value, units)), up(toFt(p.target, units)), elevationUnit(units))
  switch (rule.kind) {
    case 'rides':
      return of(down(p.value), up(p.target), 'rides')
    case 'hours':
      return of(down(p.value), up(p.target), 'h')
    case 'minutes':
      return of(down(p.value), up(p.target), 'min')
    case 'hatch':
      return p.value >= p.target ? `Ready to hatch on a ride of ${rule.rideMin} min or more` : of(down(p.value), up(p.target), 'min')
    case 'distance':
      return dist()
    case 'climb':
      return climb()
    case 'journeys':
      return of(down(p.value), up(p.target), 'journeys')
    case 'month-goal':
      if (rule.goal === 'distance') return `Best month ${dist()}`
      if (rule.goal === 'time') return `Best month ${of(down(p.value), up(p.target), 'h')}`
      return `Best month ${climb()}`
    case 'solo':
      if (rule.id === 'climb-2000') return `Best ${climb()}`
      if (rule.id === 'streak-7') return `Best ${of(down(p.value), up(p.target), 'days')}`
      if (rule.id === 'workout-2h') return `Longest workout ${of(String(Math.floor(p.value * 10 + 1e-9) / 10), up(p.target), 'h')}`
      return of(down(p.value), up(p.target), '')
    default:
      return ''
  }
}
