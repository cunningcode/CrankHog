// The parts of a rider's profile page that draw their card
// (core/community/profile-card.ts): lifetime totals and form (in the header,
// beside the avatar), the year of training, the power curve beside yours, and
// the passport.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Flag, MapPin, Stamp } from 'lucide-react'
import type { FeedActivity } from '@core/community/activity'
import { GARMIN_KIND, type SportShare } from '@core/community/garmin-share'
import { timeAgo } from '@core/community/boards'
import { FORM_DAYS, SPORT_BIT, formWord, funFacts, yearDays, type PassportEntry, type ProfileCard } from '@core/community/profile-card'
import { placesRidden, type PlaceRidden } from '@core/journeys/countries'
import { distanceUnit, elevationUnit, displayElevation, formatLongDistance, type UnitSystem } from '@core/units'
import { useCourseOutline } from '../../../community/course-outline'
import { CATALOGUE } from '../../../journeys/catalogue'
import { useCourseBorders, useJourneyIdsByCourse } from '../../../journeys/passport-places'
import { useSettings } from '../../../stores/settings'
import { Button } from '../../../ui/Button'
import { Card, CardBody, CardHeader } from '../../../ui/Card'
import { formatDurationShort } from '../../../ui/format'
import { cn } from '../../../ui/cn'
import { useNow } from '../../../ui/useNow'

const big = (n: number, dp = 0) => n.toLocaleString(undefined, { maximumFractionDigits: dp, minimumFractionDigits: dp })

function Figure({ label, value, unit, note, small }: { label: string; value: string; unit?: string; note?: string; small?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="eyebrow">{label}</div>
      <div className={cn('font-display font-bold tabular-nums', small ? 'text-xl' : 'text-2xl')}>
        {value}
        {unit && <span className="ml-1 text-sm font-semibold text-ink-dim">{unit}</span>}
      </div>
      {note && <div className="text-xs text-ink-faint">{note}</div>}
    </div>
  )
}

const plural = (n: number, one: string, many = `${one}s`) => `${n === 1 ? one : many}`

/**
 * Lifetime totals and form, small, for the profile's header beside the avatar: each total with something to picture it
 * by, and how the rider is going with fitness and fatigue drawn under it.
 */
export function HeaderTotals({ card, units }: { card: ProfileCard; units: UnitSystem }) {
  const t = card.totals
  const f = funFacts(t)
  const hours = t.movingS / 3600
  const form = card.form && card.form.ctl.length > 0 ? card.form : null
  return (
    <div className="space-y-2" data-testid="profile-totals">
      <div className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">
        <Figure small label="Rides" value={big(t.rides)} />
        <Figure
          small
          label="Distance"
          value={big(Number(formatLongDistance(t.distanceM, units, 0)))}
          unit={distanceUnit(units)}
          note={f.earthLaps >= 0.1 ? `${big(f.earthLaps, f.earthLaps < 10 ? 1 : 0)} × round the world` : f.moonShare > 0 ? `${big(f.moonShare * 100, 2)} % of the way to the moon` : undefined}
        />
        <Figure small label="Climbed" value={big(Math.round(displayElevation(t.climbM, units)))} unit={elevationUnit(units)} note={f.everests >= 0.1 ? `${big(f.everests, 1)} ${plural(Math.round(f.everests * 10) / 10, 'Everest')}` : undefined} />
        <Figure small label="Saddle time" value={big(Math.round(hours))} unit="h" note={hours >= 48 ? `${big(hours / 24, 1)} days without stopping` : undefined} />
        <Figure small label="Work" value={big(Math.round(t.kj))} unit="kJ" note={f.pizzas >= 1 ? `About ${big(Math.round(f.pizzas))} ${plural(Math.round(f.pizzas), 'pizza')} burned` : undefined} />
        {form && <FormFigure form={form} />}
      </div>
      {(t.longestM > 0 || card.sports.run > 0 || card.sports.swim > 0 || card.sports.other > 0) && (
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink-faint">
          {t.longestM > 0 && (
            <span>
              Longest ride {formatLongDistance(t.longestM, units)} {distanceUnit(units)}, longest time {formatDurationShort(t.longestS)}
            </span>
          )}
          {(card.sports.run > 0 || card.sports.swim > 0 || card.sports.other > 0) && (
            <span>
              This year: {big(card.sports.ride, 0)} h riding
              {card.sports.run > 0 && `, ${big(card.sports.run, 0)} h running`}
              {card.sports.swim > 0 && `, ${big(card.sports.swim, 0)} h swimming`}
              {card.sports.other > 0 && `, ${big(card.sports.other, 0)} h other sports`}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/** Form as one of the header's figures: the word, the numbers, and fitness over fatigue as two small lines. */
function FormFigure({ form }: { form: NonNullable<ProfileCard['form']> }) {
  const ctl = form.ctl.at(-1) ?? 0
  const atl = form.atl.at(-1) ?? 0
  const { word, tsb } = formWord(ctl, atl)
  const w = 120
  const h = 20
  const max = Math.max(1, ...form.ctl, ...form.atl)
  const line = (xs: number[]) => xs.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, xs.length - 1)) * w).toFixed(1)},${(h - (v / max) * (h - 2)).toFixed(1)}`).join(' ')
  return (
    <div className="min-w-0" title={`Fitness ${Math.round(ctl)}, fatigue ${Math.round(atl)}, over ${FORM_DAYS} days`}>
      <div className="eyebrow">Form</div>
      <div className="font-display text-xl font-bold">
        {word}
        <span className="ml-1 text-sm font-semibold tabular-nums text-ink-dim">
          {tsb > 0 ? '+' : ''}
          {Math.round(tsb)}
        </span>
      </div>
      {form.ctl.length > 1 && (
        <svg viewBox={`0 0 ${w} ${h}`} className="h-5 w-28" role="img" aria-label="Fitness and fatigue">
          <path d={line(form.atl)} fill="none" className="stroke-ink-faint" strokeWidth={1.2} />
          <path d={line(form.ctl)} fill="none" stroke="var(--color-cadence)" strokeWidth={1.6} />
        </svg>
      )}
    </div>
  )
}

/** What a day's squares say it had, for its tooltip. */
const SPORT_NAMES: [number, string][] = [
  [SPORT_BIT.ride, 'ride'],
  [SPORT_BIT.run, 'run'],
  [SPORT_BIT.swim, 'swim'],
  [SPORT_BIT.other, 'other sport'],
]

function yearSubtitle({ days, rideDays, otherDays }: ReturnType<typeof yearDays>): string {
  // a card from 1.8.0 doesn't say which days were rides; the squares are every sport all the same
  if (rideDays === null || otherDays === null) return `${days} ${plural(days, 'day')} with training in the last year, rides and other sports`
  if (days === 0) return 'No training in the last year'
  const parts = [
    rideDays > 0 && `${rideDays} ${plural(rideDays, 'day')} with a ride`,
    otherDays > 0 && `${otherDays} ${plural(otherDays, 'day')} of other sports`,
  ].filter(Boolean)
  return `${parts.join(' and ')} in the last year`
}

/** What a day's square says when it's hovered or tapped: what was done, for how long, and how hard. */
function dayLabel(bits: number, load: number, minutes: number | undefined): string {
  const what = SPORT_NAMES.filter(([b]) => bits & b).map(([, name]) => name)
  if (what.length === 0 && load <= 0 && !minutes) return 'Rest day'
  const sport = what.length > 0 ? what.join(' and ') : 'Training'
  return [sport.charAt(0).toUpperCase() + sport.slice(1), minutes ? formatDurationShort(minutes * 60) : null, load > 0 ? `${load} TSS` : null].filter(Boolean).join(' · ')
}

/**
 * Every day of the last 53 weeks as a square, darker for more training load: power's colour for a day with a ride,
 * cadence's for one with only other sports (runs, swims, anything else). A mouse over a square, or a tap on or near
 * one, says what that day was.
 */
export function YearSquares({ year }: { year: NonNullable<ProfileCard['year']> }) {
  const loads = year.load
  const sports = year.sports
  const max = Math.max(1, ...loads)
  const level = (v: number) => (v <= 0 ? 0 : v < max * 0.25 ? 1 : v < max * 0.5 ? 2 : v < max * 0.75 ? 3 : 4)
  const cell = 11
  const gap = 2
  const weeks = Math.ceil(loads.length / 7)
  const count = yearDays(year)
  const hasOther = (count.otherDays ?? 0) > 0
  const from = new Date(`${year.from}T12:00:00`)
  const fill = (l: number, ride: boolean) => ({ fill: ride ? 'var(--color-power)' : 'var(--color-cadence)', opacity: 0.25 + l * 0.1875 })
  const box = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const label = useRef<HTMLDivElement>(null)
  // the square under the mouse (or last tapped) and where its middle sits in the card, for its label
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null)
  const show = (i: number) => {
    const outer = box.current?.getBoundingClientRect()
    const r = svg.current?.querySelector(`rect[data-day="${i}"]`)?.getBoundingClientRect()
    if (outer && r) setHover({ i, x: r.left + r.width / 2 - outer.left, y: r.top - outer.top })
  }
  // a tap finds the nearest day (the squares are a few pixels across on a phone)
  const tap = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    const step = cell + gap
    const vx = ((e.clientX - r.left) / r.width) * weeks * step
    const vy = ((e.clientY - r.top) / r.height) * 7 * step
    const i = Math.min(weeks - 1, Math.max(0, Math.floor(vx / step))) * 7 + Math.min(6, Math.max(0, Math.floor(vy / step)))
    if (i < loads.length) show(i)
  }
  // the label stays on the card, measured, however wide what it says
  useLayoutEffect(() => {
    const el = label.current
    const width = box.current?.clientWidth ?? 0
    if (!el || !hover) return
    const half = el.offsetWidth / 2
    el.style.left = `${Math.max(half + 2, Math.min(width - half - 2, hover.x))}px`
  }, [hover])
  // a tapped day's label goes with a tap anywhere else, or a scroll
  useEffect(() => {
    if (!hover) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setHover(null)
    }
    const scrolled = () => setHover(null)
    document.addEventListener('pointerdown', away)
    window.addEventListener('scroll', scrolled, true)
    return () => {
      document.removeEventListener('pointerdown', away)
      window.removeEventListener('scroll', scrolled, true)
    }
  }, [hover])
  const dayOf = (i: number) => {
    const d = new Date(from)
    d.setDate(d.getDate() + i)
    return d
  }
  return (
    <Card>
      <CardHeader title="A year of training" subtitle={yearSubtitle(count)} />
      <CardBody>
        <div ref={box} className="relative" onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}>
          <div className="overflow-x-auto">
            <svg
              ref={svg}
              onPointerUp={tap}
              viewBox={`0 0 ${weeks * (cell + gap)} ${7 * (cell + gap)}`}
              className="h-auto w-full min-w-[520px]"
              role="img"
              aria-label={`Training on ${count.days} of the last ${loads.length} days`}
            >
              {loads.map((v, i) => {
                const bits = sports?.[i] ?? 0
                // a day with an activity but no load still shows, at the lightest
                const l = Math.max(level(v), bits > 0 ? 1 : 0)
                // without sports (a card from 1.8.0) every day is drawn as before
                const ride = !sports || (bits & SPORT_BIT.ride) !== 0
                return (
                  <rect
                    key={i}
                    x={Math.floor(i / 7) * (cell + gap)}
                    y={(i % 7) * (cell + gap)}
                    width={cell}
                    height={cell}
                    rx={2}
                    className={cn(l === 0 ? 'fill-panel-3' : undefined, hover?.i === i && 'stroke-ink stroke-[1.5]')}
                    style={l === 0 ? undefined : fill(l, ride)}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && show(i)}
                    data-day={i}
                  />
                )
              })}
            </svg>
          </div>
          {hover && (
            <div
              ref={label}
              className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-line-strong bg-panel-2 px-2.5 py-1.5 text-xs shadow-lg"
              style={{ left: hover.x, top: hover.y - 6 }}
              data-testid="year-day"
            >
              <div className="font-semibold">{dayOf(hover.i).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
              <div className="text-ink-dim">{dayLabel(sports?.[hover.i] ?? 0, loads[hover.i] ?? 0, year.minutes?.[hover.i])}</div>
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-[11px] text-ink-faint">
          {hasOther && (
            <span className="flex items-center gap-3" data-testid="year-key">
              <span className="flex items-center gap-1">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: 'var(--color-power)' }} />
                Ride
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: 'var(--color-cadence)' }} />
                Other sports
              </span>
            </span>
          )}
          <span className="flex items-center gap-1">
            Less
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className={cn('inline-block size-2.5 rounded-sm', l === 0 && 'bg-panel-3')} style={l === 0 ? undefined : { background: 'var(--color-power)', opacity: 0.25 + l * 0.1875 }} />
            ))}
            More
          </span>
        </div>
      </CardBody>
    </Card>
  )
}

const DUR_LABEL: Record<number, string> = { 5: '5 s', 15: '15 s', 30: '30 s', 60: '1 min', 120: '2 min', 300: '5 min', 600: '10 min', 1200: '20 min', 1800: '30 min', 3600: '1 h' }

/** Their best power at each duration over the last year, with yours beside it. */
export function CurveCompare({ theirs, mine, name }: { theirs: { s: number; w: number }[]; mine: { s: number; w: number }[] | null; name: string }) {
  const w = 600
  const h = 200
  const pad = { l: 40, r: 10, t: 10, b: 24 }
  const all = [...theirs, ...(mine ?? [])]
  const maxW = Math.max(100, ...all.map((p) => p.w)) * 1.08
  const lx = (s: number) => pad.l + ((Math.log(s) - Math.log(5)) / (Math.log(3600) - Math.log(5))) * (w - pad.l - pad.r)
  const ly = (watts: number) => pad.t + (1 - watts / maxW) * (h - pad.t - pad.b)
  const path = (pts: { s: number; w: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${lx(p.s).toFixed(1)},${ly(p.w).toFixed(1)}`).join(' ')
  const ticks = [5, 60, 300, 1200, 3600]
  const yTicks = [0.25, 0.5, 0.75, 1].map((f) => Math.round((maxW / 1.08) * f / 50) * 50).filter((v, i, a) => v > 0 && a.indexOf(v) === i)
  return (
    <Card>
      <CardHeader
        title="Power curve"
        subtitle="Best power in the last year"
        actions={
          <div className="flex items-center gap-3 text-xs text-ink-dim">
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-4" style={{ background: 'var(--color-power)' }} /> {name}
            </span>
            {mine && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-0 w-4 border-t-2 border-dashed border-ink-faint" /> You
              </span>
            )}
          </div>
        }
      />
      <CardBody>
        <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label={`${name}'s power curve${mine ? ' with yours' : ''}`}>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={ly(v)} y2={ly(v)} className="stroke-line" strokeWidth={1} />
              <text x={pad.l - 6} y={ly(v) + 4} textAnchor="end" className="fill-ink-faint text-[10px]">
                {v}
              </text>
            </g>
          ))}
          {ticks.map((s) => (
            <text key={s} x={lx(s)} y={h - 6} textAnchor="middle" className="fill-ink-faint text-[10px]">
              {DUR_LABEL[s]}
            </text>
          ))}
          {mine && mine.length > 1 && <path d={path(mine)} fill="none" className="stroke-ink-faint" strokeWidth={2} strokeDasharray="5 4" />}
          <path d={path(theirs)} fill="none" stroke="var(--color-power)" strokeWidth={2.5} />
          {theirs.map((p) => (
            <circle key={p.s} cx={lx(p.s)} cy={ly(p.w)} r={3} fill="var(--color-power)">
              <title>{`${DUR_LABEL[p.s] ?? `${p.s} s`}: ${p.w} W${mine?.find((m) => m.s === p.s) ? ` (you: ${mine.find((m) => m.s === p.s)!.w} W)` : ''}`}</title>
            </circle>
          ))}
        </svg>
      </CardBody>
    </Card>
  )
}

/** A journey's name from the catalogue this build ships, not the card's copy: a rider can't put words on a friend's screen this way. */
const journeyName = (p: PassportEntry) => CATALOGUE.find((c) => c.id === p.courseId)?.name ?? p.name

function PassportStamp({ p: entry, units, journeyId }: { p: PassportEntry; units: UnitSystem; journeyId?: string }) {
  const p = { ...entry, name: journeyName(entry) }
  const outline = useCourseOutline(p.courseId)
  const share = Math.min(1, p.progressM / Math.max(1, p.lengthM))
  const cut = outline ? Math.max(1, Math.round(share * (outline.length - 1))) : 0
  const pts = (xs: [number, number][]) => xs.map(([x, y]) => `${(6 + x * 52).toFixed(1)},${(6 + y * 52).toFixed(1)}`).join(' ')
  return (
    <li>
      <StampFrame journeyId={journeyId}>
      <svg viewBox="0 0 64 64" className="size-14 shrink-0" role="img" aria-label={`${p.name} route`}>
        <rect x={1} y={1} width={62} height={62} rx={8} className={cn('fill-none', p.finishedAt ? 'stroke-good' : 'stroke-line-strong')} strokeWidth={1.5} strokeDasharray={p.finishedAt ? undefined : '3 3'} />
        {outline && <polyline points={pts(outline)} fill="none" className="stroke-line-strong" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
        {outline && <polyline points={pts(outline.slice(0, cut + 1))} fill="none" stroke="var(--color-speed)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
      </svg>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{p.name}</div>
        <div className="text-xs text-ink-dim">
          {p.finishedAt
            ? `Finished ${new Date(p.finishedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
            : `${Math.round(share * 100)} % of ${formatLongDistance(p.lengthM, units, 0)} ${distanceUnit(units)}`}
        </div>
        {p.stamps > 0 && (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-ink-faint">
            <Stamp className="size-3" /> {p.stamps} {plural(p.stamps, 'stamp')}
          </div>
        )}
      </div>
      </StampFrame>
    </li>
  )
}

/** On your own Passport a stamp opens its journey's page (History → Journeys); a friend's is only to look at. */
function StampFrame({ journeyId, children }: { journeyId?: string; children: React.ReactNode }) {
  const cls = 'flex items-center gap-3 rounded-xl border border-line bg-panel-2 p-3'
  if (!journeyId) return <div className={cls}>{children}</div>
  return (
    <Link to="/history/journey/$journeyId" params={{ journeyId }} className={cn(cls, 'transition-colors hover:border-line-strong hover:bg-panel-3')} data-testid="passport-stamp-link">
      {children}
    </Link>
  )
}

/** Countries, or states and nations, as a row of stamps: each names the journeys that took the rider there. */
function PlacesRow({ title, places, testId }: { title: string; places: PlaceRidden[]; testId: string }) {
  if (places.length === 0) return null
  const names = (ids: string[]) => ids.map((id) => CATALOGUE.find((c) => c.id === id)?.name ?? id).join(', ')
  return (
    <div data-testid={testId}>
      <h3 className="eyebrow mb-1.5 text-ink-faint">
        {title} · {places.length}
      </h3>
      <ul className="flex flex-wrap gap-1.5">
        {places.map((p) => (
          <li key={p.name} className="flex items-center gap-1.5 rounded-full border border-line bg-panel-2 px-2.5 py-1 text-sm" title={`Via ${names(p.via)}`}>
            {p.country === p.name ? <Flag className="size-3 text-good" aria-hidden /> : <MapPin className="size-3 text-accent" aria-hidden />}
            {p.name}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The journeys a rider has ridden, each drawn as its route with how far they got, and the countries they took them to. */
export function Passport({ entries, units, mine = false }: { entries: PassportEntry[]; units: UnitSystem; mine?: boolean }) {
  const done = entries.filter((e) => e.finishedAt).length
  const bordersOf = useCourseBorders(entries.map((e) => e.courseId))
  const places = bordersOf ? placesRidden(entries, bordersOf) : null
  const journeyIds = useJourneyIdsByCourse(mine)
  return (
    <Card>
      <CardHeader title="Passport" subtitle={`${done} of ${entries.length} ${plural(entries.length, 'journey')} ridden to the end`} />
      <CardBody>
        {places && (places.countries.length > 0 || places.regions.length > 0) && (
          <div className="mb-4 space-y-3">
            <PlacesRow title={places.countries.length === 1 ? 'Country' : 'Countries'} places={places.countries} testId="passport-countries" />
            <PlacesRow title="States and regions" places={places.regions} testId="passport-regions" />
          </div>
        )}
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {entries.map((p) => (
            <PassportStamp key={p.courseId} p={p} units={units} journeyId={journeyIds.get(p.courseId)} />
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

/**
 * A rider's Garmin runs, swims and the rest from the last five weeks (core/community/garmin-share.ts), newest first,
 * each opening its page; none of them count as rides.
 */
export function OtherSports({ shares }: { shares: SportShare[] }) {
  const units = useSettings((s) => s.units)
  const now = useNow()
  if (shares.length === 0) return null
  return (
    <Card>
      <CardHeader title="Other sports" subtitle="From Garmin, the last five weeks" />
      <CardBody>
        <ul className="divide-y divide-line" data-testid="other-sports">
          {shares.slice(0, 12).map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                {x.hasPage ? (
                  <Link to="/community/garmin/$activityId" params={{ activityId: x.id }} search={{ t: 'sport' }} className="truncate font-semibold hover:text-accent">
                    {x.name}
                  </Link>
                ) : (
                  <span className="truncate font-semibold">{x.name}</span>
                )}
                <div className="text-xs text-ink-faint">{timeAgo(x.startedAt, now)}</div>
              </div>
              {x.distanceM > 0 && (
                <span className="font-display tabular-nums">
                  {x.sport === 'swim' ? `${Math.round(units === 'imperial' ? x.distanceM / 0.9144 : x.distanceM).toLocaleString()} ${units === 'imperial' ? 'yd' : 'm'}` : `${formatLongDistance(x.distanceM, units)} ${distanceUnit(units)}`}
                </span>
              )}
              <span className="w-16 text-right font-display tabular-nums text-ink-dim">{formatDurationShort(x.movingS)}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

/** A friend's rides from the last five weeks, newest first; `onAll` opens the profile's Activities tab, with everything. */
export function RecentRides({ rides, onAll }: { rides: FeedActivity[]; onAll?: () => void }) {
  const units = useSettings((s) => s.units)
  const now = useNow()
  return (
    <Card>
      <CardHeader
        title="Recent rides"
        subtitle="The last five weeks"
        actions={
          onAll && (
            <Button size="sm" variant="ghost" onClick={onAll} data-testid="recent-see-all">
              See all activities
            </Button>
          )
        }
      />
      <CardBody>
        {rides.length === 0 ? (
          <p className="text-sm text-ink-dim">No shared rides in the last five weeks.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rides.slice(0, 12).map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  {a.kind === GARMIN_KIND && a.hasStreams ? (
                    <Link to="/community/garmin/$activityId" params={{ activityId: a.id }} className="truncate font-semibold hover:text-accent">
                      {a.name}
                    </Link>
                  ) : a.kind !== GARMIN_KIND && a.hasDetail ? (
                    <Link to="/community/ride/$activityId" params={{ activityId: a.id }} className="truncate font-semibold hover:text-accent">
                      {a.name}
                    </Link>
                  ) : (
                    <span className="truncate font-semibold">{a.name}</span>
                  )}
                  <div className="text-xs text-ink-faint">{timeAgo(a.startedAt, now)}</div>
                </div>
                <span className="font-display tabular-nums">
                  {formatLongDistance(a.distanceM, units)} {distanceUnit(units)}
                </span>
                <span className="w-16 text-right font-display tabular-nums text-ink-dim">{formatDurationShort(a.movingS)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  )
}
