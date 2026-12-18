// How an item is earned. Data only for now: the rules are worked out from the
// rider's rides later (simulated rides never count), except the secret, which
// the rider finds.

export type Unlock =
  | { kind: 'free' }
  /** Real rides finished, ever. */
  | { kind: 'rides'; count: number }
  /** Moving time, ever. */
  | { kind: 'hours'; hours: number }
  /** Minutes trained, ever: the minutes ladder (MINUTES_FROM says which sports count). */
  | { kind: 'minutes'; min: number }
  /**
   * The egg hatching (Ray's call, December 2026): `min` minutes trained, then a ride of `rideMin` or more, on which it
   * hatches the moment both are true (the Pixel Road shows it happen, hatch.ts).
   */
  | { kind: 'hatch'; min: number; rideMin: number }
  | { kind: 'distance'; km: number }
  /** Climbing, ever, m. */
  | { kind: 'climb'; m: number }
  /** Journeys ridden to the end, ever. */
  | { kind: 'journeys'; count: number }
  /** Every one of these achievements (ids from core/metrics/achievements). */
  | { kind: 'achievement'; ids: readonly string[] }
  /** One of the monthly challenge goals, met with the rider's own rides in a calendar month. */
  | { kind: 'month-goal'; goal: 'distance' | 'time' | 'climb' }
  | { kind: 'solo'; id: 'journey' | 'workout-2h' | 'climb-2000' | 'streak-7' }
  /** Found, not earned: the Roman set's word typed on the Wardrobe, or the brainrot one typed anywhere. */
  | { kind: 'secret'; id: 'spqr' | 'mog' }
  /**
   * A hidden mission ridden to its end on a real ride (Operation Hoarfrost, core/missions/hoarfrost): its kit stays
   * unlisted until then, like a secret, and opens from the saved ride on every device.
   */
  | { kind: 'mission'; id: 'hoarfrost' }
  /** Bought with Hogbucks in the shop (core/hogbucks/shop.ts): open once the database says the rider owns it. `price` is for its card. */
  | { kind: 'bought'; price: number }

/**
 * Which minutes the minutes ladder counts: rides only (moving time, as `hours` does), or the other sports CrankHog
 * keeps too (runs, swims and the rest, from FIT files and intervals.icu). Ray's call; rides only until he makes it.
 */
/** Items that stay out of the lists until they're open: found secrets and the missions' kit. */
export const hiddenUntilOpen = (u: Unlock): boolean => u.kind === 'secret' || u.kind === 'mission'

export const MINUTES_FROM: 'rides' | 'all' = 'rides'
