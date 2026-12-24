import { useEffect, useState } from 'react'
import { Eye, Hand, Heart, PawPrint, Shield, X, Zap } from 'lucide-react'
import { boarLabel, isChaseItem, SHIFT_DOWN } from '@core/hogbucks/boars'
import { daresOpen, itemName, SHIELD_WORDS, shieldWayOut } from '@core/hogbucks/dares'
import { watchingWords } from '@core/hogbucks/arrivals'
import { endDareNow, noteShown, toggleShields, useWatchHost, waveNow } from '../../community/watch-host'
import { dareModeHere } from '../../hogbucks/dares-shown'
import { useShield } from '../../hogbucks/shield'
import type { DareView } from '../../hogbucks/dare-host'
import { useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'

// Friends arriving to watch (core/hogbucks/arrivals.ts): "Dana is watching ·
// spin up to wave", with a Wave button, in the cue banner's place beside the
// road (CueBanner shows it there), so it never covers the riders or the
// numbers. Arrivals within ten seconds share it; a wave closes it. With no
// arrival, a line from what friends sent (a compliment, a coach swap) for a
// moment. CueBanner puts a workout cue or a safety line first, always.
// A dare playing comes first of all of these (DareBanner): offered, counting
// down, then what to hold and how it's going, with End dare (a fail) and the
// shields; a workout cue or a safety line still beats it.

/** Over a picture, the same opaque box the cue banner takes. */
const SOLID = { background: 'color-mix(in srgb, var(--color-accent) 10%, var(--color-panel))' }

export function WatchBanner({ solid = false, compact = false }: { solid?: boolean; compact?: boolean }) {
  const banner = useWatchHost((s) => s.banner)
  const note = useWatchHost((s) => s.note)
  const dares = useWatchHost((s) => s.dares)
  const w = useSettings((s) => s.community.watchers)
  const noteUp = !dares.live && !banner && note !== null
  // the note's time starts once it's really on screen (a workout cue may have held the banner)
  useEffect(() => {
    if (noteUp) noteShown()
  }, [noteUp, note?.at])
  if (dares.live) return <DareBanner view={dares} solid={solid} compact={compact} />
  if (!banner && note)
    return (
      <div
        className={cn('flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 font-medium', compact ? 'px-4 py-2 text-sm' : 'px-5 py-3 text-base')}
        style={solid ? SOLID : undefined}
        role="status"
        aria-live="polite"
        data-testid="watch-note"
      >
        <Heart className={cn('shrink-0 text-accent', compact ? 'size-4' : 'size-5')} aria-hidden />
        <span className="min-w-0 flex-1">{note.text}</span>
      </div>
    )
  if (!banner) return null
  // how to wave, as the rider has it set
  const how = w.autoWave ? 'waving for you' : w.handsFreeWave ? 'spin up to wave' : w.coastWave ? 'stop pedalling to wave' : 'press W to wave'
  return (
    <div
      className={cn('flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 font-medium', compact ? 'px-4 py-1.5 text-sm' : 'px-5 py-2.5 text-base')}
      style={solid ? SOLID : undefined}
      role="status"
      aria-live="polite"
      data-testid="watch-banner"
    >
      <Eye className={cn('shrink-0 text-accent', compact ? 'size-4' : 'size-5')} aria-hidden />
      <span className="min-w-0 flex-1">
        {watchingWords(banner.names)} <span className="text-ink-dim">· {how}</span>
      </span>
      <button
        type="button"
        onClick={() => waveNow('button')}
        className={cn(
          'inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent font-display font-bold text-on-accent shadow outline-none focus-visible:ring-2 focus-visible:ring-ink',
          compact ? 'h-7 px-2.5 text-sm' : 'h-9 px-3.5 text-base',
        )}
        title="Wave at everyone who's just come to watch (W)"
        data-testid="watch-banner-wave"
      >
        <Hand className={compact ? 'size-4' : 'size-5'} aria-hidden />
        Wave
      </button>
    </div>
  )
}

/** The clock, for the countdown and the time left (read in effects and handlers, never while drawing). */
const nowMs = (): number => Date.now()

/** A dare playing on the rider's ride: the offer, the countdown, what to hold and how it's going; End dare and shields. */
function DareBanner({ view, solid, compact }: { view: DareView; solid: boolean; compact: boolean }) {
  const live = view.live!
  const [now, setNow] = useState(nowMs)
  // no keyboard (an iPhone or iPad): the warning names the Shield button rather than W
  const [touch] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches)
  useEffect(() => {
    const t = setInterval(() => setNow(nowMs()), 250)
    return () => clearInterval(t)
  }, [])
  const name = useNameOf(live.entry.from)
  const who = live.entry.from ? name : 'the crowd'
  // a chase names its boar: "Gary the wild boar from Dana in 3"
  const chase = isChaseItem(live.entry.item)
  const tag = live.entry.boar ?? null
  const what = chase && tag ? `${live.entry.double ? 'Double dare: ' : ''}${boarLabel(tag)}` : `${live.entry.double ? 'Double ' : ''}${itemName(live.entry.item).toLowerCase()}`
  const left = Math.max(0, Math.ceil(((live.phase === 'offer' ? live.at + 10_000 : live.phase === 'warn' ? live.effortAt : live.endAt) - now) / 1000))
  const words =
    live.phase === 'offer'
      ? `${who} double dares you: ${itemName(live.entry.item).toLowerCase()}. Wave to take it`
      : live.phase === 'warn'
        ? `${what.charAt(0).toUpperCase()}${what.slice(1)} from ${who} in ${left}. ${chase && live.control === 'erg' ? `${SHIFT_DOWN} ` : ''}${shieldWayOut(touch)}`
        : live.entry.item === 'counter-storm' && live.bolt === null
          ? 'Thunderstorm: the next bolt is coming'
          : live.words
  const st = live.state
  const gap = live.chase ?? null
  // behind on a dare, or a boar close (its red, latched in the judge so it never flickers)
  const bad = gap ? gap.red : !!st && !st.ok
  return (
    <div
      className={cn('flex flex-wrap items-center gap-3 rounded-2xl border font-medium', bad ? 'border-bad/50 bg-bad/10' : 'border-accent/40 bg-accent/10', compact ? 'px-4 py-1.5 text-sm' : 'px-5 py-2.5 text-base')}
      style={solid ? SOLID : undefined}
      role="status"
      aria-live="polite"
      data-testid="dare-banner"
    >
      {chase ? <PawPrint className={cn('shrink-0 text-accent', compact ? 'size-4' : 'size-5')} aria-hidden /> : <Zap className={cn('shrink-0 text-accent', compact ? 'size-4' : 'size-5')} aria-hidden />}
      <span className="min-w-0 flex-1">
        {words}
        {live.phase === 'effort' && (
          <span className="text-ink-dim">
            {' '}
            · {left} s{!chase && st?.avgW != null && live.entry.item !== 'dare-mosquito' ? ` · ${st.avgW} W` : ''}
            {!chase && st && !st.ok ? ' · behind' : ''}
          </span>
        )}
        {view.line.length > 0 && <span className="text-ink-dim"> · then {view.line.map((x) => itemName(x.item).toLowerCase()).join(', ')}</span>}
      </span>
      {live.phase === 'effort' && gap && (
        // the gap bar: how far back the boar is (full: the start's 30 m or more; empty: at the back wheel)
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-dim" data-testid="chase-gap">
          Gap
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-panel-3" role="meter" aria-label="How far back the boar is" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gap.gap * 100)}>
            <span className={cn('block h-full', gap.red ? 'bg-bad' : 'bg-accent')} style={{ width: `${Math.round(gap.gap * 100)}%` }} />
          </span>
        </span>
      )}
      {live.phase === 'effort' && st && !gap && (
        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-panel-3" aria-hidden>
          <span className={cn('block h-full', st.ok ? 'bg-accent' : 'bg-bad')} style={{ width: `${Math.round(st.u * 100)}%` }} />
        </span>
      )}
      {live.phase === 'offer' ? (
        <button type="button" onClick={() => waveNow('button')} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent font-display font-bold text-on-accent', compact ? 'h-7 px-2.5 text-sm' : 'h-9 px-3.5')} data-testid="dare-take">
          <Hand className="size-4" aria-hidden /> Take it
        </button>
      ) : (
        <button type="button" onClick={endDareNow} className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-panel font-semibold', compact ? 'h-7 px-2.5 text-sm' : 'h-9 px-3')} title={live.entry.item === 'gift-tailwind' ? 'End the tailwind' : 'Ending a dare early counts as failing it'} data-testid="dare-end">
          <X className="size-4" aria-hidden /> {live.entry.item === 'gift-tailwind' ? 'End it' : 'End dare'}
        </button>
      )}
    </div>
  )
}

/** A watcher's name, as the friends list has it. */
function useNameOf(id: string | null): string {
  return useWatchHost((s) => s.watchers.find((w) => w.id === id)?.name ?? 'A friend')
}

/**
 * The rider's shield, all ride long: off, anything friends send goes; on, nothing that changes the resistance. While a
 * shield of the app's own is up (an FTP test, a hard interval, a high heart rate, a safety check), it says that too.
 */
export function ShieldButton({ className }: { className?: string }) {
  const auto = useWatchHost((s) => (s.dares.shield && s.dares.shield.reason !== 'manual' ? s.dares.shield.reason : null))
  const on = useShield()
  const mode = dareModeHere(useSettings((s) => s.community.watchers.dares))
  if (!daresOpen(mode)) return null
  return (
    <button
      type="button"
      onClick={toggleShields}
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1 text-sm font-semibold', on ? 'border-accent bg-accent/15 text-ink' : 'border-line bg-panel text-ink-dim hover:text-ink', className)}
      title={`${on ? 'Nothing friends send changes your resistance. Click to let dares, boars and tailwinds land' : 'Friends’ dares, boars and tailwinds can change your resistance. Click to stop them'} (or hold W).${auto ? ` ${SHIELD_WORDS[auto]}.` : ''}`}
      aria-pressed={on}
      data-testid="dare-shield"
    >
      <Shield className="size-4" aria-hidden />
      {on ? 'Shield on' : auto ? 'Shield (auto)' : 'Shield off'}
    </button>
  )
}
