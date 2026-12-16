import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { JourneyCourse } from '@core/journeys/course'
import { mapFrame } from '@core/journeys/map'
import { journeyHighlights, journeyStats, stretchName } from '@core/journeys/totals'
import { distanceUnit, formatElevation, formatLongDistance, formatSpeedKmh, speedUnit } from '@core/units'
import { db } from '../../db/db'
import { loadCourse } from '../../journeys/catalogue'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { PageHeader } from '../../ui/PageHeader'
import { cn } from '../../ui/cn'
import { formatDate, formatDurationShort } from '../../ui/format'

// One journey from start to wherever it's got (History → Journeys → a journey): the road with each ride's stretch in a
// colour of its own, the totals, the rides day by day and the highlights. Everything is read from the journey and its
// rides as History has them (core/journeys/totals.ts).

/** A ride's stretch on the map and its dot in the list share a colour, in turn. */
const RIDE_COLOURS = ['var(--color-cadence)', 'var(--color-power)', 'var(--color-speed)', 'var(--color-wbal)', 'var(--color-hr)']
const rideColour = (i: number) => RIDE_COLOURS[i % RIDE_COLOURS.length]!

export function JourneyPage() {
  const { journeyId } = useParams({ from: '/history/journey/$journeyId' })
  const units = useSettings((s) => s.units)
  const speedUnits = useSettings((s) => s.speedUnit)
  const navigate = useNavigate()
  const data = useLiveQuery(async () => {
    const j = await db().journeys.get(journeyId)
    if (!j) return { j: null, rides: [] }
    const rides = (await db().rides.bulkGet([...new Set(j.rides.map((r) => r.rideId))])).filter((r) => r !== undefined)
    return { j, rides }
  }, [journeyId])
  const [course, setCourse] = useState<JourneyCourse | null>(null)
  const courseId = data?.j?.courseId ?? null
  useEffect(() => {
    if (!courseId) return
    let live = true
    void loadCourse(courseId)
      .then((c) => live && setCourse(c))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [courseId])

  if (!data) return null
  const { j, rides } = data
  if (!j)
    return (
      <div className="mx-auto max-w-6xl px-4 pb-10 md:px-8">
        <PageHeader title="Journey not found" subtitle="It may have been deleted in Settings → Journeys." />
        <Button size="sm" variant="ghost" asChild>
          <Link to="/history" search={{ tab: 'journeys' }}>
            <ArrowLeft className="size-3.5" /> All journeys
          </Link>
        </Button>
      </div>
    )

  const s = journeyStats(j, rides)
  const h = journeyHighlights(j, rides, course?.milestones ?? [])
  const byId = new Map(rides.map((r) => [r.id, r]))
  const finished = j.finishedAt !== null
  const dist = (m: number) => `${formatLongDistance(m, units, m < 100_000 ? 1 : 0)} ${distanceUnit(units)}`
  const kmh = (v: number) => `${formatSpeedKmh(v, speedUnits) ?? '—'} ${speedUnit(speedUnits)}`
  // only the road the rides still in History covered, over their time
  const speed = s.movingS > 0 && s.foundDistanceM > 0 ? kmh((s.foundDistanceM / s.movingS) * 3.6) : null
  const W = 960
  const H = 260
  const frame = course ? mapFrame(course.route.points, 0, course.lengthM, W, H, 18) : null
  const dated = s.firstAt === null ? 'Not ridden yet' : finished && j.finishedAt ? `${formatDate(s.firstAt)} to ${formatDate(j.finishedAt)}` : `since ${formatDate(s.firstAt)}`

  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 md:px-8" data-testid="journey-page">
      <PageHeader
        title={j.name}
        subtitle={s.rides === 0 ? 'Not ridden yet' : `${s.rides} ${s.rides === 1 ? 'ride' : 'rides'} over ${s.days} ${s.days === 1 ? 'day' : 'days'} · ${dated}`}
        actions={
          <Button size="sm" variant="ghost" asChild>
            <Link to="/history" search={{ tab: 'journeys' }} data-testid="journey-back">
              <ArrowLeft className="size-3.5" /> All journeys
            </Link>
          </Button>
        }
      />
      <div className="mb-3 flex items-center gap-3">
        {finished ? (
          <span className="rounded bg-good/15 px-2 py-0.5 text-sm text-good">Finished</span>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="h-1.5 max-w-md flex-1 overflow-hidden rounded-full bg-panel-3" aria-hidden>
              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (100 * j.progressM) / Math.max(1, j.lengthM))}%` }} />
            </div>
            <span className="tabular shrink-0 text-sm text-ink-dim">
              {dist(j.progressM)} of {dist(j.lengthM)}
            </span>
          </div>
        )}
      </div>

      {frame && course && (
        <div className="mb-4 overflow-hidden rounded-2xl border border-line bg-panel-2">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${j.name}, each ride's stretch in its own colour`}>
            <polyline points={frame.path(0, course.lengthM)} fill="none" stroke="var(--color-line-strong)" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
            {j.rides.map((r, i) => (
              <polyline key={`${r.rideId}-${i}`} points={frame.path(r.fromM, r.toM)} fill="none" stroke={rideColour(i)} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {(() => {
              const a = course.route.points[0]!
              const b = course.route.points.at(-1)!
              const [x0, y0] = frame.project(a.lat, a.lon)
              const [x1, y1] = frame.project(b.lat, b.lon)
              return (
                <>
                  <circle cx={x0} cy={y0} r={6} fill="var(--color-panel)" stroke="var(--color-ink)" strokeWidth={2} />
                  <rect x={x1 - 6} y={y1 - 6} width={12} height={12} rx={2} fill="var(--color-ink)" stroke="var(--color-panel)" strokeWidth={2} />
                </>
              )
            })()}
            <text x={W - 6} y={H - 6} textAnchor="end" fontSize={10} fill="var(--color-ink-faint)">
              © OpenStreetMap contributors
            </text>
          </svg>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="journey-totals">
        <Tile label="Ride time" value={formatDurationShort(s.movingS)} sub={`moving, ${s.ridesFound} ${s.ridesFound === 1 ? 'ride' : 'rides'}`} />
        <Tile label="Distance" value={dist(s.distanceM)} sub={s.rides > 0 ? `${dist(s.distanceM / s.rides)} a ride` : undefined} />
        <Tile label="Climbing" value={s.climbM === null ? '—' : formatElevation(s.climbM, units)} sub={s.climbM !== null && s.climbM > 0 ? `Everest ${(s.climbM / 8849).toFixed(2)} times` : undefined} />
        <Tile label="Work" value={`${s.kj.toLocaleString()} kJ`} sub={s.kj > 0 ? `about ${s.kj.toLocaleString()} kcal` : undefined} />
        <Tile label="Average power" value={s.avgPower === null ? '—' : `${s.avgPower} W`} />
        <Tile label="Training load" value={s.tss === null ? '—' : `${s.tss.toLocaleString()} TSS`} sub={s.tss !== null && s.tssRides > 0 ? `${Math.round(s.tss / s.tssRides)} a ride` : undefined} />
        <Tile label="Average speed" value={speed ?? '—'} />
        <Tile label="Heart rate" value={s.avgHr === null ? '—' : `${s.avgHr} bpm`} sub={s.avgHr === null ? undefined : 'average'} />
      </dl>
      {s.ridesFound < s.rides && (
        <p className="mt-2 text-xs text-ink-faint">{s.rides - s.ridesFound} of its rides aren’t in History any more: their distance counts, the rest doesn’t.</p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <section>
          <h2 className="eyebrow mb-2 text-ink-faint">The rides</h2>
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full text-sm" data-testid="journey-rides">
              <thead className="eyebrow bg-panel-2 text-left text-ink-faint">
                <tr>
                  <th className="px-3 py-2 font-medium">Day</th>
                  <th className="px-3 py-2 font-medium">Stretch</th>
                  <th className="px-3 py-2 text-right font-medium">Distance</th>
                  <th className="px-3 py-2 text-right font-medium">Time</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Avg W</th>
                </tr>
              </thead>
              <tbody>
                {j.rides.map((r, i) => {
                  const ride = byId.get(r.rideId)
                  const from = course ? stretchName(course, r.fromM) : null
                  const to = course ? stretchName(course, r.toM) : null
                  return (
                    <tr
                      key={`${r.rideId}-${i}`}
                      className={cn('border-t border-line bg-panel', ride && 'cursor-pointer hover:bg-panel-2')}
                      onClick={ride ? () => void navigate({ to: '/history/$rideId', params: { rideId: ride.id }, search: { journey: j.id } }) : undefined}
                    >
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ background: rideColour(i) }} aria-hidden />
                        {i + 1} · {formatDate(r.at)}
                      </td>
                      <td className="px-3 py-2">{from && to && from !== to ? `${from} → ${to}` : (to ?? '—')}</td>
                      <td className="tabular px-3 py-2 text-right">{dist(Math.max(0, r.toM - r.fromM))}</td>
                      <td className="tabular px-3 py-2 text-right">{ride ? formatDurationShort(ride.movingS) : '—'}</td>
                      <td className="tabular hidden px-3 py-2 text-right sm:table-cell">{ride?.avgPower ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-ink-faint">Each ride opens its page in History.</p>
        </section>
        <section>
          <h2 className="eyebrow mb-2 text-ink-faint">Highlights</h2>
          <dl className="space-y-0 rounded-2xl border border-line bg-panel px-4 py-1 text-sm" data-testid="journey-highlights">
            <Line label="Longest ride" value={h.longest ? `Day ${h.longest.day} · ${dist(h.longest.m)}` : '—'} />
            <Line label="Most climbing" value={h.climbiest ? `Day ${h.climbiest.day} · ${formatElevation(h.climbiest.m, units)}` : '—'} />
            <Line label="Fastest ride" value={h.fastest ? `Day ${h.fastest.day} · ${kmh(h.fastest.kmh)}` : '—'} />
            {/* the road's places come from its course: while it loads, or for a route no longer saved, they're unknown */}
            <Line label="Places passed" value={course ? String(h.places) : '—'} />
            <Line label="Summits" value={course ? String(h.summits) : '—'} />
            <Line label="Borders crossed" value={!course ? '—' : h.borders.length ? h.borders.join(', ') : 'None yet'} />
          </dl>
        </section>
      </div>
    </div>
  )
}

const Tile = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="rounded-xl border border-line bg-panel px-3 py-2.5">
    <dt className="text-xs text-ink-dim">{label}</dt>
    <dd className="tabular truncate font-display text-2xl font-semibold">{value}</dd>
    {sub && <dd className="truncate text-xs text-ink-faint">{sub}</dd>}
  </div>
)

const Line = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-3 border-b border-dashed border-line py-2 last:border-b-0">
    <dt className="text-ink-dim">{label}</dt>
    <dd className="text-right font-semibold">{value}</dd>
  </div>
)
