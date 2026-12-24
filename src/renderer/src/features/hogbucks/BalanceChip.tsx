import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { hogbucks, nextRank, rankFor } from '@core/hogbucks/ranks'
import { coversThisWeek, earnedThisWeek } from '@core/hogbucks/weeks'
import { useCloud } from '../../cloud/runtime'
import { daresShown } from '../../hogbucks/dares-shown'
import { useBalanceGain } from '../../hogbucks/gain'
import { useHogbucks } from '../../hogbucks/store'
import { cn } from '../../ui/cn'
import { useNow } from '../../ui/useNow'
import { HogCoin, RankBadge } from './HogCoin'

// The piggy bank in the top bar, the devices chip's twin on the other side of
// it (AppShell; on a phone it takes the wordmark's corner, MobileNav, as the
// three don't fit across a small phone): the coin and what the rider can
// spend, a way to the piggy bank. Hogbucks coming in show as
// "+48" for a few seconds, below zero (a lost dare) is red, and pointing at it
// opens a card with the rank, this week's and the ways to the piggy bank and
// the Trough (the shop; Escape closes it until the pointer comes back). Only
// while signed in with a piggy bank to show.

/** On a phone, 10,000 and over as "12.5K", so the chip keeps beside the devices on the smallest phones. */
const SHORT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const amountText = (n: number, compact: boolean) => {
  const abs = Math.abs(n)
  const text = compact && abs >= 10_000 ? SHORT.format(abs) : hogbucks(abs)
  return n < 0 ? `−${text}` : text
}

const signed = (n: number) => (n > 0 ? `+${hogbucks(n)}` : n < 0 ? `−${hogbucks(-n)}` : '0')

/** `compact` (a phone's top bar): "+48" as a badge on the chip's corner, so the chip never grows into the devices. */
export function BalanceChip({ compact = false }: { compact?: boolean }) {
  const signedIn = useCloud((s) => s.status.signedIn)
  const me = useHogbucks((s) => s.me)
  const gain = useBalanceGain()
  // Escape puts the hover card away (it shows on hover, so the pointer can't be asked to move); coming back opens it
  const [shut, setShut] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShut(true)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  if (!signedIn || !me) return null
  const below = me.balance < 0
  return (
    <span className="group relative no-drag" data-testid="balance-chip" onMouseEnter={() => setShut(false)} onFocus={() => setShut(false)}>
      <Link
        to="/you"
        search={{ tab: 'hogbucks' }}
        aria-label={`Piggy bank: ${below ? 'minus ' : ''}${hogbucks(Math.abs(me.balance))} Hogbucks`}
        className={cn('no-drag relative flex items-center gap-1.5 rounded-full border bg-panel/80 py-1.5 text-xs backdrop-blur hover:border-line-strong', compact ? 'px-2.5' : 'px-3', below ? 'border-bad/50' : 'border-line')}
      >
        <HogCoin className="size-4" />
        <span className={cn('font-display text-sm font-semibold tabular-nums leading-none', below && 'text-bad')} data-testid="balance-chip-amount">
          {amountText(me.balance, compact)}
        </span>
        {gain > 0 && (
          <span
            key={gain}
            className={cn(
              'rounded-full px-1.5 py-0.5 font-display text-xs font-semibold leading-none motion-safe:[animation:hog-gain_0.3s_ease-out_both]',
              compact ? 'absolute -right-2 -top-2 bg-good text-on-accent shadow' : 'bg-good/15 text-good',
            )}
            aria-hidden
            data-testid="balance-chip-gain"
          >
            +{hogbucks(gain)}
          </span>
        )}
      </Link>
      <span className="sr-only" aria-live="polite">
        {gain > 0 ? `${hogbucks(gain)} Hogbucks in` : ''}
      </span>
      {/* the card hangs from the chip with no gap to cross, and only where there's a pointer to hover with; closed, its
          space under the chip takes no pointer, so only the chip itself opens it (not passing near it). The gap is in the
          top bar, which drags the Mac window: no-drag keeps the pointer on the page crossing it, so the card stays */}
      {!shut && (
        <span className="no-drag pointer-events-none absolute left-0 top-full z-30 hidden pt-2 group-hover:pointer-events-auto group-has-[:focus-visible]:pointer-events-auto [@media(hover:hover)]:block">
          <ChipCard />
        </span>
      )}
    </span>
  )
}

/** A peek at the piggy bank: what's to spend, the rank and the way to the next, this week's, and where to go. */
function ChipCard() {
  const me = useHogbucks((s) => s.me)!
  const ledger = useHogbucks((s) => s.ledger)
  const more = useHogbucks((s) => s.more)
  const now = useNow(60_000)
  const rank = rankFor(me.earned)
  const next = nextRank(me.earned)
  const below = me.balance < 0
  // the week's figure only once the list read holds all of it (an empty list before the first read is no week)
  const weekKnown = coversThisWeek(ledger, more, now) && (ledger.length > 0 || me.earned === 0)
  const week = earnedThisWeek(ledger, now)
  return (
    <span
      className="invisible block w-64 rounded-xl border border-line bg-panel p-3 text-xs opacity-0 shadow-xl transition-opacity duration-150 group-has-[:focus-visible]:visible group-has-[:focus-visible]:opacity-100 group-hover:visible group-hover:opacity-100"
      data-testid="balance-chip-card"
    >
      <span className="flex items-center justify-between">
        <span className="eyebrow text-ink-faint">Piggy bank</span>
        <span className="text-ink-faint">{below ? 'below zero' : 'to spend'}</span>
      </span>
      <span className={cn('mt-0.5 flex items-center gap-1.5 font-display text-2xl font-bold tabular-nums', below && 'text-bad')}>
        <HogCoin className="size-5" /> {below ? `−${hogbucks(-me.balance)}` : hogbucks(me.balance)}
      </span>
      {below && <span className="mt-1 block text-ink-dim">{daresShown() ? 'A lost dare. Earn' : 'Earn'} it back by training before you buy anything.</span>}
      {me.owed > 0 && <span className="mt-1 block text-ink-dim">{hogbucks(me.owed)} owed from a deleted workout, paid off first.</span>}
      <span className="mt-2 flex items-center gap-2 border-t border-line pt-2">
        <RankBadge rank={rank.id} size={22} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{rank.name}</span>
          <span className="block text-ink-faint" data-testid="balance-chip-week">
            {hogbucks(me.earned)} earned{weekKnown ? ` · ${signed(week)} this week` : ''}
          </span>
        </span>
      </span>
      {next && (
        <span className="mt-1.5 block">
          <span className="block h-1 overflow-hidden rounded-full bg-panel-3">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round(next.share * 100)}%` }} />
          </span>
          <span className="mt-1 block text-ink-faint">
            {hogbucks(next.toGo)} to {next.rank.name}
          </span>
        </span>
      )}
      <span className="mt-2.5 grid grid-cols-2 gap-1.5">
        <Link to="/you" search={{ tab: 'hogbucks' }} className="no-drag rounded-lg border border-line bg-panel-2 px-2 py-1.5 text-center font-semibold hover:border-line-strong">
          Piggy bank
        </Link>
        <Link to="/trough" className="no-drag rounded-lg bg-accent px-2 py-1.5 text-center font-semibold text-on-accent hover:bg-accent-dim">
          Trough
        </Link>
      </span>
    </span>
  )
}
