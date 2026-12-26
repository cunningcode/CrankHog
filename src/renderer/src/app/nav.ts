import {
  Activity,
  Bluetooth,
  Gamepad2,
  CalendarDays,
  Hammer,
  History,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  Mountain,
  Settings,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react'

/**
 * Where a tab sits in the sidebar: Home on its own at the top; what's coming (plan), what's been done (progress) and
 * who's with you (people) under their labels; games in a Play corner of their own near the foot, apart from training
 * (Ray's pick, December 2026: Hoggeymon as a card there, `PlayCorner`); setting up the app at the foot.
 */
export type NavGroup = 'top' | 'plan' | 'progress' | 'people' | 'play' | 'setup'

export interface NavItem {
  to: '/' | '/ride' | '/workouts' | '/calendar' | '/builder' | '/routes' | '/history' | '/fitness' | '/coach' | '/community' | '/devices' | '/settings' | '/trough' | '/pokehog'
  label: string
  icon: LucideIcon
  group: NavGroup
  /** Only in builds with a cloud project (accounts). */
  cloud?: boolean
  /** Left out of the iPhone app (App Review). */
  notOnPhone?: boolean
}

/** The labels over the sidebar's groups (top and setup have none). */
export const GROUP_LABEL: Partial<Record<NavGroup, string>> = { plan: 'Plan', progress: 'Progress', people: 'People', play: 'Play' }

/**
 * The sidebar tabs, in order. Ride isn't one: it's the big button above them (RideButton). The Trough is the Hogbucks
 * shop (Ray's name for it), up top beside Home; Hoggeymon is in the Play corner (`play`), drawn as a card; what the rider
 * has is their Locker, on the You page (their name at the foot).
 */
export const NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: LayoutDashboard, group: 'top' },
  { to: '/trough', label: 'Trough', icon: Store, group: 'top', cloud: true },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays, group: 'plan' },
  { to: '/workouts', label: 'Workouts', icon: ListChecks, group: 'plan' },
  { to: '/builder', label: 'Builder', icon: Hammer, group: 'plan' },
  { to: '/routes', label: 'Routes', icon: Mountain, group: 'plan' },
  { to: '/history', label: 'History', icon: History, group: 'progress' },
  { to: '/fitness', label: 'Fitness', icon: Activity, group: 'progress' },
  { to: '/coach', label: 'Coach', icon: MessageSquare, group: 'people' },
  { to: '/community', label: 'Community', icon: Users, group: 'people', cloud: true },
  // the Hogfather's Debt campaign's title screen, a teaser until the game is built (Ray, December 2026); not on the
  // iPhone, as the title art is bloody and the name plays on a guarded one. In the Play corner, never with the training
  { to: '/pokehog', label: 'Hoggeymon', icon: Gamepad2, group: 'play', notOnPhone: true },
  { to: '/devices', label: 'Devices', icon: Bluetooth, group: 'setup' },
  { to: '/settings', label: 'Settings', icon: Settings, group: 'setup' },
]

/** A count on a nav item, short enough for its pill: above 9 it shows "9+" (its label still says the whole number). */
export const badgeText = (n: number): string => (n > 9 ? '9+' : String(n))
