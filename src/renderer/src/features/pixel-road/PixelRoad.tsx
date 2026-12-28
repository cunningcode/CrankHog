import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { ChevronDown, ChevronUp, Volume2, VolumeX } from 'lucide-react'
import { coachAvatar } from '@core/avatar/coaches'
import { dressCoachLook } from '@core/avatar/coach-outfits'
import { ART_H, pixelFillLayout, pixelLayout, sameLayout, SMOKE_HOLD_MS, type PixelLayout } from '@core/pixel-road'
import { usePulledPork } from '../../brand/hog/use-pulled-pork'
import { avatarHue } from '../../coach/avatar'
import { useCoachPack } from '../../coach/custom'
import { GapReadout } from '../../coach/ride-along/GapReadout'
import { useCoachTalk } from '../../coach/talk'
import { useFtp } from '../../db/use-athlete'
import { getRuntime } from '../../runtime/composition'
import { useRide } from '../../stores/ride'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { PixelBubble } from './PixelBubble'
import { PixelHud } from './PixelHud'
import { useBubblePlace } from './use-bubble-place'
import { ExpandButton } from '../ride/ExpandButton'
import { GapTag, PlaceTag } from './FillTags'
import { clearSmoke, smokeHogAt, usePixelLoop, type Place } from './use-pixel-loop'
import { RoadHostSky, WatchDoor } from '../watch/HostSky'
import { LiveChip } from '../hogbucks/LiveChip'
import { useRideCoachId } from '../../hogbucks/coach-swap'
import { createSkySpot, SkySpotContext } from '../../hogbucks/sky-spot'
import { useCoachDress } from '../../hogbucks/coach'
import { useWardrobe } from '../../wardrobe/store'
import { CrownBanner } from '../wardrobe/CrownBanner'
import { useRoadCompanion } from './companion'
import { useFriendTags } from './FriendTags'

// The Pixel Road: you, your coach and Sir Loin on an endless 16-bit road
// through five biomes, under weather from the ride's seed and the sky your own
// clock says it is. It is the ride screen's 2D view: the coach rides along and
// says their lines in a speech bubble, and like the rest of the panel it never
// touches the trainer: the hills are drawn for looks. During a ride it opens
// to the whole window (the expand button, or F; PixelRoadFill).

const toggleMute = () => getRuntime().rides.command({ type: 'muteCoach' })

/** The ride screen's panel; `onExpand`, when given, opens it to the whole window. */
export function PixelRoad({ switcher = null, onExpand }: { switcher?: ReactNode; onExpand?: () => void }) {
  const mode = useSettings((s) => s.coach.rideAlong)
  const coachOn = useSettings((s) => s.coach.enabled)
  // the coach riding now: a friend's coach swap puts another in for five minutes
  const personaId = useRideCoachId()
  const muted = useCoachTalk((s) => s.muted)
  const riding = useRide((s) => s.active && !s.saving && s.snapshot?.state !== 'finished')
  const { ftpW } = useFtp()
  const meta = useCoachPack(personaId).meta
  if (mode === 'off') return null
  const setMode = (rideAlong: 'open' | 'minimized') => void patchSettings({ coach: { ...settingsStore.getState().coach, rideAlong } })

  return (
    <section className="rounded-2xl border border-line bg-panel" aria-label="Pixel road" data-testid="pixel-road-panel" data-mode={mode} data-snap>
      <div className="flex items-center justify-between gap-3 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {switcher ? <div data-snap-hide>{switcher}</div> : <span className="eyebrow text-ink-faint">Pixel road</span>}
          <GapReadout name={meta.name} ftpW={ftpW} />
        </div>
        <div className="flex items-center gap-1" data-snap-hide>
          <LiveChip />
          <WatchDoor compact />
          {coachOn && riding && (
            <Button size="sm" variant="ghost" onClick={toggleMute} aria-pressed={muted} data-testid="pixel-road-mute" title={muted ? 'Muted for this ride. Press again, or C, to unmute.' : 'Mute the coach for this ride (C)'}>
              {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
              Mute coach
            </Button>
          )}
          {onExpand && <ExpandButton onExpand={onExpand} />}
          <Button
            size="iconSm"
            variant="ghost"
            onClick={() => setMode(mode === 'open' ? 'minimized' : 'open')}
            aria-label={mode === 'open' ? 'Minimize pixel road' : 'Show pixel road'}
            aria-expanded={mode === 'open'}
            data-testid="pixel-road-toggle"
          >
            {mode === 'open' ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </Button>
        </div>
      </div>
      {mode === 'open' && <Scene ftpW={ftpW} coachHue={avatarHue(meta.id)} personaId={meta.id} coachOn={coachOn} muted={muted} />}
    </section>
  )
}

/**
 * The Pixel Road filling the full-window view (features/ride/ExpandedRide), which brings its own numbers, buttons and
 * cue banner in place of the panel's, and keeps the coach's bubble under them (BubbleFloor), or, in a picture too
 * short for it (`bubble` false), says the coach's lines in the banner. The gap to the coach and the place go in the
 * picture's bottom corners.
 */
export function PixelRoadFill({ bubble = true }: { bubble?: boolean }) {
  const coachOn = useSettings((s) => s.coach.enabled)
  const personaId = useRideCoachId()
  const muted = useCoachTalk((s) => s.muted)
  const { ftpW } = useFtp()
  const meta = useCoachPack(personaId).meta
  return (
    <>
      <Scene ftpW={ftpW} coachHue={avatarHue(meta.id)} personaId={meta.id} coachOn={coachOn} muted={muted} fill bubble={bubble} />
      <GapTag name={meta.name} ftpW={ftpW} />
    </>
  )
}

/**
 * The scene: on the ride screen, as tall as the panel's width calls for, with its metric boxes; filling a window
 * (`fill`), as big as the box it's put in.
 */
function Scene({
  ftpW,
  coachHue,
  personaId,
  coachOn,
  muted,
  fill = false,
  bubble = true,
}: {
  ftpW: number
  coachHue: number
  personaId: string
  coachOn: boolean
  muted: boolean
  fill?: boolean
  bubble?: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const petLook = useWardrobe((s) => s.look.pet)
  const canvas = useRef<HTMLCanvasElement>(null)
  const photo = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const [layout, setLayout] = useState<PixelLayout | null>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const onPlace = useCallback((p: Place) => setPlace(p), [])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = () => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      if (w <= 0 || (fill && h <= 0)) return
      const dpr = window.devicePixelRatio || 1
      setLayout((prev) => {
        const next = fill ? pixelFillLayout(w, h, dpr) : pixelLayout(w, dpr)
        return prev && sameLayout(prev, next) ? prev : next
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // a move to a screen of another pixel density resizes nothing, so it's listened for on its own
    const density = onDensityChange(measure)
    return () => {
      ro.disconnect()
      density()
    }
  }, [fill])

  // the bubble rides over the coach's head, and a new one starts there
  const { bubbleRef, onCoachHead } = useBubblePlace(layout)
  // a coach drawn as an avatar rides in their own kit (the rider's own coach in the outfit the rider put them in from the
  // shop, never a coach a friend swapped in); the others in a jersey of their colour
  const { outfit } = useCoachDress()
  const ownCoach = useSettings((s) => s.coach.personaId) === personaId
  const coachLook = useMemo(() => {
    const look = coachAvatar(personaId)?.look
    return look ? dressCoachLook(look, ownCoach ? outfit : null) : undefined
  }, [personaId, outfit, ownCoach])
  // where the rider is on screen, for what friends watching throw from their clouds (the sky's props aim there)
  const [spot] = useState(() => createSkySpot())
  // friends out riding now, beside you, with their names and watts over them (Ride with friends)
  const { tags: friendTags, onFriendHeads } = useFriendTags()
  // something riding along beside the rider for a while (a training track session's Hoggeymon); nothing on a normal ride
  const { companion, onRiderBox } = useRoadCompanion()
  usePixelLoop(canvas, layout, { ftpW, coachHue, coachLook, reduced, onPlace, onCoachHead, photo, spot, onFriendHeads, onRiderBox })
  const { onRoadClick, reveal } = useSmoker(canvas, layout)

  return (
    <div
      ref={wrap}
      className={fill ? 'absolute inset-0 overflow-hidden' : 'relative overflow-hidden rounded-b-2xl'}
      // above art too narrow to fill the window, the sky carries on
      style={fill ? { background: place?.sky } : { height: layout ? layout.cssH : 216 }}
      data-testid={fill ? 'pixel-road-fill' : undefined}
    >
      {layout && (
        // the art's own box: the panel itself, or filling a window, the art standing on its bottom edge
        <div className="absolute inset-x-0" style={fill ? { bottom: 0, height: layout.cssH } : { top: 0, height: layout.cssH }}>
          <canvas
            ref={canvas}
            width={layout.artW}
            height={ART_H}
            // every art pixel the same whole number of device pixels: the canvas overhangs the panel by under one
            // art pixel, centred, rather than stretching to fit
            className="absolute top-0 block h-full max-w-none [image-rendering:pixelated]"
            style={{ width: layout.canvasCssW, left: layout.offsetX }}
            role="img"
            aria-label="You, your coach and Sir Loin riding through a pixel-art world"
            data-testid="pixel-road"
            onClick={onRoadClick}
            // quick clicks would select the page's text
            onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
          />
          {/* the secret rider's photo head, over the art and under everything else on it (the loop moves it) */}
          <canvas ref={photo} className="pointer-events-none absolute left-0 top-0 hidden" aria-hidden data-testid="pixel-road-photo" />
          {companion}
          {friendTags}
          {!fill && <PixelHud layout={layout} place={place} />}
          {fill && place && <PlaceTag place={place} />}
          {bubble && <PixelBubble ref={bubbleRef} personaId={personaId} coachOn={coachOn} muted={muted} />}
          {/* a full pet's words over the road, while the pointer moves over it (core/wardrobe/pet-growth.ts) */}
          {/* (on the panel, under the numbers, never over them) */}
          <CrownBanner
            pet={petLook}
            target={wrap}
            className={fill ? 'left-4 right-auto top-20 h-auto w-[min(40%,18rem)]' : 'right-auto h-auto w-[min(45%,16rem)]'}
            style={fill ? undefined : { left: layout.hudCss.inset, top: layout.hudCss.inset + layout.hudCss.boxH + layout.hudCss.gap }}
          />
        </div>
      )}
      {layout && (
        <SkySpotContext.Provider value={spot}>
          <RoadHostSky layout={layout} fill={fill} />
        </SkySpotContext.Provider>
      )}
      {reveal}
    </div>
  )
}

/**
 * Smoking a hog on a billboard (`@core/pixel-road/smoker`), and the pulled pork when a board is full of smoke. The
 * loop only lets it happen where the joke boards are, so never in the iPhone build.
 */
function useSmoker(canvas: RefObject<HTMLCanvasElement | null>, layout: PixelLayout | null) {
  // from the click that fills a board until the pulled pork is closed, so it can't go off twice
  const going = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // going away (into or out of the full window, or the ride ending) with a board full of smoke: it clears, rather than
  // staying smoked with the pulled pork never coming
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (going.current) clearSmoke()
    },
    [],
  )
  const closed = useCallback(() => {
    going.current = false
    clearSmoke()
  }, [])
  const { show, reveal } = usePulledPork(closed)

  const onRoadClick = useCallback(
    (e: MouseEvent<HTMLCanvasElement>) => {
      const el = canvas.current
      if (!el || !layout || going.current) return
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return
      if (!smokeHogAt(((e.clientX - r.left) / r.width) * layout.artW, ((e.clientY - r.top) / r.height) * ART_H)) return
      going.current = true
      // a moment with the board full of smoke, then the curtain
      timer.current = setTimeout(show, SMOKE_HOLD_MS)
    },
    [canvas, layout, show],
  )

  return { onRoadClick, reveal }
}

/** Calls `on` when the window moves to a screen of another pixel density; returns the way to stop listening. */
function onDensityChange(on: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined
  let query: MediaQueryList | null = null
  const changed = () => {
    on()
    watch()
  }
  // a query for this density, asked again at each new one
  function watch() {
    query?.removeEventListener('change', changed)
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    query.addEventListener('change', changed)
  }
  watch()
  return () => query?.removeEventListener('change', changed)
}
