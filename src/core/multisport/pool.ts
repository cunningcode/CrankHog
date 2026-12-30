// The pool a swim is written for, when it doesn't say (a plan's or the coach's swims have steps and no `pool:` line).
import type { PoolLength, SessionSection } from './model'

/** 25 yd for a swim whose distances are all in yards, else null: metres say nothing of 25 m or 50 m. */
export function yardPool(sections: readonly SessionSection[]): PoolLength | null {
  const distances = sections.flatMap((s) => s.steps).filter((st) => st.distanceM !== undefined)
  return distances.length > 0 && distances.every((st) => st.distanceUnit === 'y') ? '25y' : null
}
