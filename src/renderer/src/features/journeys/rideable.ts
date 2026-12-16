import { useLiveQuery } from 'dexie-react-hooks'
import type { Journey } from '@core/journeys/progress'
import { db } from '../../db/db'
import { CATALOGUE } from '../../journeys/catalogue'
import { listRoutes } from '../../routes/routes-repo'
import { rideableJourneys } from './route-partway'

/**
 * The unfinished journeys a ride can carry on, newest first: a journey on a route that's since been deleted has no
 * road left, so it's left out of the route card, the chooser and "Where to?" (the ride would go somewhere random).
 */
export function useRideableJourneys(): Journey[] {
  return useLiveQuery(
    async () => {
      const [journeys, routes] = await Promise.all([db().journeys.toArray(), listRoutes()])
      return rideableJourneys(journeys, new Set([...CATALOGUE.map((c) => c.id), ...routes.map((r) => `route:${r.id}`)]))
    },
    [],
    [],
  )
}
