import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useShallow } from 'zustand/react/shallow'
import type { AvatarCard } from '@core/avatar/card'
import { cardLook } from '@core/avatar/card'
import { endMoment, momentMs, STORM_STRIKES, WARN_MS, type DareMoment, type Moment, type MomentKind } from '@core/hogbucks/moments'
import { BOAR_NAMES, ChaseTrack, GAP_START_M, type BoarSize, type BoarTag, type ChaseMoment } from '@core/hogbucks/boars'
import { entranceOf, rideOf } from '@core/hogbucks/sky'
import type { PixelLayout } from '@core/pixel-road'
import { castTopCss } from '@core/pixel-road'
import { statueAtM } from '@core/pixel-road/statue'
import { DEFAULT_UNLOCKS } from '@core/hogbucks/big-hog-unlocks'
import '../../styles.css'
import { watchHostStore } from '../../community/watch-host'
import { useWatchView, watchViewStore } from '../../community/watch-view'
import { unlocksStore } from '../../hogbucks/big-hog-unlocks'
import { createSkySpot, SkySpotContext } from '../../hogbucks/sky-spot'
import { liveStore } from '../../stores/live'
import { rideStore } from '../../stores/ride'
import { WARDROBE_ACCENT, wardrobeStore } from '../../wardrobe/store'
import type { SkyState } from '../../community/watch-sky'
import { PixelRoad, PixelRoadFill } from '../pixel-road/PixelRoad'
import { WatchedRoad } from './WatchedRoad'
import { WatchSky } from './WatchSky'
import { No3dNote, Watched3d } from './WatchPage'

// The moments lab (moments-lab.html, dev only): a watched ride's Hogbucks
// moments on the rider's own Pixel Road (the panel, and filling a box as the
// full window does) and on a watcher's (WatchedRoad), with friends on clouds.
// `window.lab.fire('bottle')` plays one on both; `lab.arrive('mia')` floats a
// cloud in; `lab.greet()` waves at everyone; `lab.ride(id, 'cloud-blimp',
// 'entrance-rocket')` puts a friend in a Hogbucks ride and gives them an
// entrance (`lab.arrive(id)` plays it); `?rides` starts everyone in one.
// `?fill` shows the full window's, `?watcher` the watcher's (`?watcher&3d` in
// 3D on a journey). `?statue` stands the golden hog statue (the Big Hog's
// first size) a little way ahead. Under the OS's Reduce Motion the still
// pictures show.
// The dares (PR 4) have buttons: each dare ridden or failed (its pass or fail
// played after it, the collector after a fail), the storm, a double dare, the
// rod, the umbrella, the tailwind, the collector, the rider's flex and thumbs
// up; `lab.dare('bolt', 'fail', { double: true })`, `lab.endDare()` cuts the
// newest one short; `lab.fire('bolt', DANA, { at: Date.now() - 3_200 })`
// starts one part way through, for screenshots.
// The boars too: `lab.chase('wildboar', 'caught')` plays a chase whose gap closes
// (or opens, escaped) on a made-up track, then its end; `lab.chase('hogfather',
// 'escaped', { sibling: true })` brings a bigger sibling, `lab.chase('stampede')`
// three or four at once, `lab.fire('decoy', DANA, { boar })` a bacon decoy, and
// `lab.chase('razorback', 'escaped', { gap: 0.2 })` holds the gap still at a share.

const params = new URLSearchParams(location.search)
const now = () => Date.now()

const DANA = '22222222-2222-4222-8222-222222222222'
const THEO = '33333333-3333-4333-8333-333333333333'
const MIA = '44444444-4444-4444-8444-444444444444'
const JO = '55555555-5555-4555-8555-555555555555'
const SAM = '66666666-6666-4666-8666-666666666666'
const card = (outfit: Record<string, string>, sex: 'male' | 'female', skin: string, hair: string): AvatarCard => ({ v: 1, outfit, sex, skin, hair })
const FRIENDS = [
  { id: DANA, name: 'Dana', avatar: card({ helmet: 'helmet.aero', jersey: 'jersey.chevron' }, 'female', 'tan', 'auburn') },
  { id: THEO, name: 'Theo', avatar: card({ jersey: 'jersey.stripes' }, 'male', 'deep', 'black') },
  { id: MIA, name: 'Mia', avatar: null },
  ...(params.has('rides')
    ? [
        { id: JO, name: 'Jo', avatar: card({ jersey: 'jersey.hoops' }, 'female', 'deep', 'black') },
        { id: SAM, name: 'Sam', avatar: card({ helmet: 'helmet.aero' }, 'male', 'peach', 'blond') },
      ]
    : []),
]


// the Big Hog's statue, as if the community had fed it that far (core/hogbucks/big-hog-unlocks.ts)
if (params.has('statue')) unlocksStore.setState({ unlocks: DEFAULT_UNLOCKS.map((u) => (u.kind === 'statue' ? { ...u, reachedAt: now() } : u)), total: 50_000 })

// a ride under way: the rider pedalling at 90 on a flat road, 30 km/h
rideStore.setState({
  active: true,
  rideId: 'moments-lab',
  snapshot: { state: 'riding', name: 'Lab', elapsedS: 600, movingS: 600, segmentLabel: null, segmentRemainingS: null, nextLabel: null, workoutRemainingS: null, targetW: null, np: null, tss: null, kj: 0, wbalPct: null, distanceM: params.has('statue') ? statueAtM(2) - 150 : 5_000, coachLine: null },
})
liveStore.setState({ ...liveStore.getState(), power: 230, power3s: 230, cadence: 90, speedKmh: 30 })
setInterval(() => {
  const s = rideStore.getState().snapshot
  if (s) rideStore.setState({ snapshot: { ...s, distanceM: s.distanceM + 8.3, movingS: s.movingS + 1, elapsedS: s.elapsedS + 1 } })
}, 1000)
// the watcher's view of the same ride
watchViewStore.setState({
  rider: 'rider',
  status: 'watching',
  hello: { v: 1, seed: 4117, name: 'Lab', startedAt: now() - 600_000, cheers: true, share: { power: true, heartRate: true, workout: true, place: true, ftp: true }, plan: null, course: params.has('3d') ? { id: 'stelvio', lengthM: 24_000 } : null, ftpW: 250, watchers: [] },
  tick: { m: 5_000, v: 8.3, s: 600, e: 600, state: 'riding', p: 230, c: 90, h: 140, g: 0, step: null, prog: null, rest: null, pos: params.has('3d') ? { m: 5_000, rev: false } : null, coach: { id: params.get('coach') ?? 'drill-sergeant', gap: Number(params.get('gap') ?? 6) } },
  tickAt: now(),
})
setInterval(() => {
  const t = watchViewStore.getState().tick
  if (t) watchViewStore.setState({ tick: { ...t, m: t.m + 16.6 }, tickAt: now() })
}, 2000)

/** The same change to both skies: the rider's and the watcher's. */
const both = (f: (s: SkyState) => Partial<SkyState>) => {
  watchHostStore.setState(f(watchHostStore.getState()))
  watchViewStore.setState(f(watchViewStore.getState()))
}
const RIDES: Record<string, string> = { [DANA]: 'cloud-blimp', [THEO]: 'cloud-ufo', [MIA]: 'cloud-throne', [JO]: 'cloud-tub', [SAM]: 'cloud-storm' }
const watchers = (params.get('one') ? FRIENDS.slice(0, 1) : FRIENDS).map((w) => (params.has('rides') ? { ...w, ride: rideOf(RIDES[w.id]), sign: w.name.toUpperCase() } : w))
both(() => ({ watchers, arrived: Object.fromEntries(watchers.map((w) => [w.id, now() - 60_000])), greeted: {} }))

let seq = 0
const lab = {
  /** Plays a moment on both screens, from Dana (or `from`). */
  fire(kind: MomentKind, from: string = DANA, extra: Partial<Moment> = {}) {
    const own = kind === 'wave' || kind === 'flex' || kind === 'thumbs'
    const m: Moment = { id: `lab-${++seq}`, kind, from: own ? null : from, at: now(), ...(kind === 'tip' || kind === 'bottle' || kind === 'hype' ? { amount: 50 } : {}), ...extra }
    both((st) => ({ moments: [...st.moments.filter((x) => now() - x.at < 300_000), m] }))
    if (kind === 'wave') lab.greet()
    if (kind === 'mustache') {
      // the rider's own look gets it from the database in the app (WardrobeSync); here, straight away
      watchViewStore.setState({ mustacheUntil: now() + 86_400_000 })
      wardrobeStore.setState({ look: { ...wardrobeStore.getState().look, mustache: true } })
    }
    return m
  },
  /** A cloud floats in. */
  arrive(id: string = MIA) {
    both((st) => ({ arrived: { ...st.arrived, [id]: now() }, greeted: Object.fromEntries(Object.entries(st.greeted).filter(([k]) => k !== id)) }))
  },
  /** A friend's ride and entrance (shop ids, or null). */
  ride(id: string, ride: string | null, entrance: string | null = null) {
    both((st) => ({ watchers: st.watchers.map((w) => (w.id === id ? { ...w, ride: rideOf(ride), entrance: entranceOf(entrance), sign: w.name.toUpperCase() } : w)) }))
  },
  /** A cheer from a friend (a storm cloud rumbles). */
  cheer(from: string = DANA, text = 'Dig in') {
    both((st) => ({ cheers: [...st.cheers, { id: `c-${++seq}`, from, text, at: now() }] }))
  },
  /** Everyone waved at. */
  greet() {
    both((st) => ({ greeted: Object.fromEntries(st.watchers.map((w) => [w.id, now()])) }))
  },
  clear() {
    both(() => ({ moments: [] }))
  },
  /**
   * A dare from Dana, then how it ended: its pass or fail (naming it) as it finishes, and after a fail the collector for
   * the stake. `double` gives it a ×2 (and Dana's ×2 card first, for the rider to wave at).
   */
  dare(kind: DareMoment, outcome: 'pass' | 'fail' = 'pass', opts: { double?: boolean; from?: string } = {}) {
    const from = opts.from ?? DANA
    const start = () => {
      const m = lab.fire(kind, from, opts.double ? { double: true } : {})
      later(() => {
        lab.fire(outcome, from, { dare: kind })
        if (outcome === 'fail') later(() => lab.fire('collector', from, { amount: opts.double ? 100 : 50, dare: kind }), 1_600)
      }, momentMs(kind))
      return m
    }
    if (!opts.double) return start()
    const offer = lab.fire('double', from)
    later(() => {
      both((st) => ({ moments: endMoment(st.moments, offer.id, now()) as Moment[] }))
      lab.fire('wave', null as unknown as string)
      start()
    }, 2_500)
    return offer
  },
  /** The watchers' thunderstorm: Dana and Theo chipped in; three bolts. */
  storm() {
    return lab.fire('storm', DANA, { from: null, crowd: [DANA, THEO], strikes: STORM_STRIKES })
  },
  /**
   * A boar chase from Dana (the stampede from the crowd): the hedge and the burst, then a made-up gap, closing to a catch
   * or opening to an escape (or held at `gap`, a share), then its end and, caught, the collector.
   */
  chase(kind: ChaseMoment = 'wildboar', outcome: 'escaped' | 'caught' = 'escaped', opts: { sibling?: boolean; gap?: number; at?: number } = {}) {
    const size: BoarSize = kind === 'piglet' ? 'piglet' : kind === 'razorback' ? 'razorback' : kind === 'hogfather' ? 'hogfather' : 'wild'
    const [name, sib, rel] = BOAR_NAMES[size][seq % BOAR_NAMES[size].length]!
    const boar: BoarTag = opts.sibling ? { size, name: sib, of: name, rel } : { size, name }
    const herd: BoarTag[] | undefined = kind === 'stampede' ? [{ size: 'wild', name: 'Gary' }, { size: 'razorback', name: 'Spike' }, { size: 'piglet', name: 'Kevin' }, { size: 'piglet', name: 'Pippa' }] : undefined
    const track = new ChaseTrack(260)
    const start = opts.at ?? now()
    const m = lab.fire(kind, kind === 'stampede' ? (null as unknown as string) : DANA, { at: start, track, ...(herd ? { herd } : { boar }) })
    const len = momentMs(kind) - WARN_MS
    const cut = outcome === 'caught' && opts.gap === undefined ? len * 0.55 : len
    const tick = setInterval(() => {
      const t = now() - start - WARN_MS
      if (t < 0) return
      const u = Math.min(1, t / cut)
      const share = opts.gap ?? (outcome === 'caught' ? 1 - u : 1 - 0.5 * Math.sin(u * Math.PI) + 0.1 * u)
      track.push(now(), share * GAP_START_M)
      if (t >= cut) {
        clearInterval(tick)
        both((st) => ({ moments: endMoment(st.moments, m.id, now()) as Moment[] }))
        lab.fire(outcome, DANA, { ...(herd ? { herd } : { boar }), track })
        if (outcome === 'caught') later(() => lab.fire('collector', DANA, { amount: 100 }), 3_000)
      }
    }, 250)
    return m
  },
  /** The newest dare cut short (the rider ended it, or a safety stop). */
  endDare() {
    const last = [...watchHostStore.getState().moments].reverse().find((m) => ['bolt', 'headwind', 'wall', 'hitch', 'mosquito', 'paparazzi', 'storm'].includes(m.kind))
    if (last) both((st) => ({ moments: endMoment(st.moments, last.id, now()) as Moment[] }))
  },
}
const timers: ReturnType<typeof setTimeout>[] = []
const later = (f: () => void, ms: number) => void timers.push(setTimeout(f, ms))
Object.assign(window, { lab })

/** The dares' buttons: one per moment, each dare ridden and failed. */
const DARE_KINDS: readonly DareMoment[] = ['bolt', 'headwind', 'wall', 'hitch', 'mosquito', 'paparazzi']
function DareButtons() {
  const b = 'rounded-lg border border-line bg-panel px-2 py-1 text-xs text-ink hover:bg-panel-2'
  return (
    <div className="flex max-w-4xl flex-wrap gap-1.5" data-testid="lab-dares">
      {DARE_KINDS.map((k) => (
        <span key={k} className="inline-flex gap-1">
          <button type="button" className={b} onClick={() => lab.dare(k, 'pass')} data-testid={`lab-${k}-pass`}>
            {k} ridden
          </button>
          <button type="button" className={b} onClick={() => lab.dare(k, 'fail')} data-testid={`lab-${k}-fail`}>
            {k} failed
          </button>
        </span>
      ))}
      <button type="button" className={b} onClick={() => lab.dare('bolt', 'pass', { double: true })}>
        double bolt
      </button>
      <button type="button" className={b} onClick={() => lab.storm()}>
        storm
      </button>
      <button type="button" className={b} onClick={() => lab.fire('rod')}>
        rod
      </button>
      <button type="button" className={b} onClick={() => lab.fire('umbrella')}>
        umbrella
      </button>
      <button type="button" className={b} onClick={() => lab.fire('tailwind')}>
        tailwind
      </button>
      <button type="button" className={b} onClick={() => lab.fire('collector', DANA, { amount: 50 })}>
        collector
      </button>
      <button type="button" className={b} onClick={() => lab.fire('flex', null as unknown as string)}>
        flex
      </button>
      <button type="button" className={b} onClick={() => lab.fire('thumbs', null as unknown as string)}>
        thumbs up
      </button>
      {(['piglet', 'wildboar', 'razorback', 'hogfather', 'stampede'] as const).map((k) => (
        <span key={k} className="inline-flex gap-1">
          <button type="button" className={b} onClick={() => lab.chase(k, 'escaped')} data-testid={`lab-${k}-escaped`}>
            {k} escaped
          </button>
          <button type="button" className={b} onClick={() => lab.chase(k, 'caught')} data-testid={`lab-${k}-caught`}>
            {k} caught
          </button>
        </span>
      ))}
      <button type="button" className={b} onClick={() => lab.chase('wildboar', 'escaped', { sibling: true })}>
        sibling
      </button>
      <button type="button" className={b} onClick={() => lab.fire('decoy', DANA, { boar: { size: 'wild', name: 'Gary' } })}>
        bacon decoy
      </button>
      <button type="button" className={b} onClick={() => lab.endDare()}>
        end the dare
      </button>
      <button type="button" className={b} onClick={() => lab.clear()}>
        clear
      </button>
    </div>
  )
}

function Watcher() {
  const sky = useWatchView(useShallow((s) => ({ watchers: s.watchers, cheers: s.cheers, last: s.last, emotes: s.emotes, highFive: s.highFive, moments: s.moments, greeted: s.greeted, arrived: s.arrived })))
  const [layout, setLayout] = useState<PixelLayout | null>(null)
  const [spot] = useState(() => createSkySpot())
  const [no3d, setNo3d] = useState(false)
  const third = params.has('3d') && !no3d
  const look = cardLook(null, WARDROBE_ACCENT)
  return (
    <section className="relative aspect-[16/10] w-full max-w-4xl overflow-hidden rounded-2xl border border-line bg-panel-2" data-testid="lab-watcher">
      <SkySpotContext.Provider value={spot}>
        {third ? <Watched3d courseId="stelvio" look={look} ftpW={250} onFail={() => setNo3d(true)} /> : <WatchedRoad look={look} onLayout={setLayout} />}
        <WatchSky sky={sky} scale={layout ? Math.max(1, Math.round(layout.cssPerArt * 2) / 2) : 2} top={56} bottom={third ? 220 : layout ? castTopCss(layout) - 6 : 160} labels me={DANA} viewer={{ blocked: () => undefined }} />
        {no3d && <No3dNote onRetry={() => setNo3d(false)} />}
      </SkySpotContext.Provider>
    </section>
  )
}

function Lab() {
  const which = params.has('watcher') ? 'watcher' : params.has('fill') ? 'fill' : 'panel'
  return (
    <div className="flex min-h-screen flex-col gap-4 bg-bg p-4 text-ink">
      <DareButtons />
      {which === 'panel' && (
        <div className="w-full max-w-4xl" data-testid="lab-panel">
          <PixelRoad />
        </div>
      )}
      {which === 'fill' && (
        <div className="relative h-[620px] w-full max-w-[1100px] overflow-hidden rounded-2xl border border-line" data-testid="lab-fill">
          <PixelRoadFill />
        </div>
      )}
      {which === 'watcher' && <Watcher />}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Lab />
  </StrictMode>,
)
