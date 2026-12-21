import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Eye, EyeOff } from 'lucide-react'
import { castTopCss, type PixelLayout } from '@core/pixel-road'
import { afterBlock, boot, highFive, setDoor, useWatchHost, waveNow } from '../../community/watch-host'
import { SafetyDialogs } from '../community/safety'
import { useFloorValue } from '../pixel-road/use-bubble-place'
import { ShieldButton } from './WatchBanner'
import { cn } from '../../ui/cn'
import { FailsQuietly } from '../../ui/FailsQuietly'
import { WatchSky, type HostActions } from './WatchSky'

// Friends watching this ride, on the rider's own screen: their clouds in the
// sky of whichever view is up (HostSky), and the door that closes the ride to
// anyone new (WatchDoor). Nothing at all while nobody's watching.

const actions: HostActions = { wave: () => waveNow('button'), highFive, boot, blocked: afterBlock }

/** Over the Pixel Road: the clouds float between the window's controls (or the panel's top) and where the riders reach. */
export function RoadHostSky({ layout, fill }: { layout: PixelLayout; fill: boolean }) {
  // under the window's controls and banner as they are now: a banner coming (a cue, a friend arriving) moves the clouds down
  const floor = useFloorValue()
  const sky = useHostSky()
  // where the riders reach, down the box (the art stands on its bottom edge when it fills a window)
  const ridersTop = castTopCss(layout)
  // under the window's controls, or on the ride screen's panel under its metric boxes: nothing covers the numbers
  const top = Math.max(8, floor + 8, fill ? 0 : layout.hud.h * layout.cssPerArt + 4)
  const scale = Math.max(1, Math.round(layout.cssPerArt * (fill ? 1 : 0.75) * 2) / 2)
  return (
    <>
      {sky.watchers.length > 0 && (
        // nothing optional takes the ride screen down: a cloud that fails just goes
        <FailsQuietly onFail={() => undefined}>
          <WatchSky sky={sky} scale={scale} top={top} bottom={ridersTop - 6} labels={fill} host={actions} spillUp={!fill} />
        </FailsQuietly>
      )}
      {/* always there, so a report begun on a cloud stays open when its watcher leaves */}
      <SafetyDialogs layered={fill} />
    </>
  )
}

/** The sky's parts, re-rendering only when one of them changes. */
function useHostSky() {
  return useWatchHost(useShallow((s) => ({ watchers: s.watchers, cheers: s.cheers, last: s.last, emotes: s.emotes, highFive: s.highFive, moments: s.moments, greeted: s.greeted, arrived: s.arrived })))
}

/** Over the map and the 3D view: the clouds in the sky, under the window's controls. */
export function MapHostSky({ labels, layered }: { labels: boolean; layered: boolean }) {
  const floor = useFloorValue()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const sky = useHostSky()
  useEffect(() => {
    const el = box.current
    if (!el) return
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  // a cloud a little over a fifth of the picture's height, in half steps: small in the ride screen's panel, bigger filling a window
  const scale = Math.max(1, Math.min(3, Math.round(Math.min(size.w / 480, size.h / 210) * 2) / 2))
  const top = Math.max(8, floor + 8)
  return (
    <div ref={box} className="pointer-events-none absolute inset-0">
      {sky.watchers.length > 0 && size.w > 0 && (
        <FailsQuietly onFail={() => undefined}>
          <WatchSky sky={sky} scale={scale} top={top} bottom={Math.max(top + 60, size.h * 0.45)} labels={labels} host={actions} />
        </FailsQuietly>
      )}
      <SafetyDialogs layered={layered} />
    </div>
  )
}

/**
 * The door: how many are watching, and a click to stop anyone new joining this ride (whoever's in stays), or to let
 * friends in again. Only while the ride has a room.
 */
export function WatchDoor({ className, compact = false }: { className?: string; compact?: boolean }) {
  const live = useWatchHost((s) => s.live)
  const open = useWatchHost((s) => s.open)
  const count = useWatchHost((s) => s.watchers.length)
  if (!live) return null
  const title = open
    ? `${count === 1 ? '1 friend is' : `${count} friends are`} watching. Click to stop anyone new joining this ride.`
    : `Closed: nobody new can join this ride${count ? `. ${count} still watching` : ''}. Click to let friends watch again.`
  return (
    <span className={cn(className, 'inline-flex items-center gap-1.5')}>
      {/* the rider's shield (hogbucks/shield.ts): beside the door all ride long, unless Settings has dares off */}
      <ShieldButton className={cn('rounded-full bg-panel/85 shadow-lg backdrop-blur-sm', compact ? 'h-7 px-2 text-xs' : 'h-9')} />
      <button
        type="button"
        onClick={() => setDoor(!open)}
        aria-pressed={!open}
        aria-label={open ? `${count} watching. Stop anyone new joining` : 'Closed to new watchers. Let friends watch again'}
        title={title}
        className={cn(
          'group/door inline-flex items-center gap-1.5 rounded-full border bg-panel/85 shadow-lg backdrop-blur-sm outline-none focus-visible:ring-2 focus-visible:ring-accent',
          compact ? 'h-7 px-2 text-xs' : 'h-9 px-3 text-sm',
          open ? 'border-line text-ink' : 'border-warn text-warn',
        )}
        data-testid="watch-door"
        data-open={open || undefined}
      >
        {open ? <Eye className={compact ? 'size-3.5' : 'size-4'} aria-hidden /> : <EyeOff className={compact ? 'size-3.5' : 'size-4'} aria-hidden />}
        <span className="font-display font-bold tabular-nums">{count}</span>
        <span className={cn('overflow-hidden whitespace-nowrap text-xs text-ink-dim transition-[max-width] duration-300', compact ? 'hidden' : 'max-w-0 group-hover/door:max-w-56 group-focus-visible/door:max-w-56')}>
          {open ? 'Friends can watch' : 'Closed to new watchers'}
        </span>
      </button>
    </span>
  )
}
