import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Minimize2, Pause } from 'lucide-react'
import { castTopCss, pixelFillLayout } from '@core/pixel-road'
import { ergOffEffort } from '@core/ride/plan'
import { isShortcut } from '../../app/hotkeys'
import { pulledPorkOnPage } from '../../brand/hog/pulled-pork-on-page'
import { usePaused, useRide, viewCourseOf, viewTickOf } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Segmented } from '../../ui/Segmented'
import { cn } from '../../ui/cn'
import { formatDuration } from '../../ui/format'
import { CueBanner } from './CueBanner'
import { FinishTime } from './FinishTime'
import { RideButtons } from './RideButtons'
import { useIdle } from '../../ui/use-idle'
import { LiveChip } from '../hogbucks/LiveChip'
import { Cockpit, glass, IntervalCard, IntervalChip, RoadAhead } from './ExpandedHud'
import { useGround } from '../journeys/use-ground'
import { VIEW_LABELS, type PanelView } from './ride-views'
import { PixelRoadFill } from '../pixel-road/PixelRoad'
import { BubbleFloor, liveFloor } from '../pixel-road/use-bubble-place'
import { FailsQuietly } from '../../ui/FailsQuietly'
import { MapHostSky, WatchDoor } from '../watch/HostSky'
import { createSkySpot, SkySpotContext } from '../../hogbucks/sky-spot'

const TileMap = lazy(() => import('../journeys/TileMap').then((m) => ({ default: m.TileMap })))

// The ride panel blown up to the whole window: the map, or in 3D the rider
// (and the coach, where Settings → Coach puts them) seen from behind, or the
// Pixel Road, with the instruments over it (ExpandedHud.tsx): a cockpit
// along the bottom, the interval top centre on a workout, the road ahead top
// right on a journey. What they show is the rider's choice (Settings → Full-window
// view). Mute, lap, pause and finish sit under the view switcher, fading with
// it when the mouse is still. Esc or F goes back to the ride screen.
//
// The Pixel Road's riders ride low in its frame, where the cockpit would cover
// them, so there the cockpit has a bar of its own under the picture, as a
// 16-bit game's numbers do, and the cue banner goes up in the sky, on a solid
// box, under the title and the interval: beside the road ahead, not under it,
// so it stays high. The coach's bubble stays under the controls and the banner
// while there's room over the coach (use-bubble-place). Nothing over the
// picture covers the riders or the bar's numbers and buttons, so where the
// picture has little sky (a phone held sideways), worked out from where its
// riders can reach (useSky): with no room for a bubble, the coach says their
// lines in the banner, as on the map and in 3D, and holds them through an
// interval's last seconds and a test effort; a banner that would reach the
// riders goes up over the title and the interval instead, carrying the
// interval's time left; and with little room, the banner is smaller and the
// interval card drops its last line.
//
// A ride moment taken while it's up is of its own sections (data-snap): the
// picture below everything over it, and on the Pixel Road the cockpit in its
// bar; on the map and in 3D the cockpit is over the picture, so in it. The map
// and 3D mark what can't go in a moment (data-snap-private, TileMap), and then
// the picture is left out (moments/compose.ts).

export function ExpandedRide({
  view,
  views,
  onView,
  onClose,
  aside,
}: {
  view: PanelView
  views: PanelView[]
  onView: (v: PanelView) => void
  onClose: () => void
  /** Something of the caller's under the road ahead, sliding up with it (the Hoggeymon training card). */
  aside?: ReactNode
}) {
  const course = useRide(viewCourseOf)
  const tick = useRide(viewTickOf)
  const { ground, fail } = useGround(course, view === '3d' ? '3d' : 'map')
  const workout = useRide((s) => s.workout !== null)
  const prefs = useSettings((s) => s.hud.cockpit)
  const idle = useIdle(3_000)
  const [controls, controlsH] = useHeight()
  const road = view === 'road'
  const paused = usePaused()
  const { layer, scene, floor, snap, sign, roomy, compact } = useSky(road || (course !== null && tick !== null), road, `${view} ${prefs.roadAhead} ${paused}`)
  const hold = useRide((s) => s.workout !== null && ((s.plan?.segmentRemainingS ?? Infinity) <= HOLD_LAST_S || ergOffEffort(s.plan) !== null))
  // where the 3D view draws the rider, for what friends watching throw from their clouds to land on
  const spot = useMemo(() => createSkySpot(), [])

  // focus comes into the window as it appears, which on the map and in 3D can be after the first render (once the
  // journey's first tick is in), and goes back to the expand button as it closes
  const into = useCallback((el: HTMLDivElement | null) => el?.focus({ preventScroll: true }), [])
  useEffect(
    () => () => {
      if (document.activeElement && document.activeElement !== document.body) return
      document.querySelector<HTMLElement>('[data-testid="ride-expand"]')?.focus({ preventScroll: true })
    },
    [],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc that closed the finish dialog (it marks the key handled), or a key pressed in it, stays with the dialog,
      // as Esc that closes the pulled pork stays with that; a held F is one press, not open-close-open
      if (e.defaultPrevented || !isShortcut(e) || pulledPorkOnPage()) return
      if (e.key === 'Escape' || e.key === 'f' || e.key === 'F') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!road && (!course || !tick)) return null
  // the real map can't be had: 3D goes on over made-up country, anything else goes back to the ride screen
  const onFail = () => {
    if (fail() === 'none') onClose()
  }
  const cockpit = (
    <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-col gap-1.5" data-snap={road || undefined}>
      {!road && <CueBanner solid />}
      <Cockpit idle={idle} />
    </div>
  )
  return createPortal(
    <div
      ref={into}
      tabIndex={-1}
      className={cn('fixed inset-0 z-50 flex flex-col bg-bg text-ink outline-none', idle && 'cursor-none')}
      role="region"
      aria-label="Full-window ride view"
      data-testid="ride-expanded"
      data-view={view}
      data-idle={idle || undefined}
    >
      <div ref={scene} className="relative min-h-0 flex-1">
        {road ? (
          <BubbleFloor.Provider value={floor}>
            <PixelRoadFill bubble={roomy} />
            {/* a ride moment's picture of the road: everything below the controls, the cue banner and the road ahead */}
            <div ref={snap} className="pointer-events-none absolute inset-x-0 bottom-0" data-snap data-testid="expanded-snap" />
          </BubbleFloor.Provider>
        ) : (
          <>
            <FailsQuietly onFail={onClose}>
              <Suspense fallback={<div className="size-full bg-panel-2" />}>
                <TileMap course={course!} tick={tick!} zoom="today" tilt={view === '3d'} offline={ground !== 'real'} height={0} fill labels={!idle} onFail={onFail} spot={spot} />
              </Suspense>
            </FailsQuietly>
            {/* a ride moment's picture of the map or 3D: everything below the controls and the banner, the cockpit included */}
            <div ref={snap} className="pointer-events-none absolute inset-x-0 bottom-0" data-snap data-testid="expanded-snap" />
            {/* friends watching, on their clouds in the sky (watch-host.ts) */}
            <BubbleFloor.Provider value={floor}>
              <SkySpotContext.Provider value={spot}>
                <MapHostSky labels={!idle} layered />
              </SkySpotContext.Provider>
            </BubbleFloor.Provider>
          </>
        )}
        {/* placed by useSky, under the banner */}
        {paused && (
          <div
            ref={sign}
            className="pointer-events-none absolute left-1/2 top-1/4 z-10 -translate-x-1/2 whitespace-nowrap rounded-2xl bg-pause px-6 py-3 text-center text-night shadow-lg"
            role="status"
            data-testid="paused-sign"
            data-snap-hide
          >
            <div className="flex items-center justify-center gap-2 font-display text-2xl font-bold leading-tight">
              <Pause className="size-5 fill-current" aria-hidden />
              Paused
            </div>
            <div className="text-sm">Start pedaling to resume</div>
          </div>
        )}
        {/* how many are watching, and the door to anyone new: in the corner, fading with the controls (over the Pixel
            Road's place tag, and clear of the map's credits button on the map and in 3D) */}
        <div className={cn('absolute bottom-12 right-3 transition-opacity duration-500', idle ? 'pointer-events-none opacity-0' : 'pointer-events-auto')} data-testid="watch-door-slot">
          <WatchDoor />
        </div>
        {/* this ride's Hogbucks, low key: with the controls by default (LiveChip) */}
        <div className="pointer-events-none absolute bottom-24 right-3">
          <LiveChip idle={idle} />
        </div>
      </div>
      {road && (
        <div className={cn('border-t border-line bg-bg pt-3', SAFE_BAR)} data-testid="expanded-bar">
          {cockpit}
        </div>
      )}

      {/* on the Pixel Road, the cue banner up in the sky with the controls; otherwise the cockpit, along the bottom */}
      <div ref={layer} className={cn('pointer-events-none absolute inset-0 flex flex-col gap-2', SAFE, road ? 'justify-start' : 'justify-between')}>
        {/* a phone: the title and the controls on one row, the interval under them, then the cue banner; wider: the
            interval between them, and the banner under those two, while the controls and the road ahead go down the
            right (two rows, the second sized only by what's left of them, so the banner comes straight under the first) */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:gap-3">
          {/* the title, the interval and the banner placed, not left to flow: grid items left to flow are moved off any
              cell another holds, so a banner over them would push them aside (or itself into a column of its own) */}
          <div className={cn('col-start-1 row-start-1 flex min-w-0 flex-col items-start gap-2 data-[under=banner]:invisible', WINDOW_BUTTONS)} data-band="title">
            <TitleChip compact={compact} />
          </div>
          <div className="col-span-2 col-start-1 row-start-2 flex justify-center data-[under=banner]:invisible sm:col-span-1 sm:col-start-2 sm:row-start-1" data-band="interval">
            {workout && prefs.interval && <IntervalCard compact={compact} />}
          </div>
          <div className="col-start-2 row-start-1 flex flex-col items-end gap-2 sm:col-start-3 sm:row-span-2 sm:row-start-1">
            {/* the view switcher and the ride's buttons: they fade when the mouse is still, and the road ahead slides up into the corner */}
            <div ref={controls} className={cn('flex flex-col items-end gap-2 transition-opacity duration-500', idle ? 'pointer-events-none opacity-0' : 'pointer-events-auto')} data-band="controls">
              <div className="flex items-center gap-2">
                {views.length > 1 && (
                  <div className="rounded-xl bg-panel/85 shadow-lg backdrop-blur-sm">
                    <Segmented
                      ariaLabel="Ride view"
                      value={view}
                      onChange={onView}
                      options={views.map((v) => ({
                        value: v,
                        ...VIEW_LABELS[v],
                      }))}
                    />
                  </div>
                )}
                <Button
                  size="iconSm"
                  variant="secondary"
                  className="bg-panel/85 shadow-lg backdrop-blur-sm"
                  onClick={onClose}
                  aria-label="Leave the expanded view"
                  title="Back to the ride screen (Esc or F)"
                  data-testid="ride-collapse"
                >
                  <Minimize2 className="size-4" />
                </Button>
              </div>
              <div className="flex items-center gap-2" data-testid="expanded-ride-buttons">
                <RideButtons overlay />
              </div>
            </div>
            {prefs.roadAhead && (
              <div
                className="hidden transition-transform duration-500 ease-out motion-reduce:transition-none sm:block"
                // up by the controls and the gap under them (gap-2)
                style={idle ? { transform: `translateY(-${controlsH + 8}px)` } : undefined}
                data-testid="road-ahead-slot"
                data-clear
              >
                <RoadAhead />
              </div>
            )}
            {aside && (
              <div
                className="pointer-events-none transition-transform duration-500 ease-out motion-reduce:transition-none"
                style={idle ? { transform: `translateY(-${controlsH + 8}px)` } : undefined}
                data-testid="expanded-aside"
              >
                {aside}
              </div>
            )}
          </div>
          {road && (
            // under the title and the interval, or over them (data-slot="top", set by useSky: on a phone held upright, over
            // the interval only, never the controls), stacked over their glass, and under the bubble's front (FRONT_Z)
            <div
              className={cn(
                'group/banner pointer-events-auto relative z-10 col-span-2 col-start-1 row-start-3 mx-auto w-full max-w-3xl data-[slot=top]:row-start-2 sm:col-span-2 sm:col-start-1 sm:row-start-2 sm:data-[slot=top]:row-start-1',
                WINDOW_BUTTONS_BANNER,
              )}
              data-band="banner"
            >
              <CueBanner
                solid
                coachLines={!roomy}
                holdLines={!roomy && hold}
                compact={compact}
                // over the interval card, what can't wait of it
                aside={
                  <span className="hidden group-data-[slot=top]/banner:flex">
                    <IntervalChip />
                  </span>
                }
              />
            </div>
          )}
        </div>
        {!road && cockpit}
      </div>
    </div>,
    // in the app's root, whatever the view, so switching views keeps the same elements; and the pulled pork's ripple,
    // which washes over the app, takes the Pixel Road with it
    document.getElementById('root') ?? document.body,
  )
}

/** A coach's bubble of two lines and its tail, px: the room it needs over the riders, under the controls. */
const BUBBLE_ROOM = 61
/** A one-line banner at full size, px: with no room for it under the first rows, the banner and the interval card go compact. */
const BANNER_LINE = 50
/** With the coach's lines in the banner, they wait through an interval's last this many seconds. */
const HOLD_LAST_S = 15

/** The window's edges, clear of a phone's notch and home indicator. */
const SAFE = 'pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))]'
const SAFE_BAR = 'pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))]'

/**
 * The Mac window's close, minimize and full screen buttons sit over the page's top left corner (main-window.ts
 * trafficLightPosition), so in the Mac app what goes there starts to the right of them. A browser and a phone have none.
 */
const WINDOW_BUTTONS = __CRANKHOG_WEB__ ? '' : 'pl-[4.5rem]'
/** The banner too, where it goes over the title (useSky). */
const WINDOW_BUTTONS_BANNER = __CRANKHOG_WEB__ ? '' : 'data-[slot=top]:pl-[4.5rem]'

/** An element's height as it changes, px, through a ref that follows the element when it's replaced. */
function useHeight(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (!el) return
    // told once straight away, then on every change
    const watch = new ResizeObserver(() => setHeight(el.offsetHeight))
    watch.observe(el)
    return () => watch.disconnect()
  }, [el])
  return [setEl, height]
}

/** How far down an element reaches from the top of the layer it's in, px (0 when it shows nothing). */
const reach = (el: HTMLElement): number => (el.offsetHeight > 0 ? el.offsetTop + el.offsetHeight : 0)

/**
 * Lays out the sky over the Pixel Road from where its riders can reach (castTopCss, on the highest road the picture
 * draws) and what's over them (`data-band`, in the layer), as they come and go. By layout, not on screen, so the road
 * ahead sliding up as the controls fade changes nothing; never in the ride tick, and state only for what changes the page.
 * - `floor`: how far down the controls and the banner reach, which the coach's bubble stays under;
 * - `snap`'s top: where a ride moment's picture of the road starts, under the road ahead too (`data-clear`);
 * - `sign`'s top: the paused sign, over the picture's middle but under the controls and the banner, and always inside it;
 * - `roomy`: a bubble fits between the controls and the riders; if not, the coach says their lines in the banner;
 * - `compact`: no room for a one-line banner under the first rows at full size, so the banner and the ride's time are
 *   smaller and the interval card drops its last line (worked out from their full heights, so going compact can't undo
 *   itself);
 * - the banner's slot: under the first rows, or, where it would reach the riders there, over the title and the interval
 *   (on a phone held upright, over the interval only: the controls share the title's row).
 * Laid out in the commit the window first shows in (`showing`), before it's painted, and again when what's in the layer
 * changes (`shape`).
 */
function useSky(showing: boolean, road: boolean, shape: string) {
  const layerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLDivElement>(null)
  const [roomy, setRoomy] = useState(true)
  const [compact, setCompact] = useState(false)
  // a ref the bubble reads each frame, which the friends' clouds also hear move
  const floor = useMemo(() => liveFloor(), [])
  const snap = useRef<HTMLDivElement>(null)
  const sign = useRef<HTMLDivElement>(null)
  // the title's and the interval card's heights at full size, as last seen so
  const full = useRef({ compact: false, title: 0, interval: 0 })
  useLayoutEffect(() => {
    const layer = layerRef.current
    const scene = sceneRef.current
    if (!showing || !layer || !scene) return
    const band = (name: string) => layer.querySelector<HTMLElement>(`[data-band="${name}"]`)
    const bands = [...layer.querySelectorAll<HTMLElement>('[data-band]')]
    const clear = [...layer.querySelectorAll<HTMLElement>('[data-clear]')]
    const reachOf = (name: string) => {
      const el = band(name)
      return el ? reach(el) : 0
    }
    const measure = () => {
      const w = Math.round(scene.clientWidth)
      const h = Math.round(scene.clientHeight)
      const art = road && w > 0 && h > 0 ? pixelFillLayout(w, h, window.devicePixelRatio || 1) : null
      const riders = art ? castTopCss(art) : Infinity
      const wide = window.innerWidth >= 640
      const interval = band('interval')
      if (interval && !full.current.compact && interval.offsetHeight > 0) full.current.interval = interval.offsetHeight
      const title = band('title')
      if (title && !full.current.compact) full.current.title = title.offsetHeight
      // where the sky under the first rows starts with the title and the interval card this tall: wide, under the title and the
      // interval (gap-3); upright, under the interval, its own row under the title's and the controls' (gap-2)
      const skyTop = (titleH: number, intervalH: number) => {
        const card = interval ? interval.offsetTop + intervalH : 0
        return wide ? Math.max(title ? title.offsetTop + titleH : 0, intervalH > 0 ? card : 0) + 12 : card + 8
      }
      const shown = interval ? interval.offsetHeight : 0
      const next = skyTop(full.current.title, shown > 0 ? full.current.interval : 0) + BANNER_LINE + 6 > riders
      full.current.compact = next
      setCompact(next)
      setRoomy(Math.max(reachOf('title'), reachOf('interval'), reachOf('controls')) + 6 + BUBBLE_ROOM <= riders)
      const banner = band('banner')
      if (banner) {
        const slot = skyTop(title?.offsetHeight ?? 0, shown) + banner.offsetHeight + 6 <= riders ? 'sky' : 'top'
        if (banner.dataset.slot !== slot) banner.dataset.slot = slot
        // over the first row, it takes the interval card's place while it shows, and the title's (upright, that has a row
        // of its own with the controls), rather than leaving their feet peeking out
        const over = slot === 'top' && banner.offsetHeight > 0
        const cover = (el: HTMLElement | null, hide: boolean) => {
          if (!el || (el.dataset.under === 'banner') === hide) return
          if (hide) el.dataset.under = 'banner'
          else delete el.dataset.under
        }
        cover(interval, over)
        cover(title, over && wide)
      }
      const under = Math.max(0, ...bands.map(reach))
      floor.set(under)
      if (sign.current) {
        const top = Math.max(h * (wide ? 0.24 : 0.33), under + 8)
        sign.current.style.top = `${Math.max(0, Math.min(top, h - sign.current.offsetHeight - 8))}px`
      }
      if (snap.current) snap.current.style.top = `${Math.max(under, ...clear.map(reach))}px`
    }
    measure()
    const watch = new ResizeObserver(measure)
    for (const el of [layer, scene, ...bands, ...clear]) watch.observe(el)
    return () => watch.disconnect()
  }, [showing, road, shape])
  return { layer: layerRef, scene: sceneRef, floor, snap, sign, roomy, compact }
}

/**
 * What's being ridden, and under it how long the ride has gone on, as large as the interval's time left, with what's
 * left of the workout beside it and the time of day it ends under them. `compact` is all on one line, the time smaller, for a picture with little sky (a phone
 * held upright keeps the lines: it has no width for one).
 */
function TitleChip({ compact }: { compact: boolean }) {
  const name = useRide((s) => s.snapshot?.name ?? s.workout?.plan.name ?? s.journeyCourse?.name ?? '')
  const elapsed = useRide((s) => s.snapshot?.elapsedS ?? 0)
  const remaining = useRide((s) => s.plan?.remainingS ?? null)
  const active = useRide((s) => s.active)
  const state = useRide((s) => s.snapshot?.state ?? 'idle')
  return (
    <div className={cn(glass, 'pointer-events-auto max-w-full px-2 pb-1.5 pt-1 sm:px-3', compact && 'sm:flex sm:items-center sm:gap-2 sm:pb-1')} data-testid="expanded-title">
      <div className="flex min-w-0 items-center gap-1.5 text-xs">
        {/* the recording bar's dot: recording, paused (and said so, as the buttons fade), or waiting for the first pedal stroke */}
        {active && (
          <span
            className={cn('size-2 shrink-0 rounded-full', state === 'waiting' ? 'bg-ink-faint' : state === 'paused' ? 'bg-warn' : 'animate-pulse bg-bad')}
            title={state === 'waiting' ? 'Start pedaling to begin' : state === 'paused' ? 'Paused' : 'Recording'}
          />
        )}
        {/* on one line the name needs the room, and the sign over the picture says it */}
        {active && state === 'paused' && <span className={cn('shrink-0 font-semibold text-warn', compact && 'sm:hidden')}>Paused ·</span>}
        <span className="truncate font-semibold">{name}</span>
      </div>
      <div className={cn('tabular flex flex-wrap items-baseline gap-x-2', compact && 'sm:shrink-0 sm:flex-nowrap')}>
        <span className={cn('font-display font-bold leading-none', 'text-2xl', compact ? 'sm:text-xl sm:leading-none' : 'sm:text-3xl sm:leading-none')} title="Ride time" data-testid="expanded-elapsed">
          {formatDuration(elapsed)}
        </span>
        {remaining !== null && <span className="truncate text-[11px] text-ink-dim sm:text-xs">{formatDuration(remaining)} to go</span>}
      </div>
      <FinishTime short={compact ? 'always' : 'narrow'} className={cn('text-[11px] sm:text-xs', compact && 'sm:shrink-0')} />
    </div>
  )
}
