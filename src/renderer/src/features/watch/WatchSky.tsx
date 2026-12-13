import { useEffect, useMemo, useRef, useState } from 'react'
import { Flag, Hand, UserX } from 'lucide-react'
import { AvatarClock, type ArmPose } from '@core/avatar/animate'
import { cardLook } from '@core/avatar/card'
import { cloudSpots, MAX_CLOUDS } from '@core/community/watch'
import { CLOUD_H, CLOUD_W, drawWatcherCloud, figureTop, LOUNGE } from '@core/community/watch-cloud'
import type { SkyCheer, SkyEmote, SkyState, SkyWatcher } from '../../community/watch-sky'
import { EMOTE_MS } from '../../community/watch-sky'
import { WARDROBE_ACCENT } from '../../wardrobe/store'
import { useReducedMotion } from '../../ui/use-reduced-motion'
import { cn } from '../../ui/cn'
import { onFrame, paintArt, seedOf } from '../community/crew/figure-loop'
import { Sticker } from '../community/crew/Sticker'
import { SafetyMenu } from '../community/safety'
import { openReport } from '../../community/safety'

// The sky over a watched ride: each friend watching on a cloud
// (core/community/watch-cloud.ts), their cheer in a speech bubble over it and
// their emotes falling out of it. The same over the Pixel Road, the 3D view
// and the map, on the rider's screen and on a watcher's. On the rider's
// screen (`host`), pointing at a cloud offers a big High five and, set well
// apart and small, a Boot that has to be held for a second, so a wobbly mouse
// on the bike can't hit it by mistake; the "…" beside them reports the cheer
// or the rider, or blocks them. On a watcher's screen (`viewer`), the same
// "…" is on everyone else's cloud.

/** How long the Boot button has to be held, ms. */
export const BOOT_HOLD_MS = 1_000

/** Arms up for a while: a cheer, an emote, a high five. */
interface Moment {
  armL: ArmPose
  armR: ArmPose
  until: number
}

export interface HostActions {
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
  className,
}: {
  sky: SkyState
  /** CSS px per art px. */
  scale: number
  /** The band the clouds float in, CSS px from the top of the box this fills. */
  top: number
  bottom: number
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
  const w = CLOUD_W * scale
  const h = CLOUD_H * scale
  const room = Math.max(0, bottom - top - h)
  return (
    <div className={cn('pointer-events-none absolute inset-0', className)} data-testid="watch-sky" aria-label={`${sky.watchers.length} watching`}>
      {shown.map((watcher, i) => (
        <Cloud
          key={watcher.id}
          watcher={watcher}
          scale={scale}
          left={`calc(${spots[i]!.x * 100}% - ${w / 2}px)`}
          top={top + (i % 2 === 1 ? Math.min(room, h * 0.4) : 0)}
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
  scale,
  left,
  top,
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
  scale: number
  left: string
  top: number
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
  const look = useMemo(() => cardLook(watcher.avatar, WARDROBE_ACCENT), [watcher.avatar])
  const clock = useMemo(() => new AvatarClock(seedOf(watcher.id), 0.7), [watcher.id])
  const headTop = useMemo(() => figureTop(look, clock.pose(0, true)), [look, clock])
  const moment = useRef<Moment | null>(null)
  const [menu, setMenu] = useState(false)
  const hideMenu = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // a cheer pumps a fist, an emote throws both arms up, a high five holds them there
  const lastEmote = emotes.at(-1)?.at ?? null
  useEffect(() => {
    if (cheer) moment.current = { armL: 'pump', armR: 'chin', until: performance.now() + 1_400 }
  }, [cheer])
  useEffect(() => {
    if (lastEmote) moment.current = { armL: 'up', armR: 'up', until: performance.now() + 900 }
  }, [lastEmote])
  useEffect(() => {
    if (highFive) moment.current = { armL: 'up', armR: 'up', until: performance.now() + 1_600 }
  }, [highFive])

  useEffect(() => {
    const draw = (now: number) => {
      const pose = clock.pose(now, reduced)
      const m = moment.current && now < moment.current.until ? moment.current : null
      const arms = m ? { armL: m.armL, armR: m.armR } : LOUNGE
      const bob = reduced ? 0 : (Math.sin(now / 900 + seedOf(watcher.id)) > 0 ? 1 : 0)
      paintArt(canvas.current, drawWatcherCloud(look, { ...pose, ...arms }, headTop, bob))
    }
    draw(performance.now())
    return onFrame(draw)
  }, [look, clock, headTop, reduced, watcher.id])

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

  const w = CLOUD_W * scale
  const h = CLOUD_H * scale
  const name = mine ? 'You' : watcher.name
  const menus = !!host || !!viewer
  return (
    <div
      className="pointer-events-auto absolute"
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
        width={CLOUD_W}
        height={CLOUD_H}
        className="block size-full [image-rendering:pixelated]"
        role="img"
        aria-label={mine ? 'You, watching from a cloud' : `${watcher.name}, watching from a cloud`}
        // a tap on a phone opens the buttons, as pointing does with a mouse
        onClick={menus ? () => (menu ? setMenu(false) : open()) : undefined}
      />
      <span
        className={cn(
          'absolute left-1/2 top-[92%] -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 font-display text-xs font-semibold transition-opacity duration-500',
          mine ? 'bg-accent text-on-accent' : 'bg-panel/85 text-ink',
          labels || mine || menu ? 'opacity-100' : 'opacity-0',
        )}
      >
        {name}
      </span>
      {cheer && <Bubble key={cheer.id} text={cheer.text} />}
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

/** A cheer over its cloud, in the Pixel Road's bubble: a square box, a notched two-pixel outline, a stepped tail. */
function Bubble({ text }: { text: string }) {
  const edge = 'var(--color-ink)'
  const fill = 'var(--color-panel)'
  return (
    <div
      role="status"
      className="absolute bottom-[calc(100%-4px)] left-1/2 w-max max-w-[15rem] -translate-x-1/3 px-2.5 py-1.5 font-display text-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]"
      style={{ background: fill, boxShadow: `0 -2px 0 0 ${edge}, 0 2px 0 0 ${edge}, -2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}` }}
      data-testid="watch-bubble"
    >
      {text}
      <span aria-hidden className="absolute left-1/3 top-full block h-1 w-2" style={{ background: fill, boxShadow: `-2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}` }} />
      <span aria-hidden className="absolute left-1/3 top-[calc(100%+4px)] block h-1 w-1" style={{ background: fill, boxShadow: `-2px 0 0 0 ${edge}, 2px 0 0 0 ${edge}, 0 2px 0 0 ${edge}` }} />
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
  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent(false), 1_200)
    return () => clearTimeout(t)
  }, [sent])
  return (
    <div className="absolute left-1/2 top-full z-10 flex -translate-x-1/2 flex-col items-center gap-8 pt-5" data-testid="watch-host-menu">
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
