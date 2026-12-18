import { challengesFor } from '../community/boards'
import type { Unlock } from './unlock'

// What an item takes to get, for the one order the Trough and the Locker list everything in, least first (Ray's call,
// December 2026: "lowest to get to most to get, whether that is hogbucks or mins ridden"). A shop item costs its price; one earned by riding, the minutes it takes,
// worked out for what isn't counted in time from an easy ride: an hour a ride, 30 km/h, 600 m of climbing an hour.

/** A ride, min, for what's counted in rides. */
export const RIDE_MIN = 60
/** Riding pace, km/h, for what's counted in distance. */
export const RIDE_KMH = 30
/** Climbing, m an hour, for what's counted in metres up. */
export const CLIMB_M_PER_H = 600
/** A journey ridden to the end, min. */
export const JOURNEY_MIN = 600
/**
 * What each achievement takes, min of riding, as a rough guess for a rider starting out: one ride for what a ride
 * does, the rides of a week for a week's, and the training it takes for a number on the power curve (a W/kg FTP or a
 * 1,000 W sprint). Not exact: it only places them among the rest, so 4.5 W/kg never sorts ahead of googly eyes.
 */
export const ACHIEVEMENT_MIN: Readonly<Record<string, number>> = {
  'first-ride': 30,
  workout: 60,
  'ftp-test': 60,
  'early-bird': 60,
  'night-owl': 60,
  'two-hours': 120,
  'kj-1000': 120,
  'tss-100': 150,
  'week-3': 3 * 60,
  'week-5': 5 * 60,
  'rides-10': 10 * 60,
  'rides-50': 50 * 60,
  'rides-100': 100 * 60,
  'ftp-up': 3_000,
  'sprint-1000': 6_000,
  'wkg-3': 4_500,
  'wkg-3.5': 9_000,
  'wkg-4': 18_000,
  'wkg-4.5': 36_000,
}
/** An achievement the table doesn't know: a ride's worth. */
const ACHIEVEMENT_ELSE = 60

const goal = (kind: 'distance' | 'time' | 'climb'): number => challengesFor('2000-01').find((c) => c.kind === kind)!.goal
const distanceMin = (km: number) => (km / RIDE_KMH) * 60
const climbMin = (m: number) => (m / CLIMB_M_PER_H) * 60

/** The minutes of riding an item takes to earn (its price, for one bought); a secret's never counted (Infinity). */
export function troughCost(u: Unlock): number {
  switch (u.kind) {
    case 'free':
      return 0
    case 'minutes':
      return u.min
    case 'hatch':
      return u.min + u.rideMin
    case 'hours':
      return u.hours * 60
    case 'rides':
      return u.count * RIDE_MIN
    case 'distance':
      return distanceMin(u.km)
    case 'climb':
      return climbMin(u.m)
    case 'journeys':
      return u.count * JOURNEY_MIN
    case 'achievement':
      return u.ids.reduce((n, id) => n + (ACHIEVEMENT_MIN[id] ?? ACHIEVEMENT_ELSE), 0)
    case 'month-goal':
      // the challenge's goal: metres for distance, seconds for time, metres up for climbing
      return u.goal === 'distance' ? distanceMin(goal('distance') / 1000) : u.goal === 'time' ? goal('time') / 60 : climbMin(goal('climb'))
    case 'solo':
      return u.id === 'journey' ? JOURNEY_MIN : u.id === 'workout-2h' ? 120 : u.id === 'climb-2000' ? climbMin(2000) : 7 * RIDE_MIN
    case 'secret':
    case 'mission':
      return Infinity
    case 'bought':
      return u.price
  }
}

/** The minutes an item's card shows, when it's earned by time and nothing else: exact, never an estimate. */
export function minutesShown(u: Unlock): number | null {
  if (u.kind === 'minutes') return u.min
  if (u.kind === 'hours') return u.hours * 60
  if (u.kind === 'hatch') return u.min
  return null
}
