// The ride screen's big panel: on every ride the 3D view and the 2D view, the
// 16-bit Pixel Road, and on a real road the map too. One shows at a time, switched
// by tabs, and the choice is kept in settings. Pure, so it is tested without a DOM.
import type { AppSettings } from '@shared/settings'

/**
 * A panel view as stored. 'road' is the 2D view: once the coach's little flat road, now the Pixel Road, so a
 * rider who chose 2D before still gets it and an older build still knows the value.
 */
export type PanelView = AppSettings['journeys']['view']
type RealMap = AppSettings['journeys']['realMap']

/**
 * Whether a course gets the real map, the one place that's decided. Imported routes ("route:<id>") are the rider's own,
 * which can start at their door, so they stay offline unless the rider says so ('all'); a public one (`isPublic`, a
 * crew race's course saved from the race: Route.public, JourneyCourse.public) is shown as the shipped journeys are.
 */
export function realMapAllowed(setting: RealMap, courseId: string, isPublic = false): boolean {
  if (setting === 'off') return false
  return setting === 'all' || isPublic || !courseId.startsWith('route:')
}

/**
 * The views this ride can show, in tab order: 3D first (the default), the map, then the Pixel Road. 3D needs only a road
 * to draw (`road`, which every ride has from its first tick): without the real map its country is made up on the device
 * and nothing is downloaded (features/journeys/use-ground.ts). The map is for a road that's somewhere (`journey`).
 */
export function panelViews(o: { rideAlong: boolean; journey: boolean; road: boolean }): PanelView[] {
  const views: PanelView[] = []
  if (o.road) views.push('3d')
  if (o.journey) views.push('map')
  // the coach rides along on the Pixel Road, so the ride-along switch in Settings offers it
  if (o.rideAlong) views.push('road')
  return views
}

/** What goes in the chosen view's place when the ride can't show it: the nearest thing to it. */
const STAND_INS: Record<PanelView, PanelView[]> = {
  road: ['3d', 'map'],
  map: ['3d', 'road'],
  '3d': ['map', 'road'],
}

/** The view to show: the rider's choice when this ride has it, otherwise its nearest stand-in, or null for none at all. */
export function shownView(chosen: PanelView, views: readonly PanelView[]): PanelView | null {
  if (views.includes(chosen)) return chosen
  return STAND_INS[chosen].find((v) => views.includes(v)) ?? null
}

/**
 * The views a ride offers and the one it starts on, from the rider's choices. Where 3D is the real map (`tiles`) that's
 * `view`, as it always was. Elsewhere 3D stands on country made up on the device, new on those rides, so they keep to
 * the Pixel Road until the rider picks 3D on one (`madeView`), and with the Pixel Road hidden (ride-along off) they
 * offer no 3D panel until then; until 3D is picked they show what they did before it, a journey's flat map unless the
 * Pixel Road was picked as `view`.
 */
export function panelChoice(o: {
  views: readonly PanelView[]
  tiles: boolean
  view: PanelView
  madeView: AppSettings['journeys']['madeView']
  rideAlong: boolean
}): { views: PanelView[]; shown: PanelView | null; made: boolean } {
  if (o.tiles) return { views: [...o.views], shown: shownView(o.view, o.views), made: false }
  const views = !o.rideAlong && o.madeView !== '3d' ? o.views.filter((v) => v !== '3d') : [...o.views]
  // what these rides showed before they had 3D: a journey's flat map unless the Pixel Road was picked, else the Pixel Road
  const before: PanelView = o.view !== 'road' && views.includes('map') ? 'map' : 'road'
  const chosen = o.madeView === '3d' ? '3d' : before
  return { views, shown: shownView(chosen, views), made: true }
}

/**
 * Whether the view on screen can open to the whole window. 3D can on any ride. The map can only where the real map is
 * allowed (`tiles`: with it off, or for a route kept offline, the map is a line drawn on its own). The Pixel Road needs nothing downloaded, so it opens on any ride, while it's riding and open on the ride
 * screen (`roadReady`): folded, there's no picture to blow up.
 */
export function canExpand(shown: PanelView | null, views: readonly PanelView[], o: { roadReady?: boolean; tiles?: boolean } = {}): boolean {
  if (shown === null || !views.includes(shown)) return false
  if (shown === 'road') return o.roadReady === true
  return shown === '3d' || o.tiles === true
}

/** The views the whole window can switch between: those of this ride's views that can open to it, in tab order. */
export function expandableViews(views: readonly PanelView[], o: { roadReady?: boolean; tiles?: boolean } = {}): PanelView[] {
  return views.filter((v) => canExpand(v, views, o))
}

export const VIEW_LABELS: Record<PanelView, { label: string; hint: string }> = {
  road: { label: 'Pixel road', hint: 'You, your coach and Sir Loin in a 16-bit world' },
  map: { label: 'Map', hint: 'The road on a map' },
  '3d': { label: '3D', hint: 'The road in 3D, hills and all' },
}
