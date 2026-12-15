import { lazy, Suspense, useState } from 'react'
import type { Route } from '@core/routes/model'
import { quietly } from '../../app/stale-build'
import type { RouteEntry } from '../../routes/routes-repo'
import { useSettings } from '../../stores/settings'
import { FailsQuietly } from '../../ui/FailsQuietly'
import { realMapAllowed } from '../ride/ride-views'
import { RouteOutline } from './RouteOutline'

const CourseMap = lazy(() => quietly(() => import('../community/crew/CourseMap')).then((m) => ({ default: m.CourseMap })))

/**
 * The route on the race page's map (crew/CourseMap.tsx: aerial photos, the course in orange with arrows, a green start
 * and a checkered finish) where Settings → Journeys → Real map lets it out (`realMapAllowed`: a rider's own import
 * only under For my imported routes too, as it can start at their door; a race course saved from the race under the
 * default too). Otherwise, offline, or for a demo route or a shared track, which have no real streets under them, the
 * outline drawn here.
 */
export function RouteMap({ route, entry }: { route: Route; entry: RouteEntry }) {
  const realMap = useSettings((s) => s.journeys.realMap)
  const [failed, setFailed] = useState(false)
  const road = !entry.builtin && entry.sharedTrack === null && route.source !== 'synthetic'
  const allowed = road && realMapAllowed(realMap, `route:${route.id}`, route.public === true)
  if (allowed && !failed) {
    return (
      <FailsQuietly onFail={() => setFailed(true)}>
        <Suspense fallback={<div className="min-h-[260px] rounded-xl border border-line bg-panel-2/40" />}>
          <CourseMap key={route.id} route={route} height={260} stretch className="rounded-xl" onFail={() => setFailed(true)} />
        </Suspense>
      </FailsQuietly>
    )
  }
  return (
    <div className="rounded-xl border border-line bg-panel-2/40 p-2">
      <RouteOutline route={route} height={210} title={`${entry.name} route outline, north up`} testId="route-map" />
      {road && !allowed && (
        <p className="px-2 pb-1 text-xs text-ink-faint" data-testid="route-map-hint">
          Drawn here, with no map service told where it is.{' '}
          {route.public === true ? 'Turn on Settings → Journeys → Real map to see it on the map.' : 'Set Settings → Journeys → Real map to For my imported routes too to see it on the map.'}
        </p>
      )}
    </div>
  )
}
