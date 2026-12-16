import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from '@tanstack/react-router'
import { Flag, Route as RouteIcon } from 'lucide-react'
import type { Journey } from '@core/journeys/progress'
import { journeyStats, type JourneyStats } from '@core/journeys/totals'
import { distanceUnit, formatElevation, formatLongDistance, type UnitSystem } from '@core/units'
import { useCourseOutline } from '../../community/course-outline'
import { db } from '../../db/db'
import { useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { formatDate, formatDurationShort } from '../../ui/format'

// History → Journeys (Ray, December 2026): every journey with what it took, the ones under way first, then the
// finished ones newest first. The totals come from the journey's own rides (core/journeys/totals.ts).

export function JourneysTab() {
  const units = useSettings((s) => s.units)
  const data = useLiveQuery(async () => {
    const journeys = (await db().journeys.toArray()).filter((j) => j.rides.length > 0 || j.finishedAt === null)
    const ids = [...new Set(journeys.flatMap((j) => j.rides.map((r) => r.rideId)))]
    const rides = (await db().rides.bulkGet(ids)).filter((r) => r !== undefined)
    // one map of the rides for every journey
    const byId = new Map(rides.map((r) => [r.id, r]))
    return journeys.map((j) => ({ j, s: journeyStats(j, byId) }))
  }, [])
  if (!data) return null
  if (data.length === 0)
    return (
      <div className="rounded-2xl border border-dashed border-line p-10 text-center text-ink-faint" data-testid="journeys-empty">
        No journeys yet. Pick a grand journey or one of your routes under Where to? before a ride, or start one in{' '}
        <Link to="/settings" search={{ tab: 'journeys' }} className="text-accent underline underline-offset-2">
          Settings → Journeys
        </Link>
        , and every ride on it adds up here.
      </div>
    )
  const going = data.filter((d) => d.j.finishedAt === null).sort((a, b) => b.j.updatedAt - a.j.updatedAt)
  const done = data.filter((d) => d.j.finishedAt !== null).sort((a, b) => (b.j.finishedAt ?? 0) - (a.j.finishedAt ?? 0))
  return (
    <div className="space-y-6" data-testid="journey-list">
      {going.length > 0 && (
        <section>
          <h2 className="eyebrow mb-2 text-ink-faint">Under way</h2>
          <div className="grid gap-3">
            {going.map(({ j, s }) => (
              <JourneyCard key={j.id} j={j} s={s} units={units} />
            ))}
          </div>
        </section>
      )}
      {done.length > 0 && (
        <section>
          <h2 className="eyebrow mb-2 text-ink-faint">Finished</h2>
          <div className="grid gap-3">
            {done.map(({ j, s }) => (
              <JourneyCard key={j.id} j={j} s={s} units={units} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function JourneyCard({ j, s, units }: { j: Journey; s: JourneyStats; units: UnitSystem }) {
  const outline = useCourseOutline(j.courseId)
  const finished = j.finishedAt !== null
  const share = Math.min(1, j.progressM / Math.max(1, j.lengthM))
  const cut = outline ? Math.max(1, Math.round(share * (outline.length - 1))) : 0
  const pts = (xs: [number, number][]) => xs.map(([x, y]) => `${(6 + x * 52).toFixed(1)},${(6 + y * 52).toFixed(1)}`).join(' ')
  const dist = (m: number) => `${formatLongDistance(m, units, m < 100_000 ? 1 : 0)} ${distanceUnit(units)}`
  const when =
    s.firstAt === null
      ? 'Not ridden yet'
      : `${s.rides} ${s.rides === 1 ? 'ride' : 'rides'} over ${s.days} ${s.days === 1 ? 'day' : 'days'} · ${finished && j.finishedAt ? `${formatDate(s.firstAt)} to ${formatDate(j.finishedAt)}` : `since ${formatDate(s.firstAt)}`}`
  return (
    <Link
      to="/history/journey/$journeyId"
      params={{ journeyId: j.id }}
      className="block min-w-0 rounded-2xl border border-line bg-panel p-4 transition-colors hover:border-accent"
      data-testid="journey-card"
    >
      <div className="flex items-start gap-3">
        {outline ? (
          <svg viewBox="0 0 64 64" className="size-14 shrink-0" role="img" aria-label={`${j.name} route`}>
            <rect x={1} y={1} width={62} height={62} rx={8} className={cn('fill-panel-2', finished ? 'stroke-good' : 'stroke-line-strong')} strokeWidth={1.5} strokeDasharray={finished ? undefined : '3 3'} />
            <polyline points={pts(outline)} fill="none" className="stroke-line-strong" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={pts(outline.slice(0, cut + 1))} fill="none" stroke="var(--color-speed)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          </svg>
        ) : (
          <div className={cn('grid size-14 shrink-0 place-items-center rounded-lg border-[1.5px] bg-panel-2', finished ? 'border-good text-good' : 'border-dashed border-line-strong text-ink-faint')} aria-hidden>
            {finished ? <Flag className="size-6" /> : <RouteIcon className="size-6" />}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2">
            <h3 className="min-w-0 truncate font-display text-xl font-semibold">{j.name}</h3>
            {finished && <span className="shrink-0 rounded bg-good/15 px-1.5 py-px text-xs text-good">Finished</span>}
          </div>
          <div className="text-sm text-ink-dim">{when}</div>
          {!finished && (
            <div className="mt-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-panel-3" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
              </div>
              <div className="tabular mt-1 text-xs text-ink-dim">
                {dist(j.progressM)} of {dist(j.lengthM)} · {Math.round(share * 100)} %
              </div>
            </div>
          )}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
        <Stat label="Ride time" value={formatDurationShort(s.movingS)} />
        <Stat label="Distance" value={dist(s.distanceM)} />
        <Stat label="Climbing" value={s.climbM === null ? '—' : formatElevation(s.climbM, units)} />
        <Stat label="Work" value={`${s.kj.toLocaleString()} kJ`} />
        <Stat label="Avg power" value={s.avgPower === null ? '—' : `${s.avgPower} W`} />
        <Stat label="TSS" value={s.tss === null ? '—' : s.tss.toLocaleString()} />
      </dl>
      {s.ridesFound < s.rides && <p className="mt-2 text-xs text-ink-faint">{s.rides - s.ridesFound} of its rides aren’t in History any more: their distance counts, the rest doesn’t.</p>}
    </Link>
  )
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl bg-panel-2 px-2.5 py-2">
    <dt className="text-xs text-ink-dim">{label}</dt>
    <dd className="tabular truncate font-display text-lg font-semibold">{value}</dd>
  </div>
)
