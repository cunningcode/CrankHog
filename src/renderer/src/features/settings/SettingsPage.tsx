import { Tabs } from 'radix-ui'
import { useEffect } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Bot, Cloud, Database, Gauge, HeartHandshake, Info, Link2, MapPinned, Maximize2, Megaphone, Smartphone, SlidersHorizontal, SunMoon, Users } from 'lucide-react'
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
import { isNative } from '../../platform/native'
import { KEYCHAIN, THIS_DEVICE } from '../../platform/where'
import { settingsTabShown } from './tabs-shown'

const PROFILES_ANCHOR = 'settings-profiles'
/** Tabs that became part of another or were renamed, and where they are now: older links (`?tab=profiles`) still land there. */
const FOLDED: Record<string, string> = { profiles: 'athlete', integrations: 'connections' }

const ALL_TABS = [
  // only in builds that carry a cloud project
  { id: 'account', label: 'Account', icon: Cloud, el: <AccountSection /> },
  {
    id: 'athlete',
    label: 'Athlete & FTP',
    icon: Gauge,
    el: (
      <>
        <AthleteSection />
        {/* everyone who rides on this device, each with a CrankHog of their own; `?tab=profiles` scrolls here */}
        <div id={PROFILES_ANCHOR} className="scroll-mt-4">
          <ProfilesSection />
        </div>
      </>
    ),
  },
  { id: 'connections', label: 'Connections', icon: Link2, el: <IntegrationsSection /> },
  { id: 'trainer', label: 'Trainer feel', icon: SlidersHorizontal, el: <TrainerSection /> },
  { id: 'coach', label: 'Coach', icon: Megaphone, el: <CoachSection /> },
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
  // accounts only with a cloud project; the Mac's remote and mini-HUD left out of the iPhone app (tabs-shown.ts)
  const TABS = ALL_TABS.filter((t) => settingsTabShown(t.id, { cloud: cloud.available, iphone: isNative() }))
  const wanted = tab && FOLDED[tab] ? FOLDED[tab] : tab
  const initial = TABS.some((t) => t.id === wanted) ? wanted! : 'athlete'
  // Profiles lives at the foot of Athlete & FTP: a link to it opens that tab scrolled to the list
  // (again a moment later: a dialog that sent us here, Who's riding?, gives the page its scroll back as it closes)
  useEffect(() => {
    if (tab !== 'profiles') return
    const go = () => document.getElementById(PROFILES_ANCHOR)?.scrollIntoView({ block: 'start' })
    const frame = requestAnimationFrame(go)
    const later = setTimeout(go, 300)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(later)
    }
  }, [tab])
  const where = isNative() ? 'on this iPhone' : __CRANKHOG_WEB__ ? 'in this browser, on this device' : `on ${THIS_DEVICE}`
  return (
    <div className="mx-auto max-w-6xl px-4 md:px-8 pb-12">
      <PageHeader
        title="Settings"
        subtitle={
          cloud.signedIn
            ? `Everything is stored ${where}, and synced to your CrankHog account (${cloud.email ?? 'signed in'}).`
            : __CRANKHOG_WEB__
              ? `Everything is stored ${where}.`
              : `Everything is stored ${where}. Keys and tokens are encrypted with your ${KEYCHAIN}.`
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
