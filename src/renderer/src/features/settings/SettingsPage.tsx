import { Tabs } from 'radix-ui'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Bot, Cloud, Database, Gauge, HeartHandshake, Info, Link2, MapPinned, Maximize2, Megaphone, Smartphone, SlidersHorizontal, SunMoon, Users, UsersRound } from 'lucide-react'
import { PageHeader } from '../../ui/PageHeader'
import { AthleteSection } from './AthleteSection'
import { TrainerSection } from './TrainerSection'
import { CoachSection } from './CoachSection'
import { IntegrationsSection } from './IntegrationsSection'
import { AiSection } from './AiSection'
import { AppearanceSection } from './AppearanceSection'
import { RemoteSection } from './RemoteSection'
import { AboutSection } from './AboutSection'
import { DataSection } from './DataSection'
import { JourneysSection } from './JourneysSection'
import { FullWindowSection } from './FullWindowSection'
import { GroupRidesSection } from './GroupRidesSection'
import { BetaBadge } from '../../ui/BetaBadge'
import { AccountSection } from './AccountSection'
import { CommunitySection } from './CommunitySection'
import { useCloud } from '../../cloud/runtime'
import { ProfilesSection } from '../profiles/ProfilesSection'

const ALL_TABS = [
  // only in builds that carry a cloud project
  { id: 'account', label: 'Account', icon: Cloud, el: <AccountSection /> },
  { id: 'athlete', label: 'Athlete & FTP', icon: Gauge, el: <AthleteSection /> },
  // everyone who rides on this device, each with a CrankHog of their own
  { id: 'profiles', label: 'Profiles', icon: UsersRound, el: <ProfilesSection /> },
  { id: 'trainer', label: 'Trainer feel', icon: SlidersHorizontal, el: <TrainerSection /> },
  { id: 'coach', label: 'Coach', icon: Megaphone, el: <CoachSection /> },
  { id: 'integrations', label: 'Integrations', icon: Link2, el: <IntegrationsSection /> },
  // only in builds that carry a cloud project
  { id: 'community', label: 'Community', icon: HeartHandshake, el: <CommunitySection /> },
  { id: 'journeys', label: 'Journeys', icon: MapPinned, el: <JourneysSection /> },
  { id: 'full-window', label: 'Full-window view', icon: Maximize2, el: <FullWindowSection /> },
  // the connection lives in the Mac app's main process: no tab in the web app
  ...(__CRANKHOG_WEB__ ? [] : [{ id: 'group-rides', label: 'Ride with others', icon: Users, el: <GroupRidesSection />, beta: true } as const]),
  { id: 'ai', label: 'AI', icon: Bot, el: <AiSection /> },
  { id: 'remote', label: 'Remote & mini-HUD', icon: Smartphone, el: <RemoteSection /> },
  { id: 'appearance', label: 'Appearance', icon: SunMoon, el: <AppearanceSection /> },
  { id: 'data', label: 'Data & backup', icon: Database, el: <DataSection /> },
  { id: 'about', label: 'About', icon: Info, el: <AboutSection /> },
] as const

export function SettingsPage() {
  const { tab } = useSearch({ from: '/settings' })
  const navigate = useNavigate()
  const cloud = useCloud((s) => s.status)
  const TABS = ALL_TABS.filter((t) => (t.id !== 'account' && t.id !== 'community') || cloud.available)
  const initial = TABS.some((t) => t.id === tab) ? tab! : 'athlete'
  const where = __CRANKHOG_WEB__ ? 'in this browser, on this device' : 'on this Mac'
  return (
    <div className="mx-auto max-w-6xl px-4 md:px-8 pb-12">
      <PageHeader
        title="Settings"
        subtitle={
          cloud.signedIn
            ? `Everything is stored ${where}, and synced to your CrankHog account (${cloud.email ?? 'signed in'}).`
            : __CRANKHOG_WEB__
              ? 'Everything is stored in this browser, on this device.'
              : 'Everything is stored on this Mac. Keys and tokens are encrypted with your macOS Keychain.'
        }
      />
      {/* the URL says which tab is open, so a link to another tab works while Settings is already open (the route stays
          mounted when only its search changes); leaving a tab drops what it was opened with, like predictions=open */}
      <Tabs.Root
        value={initial}
        onValueChange={(v) => void navigate({ to: '/settings', search: { tab: v }, replace: true })}
        orientation="vertical"
        className="flex flex-col gap-4 md:flex-row md:gap-6"
      >
        <Tabs.List className="-mx-4 flex shrink-0 gap-1 overflow-x-auto px-4 md:mx-0 md:w-52 md:flex-col md:overflow-visible md:px-0" aria-label="Settings sections">
          {TABS.map(({ id, label, icon: Icon, ...t }) => (
            <Tabs.Trigger
              key={id}
              value={id}
              className="no-drag flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-ink-dim hover:bg-panel-2 hover:text-ink data-[state=active]:bg-panel-3 data-[state=active]:text-ink"
            >
              <Icon className="size-4" /> {label}
              {'beta' in t && <BetaBadge />}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <div className="min-w-0 flex-1">
          {TABS.map(({ id, el }) => (
            <Tabs.Content key={id} value={id} className="space-y-6 focus:outline-none">
              {el}
            </Tabs.Content>
          ))}
        </div>
      </Tabs.Root>
    </div>
  )
}
