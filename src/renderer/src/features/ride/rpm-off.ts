import { useLive } from '../../stores/live'
import { useRide } from '../../stores/ride'

/** Whether the rider is spinning outside the step's cadence range just now, so "On target" agrees with the coach and the training card. */
export function useRpmOff(): 'high' | 'low' | null {
  const cadence = useLive((f) => f.cadence)
  const want = useRide((s) => s.plan?.cadence ?? null)
  if (!want || cadence === null) return null
  if (want.high !== undefined && cadence > want.high) return 'high'
  if (want.low !== undefined && cadence < want.low) return 'low'
  return null
}
