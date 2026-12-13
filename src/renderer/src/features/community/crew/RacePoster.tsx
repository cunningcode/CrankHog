// The crew's race as a poster across the top of the Home tab: the bike
// course drawn along its foot as a pixel skyline (a triathlon's whole day, the
// lake, the bike's hills and the run's path, each under its own leg's box),
// with everyone who's in out on it as a little racer (crew/CourseRacers.tsx), the name big, a flip clock
// counting down to the start, the legs as one bar (swim, bike, run, each as
// long as it is, give or take, so a swim still shows), the day's weather and
// the faces of everyone who's in. Under it, the race briefing: cutoffs, the
// wetsuit rule, aid stations and what's worth knowing (with the race week and
// packing lists after them, crew/RaceLists.tsx).
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Bike, ChevronDown, Clock, Droplets, Flag, Footprints, Info, Moon, Sun, Waves, Wind } from 'lucide-react'
import type { CrewRace, RaceEntry } from '@cloud/crew-race'
import { type AvatarCard } from '@core/avatar/card'
import { nightAt } from '@core/avatar/figure'
import { crewOnCourse, notInRace, skylineSpot, triathlonSpot, whoIsInWords } from '@core/crew-race/racers'
import { drawRaceStrip, drawSkyline, skylineYs, stripLayout, stripSpansFrom, type StripSpans } from '@core/crew-race/scenes'
import { websiteHost } from '@core/crew-race/info'
import { isTriathlon, RACE_KIND_LABEL } from '@core/crew-race/types'
import { displayTempC, distanceUnit, formatLongDistance, tempUnit, type UnitSystem } from '@core/units'
import { bikeRoute, runRoute, swimRoute } from '../../../community/crew-race'
import { isNative, openUrl } from '../../../platform/native'
import { useSettings } from '../../../stores/settings'
import { useReducedMotion } from '../../../ui/use-reduced-motion'
import { onScreen } from './use-crew-race'
import { cn } from '../../../ui/cn'
import { friendLook } from '../../../wardrobe/friend-look'
import { CourseRacers, type CourseRacer } from './CourseRacers'
import { LiveFigure } from './LiveFigure'
import { swimDistance } from './format'

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative min-w-[2.6ch] rounded-lg bg-night px-2 py-1 text-center font-display text-3xl font-bold tabular-nums text-board sm:text-4xl">
        {value}
        <span className="absolute inset-x-0 top-1/2 h-px bg-board/25" aria-hidden />
      </div>
      <span className="eyebrow text-ink-faint">{label}</span>
    </div>
  )
}

/**
 * The time, ticking on the whole step (a second, a minute) so it never drifts, and only while the page is on screen
 * (`onScreen`: not with the window hidden or minimised).
 */
function useClock(stepMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(tick, stepMs - (Date.now() % stepMs) + 5)
    }
    const tick = () => {
      if (onScreen()) setNow(Date.now())
      next()
    }
    next()
    return () => clearTimeout(timer)
  }, [stepMs])
  return now
}

/**
 * Days, hours, minutes and seconds to the start, as flip tiles; "Race day" and "Raced" once it's on or gone. It keeps
 * its own tick, so only the clock draws again each second, not the poster. Under Reduce Motion there are no seconds,
 * and it moves once a minute.
 */
function FlipClock({ startsAt }: { startsAt: number }) {
  const reduced = useReducedMotion()
  const now = useClock(reduced ? 60_000 : 1000)
  const left = startsAt - now
  if (left <= 0) return <div className="rounded-lg bg-night px-3 py-2 font-display text-3xl font-bold text-board">{left > -12 * 3_600_000 ? 'Race day' : 'Raced'}</div>
  const days = Math.floor(left / 86_400_000)
  const hours = Math.floor((left % 86_400_000) / 3_600_000)
  const minutes = Math.floor((left % 3_600_000) / 60_000)
  const seconds = Math.floor((left % 60_000) / 1000)
  return (
    // the label says the minutes, so a screen reader isn't told a new second every second
    <div className="flex items-start gap-1.5" data-testid="race-countdown" role="timer" aria-live="off" aria-label={`${days} days, ${hours} hours and ${minutes} minutes to the start`}>
      <Tile value={String(days)} label="days" />
      <span className="pt-2 font-display text-2xl text-ink-faint">:</span>
      <Tile value={String(hours).padStart(2, '0')} label="hrs" />
      <span className="pt-2 font-display text-2xl text-ink-faint">:</span>
      <Tile value={String(minutes).padStart(2, '0')} label="min" />
      {!reduced && (
        <>
          <span className="pt-2 font-display text-2xl text-ink-faint">:</span>
          <Tile value={String(seconds).padStart(2, '0')} label="sec" />
        </>
      )}
    </div>
  )
}

const dist = (m: number, units: UnitSystem) => `${formatLongDistance(m, units)} ${distanceUnit(units)}`

/**
 * The race's own web page, out in the browser: on the Mac the window hands an https link to the system browser
 * (main-window.ts), on the web it's a new tab, and on the iPhone a Safari sheet. Its host shows on hover, so nobody
 * follows it blind.
 */
function RaceHomepage({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={websiteHost(url)}
      onClick={(e) => {
        if (!isNative()) return
        e.preventDefault()
        void openUrl(url)
      }}
      className="inline-flex items-center gap-0.5 text-accent underline-offset-2 hover:underline"
      data-testid="race-homepage"
    >
      Race homepage
      <ArrowUpRight className="size-3.5" aria-hidden />
      {/* where it goes, always in view: a phone has no hover, and a look-alike shows itself */}
      <span className="ml-1 text-ink-faint">{websiteHost(url)}</span>
    </a>
  )
}

/** The legs as one bar, each as long as its share of the race (a swim never thinner than a fifth). */
function LegsBar({ race }: { race: CrewRace }) {
  const units = useSettings((s) => s.units)
  const i = race.info
  const legs = [
    isTriathlon(race.kind) ? { key: 'swim', icon: <Waves className="size-4" />, m: swimRoute(race)?.distanceM ?? i.swim?.distanceM ?? 0, label: 'Swim', sub: i.swim?.venue } : null,
    { key: 'bike', icon: <Bike className="size-4" />, m: bikeRoute(race)?.distanceM ?? i.bike?.distanceM ?? 0, label: 'Bike', sub: i.bike?.terrain },
    isTriathlon(race.kind) ? { key: 'run', icon: <Footprints className="size-4" />, m: runRoute(race)?.distanceM ?? i.run?.distanceM ?? 0, label: 'Run', sub: i.run?.terrain } : null,
  ].filter((l): l is { key: string; icon: React.ReactElement; m: number; label: string; sub: string | null | undefined } => l !== null)
  const total = legs.reduce((s, l) => s + l.m, 0)
  if (legs.every((l) => l.m === 0) && legs.length === 1) return null
  return (
    // a container: side by side where there's room for each leg's words, one over the other on a phone
    <div className="@container">
      <div className="flex flex-col gap-1 @lg:flex-row @lg:items-stretch" data-testid="race-legs">
        {legs.map((l, n) => (
          <div key={l.key} className="flex min-w-0 items-stretch gap-1" style={{ flexGrow: total > 0 ? Math.max(0.2, l.m / total) : 1, flexBasis: 0 }}>
            {n > 0 && <span className="hidden w-1 shrink-0 rounded-full bg-line-strong @lg:block" title={`T${n}`} aria-hidden />}
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2" data-leg={l.key}>
              <span className="text-ink-dim">{l.icon}</span>
              <div className="min-w-0">
                <div className="truncate font-display text-lg font-semibold leading-tight tabular-nums">{l.m > 0 ? (l.key === 'swim' ? swimDistance(l.m, units === 'imperial') : dist(l.m, units)) : l.label}</div>
                <div className="truncate text-xs text-ink-dim">{[l.m > 0 ? l.label : null, l.sub].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Weather({ race, night }: { race: CrewRace; night: number }) {
  const units = useSettings((s) => s.units)
  const w = race.info.weather
  if (!w) return null
  const t = (c: number) => `${Math.round(displayTempC(c, units))} ${tempUnit(units)}`
  const chips = [
    w.highC != null || w.lowC != null ? { icon: night >= 0.75 ? <Moon className="size-3.5" /> : <Sun className="size-3.5" />, text: [w.highC != null ? `${t(w.highC)} high` : null, w.lowC != null ? `${t(w.lowC)} low` : null].filter(Boolean).join(' · ') } : null,
    isTriathlon(race.kind) && w.waterC != null ? { icon: <Droplets className="size-3.5" />, text: `Water ${t(w.waterC)}` } : null,
    w.wind ? { icon: <Wind className="size-3.5" />, text: w.wind } : null,
  ].filter((c): c is { icon: React.ReactElement; text: string } => c !== null)
  return (
    <div className="flex flex-wrap gap-2">
      {chips.map((c) => (
        <span key={c.text} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1 text-xs">
          {c.icon}
          {c.text}
        </span>
      ))}
    </div>
  )
}

/** A crew-mate, as the crew page has them (their avatar comes from the crew's avatars). */
export interface PosterRider {
  userId: string
  name: string
}

/**
 * Everyone who's in, as a row of pixel heads, then (until the start) the crew-mates who aren't, faded, so the poster
 * and the banner over it tell the same story.
 */
function WhoIsIn({ entries, me, crew, avatars }: { entries: readonly RaceEntry[]; me: string | null; crew: readonly PosterRider[] | null; avatars: ReadonlyMap<string, AvatarCard | null> }) {
  if (entries.length === 0) return <span className="text-sm text-ink-dim">Nobody’s in yet.</span>
  const out = crew ? notInRace(crew, entries, me) : []
  const shownIn = entries.slice(0, 10)
  return (
    // ten heads take most of a phone's width: the words go under them there rather than being cut off
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-testid="race-who-is-in">
      <div className="flex shrink-0 -space-x-2">
        {shownIn.map((e) => (
          <LiveFigure key={e.userId} card={e.avatar} seed={e.userId} crop="head" title={e.userId === me ? 'You' : e.name} className="rounded-lg border-2 border-panel bg-panel-2" style={{ width: 32, height: 32 }} />
        ))}
        {out.slice(0, 10 - shownIn.length).map((m) => (
          <LiveFigure
            key={m.userId}
            card={avatars.get(m.userId) ?? null}
            seed={m.userId}
            crop="head"
            title={m.userId === me ? 'You · not in yet' : `${m.name} · not in yet`}
            className="rounded-lg border-2 border-dashed border-line-strong bg-panel-2 opacity-40 grayscale"
            style={{ width: 32, height: 32 }}
          />
        ))}
      </div>
      <span className="min-w-0 text-sm text-ink-dim">{whoIsInWords(entries, crew, me)}</span>
    </div>
  )
}

/**
 * Where the legs' boxes sit across the poster, as shares of its width, while they stand side by side; null while they
 * don't (one over the other on a phone), when the landscape goes by the legs' lengths instead.
 */
function measureSpans(poster: HTMLElement): StripSpans | null {
  const box = poster.getBoundingClientRect()
  const at = (key: string) => poster.querySelector(`[data-leg="${key}"]`)?.getBoundingClientRect() ?? null
  const swim = at('swim')
  const bike = at('bike')
  const run = at('run')
  if (!swim || !bike || !run || box.width <= 0) return null
  if (bike.left < swim.right - 1 || run.left < bike.right - 1) return null
  const share = (x: number) => Math.round(((x - box.left) / box.width) * 1000) / 1000
  return { swim: [share(swim.left), share(swim.right)], bike: [share(bike.left), share(bike.right)], run: [share(run.left), share(run.right)] }
}

const sameSpans = (a: StripSpans | null, b: StripSpans | null) => JSON.stringify(a) === JSON.stringify(b)

const NO_AVATARS: ReadonlyMap<string, AvatarCard | null> = new Map()

export function RacePoster({
  race,
  entries,
  me,
  now,
  crewMates = null,
  avatars = NO_AVATARS,
}: {
  race: CrewRace
  entries: readonly RaceEntry[]
  me: string | null
  now: number
  /** Everyone in the crew (null while it loads): until the start, who of them isn't in shows beside who is. */
  crewMates?: readonly PosterRider[] | null
  avatars?: ReadonlyMap<string, AvatarCard | null>
}) {
  const poster = useRef<HTMLDivElement | null>(null)
  const night = nightAt(new Date(now))
  const route = bikeRoute(race)
  const tri = isTriathlon(race.kind)
  const run = tri ? runRoute(race) : null
  const swimM = tri ? (swimRoute(race)?.distanceM ?? race.info.swim?.distanceM ?? 0) : 0
  const runM = run?.distanceM ?? race.info.run?.distanceM ?? 0
  // a triathlon's landscape lines up under the legs' boxes, wherever the page has laid them out
  const [spans, setSpans] = useState<StripSpans | null>(null)
  const bikeM = route?.distanceM ?? 0
  useLayoutEffect(() => {
    const el = poster.current
    if (!tri || !el) return
    const measure = () => {
      const next = measureSpans(el)
      setSpans((was) => (sameSpans(was, next) ? was : next))
    }
    measure()
    // the poster and each leg's box: a leg's length changing (a run course added, a distance fixed) moves the boxes
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    for (const box of el.querySelectorAll('[data-leg]')) watch.observe(box)
    return () => watch.disconnect()
  }, [tri, swimM, bikeM, runM])
  // by value: each poll brings the race back as new arrays, and the landscape needn't be drawn again for that
  const aidKey = (race.info.bike?.aidStationsKm ?? []).join(',')
  const used = route && tri ? (spans ?? stripSpansFrom({ swim: swimM, bike: route.distanceM, run: runM })) : null
  // the landscape, and where a share of the day puts a racer on it
  const course = useMemo(() => {
    if (!route) return null
    const aid = aidKey ? aidKey.split(',').map(Number) : []
    if (used) {
      const layout = stripLayout(route.profile, run?.profile ?? null, used)
      return { art: drawRaceStrip(route.profile, run?.profile ?? null, used, night, aid), place: (s: number) => triathlonSpot(layout, s) }
    }
    const ys = skylineYs(route.profile)
    return { art: drawSkyline(route.profile, night, aid), place: ys ? (s: number) => skylineSpot(ys, s) : null }
  }, [route, run, used?.swim[0], used?.swim[1], used?.bike[0], used?.bike[1], used?.run[0], used?.run[1], night, aidKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // everyone who's in (you always among them), in their own kit, the line the crew can see setting where they start
  const onCourse = crewOnCourse(entries, me)
  const crew = onCourse
    .map((e) => `${e.userId}:${e.userId === me ? '' : e.name}:${JSON.stringify(e.avatar)}:${e.card?.line?.centerS ?? ''}`)
    .join('|')
  const racers = useMemo<CourseRacer[]>(
    () => onCourse.map((e) => ({ id: e.userId, name: e.userId === me ? 'You' : e.name, look: friendLook(e.avatar), lineS: e.card?.line?.centerS ?? null })),
    [crew], // eslint-disable-line react-hooks/exhaustive-deps
  )
  // the day as the race has it, and its start in the race's own time (from its facts) rather than this rider's clock
  const day = new Date(`${race.raceOn}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  // where the race is, with its zone named (a race without a zone kept its start in its owner's)
  const start = new Date(race.startsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: race.info.timeZone ?? undefined, timeZoneName: 'short' })
  const when = `${day} · ${start} start`
  return (
    <div ref={poster} className="relative isolate overflow-hidden rounded-2xl border border-line bg-panel-2" data-testid="race-poster">
      {course && <CourseRacers art={course.art} place={course.place} racers={racers} night={night} />}
      <div className={cn('relative space-y-4 p-5', route && 'pb-[max(5rem,15%)]')}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="eyebrow text-ink-dim">
              {RACE_KIND_LABEL[race.kind]}
              {race.info.location ? ` · ${race.info.location}` : ''}
            </div>
            <h2 className="font-display text-4xl font-bold leading-none sm:text-5xl" data-testid="race-name-shown">
              {race.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-ink-dim">
              <span>{when}</span>
              {race.info.website && (
                <>
                  <span aria-hidden>·</span>
                  <RaceHomepage url={race.info.website} />
                </>
              )}
            </div>
          </div>
          <FlipClock startsAt={race.startsAt} />
        </div>
        <LegsBar race={race} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Weather race={race} night={night} />
          {/* from the start nobody joins, so who stayed out is no longer worth saying */}
          <WhoIsIn entries={entries} me={me} crew={now < race.startsAt ? crewMates : null} avatars={avatars} />
        </div>
      </div>
    </div>
  )
}

/** Whether the race info is open on this device (a convenience: a private window just forgets it). */
const BRIEFING_KEY = 'freegaz.web.crew.briefingOpen'
function useBriefingOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(BRIEFING_KEY) !== 'no'
    } catch {
      return true
    }
  })
  const set = (v: boolean) => {
    setOpen(v)
    try {
      localStorage.setItem(BRIEFING_KEY, v ? 'yes' : 'no')
    } catch {
      // kept for this visit only
    }
  }
  return [open, set]
}

/**
 * The race briefing: cutoffs, the wetsuit rule, aid stations, and what's worth knowing, folded away under "Race info"
 * when the rider likes; `extra` tiles (the race week and packing lists) go after them and stay out either way.
 */
export function Briefing({ race, extra = [] }: { race: CrewRace; extra?: React.ReactNode[] }) {
  const units = useSettings((s) => s.units)
  const [open, setOpen] = useBriefingOpen()
  const listId = useId()
  const i = race.info
  const items = [
    i.swim?.wetsuit ? { icon: <Waves className="size-4" />, text: `Wetsuit: ${i.swim.wetsuit}` } : null,
    i.bike?.cutoff ? { icon: <Clock className="size-4" />, text: `Bike cutoff: ${i.bike.cutoff}` } : null,
    i.run?.cutoff ? { icon: <Clock className="size-4" />, text: `Run cutoff: ${i.run.cutoff}` } : null,
    i.bike?.aidStationsKm.length
      ? { icon: <Flag className="size-4" />, text: `Bike aid stations at ${i.bike.aidStationsKm.map((k) => (units === 'imperial' ? Math.round(k / 1.609344) : Math.round(k))).join(', ')} ${distanceUnit(units)}` }
      : null,
    ...i.notes.map((n) => ({ icon: <Info className="size-4" />, text: n })),
  ].filter((x): x is { icon: React.ReactElement; text: string } => x !== null)
  if (items.length === 0 && extra.length === 0) return null
  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={listId}
          className="flex min-h-11 w-full items-center gap-2 rounded-lg text-left pointer-fine:min-h-0"
          data-testid="race-briefing-toggle"
        >
          <span className="font-semibold">Race info</span>
          <span className="text-xs text-ink-faint">
            {items.length} {items.length === 1 ? 'thing' : 'things'} to know
          </span>
          <ChevronDown className={cn('ml-auto size-4 text-ink-dim transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      )}
      <ul id={listId} className="grid gap-2 sm:grid-cols-2" data-testid="race-briefing">
        {open &&
          items.map((x) => (
            <li key={x.text} className="flex items-start gap-2 rounded-xl border border-line bg-panel-2/60 px-3 py-2 text-sm">
              <span className="mt-0.5 text-ink-dim">{x.icon}</span>
              <span>{x.text}</span>
            </li>
          ))}
        {extra}
      </ul>
    </div>
  )
}
