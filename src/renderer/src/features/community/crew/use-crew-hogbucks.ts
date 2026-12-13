// A crew's Hogbucks as its page shows them (hogbucks_crew): the pot, what it bought,
// hog of the week (the database works it out when it's due, as the crew is read)
// and the bounties. Read on opening and every few minutes while on screen.
import { useCallback, useEffect, useState } from 'react'
import type { CrewHogbucks } from '@core/hogbucks/crew-pot'
import { useCloud } from '../../../cloud/runtime'
import { hogbucksCloud } from '../../../hogbucks/client'
import { onScreen } from './use-crew-race'

/** The crew's Hogbucks; `active` false (not this rider's crew, or signed out) fetches nothing. */
export function useCrewHogbucks(crewId: string, active: boolean) {
  const signedIn = useCloud((s) => s.status.signedIn)
  // kept with the crew it's for, so another crew's never shows while this one loads
  const [got, setGot] = useState<{ crew: string; data: CrewHogbucks } | null>(null)
  const reload = useCallback(
    () =>
      hogbucksCloud.crew(crewId).then(
        (data) => setGot({ crew: crewId, data }),
        () => undefined,
      ),
    [crewId],
  )
  useEffect(() => {
    if (!active || !signedIn) return
    void reload()
    const t = setInterval(() => {
      if (onScreen()) void reload()
    }, 5 * 60_000)
    return () => clearInterval(t)
  }, [active, signedIn, reload])
  return { data: got?.crew === crewId ? got.data : null, reload }
}
