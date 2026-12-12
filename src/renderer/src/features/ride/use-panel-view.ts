import { courseTickOf, useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { panelViews, realMapAllowed, shownView, type PanelView } from './ride-views'

/** The views this ride can show, and the one on screen (null: nothing to show). */
export function usePanelView(): { views: PanelView[]; shown: PanelView | null } {
  const rideAlong = useSettings((s) => s.coach.rideAlong !== 'off')
  const chosen = useSettings((s) => s.journeys.view)
  const realMap = useSettings((s) => s.journeys.realMap)
  // a journey, or a route ride of a real road: its course, once the ride's first tick has put the rider on it
  const course = useRide((s) => (courseTickOf(s) ? s.journeyCourse : null))
  const views = panelViews({ rideAlong, journey: course !== null, tiles: course !== null && realMapAllowed(realMap, course.id, course.public) })
  return { views, shown: shownView(chosen, views) }
}
