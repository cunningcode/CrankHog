import { createHashHistory, createRoute, createRouter, lazyRouteComponent, redirect } from '@tanstack/react-router'
import { RouteError } from './RouteError'
import { HomePage } from '../features/home/HomePage'
import { DevicesPage } from '../features/devices/DevicesPage'
import { RidePage } from '../features/ride/RidePage'
import { WorkoutsPage } from '../features/workouts/WorkoutsPage'
import { BuilderPage } from '../features/builder/BuilderPage'
import { parseBuilderSearch } from '../features/builder/search'
import { HistoryPage } from '../features/history/HistoryPage'
import { JourneyPage } from '../features/history/JourneyPage'
import { RideDetailPage } from '../features/history/RideDetailPage'
import { GarminActivityPage } from '../features/garmin/GarminActivityPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { FitnessPage } from '../features/fitness/FitnessPage'
import { CoachChatPage } from '../features/ai/CoachChatPage'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { RoutesPage } from '../features/routes/RoutesPage'
import { CommunityPage } from '../features/community/CommunityPage'
import { FriendRidePage } from '../features/community/FriendRidePage'
import { FriendGarminPage } from '../features/community/FriendGarminPage'
import { RiderProfilePage } from '../features/community/RiderProfilePage'
import { CrewPage } from '../features/community/CrewPage'
import { AddFriendPage } from '../features/community/AddFriendPage'
import { JoinCrewPage } from '../features/community/JoinCrewPage'
import { WrappedPage } from '../features/community/WrappedPage'
import { WatchPage } from '../features/watch/WatchPage'
import { GymPage } from '../features/gym/GymPage'
import { YouPage, type YouTab } from '../features/you/YouPage'
import { TroughPage } from '../features/wardrobe/WardrobePage'
import { parseTroughSearch, type TroughPart } from '../features/wardrobe/trough-search'
import { isNative } from '../platform/native'
import { GAME_CAMPAIGN, GAME_HOME, GAME_ROUTES } from '@game/routes'
import { rootRoute } from './root-route'

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage })

const rideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ride',
  validateSearch: (s: Record<string, unknown>): { choose?: string } => (typeof s.choose === 'string' ? { choose: s.choose } : {}),
  component: RidePage,
})
const workoutsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workouts',
  validateSearch: (s: Record<string, unknown>): { filter?: string; open?: string } => ({
    ...(typeof s.filter === 'string' ? { filter: s.filter } : {}),
    ...(typeof s.open === 'string' ? { open: s.open } : {}),
  }),
  component: WorkoutsPage,
})
const builderRoute = createRoute({ getParentRoute: () => rootRoute, path: '/builder', validateSearch: parseBuilderSearch, component: BuilderPage })
// a gym session as it's done; `routine`: the session in the library to do
const gymRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/gym',
  validateSearch: (s: Record<string, unknown>): { routine?: string } => (typeof s.routine === 'string' ? { routine: s.routine } : {}),
  component: GymPage,
})
const routesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/routes',
  // `open`: a route to open at once (a crew race's course, just saved from its Race tab)
  validateSearch: (s: Record<string, unknown>): { open?: string } => (typeof s.open === 'string' ? { open: s.open } : {}),
  component: RoutesPage,
})
const devicesRoute = createRoute({ getParentRoute: () => rootRoute, path: '/devices', component: DevicesPage })
const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/history',
  validateSearch: (s: Record<string, unknown>): { tab?: 'journeys' } => (s.tab === 'journeys' ? { tab: 'journeys' } : {}),
  component: HistoryPage,
})
const rideDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/history/$rideId',
  // `journey`: opened from that journey's page, so its back link goes there
  validateSearch: (s: Record<string, unknown>): { journey?: string } => (typeof s.journey === 'string' ? { journey: s.journey } : {}),
  component: RideDetailPage,
})
// a journey from start to wherever it's got: its totals and rides
const journeyDetailRoute = createRoute({ getParentRoute: () => rootRoute, path: '/history/journey/$journeyId', component: JourneyPage })
// a Garmin Connect activity's page: its charts, route, laps and zones
const activityDetailRoute = createRoute({ getParentRoute: () => rootRoute, path: '/history/activity/$activityId', component: GarminActivityPage })
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  // the tab, `predictions: 'open'` to open Race predictions in Community (from a crew race's pacing plan), `alerts:
  // 'open'` to go to Community's Alerts when friends ride (where WHOOP's morning text gets its number), `field:
  // 'maxHr'` to go to Athlete & FTP's max heart rate (from the piggy bank's zones), and `garmin`: a Garmin sign-in's
  // claim, from Garmin's landing page to the web app (in the URL's fragment, never sent anywhere)
  validateSearch: (s: Record<string, unknown>): { tab?: string; predictions?: 'open'; alerts?: 'open'; field?: 'maxHr'; garmin?: string } => ({
    ...(typeof s.tab === 'string' ? { tab: s.tab } : {}),
    ...(s.predictions === 'open' ? { predictions: 'open' as const } : {}),
    ...(s.alerts === 'open' ? { alerts: 'open' as const } : {}),
    ...(s.field === 'maxHr' ? { field: 'maxHr' as const } : {}),
    ...(typeof s.garmin === 'string' && /^[A-Za-z0-9-]{10,20}$/.test(s.garmin) ? { garmin: s.garmin } : {}),
  }),
  component: SettingsPage,
})
const calendarRoute = createRoute({ getParentRoute: () => rootRoute, path: '/calendar', component: CalendarPage })
const fitnessRoute = createRoute({ getParentRoute: () => rootRoute, path: '/fitness', component: FitnessPage })
const coachRoute = createRoute({ getParentRoute: () => rootRoute, path: '/coach', component: CoachChatPage })
const youRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/you',
  validateSearch: (s: Record<string, unknown>): { tab?: YouTab; slot?: TroughPart; view?: 'activities' } => ({
    ...(s.tab === 'profile' || s.tab === 'locker' || s.tab === 'wardrobe' || s.tab === 'hogbucks' || s.tab === 'shop' ? { tab: s.tab } : {}),
    ...parseTroughSearch(s),
    // the profile's Activities tab
    ...(s.view === 'activities' ? { view: 'activities' as const } : {}),
  }),
  // the Wardrobe is the Locker now, and the shop the Trough, a tab of its own; old links still get there
  beforeLoad: ({ search }) => {
    if (search.tab === 'wardrobe') throw redirect({ to: '/you', search: { tab: 'locker', ...(search.slot ? { slot: search.slot } : {}) } })
    if (search.tab === 'shop') throw redirect({ to: '/trough' })
  },
  component: YouPage,
})
// the Trough: the Hogbucks shop, a tab of its own (what the rider has is their Locker, on the You page)
const troughRoute = createRoute({ getParentRoute: () => rootRoute, path: '/trough', validateSearch: parseTroughSearch, component: TroughPage })
// the Wardrobe is the Locker now, on the You page; old links (and muscle memory) still get there
const wardrobeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/wardrobe',
  beforeLoad: () => {
    throw redirect({ to: '/you', search: { tab: 'locker' } })
  },
})
const communityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/community',
  // the tab, and on the feed a ride to put first (from the Inbox)
  validateSearch: (s: Record<string, unknown>): { tab?: string; ride?: string } => ({
    ...(typeof s.tab === 'string' ? { tab: s.tab } : {}),
    ...(typeof s.ride === 'string' ? { ride: s.ride } : {}),
  }),
  component: CommunityPage,
})
const friendRideRoute = createRoute({ getParentRoute: () => rootRoute, path: '/community/ride/$activityId', component: FriendRidePage })
// a friend's Garmin activity: a ride by its feed card's id, anything else (`t=sport`) by its profile entry's
const friendGarminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/community/garmin/$activityId',
  validateSearch: (s: Record<string, unknown>): { t?: 'sport' } => (s.t === 'sport' ? { t: 'sport' } : {}),
  component: FriendGarminPage,
})
// a rider's profile: its overview, or (`view=activities`) everything they've shared
const riderRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/community/rider/$userId',
  validateSearch: (s: Record<string, unknown>): { view?: 'activities' } => (s.view === 'activities' ? { view: 'activities' } : {}),
  component: RiderProfilePage,
})
const watchRoute = createRoute({ getParentRoute: () => rootRoute, path: '/community/watch/$userId', component: WatchPage })
const crewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/community/crew/$crewId',
  // the tab: the race, the board or the smack board
  validateSearch: (s: Record<string, unknown>): { tab?: string } => (typeof s.tab === 'string' ? { tab: s.tab } : {}),
  component: CrewPage,
})
// where a crew's link lands (the site's join page opens it): join, then the crew
const joinCrewRoute = createRoute({ getParentRoute: () => rootRoute, path: '/community/join/$code', component: JoinCrewPage })
// where a rider's invite link lands: sign in, then add them
const addFriendRoute = createRoute({ getParentRoute: () => rootRoute, path: '/community/add/$code', component: AddFriendPage })
const wrappedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/community/wrapped',
  validateSearch: (s: Record<string, unknown>): { year?: number } => (typeof s.year === 'number' && Number.isInteger(s.year) ? { year: s.year } : {}),
  component: WrappedPage,
})

// the usage stats for CrankHog's admins (crankhog.app/admin opens the web app's); not in the sidebar, fetched only when
// opened, and not in the iPhone app at all (App Review: no hidden screens there)
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  beforeLoad: () => {
    if (isNative()) throw redirect({ to: '/' })
  },
  component: lazyRouteComponent(() => import('../features/admin/AdminPage'), 'AdminPage'),
})

// Hoggeymon (fetched only when opened; not in the iPhone app): first the choice of campaign or multiplayer (Ray, December
// 2026); what each opens is the game's to say (`@game/routes`): its title screen, coming soon, in a build without it
const pokehogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pokehog',
  beforeLoad: () => {
    if (isNative()) throw redirect({ to: '/' })
  },
  component: GAME_HOME,
})

const pokehogCampaignRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pokehog/campaign',
  beforeLoad: () => {
    if (isNative()) throw redirect({ to: '/' })
  },
  component: GAME_CAMPAIGN,
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  rideRoute,
  workoutsRoute,
  calendarRoute,
  devicesRoute,
  historyRoute,
  rideDetailRoute,
  journeyDetailRoute,
  activityDetailRoute,
  settingsRoute,
  fitnessRoute,
  coachRoute,
  youRoute,
  wardrobeRoute,
  troughRoute,
  communityRoute,
  friendRideRoute,
  friendGarminRoute,
  riderRoute,
  watchRoute,
  crewRoute,
  joinCrewRoute,
  addFriendRoute,
  wrappedRoute,
  builderRoute,
  gymRoute,
  routesRoute,
  adminRoute,
  pokehogRoute,
  pokehogCampaignRoute,
  ...GAME_ROUTES,
])

export const router = createRouter({ routeTree, history: createHashHistory(), defaultPreload: false, defaultErrorComponent: RouteError })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
