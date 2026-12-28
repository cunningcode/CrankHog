import { Fragment, useEffect } from 'react'
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { Wordmark } from '../brand/Wordmark'
import { RideButton } from './RideButton'
import { cn } from '../ui/cn'
import { ChooserDialog } from '../features/devices/ChooserDialog'
import { DeviceStatusBar } from '../features/devices/DeviceStatusBar'
import { BalanceChip } from '../features/hogbucks/BalanceChip'
import { RecoveryBanner } from '../features/ride/RecoveryBanner'
import { ReportBugDialog, ReportBugLink } from '../features/support/ReportBugDialog'
import { BikeFundLink } from '../features/support/BikeFund'
import { AccountLink } from '../features/account/AccountButton'
import { HostedGate } from '../features/account/HostedGate'
import { useHostedGate } from '../features/account/hosted-gate'
import { TermsPrompt } from '../features/community/TermsPrompt'
import { AiConsentPrompt } from '../features/settings/AiConsentPrompt'
import { UpdateReadyLink } from '../features/updates/UpdatesField'
import { CommunityUpdateGate } from '../features/updates/UpdateGate'
import { WhatsNewDialog } from '../features/whats-new/WhatsNewDialog'
import { useGlobalHotkeys } from './hotkeys'
import { FuelAlarm } from '../features/fuel/FuelAlarm'
import { ToastHost } from './ToastHost'
import { GearChip } from '../features/ride/GearChip'
import { followKeyboard } from './keyboard'
import { MobileTabBar, MobileTopBar } from './MobileNav'
import { ReinstallNotice } from './ReinstallNotice'
import { badgeText, GROUP_LABEL } from './nav'
import { isGamePage, isTownPage } from './game-page'
import { useNavItems } from './use-nav'
import { WardrobeSync } from '../wardrobe/WardrobeSync'
import { WhoIsRiding } from '../features/profiles/WhoIsRiding'
import { useCommunity } from '../community/runtime'
import { PlayCorner } from './PlayCorner'

export function AppShell() {
  useEffect(followKeyboard, [])
  useGlobalHotkeys()
  const nav = useNavItems()
  const playing = useRouterState({ select: (s) => isGamePage(s.location.pathname) })
  const town = useRouterState({ select: (s) => isTownPage(s.location.pathname) })
  // the iPhone app needs an account: with none signed in on this profile, the sign-in stands in place of the app
  // (never over a ride, never for being offline; hosted-gate.ts)
  const gated = useHostedGate()
  if (gated)
    return (
      <>
        <HostedGate />
        <ToastHost />
        {/* each profile signs in on its own: Who's riding? still asks at launch, and the sign-in switches from it (and adds one) */}
        <WhoIsRiding manage={false} />
      </>
    )
  return (
    <div className="flex h-full flex-col md:flex-row">
      <MobileTopBar town={town} />
      {/* a phone held sideways is wide enough for the sidebar: it grows by the Dynamic Island's inset and lifts the account row off the home bar (both insets are 0 on the Mac),
          and as it's too short for every tab (under 500 px; the Mac window never is) the whole sidebar scrolls, rather than squeezing the tabs to nothing between the Ride button and the foot.
          Inside the game a window that short leaves the sidebar out altogether (Ray, December 2026), and the game's page has its own way out */}
      <aside className={cn('hidden md:flex', playing && 'md:[@media(max-height:500px)]:hidden', 'w-[calc(208px+env(safe-area-inset-left,0px))] shrink-0 flex-col border-r border-line bg-panel pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] [@media(max-height:500px)]:overflow-y-auto')}>
        {/* traffic-light gutter + window drag area (a phone has no traffic lights) */}
        <div className="drag-region h-11 [@media(max-height:500px)]:h-2" />
        <div className="px-5 pb-5 pt-1 [@media(max-height:820px)]:pb-2">
          <Wordmark className="h-9 w-auto text-ink" />
        </div>
        <RideButton />
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2 [@media(max-height:500px)]:shrink-0 [@media(max-height:500px)]:basis-auto" aria-label="Main">
          {nav
            .filter((n) => n.group !== 'setup' && n.group !== 'play')
            .map((n, i, all) => (
              <Fragment key={n.to}>
                {/* a group's label over its first tab */}
                {GROUP_LABEL[n.group] && all[i - 1]?.group !== n.group && <div className="eyebrow px-3 pb-0.5 pt-3 text-ink-faint [@media(max-height:820px)]:pt-1.5">{GROUP_LABEL[n.group]}</div>}
                <NavLink item={n} />
                {n.to === '/community' && <CrewLinks />}
              </Fragment>
            ))}
        </nav>
        {/* games, apart from the training above (Ray's pick, December 2026) */}
        <PlayCorner items={nav.filter((n) => n.group === 'play')} />
        {/* reporting a bug and the bike fund, as two icons spread across above the line */}
        <div className="flex items-center justify-evenly px-2 pb-1">
          <ReportBugLink />
          <BikeFundLink />
        </div>
        {/* setting the app up: at the foot, out of the way of the pages ridden from every day */}
        <nav className="flex flex-col gap-0.5 border-t border-line px-2 pb-1 pt-2" aria-label="Setup">
          {nav
            .filter((n) => n.group === 'setup')
            .map((n) => (
              <NavLink key={n.to} item={n} />
            ))}
        </nav>
        <UpdateReadyLink />
        <AccountLink />
      </aside>
      {/* sideways, the page stops short of the Dynamic Island when it's on the right (a margin, so the device chips and anything placed against main move in too) */}
      <main className={cn('relative mr-[env(safe-area-inset-right)] flex min-h-0 min-w-0 flex-1 flex-col', playing && 'md:[@media(max-height:500px)]:ml-[env(safe-area-inset-left)]', town && 'max-md:[@media(max-height:500px)_and_(orientation:landscape)]:ml-[env(safe-area-inset-left)]')}>
        {/* the piggy bank on the left and the devices on the right, both out of the window's drag strip */}
        <div className={cn('drag-region absolute inset-x-0 top-0 z-10 hidden h-11 items-center justify-between gap-3 px-4 md:flex', town && 'max-md:[@media(max-height:500px)_and_(orientation:landscape)]:flex')}>
          <BalanceChip />
          <span className="ml-auto">
            <DeviceStatusBar />
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ReinstallNotice />
          <RecoveryBanner />
          {/* Community waits for a newer version, once one's known (src/core/updates/required.ts) */}
          <CommunityUpdateGate>
            <Outlet />
          </CommunityUpdateGate>
        </div>
      </main>
      <MobileTabBar town={town} />
      <ChooserDialog />
      <FuelAlarm />
      <ToastHost />
      <GearChip />
      <ReportBugDialog />
      <WhatsNewDialog />
      <TermsPrompt />
      {/* the web and iPhone apps ask before anything goes to the rider's AI provider; the Mac app calls it itself */}
      {__CRANKHOG_WEB__ && <AiConsentPrompt />}
      {/* last, so it's on top: the other launch questions belong to whichever profile opens */}
      <WhoIsRiding />
      <WardrobeSync />
    </div>
  )
}


/** One of the sidebar's tabs, with its count when something's waiting there. */
function NavLink({ item: { to, label, icon: Icon, badge, badgeLabel } }: { item: ReturnType<typeof useNavItems>[number] }) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: to === '/' }}
      // a little tighter on a short window (the smallest the Mac app goes is 700 px), so every tab fits without scrolling
      className={cn('no-drag group flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink-dim transition-colors [@media(max-height:820px)]:py-1', 'hover:bg-panel-2 hover:text-ink')}
      activeProps={{ className: 'bg-panel-3 text-ink [&>svg]:text-accent [&>svg]:opacity-100' }}
    >
      <Icon className="size-4 shrink-0 opacity-80 group-hover:opacity-100" aria-hidden />
      {label}
      {badge > 0 && (
        <span className="ml-auto rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-on-accent" aria-label={badgeLabel}>
          {badgeText(badge)}
        </span>
      )}
    </Link>
  )
}

/** The most crews listed under Community before the rest are left to the Crews tab. */
const SIDEBAR_CREWS = 3

/** While Community is open, the rider's crews under it, each a way to its Home tab (the first few, and the way to the rest). */
function CrewLinks() {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const all = useCommunity((s) => s.crews).filter((c) => c.myStatus === 'member')
  if (!path.startsWith('/community') || all.length === 0) return null
  // the crew open now always shows, even past the first few
  const open = all.find((c) => path === `/community/crew/${c.id}`)
  const crews = [...all.slice(0, SIDEBAR_CREWS), ...(open && !all.slice(0, SIDEBAR_CREWS).includes(open) ? [open] : [])]
  return (
    <div className="ml-5 flex flex-col gap-0.5 border-l border-line py-0.5 pl-2" aria-label="Your crews" role="group" data-testid="sidebar-crews">
      {crews.map((c) => (
        <Link
          key={c.id}
          to="/community/crew/$crewId"
          params={{ crewId: c.id }}
          search={{ tab: 'home' }}
          className="no-drag truncate rounded-md px-2 py-1 text-xs text-ink-dim transition-colors hover:bg-panel-2 hover:text-ink [@media(max-height:820px)]:py-0.5"
          activeOptions={{ includeSearch: false }}
          activeProps={{ className: 'bg-panel-2 font-semibold text-ink' }}
        >
          {c.name}
        </Link>
      ))}
      {all.length > crews.length && (
        <Link to="/community" search={{ tab: 'crews' }} className="no-drag rounded-md px-2 py-1 text-xs text-ink-faint transition-colors hover:bg-panel-2 hover:text-ink [@media(max-height:820px)]:py-0.5">
          All {all.length} crews
        </Link>
      )}
    </div>
  )
}
