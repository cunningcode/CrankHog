import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ArrowLeft, Hand, Send } from 'lucide-react'
import { withPetFed, type Look } from '@core/wardrobe'
import { CHEER_MAX, EMOTES, type Emote } from '@core/community/watch'
import { namesOut } from '@core/community/ride-with-friends'
import { sampleAt } from '@core/routes/lookup'
import type { JourneyCourse } from '@core/journeys/course'
import type { JourneyTick } from '@core/journeys/types'
import type { PixelLayout } from '@core/pixel-road'
import { castTopCss } from '@core/pixel-road'
import { stickerLabel } from '@core/crew-race/stickers'
import { blockedWatcher, riderPetNow, sendCheer, sendEmote, startWatching, stopWatching, useWatchView, watchAgain, watchViewStore } from '../../community/watch-view'
import { ridingBesideStore, useFollowRidingBeside, useRidingBeside } from '../../community/riding-beside'
import { useCommunity } from '../../community/runtime'
import { loadCourse } from '../../journeys/catalogue'
import { useSettings } from '../../stores/settings'
import { friendLook } from '../../wardrobe/friend-look'
import { Button } from '../../ui/Button'
import { Segmented } from '../../ui/Segmented'
import { FailsQuietly } from '../../ui/FailsQuietly'
import { cn } from '../../ui/cn'
import { formatDuration } from '../../ui/format'
import { useNow } from '../../ui/useNow'
import { realMapAllowed } from '../ride/ride-views'
import { SafetyDialogs, SafetyMenu } from '../community/safety'
import { Sticker } from '../community/crew/Sticker'
import { WatchedRoad } from './WatchedRoad'
import { createSkySpot, SkySpotContext } from '../../hogbucks/sky-spot'
import { WatchSky } from './WatchSky'
import { WatchTray } from './WatchTray'
import { waveStyleOf } from '../../hogbucks/flair'

const TileMap = lazy(() => import('../journeys/TileMap').then((m) => ({ default: m.TileMap })))

// Watching a friend ride, live (community/watch-view.ts): their road (the
// Pixel Road, or in 3D on a journey), their numbers and workout, everyone
// watching on their clouds, a box to cheer with words or emotes, and the tray
// of gifts and pranks for Hogbucks (WatchTray.tsx).

export function WatchPage() {
  const { userId } = useParams({ from: '/community/watch/$userId' })
  const navigate = useNavigate()
  const friend = useCommunity((s) => s.friends.find((f) => f.userId === userId) ?? null)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const name = friend?.name ?? 'Your friend'
  const status = useWatchView((s) => s.status)
  const hello = useWatchView((s) => s.hello)
  // the sky's parts only: the rest of the store changes with every tick
  const sky = useWatchView(useShallow((s) => ({ watchers: s.watchers, cheers: s.cheers, last: s.last, emotes: s.emotes, highFive: s.highFive, moments: s.moments, greeted: s.greeted, arrived: s.arrived })))
  const riderAvatar = useWatchView((s) => s.riderAvatar)
  const highFived = useWatchView((s) => s.highFived)
  // their look (as an iPhone may have it: friendLook), with a mustache a friend drew on while it lasts (their card says
  // so, or a send heard in the room)
  const mustacheUntil = useWatchView((s) => s.mustacheUntil)
  // their pet as big as its treats, the room's word over their card's (a treat tossed to it just now)
  const petFed = useWatchView((s) => riderPetNow(s)?.fed ?? 0)
  const clock = useNow(60_000)
  const look = useMemo(() => {
    const l = withPetFed(friendLook(riderAvatar, clock), petFed)
    return mustacheUntil !== null && mustacheUntil > clock && !l.mustache ? { ...l, mustache: true } : l
  }, [riderAvatar, mustacheUntil, clock, petFed])
  const realMap = useSettings((s) => s.journeys.realMap)
  const [view, setView] = useState<'road' | '3d'>('road')
  // 3D couldn't draw, or stopped: back to the Pixel Road, with a note saying so until the watcher picks a view
  const [no3d, setNo3d] = useState(false)
  const pick = (v: 'road' | '3d') => {
    setNo3d(false)
    setView(v)
  }
  const [layout, setLayout] = useState<PixelLayout | null>(null)
  // where their rider is on screen: what friends send flies there from their clouds (WatchedRoad or the 3D view set it)
  const [spot] = useState(() => createSkySpot())

  useEffect(() => {
    startWatching(userId)
    return () => stopWatching()
  }, [userId])
  // friends of both out riding with them now, beside them on the road
  useFollowRidingBeside(userId, status === 'watching')

  const can3d = !!hello?.course && realMapAllowed(realMap, hello.course.id)
  const shown = can3d ? view : 'road'
  // under the high five's note, which comes in at the top
  const top = 56
  const bottom = layout ? castTopCss(layout) - 6 : 160

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 px-4 pb-8 pt-12 md:pt-14" data-testid="watch-page">
      <header className="flex items-center gap-3">
        <Link to="/community/rider/$userId" params={{ userId }} className="text-ink-dim hover:text-ink" aria-label={`Back to ${name}'s profile`}>
          <ArrowLeft className="size-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {status === 'watching' && (
              <span className="inline-flex items-center gap-1 font-display text-xs font-bold uppercase tracking-wider text-bad">
                <span className="size-2 animate-pulse rounded-full bg-bad" />
                Live
              </span>
            )}
            <h1 className="truncate font-display text-xl font-bold">Watching {name}</h1>
          </div>
          <TitleLine />
          <BesideLine />
        </div>
        {can3d && (
          <Segmented
            ariaLabel="Watch view"
            value={view}
            onChange={pick}
            options={[
              { value: 'road', label: 'Pixel Road' },
              { value: '3d', label: '3D' },
            ]}
          />
        )}
        <Button variant="secondary" size="sm" onClick={() => void navigate({ to: '/community/rider/$userId', params: { userId } })} data-testid="watch-leave">
          Leave
        </Button>
        {/* report or block the rider: blocked, they're gone from here at once */}
        <SafetyMenu rider={{ userId, name }} onBlocked={() => void navigate({ to: '/community' })} />
      </header>

      <section className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-line bg-panel-2" aria-label={`${name}'s ride`} data-testid="watch-scene">
        <SkySpotContext.Provider value={spot}>
          {/* a layer of its own, so the names over the clouds never go over the notes below */}
          <div className="absolute inset-0 isolate">
            {shown === 'road' || !hello?.course ? (
              <WatchedRoad look={look} onLayout={setLayout} />
            ) : (
              <Watched3d
                courseId={hello.course.id}
                look={look}
                ftpW={hello.ftpW}
                onFail={() => {
                  setView('road')
                  setNo3d(true)
                }}
              />
            )}
            <WatchSky sky={sky} scale={layout ? Math.max(1, Math.round(layout.cssPerArt * 2) / 2) : 2} top={top} bottom={shown === 'road' ? bottom : 220} labels me={me} viewer={{ blocked: blockedWatcher }} />
          </div>
          {highFived !== null && <HighFiveNote key={highFived} name={name} />}
          {no3d && can3d && <No3dNote onRetry={() => pick('3d')} />}
          <StatusCover name={name} userId={userId} />
        </SkySpotContext.Provider>
      </section>

      <Numbers />
      <WorkoutStrip />
      <CheerBox name={name} />
      {/* gifts and pranks for Hogbucks (core/hogbucks/tray.ts) */}
      <WatchTray name={name} />
      <SafetyDialogs />
    </div>
  )
}

function TitleLine() {
  const hello = useWatchView((s) => s.hello)
  const tick = useWatchView((s) => s.tick)
  if (!hello || !tick) return <p className="text-sm text-ink-dim">Finding the ride…</p>
  return (
    <p className="truncate text-sm text-ink-dim" data-testid="watch-title">
      {hello.name} · {formatDuration(tick.e)}
      {tick.state === 'paused' ? ' · Paused' : tick.state === 'waiting' ? ' · Waiting to start' : ''}
      {tick.rest !== null && ` · ${formatDuration(tick.rest)} to go`}
    </p>
  )
}

/** Who's riding with them, in words: the road shows them, a screen reader reads this. */
function BesideLine() {
  const friends = useRidingBeside((s) => s.friends)
  if (friends.length === 0) return null
  return (
    <p className="truncate text-sm text-ink-dim" data-testid="watch-beside">
      Riding with {namesOut(friends.map((f) => f.name))}
    </p>
  )
}

/** The friend in 3D on their journey, where they let friends see it. */
export function Watched3d({ courseId, look, ftpW, onFail }: { courseId: string; look: Look; ftpW: number | null; onFail: () => void }) {
  const [course, setCourse] = useState<JourneyCourse | null>(null)
  const failRef = useRef(onFail)
  useEffect(() => {
    failRef.current = onFail
  }, [onFail])
  const tick = useWatchView((s) => s.tick)
  const beside = useRidingBeside((s) => s.friends)
  const lengthM = useWatchView((s) => s.hello?.course?.lengthM ?? 0)
  useEffect(() => {
    let live = true
    loadCourse(courseId)
      .then((c) => live && setCourse(c))
      .catch(() => live && failRef.current())
    return () => {
      live = false
    }
  }, [courseId])
  const watched = useMemo(
    () => ({
      look,
      ftpW: ftpW ?? 250,
      live: () => {
        const t = watchViewStore.getState().tick
        return { power3s: t?.p ?? null, cadence: t?.c ?? null }
      },
      // their road's moments as this room has them: this watcher's prank landing, and anyone else's (the sky's spot, for
      // what flies to them, comes from the page's SkySpotContext, which TileMap reads)
      moments: () => watchViewStore.getState().moments,
      // their wave in their style from the shop, as the database has it for a friend
      waveStyle: () => waveStyleOf(watchViewStore.getState().rider),
      // their coach where their own road puts them
      coach: () => watchViewStore.getState().tick?.coach ?? null,
      // friends riding with them, in their own looks
      beside,
      lookOf: (id: string) => ridingBesideStore.getState().looks[id] ?? null,
    }),
    [look, ftpW, beside],
  )
  if (!tick?.pos) return <WatchedRoad look={look} />
  if (!course) return <div className="size-full bg-panel-2" />
  const at = sampleAt(course.route.profile, tick.pos.m)
  const jt: JourneyTick = {
    courseId: course.id,
    journeyId: null,
    name: course.name,
    kind: course.kind,
    lengthM: lengthM || course.lengthM,
    startM: 0,
    rideM: tick.m,
    positionM: tick.pos.m,
    progressM: Math.min(course.lengthM, tick.pos.m),
    reversed: tick.pos.rev,
    lat: at.lat,
    lon: at.lon,
    ele: at.ele,
    gradePct: at.gradePct,
    terrain: 'real',
    scenery: false,
    speedMps: tick.state === 'riding' ? (tick.v ?? 0) : 0,
    finished: false,
    next: null,
  }
  return (
    <FailsQuietly onFail={onFail}>
      <Suspense fallback={<div className="size-full bg-panel-2" />}>
        <TileMap course={course} tick={jt} zoom="today" tilt height={0} fill onFail={onFail} watched={watched} />
      </Suspense>
    </FailsQuietly>
  )
}

/** 3D couldn't draw: says so over the Pixel Road, with another go at it. */
export function No3dNote({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="absolute bottom-3 right-3 flex max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-xl border border-line bg-panel/90 py-2 pl-3 pr-2 text-sm text-ink-dim shadow-lg" data-testid="watch-no-3d">
      <span>The 3D view couldn’t draw, so here’s the Pixel Road.</span>
      <Button variant="secondary" size="sm" onClick={onRetry} data-testid="watch-retry-3d">
        Try 3D again
      </Button>
    </div>
  )
}

/** The rider's high five, for a moment (a new one is a new note: keyed by when). */
function HighFiveNote({ name }: { name: string }) {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setShown(false), 2_600)
    return () => clearTimeout(t)
  }, [])
  if (!shown) return null
  return (
    <div role="status" className="absolute left-1/2 top-3 inline-flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-xl bg-accent px-4 py-2 font-display text-lg font-bold text-on-accent shadow-xl" data-testid="watch-high-fived">
      <Hand className="size-6" aria-hidden />
      {name} high-fived you
    </div>
  )
}

/** No tick from the rider for this long (they come every two seconds): their app has gone quiet. */
const QUIET_MS = 20_000

/** What's in the way of watching: still joining, closed, off, booted, ended, a dropped link, or a rider gone quiet. */
function StatusCover({ name, userId }: { name: string; userId: string }) {
  const status = useWatchView((s) => s.status)
  const error = useWatchView((s) => s.error)
  const tick = useWatchView((s) => s.tick)
  const tickAt = useWatchView((s) => s.tickAt)
  const open = useWatchView((s) => s.open)
  const now = useNow(5_000)
  // the rider's app went quiet (closed, crashed, lost its connection): say so rather than show a frozen ride
  const quiet = status === 'watching' && tick !== null && now - tickAt > QUIET_MS
  if (status === 'watching' && tick && !quiet) {
    return open ? null : <span className="absolute bottom-3 left-3 rounded-lg bg-panel/85 px-2.5 py-1 text-xs text-ink-dim">{name} closed the ride to new watchers. You’re still in.</span>
  }
  const card = (title: string, line: string, action?: { label: string; onClick: () => void } | { label: string; to: 'profile' }) => (
    <div className="absolute inset-0 grid place-items-center bg-scrim p-4" data-testid="watch-status" data-status={status}>
      <div className="flex max-w-sm flex-col items-center gap-2 rounded-2xl border border-line bg-panel p-5 text-center shadow-xl">
        <p className="font-display text-lg font-semibold">{title}</p>
        <p className="text-sm text-ink-dim">{line}</p>
        {action &&
          ('to' in action ? (
            <Link to="/community/rider/$userId" params={{ userId }} className="mt-1 text-sm font-semibold text-accent">
              {action.label}
            </Link>
          ) : (
            <Button variant="primary" size="sm" className="mt-1" onClick={action.onClick} data-testid="watch-again">
              {action.label}
            </Button>
          ))}
      </div>
    </div>
  )
  if (quiet) return card(`No word from ${name}’s ride`, 'Their app may have closed or lost its connection. It picks up here if it comes back.', { label: 'Try again', onClick: watchAgain })
  switch (status) {
    case 'booted':
      return card(`${name} booted you off the cloud`, 'No hard feelings. You can come back whenever you like.', { label: 'Watch again', onClick: watchAgain })
    case 'closed':
      return card(`${name} closed the ride to new watchers`, 'Try again later, or wave from their profile.', { label: 'Try again', onClick: watchAgain })
    case 'off':
      return card(`${name} isn’t riding with watching on`, 'When they ride with it on, Watch shows on their profile and in your Friends.', { label: `${name}’s profile`, to: 'profile' })
    case 'ended':
      return card(`${name} finished the ride`, 'It goes up on their profile once their app has synced.', { label: `${name}’s profile`, to: 'profile' })
    case 'error':
      return card('That didn’t connect', error ?? 'Check your connection and try again.', { label: 'Try again', onClick: watchAgain })
    case 'dropped':
      return card('Lost the ride for a moment', 'Joining again…')
    default:
      return card(`Finding ${name}’s ride`, 'Their ride shows here as soon as it comes in.')
  }
}

function Numbers() {
  const tick = useWatchView((s) => s.tick)
  const share = useWatchView((s) => s.hello?.share ?? null)
  const imperial = useSettings((s) => s.units === 'imperial')
  const dist = tick ? (imperial ? tick.m / 1609.344 : tick.m / 1000) : null
  const speed = tick?.v !== null && tick?.v !== undefined ? tick.v * (imperial ? 2.23694 : 3.6) : null
  const cells: { label: string; value: string; unit?: string; hot?: boolean; hidden?: boolean }[] = [
    { label: 'Power', value: tick?.p !== null && tick?.p !== undefined ? String(tick.p) : '–', unit: 'W', hot: true, hidden: share !== null && !share.power },
    { label: 'Cadence', value: tick?.c !== null && tick?.c !== undefined ? String(tick.c) : '–', unit: 'rpm', hidden: share !== null && !share.power },
    { label: 'Heart rate', value: tick?.h !== null && tick?.h !== undefined ? String(tick.h) : '–', unit: 'bpm', hidden: share !== null && !share.heartRate },
    { label: 'Speed', value: speed === null ? '–' : speed.toFixed(1), unit: imperial ? 'mph' : 'km/h' },
    { label: 'Distance', value: dist === null ? '–' : dist.toFixed(2), unit: imperial ? 'mi' : 'km' },
    { label: 'Grade', value: tick?.g !== null && tick?.g !== undefined ? tick.g.toFixed(1) : '–', unit: '%' },
  ]
  return (
    <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-panel px-3 py-3 sm:grid-cols-6" data-testid="watch-numbers">
      {cells
        .filter((c) => !c.hidden)
        .map((c) => (
          <div key={c.label} className="flex flex-col items-center">
            <span className="eyebrow text-ink-faint">{c.label}</span>
            <span className={cn('font-display text-2xl font-bold tabular-nums', c.hot && 'text-power')}>
              {c.value}
              {c.unit && <span className="ml-0.5 text-xs font-medium text-ink-faint">{c.unit}</span>}
            </span>
          </div>
        ))}
    </div>
  )
}

/** The workout's steps, and where they are in it, with the step they're on and its time left. */
function WorkoutStrip() {
  const plan = useWatchView((s) => s.hello?.plan ?? null)
  const ftpW = useWatchView((s) => s.hello?.ftpW ?? null)
  // without their FTP, the steps are only the workout's shape: one colour, no zones
  const zones = useWatchView((s) => s.hello?.share.ftp ?? false)
  const tick = useWatchView((s) => s.tick)
  if (!tick?.step && !plan) return null
  const total = plan ? plan.reduce((a, [d]) => a + d, 0) : 0
  const top = plan ? Math.max(1.2, ...plan.map(([, p]) => p)) : 1
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-line bg-panel px-4 py-3" data-testid="watch-workout">
      {tick?.step && (
        <div className="flex justify-between gap-3 text-sm text-ink-dim">
          <span>
            <b className="font-semibold text-ink">{tick.step.label || `Step ${tick.step.i + 1}`}</b> · {tick.step.i + 1} of {tick.step.n}
            {tick.step.w !== null && ` · ${tick.step.w} W`}
          </span>
          <span className="tabular-nums">{formatDuration(tick.step.left)} left</span>
        </div>
      )}
      {plan && total > 0 && (
        <div className="relative flex h-9 items-end gap-px" aria-label="The workout, and where they are in it">
          {plan.map(([d, p], i) => (
            <i
              key={i}
              className={cn('block rounded-t-sm', p === 0 ? 'bg-line' : !zones ? 'bg-accent-dim' : p >= 1.05 ? 'bg-bad' : p >= 0.88 ? 'bg-warn' : p >= 0.75 ? 'bg-good' : 'bg-accent-dim')}
              style={{ flex: d, height: `${Math.max(12, (Math.max(p, 0.3) / top) * 100)}%` }}
              title={p > 0 && ftpW ? `${Math.round(p * ftpW)} W` : undefined}
            />
          ))}
          {tick?.prog !== null && tick?.prog !== undefined && <span className="absolute -top-1 bottom-0 w-0.5 bg-ink" style={{ left: `${tick.prog * 100}%` }} />}
        </div>
      )}
    </div>
  )
}

function CheerBox({ name }: { name: string }) {
  const status = useWatchView((s) => s.status)
  const cheers = useWatchView((s) => s.hello?.cheers ?? true)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const can = status === 'watching' && cheers
  const go = async (fn: () => Promise<void>) => {
    try {
      setError(null)
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = text
    void go(async () => {
      await sendCheer(t)
      setText('')
    })
  }
  if (!cheers) return <p className="rounded-2xl border border-line bg-panel px-4 py-3 text-sm text-ink-dim">{name} has cheers turned off for this ride. You can still watch.</p>
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel-2 px-3 py-3" data-testid="watch-cheer-box">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Emotes">
        {EMOTES.map((id: Emote) => (
          <button
            key={id}
            type="button"
            disabled={!can}
            onClick={() => void go(() => sendEmote(id))}
            className="grid size-11 place-items-center rounded-xl border border-line bg-panel transition-transform hover:-translate-y-0.5 hover:border-accent disabled:opacity-50 disabled:hover:translate-y-0"
            title={stickerLabel(id) ?? id}
            aria-label={`Send ${stickerLabel(id) ?? id}`}
            data-testid={`watch-emote-${id}`}
          >
            <Sticker id={id} size={32} />
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2">
        <input
          id="watch-cheer"
          value={text}
          maxLength={CHEER_MAX}
          disabled={!can}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Say something to ${name}`}
          aria-label={`Say something to ${name}`}
          autoComplete="off"
          className="min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-faint disabled:opacity-50"
        />
        <Button type="submit" variant="primary" disabled={!can || !text.trim()} data-testid="watch-send">
          <Send className="size-4" aria-hidden />
          Send
        </Button>
      </form>
      {error && <p className="text-sm text-bad">{error}</p>}
    </div>
  )
}
