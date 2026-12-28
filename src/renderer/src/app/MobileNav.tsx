import { useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Bike, Bug, Menu } from 'lucide-react'
import { Wordmark } from '../brand/Wordmark'
import { DeviceStatusBar } from '../features/devices/DeviceStatusBar'
import { BalanceChip } from '../features/hogbucks/BalanceChip'
import { useShowsBalance } from '../hogbucks/gain'
import { openBugReport } from '../features/support/open'
import { BikeFundDialog } from '../features/support/BikeFund'
import { bikeFundShown } from '../features/support/bike-fund'
import { AccountRow } from '../features/account/AccountButton'
import { chooseRide } from '../features/ride/setup'
import { useRide } from '../stores/ride'
import { useWardrobe } from '../wardrobe/store'
import { Dialog } from '../ui/Dialog'
import { cn } from '../ui/cn'
import { badgeText, NAV } from './nav'
import { useNavItems } from './use-nav'

// Phone layout (under the md breakpoint; the Mac window never gets that
// narrow): a top bar with the wordmark and device chips, and a bottom tab
// bar with Ride as the raised centre button. Tabs that don't fit go in More.

const TABS = new Set(['/', '/workouts', '/coach'])
const [left, right] = [NAV.filter((n) => TABS.has(n.to)).slice(0, 2), NAV.filter((n) => TABS.has(n.to)).slice(2)]

/** In the game's town, a small phone held sideways gives its whole screen to the picture, as a bigger one does (`game-page.ts`). */
const IN_TOWN = '[@media(max-height:500px)_and_(orientation:landscape)]:hidden'

export function MobileTopBar({ town = false }: { town?: boolean }) {
  const piggy = useShowsBalance()
  return (
    // sticky (it never moves: the page under it scrolls) in a Home Screen app, so iOS colours the
    // status bar with the bar's own panel colour rather than blurring the top of the page
    <header className={cn('flex shrink-0 items-center justify-between gap-3 border-b border-line bg-panel px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:hidden [@media(display-mode:standalone)]:sticky [@media(display-mode:standalone)]:top-0', town && IN_TOWN)}>
      {/* signed in, the piggy bank takes the wordmark's corner (Home is a tab away): the three don't fit across a small phone */}
      {piggy ? (
        <BalanceChip compact />
      ) : (
        <Link to="/" aria-label="CrankHog home">
          <Wordmark className="h-7 w-auto text-ink" />
        </Link>
      )}
      <DeviceStatusBar />
    </header>
  )
}

const tabClass = 'flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[11px] text-ink-dim'
const tabActive = { className: 'text-ink [&>svg]:text-accent' }

function MobileRideTab() {
  const active = useRide((s) => s.active)
  return (
    <Link
      to="/ride"
      onClick={() => {
        if (!active) chooseRide(null)
      }}
      aria-label="Ride"
      className="-mt-5 flex flex-1 flex-col items-center gap-1 text-[11px] font-semibold text-ink"
    >
      <span className="relative flex size-14 items-center justify-center rounded-full bg-accent font-display text-lg font-bold italic text-on-accent shadow-lg ring-4 ring-panel">
        Ride
        {active && <span className="absolute right-1 top-1 size-2.5 rounded-full bg-on-accent motion-safe:animate-pulse" aria-hidden />}
      </span>
      {active ? 'Recording' : 'Pick a ride'}
    </Link>
  )
}

export function MobileTabBar({ town = false }: { town?: boolean }) {
  const [more, setMore] = useState(false)
  const [fund, setFund] = useState(false)
  const path = useRouterState({ select: (s) => s.location.pathname })
  const MORE = useNavItems().filter((n) => !TABS.has(n.to))
  const fresh = useWardrobe((s) => s.fresh.length)
  const waiting = MORE.reduce((n, m) => n + m.badge, 0) + fresh
  // what the dot stands for, item by item ("7 new, 2 waiting"): the Locker's new things are on the rider's tile
  const waitingLabel = [...(fresh > 0 ? [`${fresh} new`] : []), ...MORE.filter((m) => m.badge > 0).map((m) => m.badgeLabel)].join(', ')
  const inMore = MORE.some((n) => path.startsWith(n.to)) || path.startsWith('/you')
  const tab = ({ to, label, icon: Icon }: (typeof NAV)[number]) => (
    <Link key={to} to={to} activeOptions={{ exact: to === '/' }} className={tabClass} activeProps={tabActive}>
      <Icon className="size-5" aria-hidden />
      <span className="truncate">{label}</span>
    </Link>
  )
  return (
    <>
      {/* out of the way while the keyboard is up (keyboard.ts) */}
      <nav aria-label="Tabs" className={cn('[html[data-keyboard]_&]:hidden flex shrink-0 items-start border-t border-line bg-panel px-1 pb-[env(safe-area-inset-bottom)] md:hidden', town && IN_TOWN)}>
        {left.map(tab)}
        <MobileRideTab />
        {right.map(tab)}
        <button type="button" onClick={() => setMore(true)} className={cn(tabClass, inMore && 'text-ink [&>svg]:text-accent')}>
          <span className="relative">
            <Menu className="size-5" aria-hidden />
            {waiting > 0 && <span className="absolute -right-1 -top-1 size-2 rounded-full bg-accent" aria-label={waitingLabel} />}
          </span>
          More
        </button>
      </nav>
      <Dialog open={more} onOpenChange={setMore} title="More">
        <div className="grid grid-cols-2 gap-2">
          {MORE.map(({ to, label, icon: Icon, badge, badgeLabel }) => (
            <Link
              key={to}
              to={to}
              onClick={() => setMore(false)}
              className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-3 text-sm text-ink-dim"
              activeProps={{ className: 'border-accent text-ink' }}
            >
              <Icon className="size-4 text-accent" aria-hidden />
              {label}
              {badge > 0 && (
                <span className="ml-auto rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-on-accent" aria-label={badgeLabel}>
                  {badgeText(badge)}
                </span>
              )}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => {
              setMore(false)
              openBugReport()
            }}
            className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-3 text-sm text-ink-dim"
          >
            <Bug className="size-4" aria-hidden /> Report a bug
          </button>
          {bikeFundShown() && (
            <button
              type="button"
              onClick={() => {
                setMore(false)
                setFund(true)
              }}
              className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-3 text-sm text-ink-dim"
            >
              <Bike className="size-4" aria-hidden /> Bike fund
            </button>
          )}
          <AccountRow onClick={() => setMore(false)} className="col-span-2 rounded-xl border border-line bg-panel-2 px-3 py-3" />
        </div>
      </Dialog>
      {bikeFundShown() && <BikeFundDialog open={fund} onOpenChange={setFund} />}
    </>
  )
}
