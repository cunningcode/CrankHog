// The second way into the mission (Jackson's, December 2026): hold a
// shifter's Easier and Harder together for two seconds while no ride records,
// or the arrow keys ↑ and ↓ on the Ride page. Fed each button going down and
// coming up; fires once a hold, when both have been down together long enough.

export type ChordKey = 'up' | 'down'

/** How long both have to be held, ms. */
export const CHORD_HOLD_MS = 2000

export class ChordHold {
  private readonly downAt = new Map<ChordKey, number>()
  private fired = false

  constructor(private readonly holdMs: number = CHORD_HOLD_MS) {}

  down(key: ChordKey, t: number): void {
    if (!this.downAt.has(key)) this.downAt.set(key, t)
  }

  up(key: ChordKey): void {
    this.downAt.delete(key)
    this.fired = false
  }

  /** Forgets every button (a ride starting, a device dropping). */
  reset(): void {
    this.downAt.clear()
    this.fired = false
  }

  /** True once, the first time it's asked after both have been held together for the hold. */
  poll(t: number): boolean {
    const a = this.downAt.get('up')
    const b = this.downAt.get('down')
    if (a === undefined || b === undefined || this.fired) return false
    if (t - Math.max(a, b) < this.holdMs) return false
    this.fired = true
    return true
  }
}
