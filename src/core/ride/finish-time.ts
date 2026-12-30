/** A change smaller than this is the clock and the ride's once-a-second numbers out of step, not a new finish. */
const STEADY_MS = 3000

/**
 * When the ride ends if it goes on from now, wall-clock ms; null with no end in sight, or already past it. While the
 * ride is paused what's left stands still, so it moves later. `shown` is the one on screen, kept while the new one is
 * within a few seconds of it, so a finish on the edge of a minute doesn't flip between the two.
 */
export function finishAt(now: number, remainingS: number | null, shown: number | null = null): number | null {
  if (remainingS === null || !Number.isFinite(remainingS) || remainingS <= 0) return null
  const at = now + remainingS * 1000
  return shown !== null && Math.abs(at - shown) < STEADY_MS ? shown : at
}
