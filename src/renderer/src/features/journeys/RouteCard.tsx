import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from '@tanstack/react-router'
import { Check, Flag, MapPinned, Route as RouteIcon, Shuffle, Upload } from 'lucide-react'
import { distanceUnit, formatElevation, formatLongDistance, type UnitSystem } from '@core/units'
import { CATALOGUE, DROPS, GRAND, loadCourse } from '../../journeys/catalogue'
import { chooseJourney, useJourneyChoice, type JourneyChoice } from '../../journeys/choice'
import { setFlatCourse } from '../../journeys/flat'
import { shownDefault } from '../../journeys/ride'
import { listRoutes, type RouteEntry } from '../../routes/routes-repo'
import { routeThumb, type RouteThumb } from '../../routes/route-codec'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { ClimbChoice } from '../devices/ClimbChoice'
import { cn } from '../../ui/cn'
import { Dialog } from '../../ui/Dialog'
import { ElevationThumb } from '../routes/ElevationThumb'
import { Segmented } from '../../ui/Segmented'
import { carryOnByDefault, courseOf, partwayJourney } from './route-partway'
import { useRideableJourneys } from './rideable'
import { NO_FLAT_COURSE, flatCourseForBuild, flatCoursesOffered, type FlatCourse } from '@core/journeys/flat-courses'
import { isNative } from '../../platform/native'
import { FlatCourseThumb } from './FlatCourseThumb'

// The route for the next ride, as one short card across the page: the road it's on (your journey, if you have one going,
// else somewhere random) with its climbs at a glance, and Change to pick another: a saved route (race courses first),
// a famous start, a new grand journey, or none. In a workout's dialog, by Ride it. Road or Flat on the card itself (Ray,
// December 2026: riders off a course wondered why their speed looked the way it did): Flat rides no route and no map, so
// the speed is what the power gives on a level road, and Road goes back to the road it was on. A Flat ride goes round
// a flat course in CrankHogLandia on Strava's map (Ray: "let the user select this under the flat courses choices"):
// picked in the chooser's Flat group, kept as `journeys.flatCourse`, and only with Map on Strava on.

const AHEAD_M = 40_000

/** The next stretch of a journey's road, from where the rider is. */
async function aheadThumb(courseId: string, fromM: number): Promise<RouteThumb | null> {
  try {
    const course = await loadCourse(courseId)
    const p = course.route.profile.filter((x) => x.distM >= fromM && x.distM <= fromM + AHEAD_M)
    return p.length > 2 ? routeThumb(p, 48) : null
  } catch {
    return null
  }
}

const sameChoice = (a: JourneyChoice, b: JourneyChoice) => JSON.stringify(a) === JSON.stringify(b)

export function RouteCard({ className }: { className?: string }) {
  const prefs = useSettings((s) => s.journeys)
  const units = useSettings((s) => s.units)
  const chosen = useJourneyChoice()
  const [open, setOpen] = useState(false)
  // journeys whose road is still here: one on a deleted route would ride somewhere random
  const journeys = useRideableJourneys()
  const changeButton = useRef<HTMLButtonElement>(null)
  const routes = useLiveQuery(async () => (await listRoutes()).filter((r) => !r.builtin && r.source !== 'synthetic').sort((a, b) => Number(b.public) - Number(a.public)), [], [])
  const km = (m: number) => `${formatLongDistance(m, units, m < 10_000 ? 1 : 0)} ${distanceUnit(units)}`

  const picked = chosen ?? shownDefault(prefs, journeys)
  // the flat course a Flat ride goes round, none with Map on Strava off
  const flat = prefs.gps ? flatCourseForBuild(prefs.flatCourse, isNative()) : null
  // with Journeys off a ride only goes somewhere random for the view, or nowhere
  const choice: JourneyChoice = prefs.enabled || picked.kind === 'none' ? picked : { kind: 'drop', courseId: null }
  const journey = choice.kind === 'continue' ? journeys.find((j) => j.id === choice.journeyId) : undefined
  const startId = choice.kind === 'start' ? choice.courseId : null
  const route = startId?.startsWith('route:') ? routes.find((r) => `route:${r.id}` === startId) : undefined
  const meta = startId && !route ? CATALOGUE.find((c) => c.id === startId) : choice.kind === 'drop' && choice.courseId ? CATALOGUE.find((c) => c.id === choice.courseId) : undefined
  // a road the rider is partway along: carry on (the default) or ride it from the start (option A, Ray's pick)
  const partway = partwayJourney(choice, journeys)
  const road = courseOf(choice, journeys)
  const journeyRoute = journey?.courseId.startsWith('route:') ? routes.find((r) => `route:${r.id}` === journey.courseId) : undefined

  // the next stretch of the road this card shows, kept with what it was read for so a change never shows the last one's
  const aheadId = journey?.courseId ?? meta?.id ?? null
  const aheadFrom = journey?.progressM ?? 0
  const aheadKey = aheadId ? `${aheadId}@${aheadFrom}` : null
  const [read, setRead] = useState<{ key: string; thumb: RouteThumb | null } | null>(null)
  useEffect(() => {
    if (!aheadId || !aheadKey) return
    let live = true
    void aheadThumb(aheadId, aheadFrom).then((thumb) => live && setRead({ key: aheadKey, thumb }))
    return () => {
      live = false
    }
  }, [aheadId, aheadFrom, aheadKey])
  const ahead = read && read.key === aheadKey ? read.thumb : null

  const shown = (() => {
    if (journey)
      return {
        name: journey.name,
        line: `Day ${journey.rides.length + 1} · ${km(journey.progressM)} of ${km(journey.lengthM)}`,
        tag: journeyRoute?.public ? 'Race course' : 'Your journey',
        thumb: ahead,
      }
    if (route)
      return {
        name: route.name,
        line: `${partway ? 'from the start · ' : ''}${km(route.distanceM)} · ↑ ${formatElevation(route.elevationGainM, units)}`,
        tag: route.public ? 'Race course' : 'Your route',
        thumb: route.thumb,
      }
    if (meta)
      return {
        name: meta.name,
        line: `${partway ? 'from the start · ' : ''}${km(meta.lengthM)} · ↑ ${formatElevation(meta.gainM, units)}`,
        tag: meta.kind === 'grand' ? 'New journey' : null,
        thumb: ahead,
      }
    if (choice.kind === 'none')
      return flat
        ? { name: flat.name, line: `Flat · a ${km(flat.lapM)} lap on Strava’s map`, tag: null, thumb: null }
        : { name: 'Flat road', line: prefs.gps ? 'No hills, no map: speed as on a level road' : 'No hills; Map on Strava is off', tag: null, thumb: null }
    return {
      name: 'Somewhere random',
      line: 'A famous road, new each ride: the Stelvio, Shibuya, the Golden Gate…',
      tag: null,
      thumb: null,
    }
  })()

  // the road to go back to from Flat: the one it was on, else what the card would show with a road
  const [beforeFlat, setBeforeFlat] = useState<JourneyChoice | null>(null)
  const roadOrFlat = (v: 'road' | 'flat') => {
    if (v === 'flat') {
      setBeforeFlat(choice)
      return chooseJourney({ kind: 'none' })
    }
    const back = beforeFlat ?? shownDefault({ ...prefs, mode: prefs.mode === 'none' ? 'drop' : prefs.mode }, journeys)
    chooseJourney(back.kind === 'none' ? { kind: 'drop', courseId: null } : back)
  }

  const pick = (c: JourneyChoice) => {
    chooseJourney(carryOnByDefault(c, journeys, choice))
    setOpen(false)
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-panel px-4 py-2.5', className)} data-testid="route-card">
      <Segmented<'road' | 'flat'>
        ariaLabel="Road or flat"
        size="sm"
        className="shrink-0"
        value={choice.kind === 'none' ? 'flat' : 'road'}
        onChange={roadOrFlat}
        options={[
          { value: 'road', label: 'Road', hint: 'A journey, a route or somewhere random, with its hills' },
          { value: 'flat', label: 'Flat', hint: 'No hills: a level road, round a flat course on Strava’s map' },
        ]}
      />
      <div className="hidden h-10 w-28 shrink-0 overflow-hidden rounded-lg bg-panel-3 sm:block">
        {shown.thumb ? (
          <ElevationThumb thumb={shown.thumb} height={40} />
        ) : choice.kind === 'none' && flat ? (
          <div className="h-full p-1">
            <FlatCourseThumb course={flat} height={32} />
          </div>
        ) : (
          <div className="grid h-full place-items-center text-ink-faint">{choice.kind === 'none' ? <Flag className="size-4" aria-hidden /> : <Shuffle className="size-4" aria-hidden />}</div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="eyebrow text-ink-faint">Route</span>
          {shown.tag && <span className={cn('rounded px-1.5 py-px text-xs', shown.tag === 'Race course' ? 'bg-warn/15 text-warn' : 'bg-accent/10 text-accent')}>{shown.tag}</span>}
        </div>
        <div className="truncate text-sm">
          <span className="font-semibold">{shown.name}</span>
          <span className="text-ink-dim"> · {shown.line}</span>
        </div>
      </div>
      {partway && road && (
        <Segmented
          ariaLabel="Where to start"
          className="order-last w-full sm:order-none sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none"
          value={choice.kind === 'continue' ? 'carry' : 'start'}
          onChange={(v) => chooseJourney(v === 'carry' ? { kind: 'continue', journeyId: partway.id } : { kind: 'start', courseId: road })}
          options={[
            { value: 'carry', label: `Carry on from ${km(partway.progressM)}` },
            { value: 'start', label: 'From the start' },
          ]}
        />
      )}
      <Button ref={changeButton} size="sm" onClick={() => setOpen(true)} aria-label="Change route" data-testid="route-change">
        <MapPinned className="size-3.5" /> Change
      </Button>
      {choice.kind !== 'none' && prefs.enabled && <ClimbChoice className="w-full border-t border-line pt-2" />}
      {open && (
        <RouteChooser
          current={choice}
          journeys={journeys}
          routes={routes}
          km={km}
          units={units}
          enabled={prefs.enabled}
          gps={prefs.gps}
          flat={flat}
          onPick={pick}
          onPickFlat={(id) => {
            void setFlatCourse(id)
            pick({ kind: 'none' })
          }}
          onClose={() => setOpen(false)}
          onCloseAutoFocus={(e) => {
            // opened without a trigger: focus goes back to Change (ui/Dialog.tsx)
            e.preventDefault()
            changeButton.current?.focus()
          }}
        />
      )}
    </div>
  )
}

function RouteChooser({
  current,
  journeys,
  routes,
  km,
  units,
  enabled,
  gps,
  flat,
  onPick,
  onPickFlat,
  onClose,
  onCloseAutoFocus,
}: {
  current: JourneyChoice
  journeys: {
    id: string
    name: string
    courseId: string
    progressM: number
    lengthM: number
    rides: unknown[]
  }[]
  routes: RouteEntry[]
  km: (m: number) => string
  units: UnitSystem
  enabled: boolean
  gps: boolean
  flat: FlatCourse | null
  onPick: (c: JourneyChoice) => void
  onPickFlat: (id: string) => void
  onClose: () => void
  onCloseAutoFocus: (e: Event) => void
}) {
  const thumbs = useJourneyThumbs(journeys)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} onCloseAutoFocus={onCloseAutoFocus} title="Choose your route" description="Where this ride goes. ERG steps keep their watts; free ride steps ride the road’s climbs.">
      <div className="-mx-3" data-testid="route-chooser">
        {enabled && journeys.length > 0 && (
          <>
            <Group label="Carry on" />
            {journeys.map((j) => (
              <Row
                current={current}
                onPick={onPick}
                key={j.id}
                c={{ kind: 'continue', journeyId: j.id }}
                title={j.name}
                line={`Day ${j.rides.length + 1} · ${km(j.progressM)} of ${km(j.lengthM)}`}
                thumb={thumbs[j.id]}
                tag="Your journey"
              />
            ))}
          </>
        )}
        <Group label="Ride somewhere" />
        <Row current={current} onPick={onPick} c={{ kind: 'drop', courseId: null }} title="Somewhere random" line="A famous road, new each ride" icon="random" />
        <Group label="Flat" />
        {gps &&
          flatCoursesOffered(isNative()).map((f) => (
            <Row
              current={current}
              onPick={() => onPickFlat(f.id)}
              on={current.kind === 'none' && flat?.id === f.id}
              key={f.id}
              c={{ kind: 'none' }}
              title={f.name}
              line={`${km(f.lapM)} a lap · ${f.line}`}
              art={<FlatCourseThumb course={f} height={30} />}
            />
          ))}
        <Row
          current={current}
          onPick={() => onPickFlat(NO_FLAT_COURSE)}
          on={current.kind === 'none' && !flat}
          c={{ kind: 'none' }}
          title="Flat road"
          line={gps ? 'No hills and no map: speed as on the flat' : 'No hills; turn on Map on Strava for a flat course'}
          icon="none"
        />
        {enabled && (
          <>
            <Group label="Your routes" />
            {routes.length === 0 && <p className="px-3 text-xs text-ink-dim">None saved yet.</p>}
            {routes.map((r) => (
              <Row
                current={current}
                onPick={onPick}
                key={r.id}
                c={{ kind: 'start', courseId: `route:${r.id}` }}
                title={r.name}
                line={`${km(r.distanceM)} · ↑ ${formatElevation(r.elevationGainM, units)}`}
                thumb={r.thumb}
                tag={r.public ? 'Race course' : undefined}
              />
            ))}
            <Link to="/routes" className="mx-3 mt-1 flex items-center gap-2 text-xs text-accent underline underline-offset-2" onClick={onClose}>
              <Upload className="size-3.5" aria-hidden /> Import a GPX, or save a crew race’s course
            </Link>
            <Group label="Famous starts" />
            {DROPS.map((d) => (
              <Row current={current} onPick={onPick} key={d.id} c={{ kind: 'drop', courseId: d.id }} title={d.name} line={`${km(d.lengthM)} · ↑ ${formatElevation(d.gainM, units)}`} icon="place" />
            ))}
            <Group label="Grand journeys" />
            {GRAND.map((g) => (
              <Row
                current={current}
                onPick={onPick}
                key={g.id}
                c={{ kind: 'start', courseId: g.id }}
                title={g.name}
                line={`${km(g.lengthM)} · a journey of many rides`}
                tag="New journey"
                icon="journey"
              />
            ))}
          </>
        )}
        {!enabled && (
          <p className="px-3 pt-3 text-xs text-ink-dim">
            <Link to="/settings" search={{ tab: 'journeys' }} className="text-accent underline underline-offset-2" onClick={onClose}>
              Turn on Journeys
            </Link>{' '}
            to ride your own routes and keep going where you stopped.
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Row({
  c,
  current,
  onPick,
  title,
  line,
  thumb,
  tag,
  icon,
  art,
  on: onOverride,
}: {
  c: JourneyChoice
  current: JourneyChoice
  onPick: (c: JourneyChoice) => void
  title: string
  line: string
  thumb?: RouteThumb | null
  tag?: string
  icon?: 'random' | 'none' | 'place' | 'journey'
  /** A picture in the thumbnail's place. */
  art?: ReactNode
  /** Whether it's the one picked, where the choice alone doesn't say. */
  on?: boolean
}) {
  const on = onOverride ?? sameChoice(c, current)
  return (
    <button
      type="button"
      onClick={() => onPick(c)}
      aria-pressed={on}
      className={cn(
        'no-drag flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
        on ? 'border-accent bg-accent/10' : 'border-transparent hover:border-line hover:bg-panel-2',
      )}
    >
      <span className="h-9 w-24 shrink-0 overflow-hidden rounded-md bg-panel-3">
        {art ? (
          <span className="block h-full p-1">{art}</span>
        ) : thumb ? (
          <ElevationThumb thumb={thumb} height={36} />
        ) : (
          <span className="grid h-full place-items-center text-ink-faint">
            {icon === 'none' ? (
              <Flag className="size-4" aria-hidden />
            ) : icon === 'place' ? (
              <MapPinned className="size-4" aria-hidden />
            ) : icon === 'journey' ? (
              <RouteIcon className="size-4" aria-hidden />
            ) : (
              <Shuffle className="size-4" aria-hidden />
            )}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold">{title}</span>
          {tag && <span className={cn('shrink-0 rounded px-1.5 py-px text-xs', tag === 'Race course' ? 'bg-warn/15 text-warn' : 'bg-accent/10 text-accent')}>{tag}</span>}
        </span>
        <span className="block truncate text-xs text-ink-dim">{line}</span>
      </span>
      {on && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
    </button>
  )
}

const Group = ({ label }: { label: string }) => <div className="eyebrow px-3 pb-1 pt-3 text-ink-faint">{label}</div>

function useJourneyThumbs(journeys: { id: string; courseId: string; progressM: number }[]): Record<string, RouteThumb | null> {
  const [out, setOut] = useState<Record<string, RouteThumb | null>>({})
  const key = useMemo(() => journeys.map((j) => `${j.id}:${j.progressM}`).join(','), [journeys])
  useEffect(() => {
    let live = true
    void Promise.all(journeys.map(async (j) => [j.id, await aheadThumb(j.courseId, j.progressM)] as const)).then((pairs) => live && setOut(Object.fromEntries(pairs)))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return out
}
