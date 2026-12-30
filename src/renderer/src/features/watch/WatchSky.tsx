import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Flag, Hand, UserX } from 'lucide-react'
import { cloudArms, type CloudArms, type Moment as SkyMoment } from '@core/hogbucks/moments'
import { drawSkyProps, TICK_MS, type SkyCloud } from '@core/pixel-road/sky-props'
import { arrivalMs, arrivalPose, type ArrivalGeo } from '@core/pixel-road/sky-entrances'
import { rideW, RUMBLE_MS, type RideFrame } from '@core/community/watch-rides'
import { SkySpotContext } from '../../hogbucks/sky-spot'
import { currentPace } from '../journeys/frame-pace'
import { AvatarClock, type ArmPose, type Pose } from '@core/avatar/animate'
import { cloudSpots, MAX_CLOUDS } from '@core/community/watch'
import { CLOUD_H, cloudHead, LOUNGE, watcherCloudScene, type CloudHead } from '@core/community/watch-cloud'
import type { SkyCheer, SkyEmote, SkyState, SkyWatcher } from '../../community/watch-sky'
import { EMOTE_MS } from '../../community/watch-sky'
import { friendLook } from '../../wardrobe/friend-look'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { cn } from '../../ui/cn'
import { onFrame, seedOf } from '../community/crew/figure-loop'
import { paintArtWithPhotos, usePhotoHead } from '../../wardrobe/photo-head'
import { Sticker } from '../community/crew/Sticker'
import { SafetyMenu } from '../community/safety'
import { openReport } from '../../community/safety'
import { bubbleUnder } from './bubble-side'
import { dropFrame, nextFrame } from '../journeys/next-frame'

// The sky over a watched ride: each friend watching on a cloud
// (core/community/watch-cloud.ts), their cheer in a speech bubble over it and
// their emotes falling out of it. The bubble stays in the band too: with no
// room for it over the cloud (a cloud sits right under the window's interval
// card and controls, which are drawn over the sky), it hangs under the cloud
// instead (`bubbleUnder`). The same over the Pixel Road, the 3D view
// and the map, on the rider's screen and on a watcher's. On the rider's
// screen (`host`), pointing at a cloud offers a big High five and, set well
// apart and small, a Boot that has to be held for a second, so a wobbly mouse
// on the bike can't hit it by mistake; the "…" beside them reports the cheer
// or the rider, or blocks them. On a watcher's screen (`viewer`), the same
// "…" is on everyone else's cloud.
//
// Hogbucks (core/hogbucks/moments.ts): a newcomer's cloud floats in from the
// top right with a trail and lands with a puff; a cloud not yet waved at has a
// soft ring, and one that was a tick; a wave from the rider is waved back; and
// what a watcher sends hangs from or flies out of their cloud (SkyProps, a
// see-through pixel picture behind the clouds): the cowbell, the disco ball,
// the water bottle lobbed into the rider's hands, a tip's coins, a banana
// peel dropped onto the road ahead, the compliment's heart. They aim where
// the view under the sky last drew the rider (SkySpotContext).
//
// Your cloud (core/hogbucks/sky.ts): a watcher who bought a ride sits in it
// instead (a storm cloud, a hot tub, a blimp with their name on it, a UFO, a
// throne; core/community/watch-rides.ts), and one who bought an entrance
// arrives by it (core/pixel-road/sky-entrances.ts). Every arrival stays in the
// band: whatever of a cloud would go over its top is cut off, so a cloud
// coming down comes out of the band's top, never over the window's controls
// or the panel's numbers.
// The dares (PR 4): a sender's cloud is lit through their dare's warning, its
// figure points a crackling bolt, puffs a wind, holds up a double dare's ×2,
// or comes back frazzled and smoking off a lightning rod; the bolt, its one
// small flash, the storm over the whole sky and the coins at a dare's end are
// all SkyProps (core/pixel-road/sky-dares.ts).

/** How long the Boot button has to be held, ms. */
export const BOOT_HOLD_MS = 1_000

const HEAD_POSE = new AvatarClock(1, 0.7).pose(0, true)
const heads = new WeakMap<object, CloudHead>()
let plainHead: CloudHead | null = null
/** Where a watcher's figure goes on their cloud (watch-cloud.ts cloudHead), worked out once for each avatar card. */
function headOf(card: SkyWatcher['avatar']): CloudHead {
  if (!card) return (plainHead ??= cloudHead(friendLook(null), HEAD_POSE))
  let head = heads.get(card)
  if (!head) {
    head = cloudHead(friendLook(card), HEAD_POSE)
    heads.set(card, head)
  }
  return head
}

/** Arms up for a while: a cheer, an emote, a high five. */
interface Moment {
  armL: ArmPose
  armR: ArmPose
  until: number
}

export interface HostActions {
  /** Waves at everyone not greeted yet (one wave greets them all), from the cloud's menu beside High five. */
  wave: () => void
  highFive: (id: string) => void
  boot: (id: string) => void
  /** After the rider blocked a watcher from the cloud's menu. */
  blocked: (id: string) => void
}

/** A watcher's screen: report or block someone else watching. */
export interface ViewerActions {
  /** After this rider blocked another watcher from their cloud's menu. */
  blocked: (id: string) => void
}

export function WatchSky({
  sky,
  scale,
  top,
  bottom,
  labels,
  me = null,
  host,
  viewer,
  spillUp = false,
  className,
}: {
  sky: SkyState
  /** CSS px per art px. */
  scale: number
  /** The band the clouds float in, CSS px from the top of the box this fills. */
  top: number
  bottom: number
  /**
   * What's over the band's top is under the sky (the ride screen panel's metric boxes, part of the Pixel Road's picture),
   * so a cheer with room on neither side may go up over it. Elsewhere it's drawn over the sky (the full window's interval
   * card, title and controls), and a cheer that went up there would be hidden: it goes under its cloud.
   */
  spillUp?: boolean
  /** Names under the clouds (while the mouse moves, on the rider's screen). */
  labels: boolean
  /** This rider's own id, on a watcher's screen: their cloud says "You". */
  me?: string | null
  host?: HostActions
  viewer?: ViewerActions
  className?: string
}) {
  const shown = sky.watchers.slice(0, MAX_CLOUDS)
  const spots = cloudSpots(shown.length)
  const h = CLOUD_H * scale
  const room = Math.max(0, bottom - top - h)
  const box = useRef<HTMLDivElement>(null)
  const size = useBoxSize(box)
  // where each cloud sits, CSS px in the sky's box (before its box is measured, as shares of its width); a ride can be
  // wider than a cloud, never taller
  const placed = shown.map((watcher, i) => {
    const w = rideW(watcher.ride) * scale
    // what's on their head goes up over the cloud's box: down far enough that it stays in the band, if there's room
    const head = headOf(watcher.avatar)
    const drop = Math.min(room, Math.max(head.over * scale, i % 2 === 1 ? h * 0.4 : 0))
    return { watcher, w, head, leftPx: size ? spots[i]!.x * size.w - w / 2 : null, left: `calc(${spots[i]!.x * 100}% - ${w / 2}px)`, top: top + drop }
  })
  return (
    <div ref={box} className={cn('pointer-events-none absolute inset-0', className)} data-testid="watch-sky" aria-label={`${sky.watchers.length} watching`}>
      {size && (
        <SkyProps
          sky={sky}
          clouds={placed.map((p) => ({ id: p.watcher.id, left: p.leftPx ?? 0, top: p.top, w: p.w, ride: p.watcher.ride ?? null, entrance: p.watcher.entrance ?? null }))}
          scale={scale}
          w={size.w}
          h={size.h}
          band={{ top, bottom }}
          box={box}
        />
      )}
      {placed.map(({ watcher, w, head, left, leftPx, top: cloudTop }) => (
        <Cloud
          key={watcher.id}
          watcher={watcher}
          head={head}
          scale={scale}
          left={left}
          top={cloudTop}
          room={{ above: Math.max(0, cloudTop - head.over * scale - top), below: bottom - cloudTop - h }}
          spillUp={spillUp}
          // floating in from over the top right of the sky, or by their entrance, never over the band's top
          arrivedAt={sky.arrived[watcher.id]}
          geo={size && leftPx !== null ? { boxW: size.w, left: leftPx, top: cloudTop, w, h, ceiling: top, floor: bottom } : null}
          moments={sky.moments}
          mine={watcher.id === me}
          labels={labels}
          cheer={sky.cheers.findLast((c) => c.from === watcher.id) ?? null}
          emotes={sky.emotes.filter((e) => e.from === watcher.id)}
          highFive={sky.highFive?.to === watcher.id ? sky.highFive.at : null}
          lastCheer={sky.last[watcher.id] ?? null}
          host={host}
          viewer={watcher.id === me ? undefined : viewer}
        />
      ))}
      {sky.watchers.length > MAX_CLOUDS && (
        <span className="absolute right-3 rounded-full bg-panel/85 px-2 py-0.5 text-xs text-ink-dim" style={{ top }}>
          +{sky.watchers.length - MAX_CLOUDS} watching
        </span>
      )}
    </div>
  )
}

function Cloud({
  watcher,
  head,
  scale,
  left,
  top,
  room,
  spillUp,
  arrivedAt,
  geo,
  moments,
  mine,
  labels,
  cheer,
  emotes,
  highFive,
  lastCheer,
  host,
  viewer,
}: {
  watcher: SkyWatcher
  /** Where their figure goes on the cloud, and how far their head reaches over its box (watch-cloud.ts cloudHead). */
  head: CloudHead
  scale: number
  left: string
  top: number
  /** The band's room over and under this cloud, CSS px: where its cheer's bubble goes. */
  room: { above: number; below: number }
  spillUp: boolean
  /** When this cloud came onto the sky, ms (Date.now()): it floats in (or comes by its entrance) to where `geo` lands it, CSS px. */
  arrivedAt?: number
  geo: ArrivalGeo | null
  /** What's playing on the sky (core/hogbucks/moments.ts): this watcher's arms follow it. */
  moments: readonly SkyMoment[]
  mine: boolean
  labels: boolean
  cheer: SkyCheer | null
  emotes: SkyEmote[]
  highFive: number | null
  /** Their last cheer in words, reportable from the menu after its bubble has gone. */
  lastCheer: SkyCheer | null
  host?: HostActions
  viewer?: ViewerActions
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const look = useMemo(() => friendLook(watcher.avatar), [watcher.avatar])
  const clock = useMemo(() => new AvatarClock(seedOf(watcher.id), 0.7), [watcher.id])
  const photoHead = usePhotoHead(look)
  const moment = useRef<Moment | null>(null)
  /** When they last cheered or sent an emote (Date.now()): a storm cloud rumbles. */
  const rumbleAt = useRef<number | null>(null)
  const [menu, setMenu] = useState(false)
  const hideMenu = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // a cheer pumps a fist, an emote throws both arms up, a high five holds them there
  const lastEmote = emotes.at(-1)?.at ?? null
  useEffect(() => {
    if (!cheer) return
    moment.current = { armL: 'pump', armR: 'hip', until: performance.now() + 1_400 }
    rumbleAt.current = cheer.at
  }, [cheer])
  useEffect(() => {
    if (!lastEmote) return
    moment.current = { armL: 'up', armR: 'up', until: performance.now() + 900 }
    rumbleAt.current = lastEmote
  }, [lastEmote])
  useEffect(() => {
    if (highFive) moment.current = { armL: 'up', armR: 'up', until: performance.now() + 1_600 }
  }, [highFive])

  // what they're doing on the sky: waving back at the rider, lobbing something, ringing the cowbell
  const momentsRef = useRef(moments)
  useEffect(() => {
    momentsRef.current = moments
  }, [moments])
  const ride = watcher.ride ?? null
  const sign = watcher.sign ?? null
  useEffect(() => {
    // what they sit in this frame (the same object each frame: nothing new made for it)
    const frame: RideFrame | null = ride ? { ride, t: 0, still: reduced, rumble: null, name: sign, colour: look.jersey.base } : null
    const draw = (now: number) => {
      const pose = clock.pose(now, reduced)
      const m = moment.current && now < moment.current.until ? moment.current : null
      const doing = cloudArms(momentsRef.current, watcher.id, Date.now())
      const arms = doing ? hogArms(doing, now, reduced) : m ? { armL: m.armL, armR: m.armR } : LOUNGE
      const bob = reduced ? 0 : (Math.sin(now / 900 + seedOf(watcher.id)) > 0 ? 1 : 0)
      if (frame) {
        frame.t = reduced ? 0 : now / 1000
        const r = rumbleAt.current === null ? 1 : (Date.now() - rumbleAt.current) / RUMBLE_MS
        frame.rumble = r >= 0 && r < 1 ? r : null
      }
      const { art, photo, front } = watcherCloudScene(look, { ...pose, ...arms }, head, bob, photoHead, frame)
      // a photo head sharp over the figure, and the cloud (or the front of their ride) laid back over it so the head comes out of it
      paintArtWithPhotos(canvas.current, art.px, art.w, art.h, photo ? [photo] : [], photo ? front.px : undefined)
    }
    draw(performance.now())
    return onFrame(draw)
  }, [look, clock, head, reduced, watcher.id, photoHead, ride, sign])

  // arriving: floating in from over the top right (or by their entrance), eased to where it lands, with the sky's props
  // drawing what goes with it; anything of it over the band's top is cut off there
  const el = useRef<HTMLDivElement>(null)
  const entrance = watcher.entrance ?? null
  const geoKey = geo ? `${geo.boxW}:${geo.left}:${geo.top}:${geo.w}:${geo.h}:${geo.ceiling}:${geo.floor}` : null
  const geoRef = useRef(geo)
  useEffect(() => {
    geoRef.current = geo
  })
  useLayoutEffect(() => {
    const div = el.current
    if (!div) return
    const clear = () => {
      div.style.transform = ''
      div.style.opacity = ''
      div.style.clipPath = ''
    }
    if (geoKey === null || arrivedAt === undefined || reduced) return clear()
    let raf = 0
    const step = () => {
      const g = geoRef.current
      const p = g ? arrivalPose(entrance, arrivedAt, Date.now(), false, g) : null
      if (!g || !p || p.landed) return clear()
      const dx = Math.round(p.dx)
      const dy = Math.round(p.dy)
      div.style.transform = `translate(${dx}px, ${dy}px)`
      div.style.opacity = p.shown >= 1 ? '' : String(p.shown)
      const cut = g.ceiling - (g.top + dy)
      // only what's over the band's top: a polygon reaching well past the cloud's box, so the name and a cheer's bubble
      // under it (or beside it) still show as it comes in, as an inset() would cut them to the box
      div.style.clipPath = cut > 0 ? `polygon(-${CLIP_REACH}px ${Math.ceil(cut)}px, ${CLIP_REACH}px ${Math.ceil(cut)}px, ${CLIP_REACH}px ${CLIP_REACH}px, -${CLIP_REACH}px ${CLIP_REACH}px)` : ''
      raf = nextFrame(step)
    }
    step()
    return () => dropFrame(raf)
  }, [arrivedAt, geoKey, reduced, entrance])

  useEffect(() => () => clearTimeout(hideMenu.current), [])
  const open = () => {
    clearTimeout(hideMenu.current)
    setMenu(true)
  }
  // a moment's grace, so moving down onto the buttons doesn't close them
  const close = () => {
    clearTimeout(hideMenu.current)
    hideMenu.current = setTimeout(() => setMenu(false), 350)
  }

  const artW = rideW(ride)
  const w = artW * scale
  const h = CLOUD_H * scale
  const name = mine ? 'You' : watcher.name
  const menus = !!host || !!viewer
  return (
    <div
      ref={el}
      // easing down (and back up) as a banner over the sky comes and goes
      className="pointer-events-auto absolute transition-[top] duration-500 ease-out motion-reduce:transition-none"
      style={{ left, top, width: w, height: h }}
      data-testid="watch-cloud"
      data-watcher={watcher.id}
      onPointerEnter={menus ? open : undefined}
      onPointerLeave={menus ? close : undefined}
      onFocus={menus ? open : undefined}
      onBlur={menus ? close : undefined}
    >
      <canvas
        ref={canvas}
        width={artW}
        height={CLOUD_H + head.over}
        // what's on their head goes up over the cloud's box
        className="absolute left-0 block w-full [image-rendering:pixelated]"
        style={{ top: -head.over * scale, height: (CLOUD_H + head.over) * scale }}
        role="img"
        aria-label={mine ? `You, watching from ${rideWords(ride)}` : `${watcher.name}, watching from ${rideWords(ride)}`}
        // a tap on a phone opens the buttons, as pointing does with a mouse
        onClick={menus ? () => (menu ? setMenu(false) : open()) : undefined}
      />
      <span
        className={cn(
          // over a bubble's tail when the bubble hangs under the cloud; under the names of friends riding (FriendTags)
          'absolute left-1/2 top-[92%] z-[1] -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 font-display text-xs font-semibold transition-opacity duration-500',
          mine ? 'bg-accent text-on-accent' : 'bg-panel/85 text-ink',
          labels || mine || menu ? 'opacity-100' : 'opacity-0',
        )}
      >
        {name}
      </span>
      {cheer && <Bubble key={cheer.id} text={cheer.text} room={room} spillUp={spillUp} />}
      {emotes.map((e) => (
        <Falling key={e.key} emote={e} scale={scale} width={w} height={h} reduced={reduced} />
      ))}
      {host && menu && <HostMenu watcher={watcher} cheer={lastCheer} host={host} onDone={() => setMenu(false)} />}
      {!host && viewer && menu && (
        <div className="absolute left-1/2 top-full z-10 -translate-x-1/2 pt-5" data-testid="watch-viewer-menu">
          <WatcherSafety watcher={watcher} cheer={lastCheer} blocked={viewer.blocked} />
        </div>
      )}
    </div>
  )
}

/** What a watcher sits in, in words, for the cloud's label. */
function rideWords(ride: RideFrame['ride'] | null): string {
  switch (ride) {
    case 'storm':
      return 'a storm cloud'
    case 'tub':
      return 'a hot tub'
    case 'blimp':
      return 'a blimp'
    case 'ufo':
      return 'a UFO'
    case 'throne':
      return 'a floating throne'
    case 'chair':
      return 'the chair in the corner'
    default:
      return 'a cloud'
  }
}

/** How far a cloud's arrival clip reaches past its box, px: anything under or beside the cloud stays in. */
const CLIP_REACH = 4_000
/**
 * A cheer by its cloud, in the Pixel Road's bubble: a square box, a notched two-pixel outline, a stepped tail. Over the
 * cloud, or under it (the tail pointing up) where the band has no room over it (`bubbleUnder`), laid out before it's
 * painted so it never shows in the wrong place first.
 */
function Bubble({ text, room, spillUp }: { text: string; room: { above: number; below: number }; spillUp: boolean }) {
  const edge = 'var(--color-ink)'
  const fill = 'var(--color-panel)'
  const box = useRef<HTMLDivElement>(null)
  const [under, setUnder] = useState(false)
  // the room by its numbers: the object is new each render
  const { above, below } = room
  useLayoutEffect(() => {
    const el = box.current
    if (el) setUnder(bubbleUnder(el.offsetHeight, { above, below }, spillUp))
  }, [text, above, below, spillUp])
  return (
    <div
      ref={box}
      role="status"
      className={cn(
        // over the names of friends riding with a watched rider (FriendTags), which are over the clouds
        'absolute left-1/2 z-[3] w-max max-w-[15rem] -translate-x-1/3 px-2.5 py-1.5 font-display text-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]',
        under ? 'top-[calc(100%+16px)]' : 'bottom-[calc(100%-4px)]',
      )}
      style={{ background: fill, boxShadow: `0 -2px 0 0 ${edge}, 0 2px 0 0 ${edge}, -2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}` }}
      data-testid="watch-bubble"
      data-under={under || undefined}
    >
      {text}
      {under ? (
        <>
          <span aria-hidden className="absolute bottom-full left-1/3 block h-1 w-2" style={{ background: fill, boxShadow: `-2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}` }} />
          <span aria-hidden className="absolute bottom-[calc(100%+4px)] left-1/3 block h-1 w-1" style={{ background: fill, boxShadow: `-2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}, 0 -2px 0 0 ${edge}` }} />
        </>
      ) : (
        <>
          <span aria-hidden className="absolute left-1/3 top-full block h-1 w-2" style={{ background: fill, boxShadow: `-2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}` }} />
          <span aria-hidden className="absolute left-1/3 top-[calc(100%+4px)] block h-1 w-1" style={{ background: fill, boxShadow: `-2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}, 0 2px 0 0 ${edge}` }} />
        </>
      )}
    </div>
  )
}

/** One emote out of a cloud: four of it drift down, each its own way, and fade (under Reduce Motion, a moment in place). */
function Falling({ emote, scale, width, height, reduced }: { emote: SkyEmote; scale: number; width: number; height: number; reduced: boolean }) {
  const drops = useMemo(
    () =>
      Array.from({ length: reduced ? 1 : 4 }, (_, i) => {
        const r = seedOf(`${emote.key}:${i}`)
        return { x: 0.25 + ((r % 1000) / 1000) * 0.5, dx: ((r >>> 10) % 70) - 35, dy: 140 + ((r >>> 20) % 90), delay: i * 140 }
      }),
    [emote.key, reduced],
  )
  const size = Math.round(16 * scale)
  return (
    <>
      {drops.map((d, i) => (
        <span
          key={i}
          aria-hidden
          className={reduced ? 'watch-pop absolute' : 'watch-fall absolute'}
          style={
            {
              left: width * d.x - size / 2,
              top: height * 0.75,
              animationDelay: `${d.delay}ms`,
              animationDuration: `${EMOTE_MS - 200}ms`,
              '--dx': `${d.dx}px`,
              '--dy': `${d.dy}px`,
            } as React.CSSProperties
          }
        >
          <Sticker id={emote.emote} size={size} />
        </span>
      ))}
    </>
  )
}

/** The rider pointing at a watcher's cloud: a big High five; well below, small, a Boot to hold; and the "…" menu. */
function HostMenu({ watcher, cheer, host, onDone }: { watcher: SkyWatcher; cheer: SkyCheer | null; host: HostActions; onDone: () => void }) {
  const [sent, setSent] = useState(false)
  const [waved, setWaved] = useState(false)
  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent(false), 1_200)
    return () => clearTimeout(t)
  }, [sent])
  useEffect(() => {
    if (!waved) return
    const t = setTimeout(() => setWaved(false), 1_200)
    return () => clearTimeout(t)
  }, [waved])
  return (
    <div className="absolute left-1/2 top-full z-10 flex -translate-x-1/2 flex-col items-center gap-8 pt-5" data-testid="watch-host-menu">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            host.highFive(watcher.id)
            setSent(true)
          }}
          className="inline-flex min-h-14 items-center gap-2.5 whitespace-nowrap rounded-2xl bg-accent px-6 font-display text-xl font-bold text-on-accent shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-ink"
          data-testid="watch-high-five"
        >
          <Hand className="size-6" aria-hidden />
          {sent ? 'High five sent' : 'High five'}
        </button>
        {/* one wave greets everyone not greeted yet (W does the same) */}
        <button
          type="button"
          onClick={() => {
            host.wave()
            setWaved(true)
          }}
          className="inline-flex min-h-14 items-center gap-2 whitespace-nowrap rounded-2xl border border-line bg-panel px-5 font-display text-lg font-semibold text-ink shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-accent"
          title="Wave at everyone watching (W)"
          data-testid="watch-wave"
        >
          <Hand className="size-5 -rotate-12" aria-hidden />
          {waved ? 'Waved' : 'Wave'}
        </button>
      </div>
      <div className="flex items-center gap-1">
        <HoldToBoot
          name={watcher.name}
          onBoot={() => {
            host.boot(watcher.id)
            onDone()
          }}
        />
        <WatcherSafety watcher={watcher} cheer={cheer} blocked={host.blocked} />
      </div>
    </div>
  )
}

/** Boot, only once held for BOOT_HOLD_MS (a press, or Space or Enter held), with a bar filling as it's held. */
function HoldToBoot({ name, onBoot }: { name: string; onBoot: () => void }) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const start = () => {
    clearTimeout(timer.current)
    setHolding(true)
    timer.current = setTimeout(() => {
      setHolding(false)
      onBoot()
    }, BOOT_HOLD_MS)
  }
  const stop = () => {
    clearTimeout(timer.current)
    setHolding(false)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <button
      type="button"
      className={cn(
        'relative inline-flex h-8 select-none items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-lg border border-line bg-panel/85 px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent',
        holding ? 'text-bad' : 'text-ink-dim',
      )}
      title={`Hold to boot ${name} off their cloud. They can come back.`}
      aria-label={`Hold to boot ${name}`}
      onPointerDown={(e) => {
        e.preventDefault()
        start()
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault()
          start()
        }
      }}
      onKeyUp={stop}
      onBlur={stop}
      data-testid="watch-boot"
      data-holding={holding || undefined}
    >
      <UserX className="size-3.5" aria-hidden />
      Hold to boot
      <span aria-hidden className={cn('absolute bottom-0 left-0 h-0.5 bg-bad', holding ? 'w-full transition-[width] ease-linear' : 'w-0')} style={holding ? { transitionDuration: `${BOOT_HOLD_MS}ms` } : undefined} />
    </button>
  )
}

/** The "…" on a watcher's cloud: report their last cheer or them, or block them. */
function WatcherSafety({ watcher, cheer, blocked }: { watcher: SkyWatcher; cheer: SkyCheer | null; blocked: (id: string) => void }) {
  const rider = { userId: watcher.id, name: watcher.name }
  return (
    <SafetyMenu
      rider={rider}
      className="bg-panel/85"
      choices={
        cheer
          ? [
              {
                label: 'Report their last cheer',
                icon: <Flag className="size-4 text-ink-faint" />,
                onSelect: () => openReport({ kind: 'watch_cheer', id: cheer.id, rider }, (didBlock) => didBlock && blocked(watcher.id)),
                testId: 'report-watch-cheer',
              },
            ]
          : []
      }
      onBlocked={() => blocked(watcher.id)}
    />
  )
}

/**
 * A watcher's arms and face for what they're doing on the sky (core/hogbucks/moments.ts cloudArms); held still under
 * Reduce Motion. The dares': a bolt held up to point at the rider, cheeks puffed and blowing, a ×2 card held up in both
 * hands, frazzled (eyes shut, arms up) when their bolt comes back off a lightning rod, cheering when the rider fails.
 */
function hogArms(doing: NonNullable<CloudArms>, now: number, reduced: boolean): Pick<Pose, 'armL' | 'armR'> & Partial<Pick<Pose, 'mouth' | 'eyes'>> {
  switch (doing) {
    case 'point':
      return { armL: 'hip', armR: 'up', mouth: 'grin' }
    case 'sign':
      return { armL: 'up', armR: 'up', mouth: 'grin' }
    case 'blow':
      return { armL: 'hip', armR: 'hip', mouth: 'open' }
    case 'zapped':
      return { armL: 'up', armR: 'up', mouth: 'open', eyes: 'closed' }
    case 'cheer':
      return { armL: 'up', armR: reduced || Math.floor(now / 350) % 2 === 0 ? 'pump' : 'up', mouth: 'grin' }
    case 'wave':
      return { armL: 'hip', armR: reduced || Math.floor(now / 220) % 2 === 0 ? 'wave1' : 'wave2', mouth: 'grin' }
    case 'throw':
      return { armL: 'hip', armR: reduced ? 'point' : Math.floor(now / 260) % 2 === 0 ? 'up' : 'point' }
    case 'ring':
      return { armL: 'hip', armR: reduced || Math.floor(now / 350) % 2 === 0 ? 'pump' : 'up' }
  }
}

/** A box's size as it changes, CSS px, or null before it's been measured. */
function useBoxSize(box: RefObject<HTMLDivElement | null>): { w: number; h: number } | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      setSize((prev) => (w <= 0 || h <= 0 ? prev : prev && prev.w === w && prev.h === h ? prev : { w, h }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [box])
  return size
}

/** How often the sky's props are drawn, ms: as smooth as the Pixel Road. */
const PROPS_MS = 1000 / 30

/**
 * The sky's props, behind the clouds (core/pixel-road/sky-props.ts): a see-through pixel picture over the whole sky at
 * the clouds' scale, drawn while anything's playing, a cloud waits to be waved at, or a tick or a landing puff shows.
 */
interface PropsCloud {
  id: string
  /** Where its box lands, CSS px in the sky's box, and how wide it is. */
  left: number
  top: number
  w: number
  ride: SkyCloud['ride']
  entrance: SkyCloud['entrance']
}

function SkyProps({ sky, clouds, scale, w, h, band, box }: { sky: SkyState; clouds: PropsCloud[]; scale: number; w: number; h: number; band: { top: number; bottom: number }; box: RefObject<HTMLDivElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const spot = useContext(SkySpotContext)
  const reduced = useReducedMotion()
  const artW = Math.max(1, Math.ceil(w / scale))
  const artH = Math.max(1, Math.ceil(h / scale))
  const input = useRef({ sky, clouds, band })
  useEffect(() => {
    input.current = { sky, clouds, band }
  }, [sky, clouds, band])
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const image = new ImageData(artW, artH)
    const px = new Uint32Array(image.data.buffer)
    let raf = 0
    let prev = 0
    let blank = false
    const draw = () => {
      const { sky: s, clouds: cs, band: b } = input.current
      const now = Date.now()
      const ch = CLOUD_H * scale
      const placed: SkyCloud[] = cs.map((c) => {
        const p = arrivalPose(c.entrance, s.arrived[c.id], now, reduced, { boxW: w, left: c.left, top: c.top, w: c.w, h: ch, ceiling: b.top, floor: b.bottom })
        // a floating cloud's trail runs back to where it set off, over the top right
        const fromX = (w + c.w * 0.9) / scale
        const fromY = (-ch * 1.2) / scale + CLOUD_H * 0.62
        // its watcher's last cheer or emote, for a storm cloud's rumble
        const said = Math.max(s.cheers.findLast((x) => x.from === c.id)?.at ?? -Infinity, s.emotes.findLast((x) => x.from === c.id)?.at ?? -Infinity)
        return {
          id: c.id,
          x: (c.left + p.dx) / scale,
          y: (c.top + p.dy) / scale,
          w: c.w / scale,
          h: CLOUD_H,
          arriving: p.landed ? null : { u: p.u, fromX, fromY },
          ride: c.ride,
          entrance: c.entrance,
          homeX: c.left / scale,
          homeY: c.top / scale,
          rumbleAt: Number.isFinite(said) ? said : null,
        }
      })
      // anything to draw: a moment, a cloud waiting for its wave, a tick still showing, a cloud arriving or just landed, a
      // storm cloud rumbling
      const busy =
        s.moments.length > 0 ||
        placed.some(
          (c) =>
            s.greeted[c.id] === undefined ||
            now - s.greeted[c.id]! < TICK_MS ||
            now - (s.arrived[c.id] ?? -Infinity) < Math.max(2_600, arrivalMs(c.entrance, reduced)) ||
            (c.ride === 'storm' && now - (c.rumbleAt ?? -Infinity) < RUMBLE_MS),
        )
      if (!busy) {
        if (!blank) ctx.clearRect(0, 0, artW, artH)
        blank = true
        return
      }
      blank = false
      const root = box.current?.getBoundingClientRect()
      const at = spot?.get()
      const toArt = (p: { x: number; y: number }): [number, number] => [(p.x - (root?.left ?? 0)) / scale, (p.y - (root?.top ?? 0)) / scale]
      drawSkyProps(px, {
        w: artW,
        h: artH,
        clouds: placed,
        moments: s.moments,
        greeted: s.greeted,
        arrived: s.arrived,
        now,
        still: reduced,
        target: at && root ? { hands: toArt(at.hands), ahead: toArt(at.ahead), head: toArt(at.head) } : null,
        ceiling: b.top / scale,
        floor: b.bottom / scale,
      })
      ctx.putImageData(image, 0, 0)
    }
    const step = (t: number) => {
      raf = nextFrame(step)
      // under Reduce Motion nothing moves: a picture a second is plenty
      if (currentPace() === 'paused' || t - prev < (reduced ? 1000 : PROPS_MS) - 1) return
      prev = t
      draw()
    }
    draw()
    raf = nextFrame(step)
    return () => dropFrame(raf)
  }, [artW, artH, scale, w, reduced, spot, box])
  return (
    <canvas
      ref={canvas}
      width={artW}
      height={artH}
      aria-hidden
      className="absolute left-0 top-0 block max-w-none [image-rendering:pixelated]"
      style={{ width: artW * scale, height: artH * scale }}
      data-testid="watch-sky-props"
    />
  )
}
