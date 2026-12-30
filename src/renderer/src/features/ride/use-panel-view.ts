import { courseTickOf, useRide, viewTickOf } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { panelViews, realMapAllowed, shownView, type PanelView } from './ride-views'

/** The views this ride can show, the one on screen (null: nothing to show), and whether its map is the real one (`tiles`). */
export function usePanelView(): { views: PanelView[]; shown: PanelView | null; tiles: boolean } {
  const rideAlong = useSettings((s) => s.coach.rideAlong !== 'off')
  const chosen = useSettings((s) => s.journeys.view)
  const realMap = useSettings((s) => s.journeys.realMap)
  // a journey, or a route ride of a real road: its course, once the ride's first tick has put the rider on it
  const course = useRide((s) => (courseTickOf(s) ? s.journeyCourse : null))
  // every ride has a road to draw in 3D, once it's started
  const road = useRide((s) => viewTickOf(s) !== null)
  const views = panelViews({ rideAlong, journey: course !== null, road })
  return { views, shown: shownView(chosen, views), tiles: course !== null && realMapAllowed(realMap, course.id, course.public) }
}
