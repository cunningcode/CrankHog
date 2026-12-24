import { useEffect, useState } from 'react'
import { todaysReadiness, type TodaysReadiness } from './recovery'

/** How long Home waits for last night's numbers before going by form alone (offline, or a slow answer). */
export const READINESS_WAIT_MS = 5000

/**
 * Today's readiness for Home, read once and shared by the headline, the suggestion and the readiness card, so they
 * never disagree. Undefined while it's being read; null when there's nothing from last night, or nothing yet after
 * READINESS_WAIT_MS (a late answer still counts when it comes). Read again when `today` ('YYYY-MM-DD') changes.
 */
export function useReadiness(today: string): TodaysReadiness | null | undefined {
  const [read, setRead] = useState<{ day: string; value: TodaysReadiness | null } | null>(null)
  useEffect(() => {
    let live = true
    const wait = setTimeout(() => setRead({ day: today, value: null }), READINESS_WAIT_MS)
    void todaysReadiness()
      .catch(() => null)
      .then((value) => {
        clearTimeout(wait)
        if (live) setRead({ day: today, value })
      })
    return () => {
      live = false
      clearTimeout(wait)
    }
  }, [today])
  return read?.day === today ? read.value : undefined
}
