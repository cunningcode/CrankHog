import { challengesFor } from '../community/boards'
import { CATALOG, itemById } from './catalog'
import { SLOTS, type Slot } from './look'
import { DEFAULT_OUTFIT, type Outfit } from './outfit'
import { MINUTES_FROM, type Unlock } from './unlock'

// What a rider has earned, worked out from their rides every time (nothing is
// stored but the secrets they've found). Simulated rides never count. Times
// are the rider's own: a day or a month is the local one where the ride began.

export interface UnlockRide {
  id: string
  startedAt: number
  movingS: number
  distanceM: number
  climbM: number | null
  kind: string
  simulated: boolean
  /** Minutes east of UTC where the ride began. */
  utcOffsetMin: number
  /** A hidden mission this ride rode to its end (core/missions), like 'hoarfrost'. */
  mission?: string
}

export interface UnlockInput {
  rides: readonly UnlockRide[]
  /** Ids of the achievements earned (core/metrics/achievements). */
  achievements: ReadonlySet<string>
  /** Journeys ridden to the end. */
  journeysFinished: number
  /** Secrets found, like 'spqr'. */
  secrets: readonly string[]
  /** Minutes of the other sports (runs, swims and the rest), counted on the minutes ladder when MINUTES_FROM says so. */
  otherMinutes?: number
  /** Which minutes the ladder counts (MINUTES_FROM unless a test says otherwise). */
  minutesFrom?: 'rides' | 'all'
  /** Wardrobe items bought with Hogbucks (the `bought` unlock), as the database says. */
  bought?: ReadonlySet<string>
}

export interface Progress {
  value: number
  target: number
}

export interface Unlocks {
  unlocked: ReadonlySet<string>
  /** How far along a locked item is, where that can be counted. */
  progress: Readonly<Record<string, Progress>>
  /** Minutes trained, as the minutes ladder counts them (the ducklings, the beard and the egg grow with them). */
  minutes: number
  /** Minutes ridden: the egg hatches on a ride, so it's counted in these alone, whatever else the ladder counts. */
  rideMinutes: number
}

const DAY = 86_400_000
const H = 3600

const localDay = (r: UnlockRide): number => Math.floor((r.startedAt + r.utcOffsetMin * 60_000) / DAY)
const localMonth = (r: UnlockRide): string => {
  const d = new Date(r.startedAt + r.utcOffsetMin * 60_000)
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}`
}

const goal = (kind: 'distance' | 'time' | 'climb'): number => challengesFor('2000-01').find((c) => c.kind === kind)!.goal

/** The best month's total for one monthly goal, in its own units (km, h or m). */
function bestMonth(rides: readonly UnlockRide[], kind: 'distance' | 'time' | 'climb'): number {
  const sums = new Map<string, number>()
  for (const r of rides) {
    const v = kind === 'distance' ? r.distanceM / 1000 : kind === 'time' ? r.movingS / H : (r.climbM ?? 0)
    sums.set(localMonth(r), (sums.get(localMonth(r)) ?? 0) + v)
  }
  return Math.max(0, ...sums.values())
}

/** Whether the egg has hatched: on a ride of `rideMin` or more, by the end of which `min` minutes were in. */
function hatched(rides: readonly UnlockRide[], u: Extract<Unlock, { kind: 'hatch' }>): boolean {
  let prior = 0
  for (const r of [...rides].sort((a, b) => a.startedAt - b.startedAt)) {
    if (hatchAtS(prior, u) <= r.movingS) return true
    prior += r.movingS / 60
  }
  return false
}

/**
 * How far into a ride the egg hatches, s, for a rider with `priorMin` minutes in before it: at `rideMin` minutes, or
 * later if the ride is what takes them past `min`.
 */
export function hatchAtS(priorMin: number, u: { min: number; rideMin: number }): number {
  return Math.max(u.rideMin, u.min - priorMin) * 60
}

/** The longest run of consecutive days with a ride. */
function bestStreak(rides: readonly UnlockRide[]): number {
  const days = [...new Set(rides.map(localDay))].sort((a, b) => a - b)
  let best = 0
  let run = 0
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && days[i] === days[i - 1]! + 1 ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}

export function computeUnlocks(input: UnlockInput): Unlocks {
  const rides = input.rides.filter((r) => !r.simulated)
  const totals = {
    rides: rides.length,
    hours: rides.reduce((s, r) => s + r.movingS, 0) / H,
    km: rides.reduce((s, r) => s + r.distanceM, 0) / 1000,
    climbM: rides.reduce((s, r) => s + (r.climbM ?? 0), 0),
  }
  const rideMinutes = totals.hours * 60
  const minutes = rideMinutes + ((input.minutesFrom ?? MINUTES_FROM) === 'all' ? Math.max(0, input.otherMinutes ?? 0) : 0)
  const month = { distance: bestMonth(rides, 'distance'), time: bestMonth(rides, 'time'), climb: bestMonth(rides, 'climb') }
  const solo = {
    journey: input.journeysFinished,
    'workout-2h': Math.max(0, ...rides.filter((r) => r.kind === 'workout').map((r) => r.movingS / H)),
    'climb-2000': Math.max(0, ...rides.map((r) => r.climbM ?? 0)),
    'streak-7': bestStreak(rides),
  }
  const SOLO_TARGET = { journey: 1, 'workout-2h': 2, 'climb-2000': 2000, 'streak-7': 7 } as const

  /** Where an item stands: open, or how far along (null when it can't be counted). */
  const standing = (u: Unlock): { open: boolean; progress: Progress | null } => {
    const at = (value: number, target: number) => ({ open: value >= target, progress: { value: Math.floor(value * 10) / 10, target } })
    switch (u.kind) {
      case 'free':
        return { open: true, progress: null }
      case 'rides':
        return at(totals.rides, u.count)
      case 'hours':
        return at(totals.hours, u.hours)
      case 'minutes':
        return at(minutes, u.min)
      case 'hatch':
        // until it hatches, how far toward the minutes (all of them in: it's waiting for a long enough ride)
        return hatched(rides, u) ? { open: true, progress: null } : { open: false, progress: { value: Math.floor(Math.min(rideMinutes, u.min) * 10) / 10, target: u.min } }
      case 'distance':
        return at(totals.km, u.km)
      case 'climb':
        return at(totals.climbM, u.m)
      case 'journeys':
        return at(input.journeysFinished, u.count)
      case 'achievement':
        return { open: u.ids.every((id) => input.achievements.has(id)), progress: null }
      case 'month-goal': {
        const target = u.goal === 'distance' ? goal('distance') / 1000 : u.goal === 'time' ? goal('time') / H : goal('climb')
        return at(month[u.goal], target)
      }
      case 'solo':
        return at(solo[u.id], SOLO_TARGET[u.id])
      case 'secret':
        return { open: input.secrets.includes(u.id), progress: null }
      case 'mission':
        return { open: rides.some((r) => r.mission === u.id), progress: null }
      case 'bought':
        // decided per item, below
        return { open: false, progress: null }
    }
  }

  const unlocked = new Set<string>()
  const progress: Record<string, Progress> = {}
  for (const item of CATALOG) {
    // a bought item behind a secret opens only once that's found too (never on the iPhone, which leaves the secret out)
    const s = item.unlock.kind === 'bought' ? { open: (input.bought?.has(item.id) ?? false) && (!item.secret || input.secrets.includes(item.secret)), progress: null } : standing(item.unlock)
    if (s.open) unlocked.add(item.id)
    else if (s.progress) progress[item.id] = s.progress
  }
  return { unlocked, progress, minutes: Math.floor(minutes), rideMinutes: rideMinutes }
}

/** What the rider actually wears: their choice where it's open and in the right slot, else that slot's default. */
export function wornOutfit(chosen: Partial<Outfit>, unlocked: ReadonlySet<string>): Outfit {
  const pick = (slot: Slot): string => {
    const id = chosen[slot]
    return id && itemById(id)?.slot === slot && unlocked.has(id) ? id : DEFAULT_OUTFIT[slot]
  }
  return Object.fromEntries(SLOTS.map((s) => [s, pick(s)])) as Outfit
}

/** The items open in `after` and not in `before`, in catalogue order. */
export function newlyUnlocked(before: Unlocks, after: Unlocks): string[] {
  return CATALOG.filter((i) => after.unlocked.has(i.id) && !before.unlocked.has(i.id)).map((i) => i.id)
}
