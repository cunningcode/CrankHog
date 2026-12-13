import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useSearch } from '@tanstack/react-router'
import { Play } from 'lucide-react'
import {
  bigClimb,
  bigDistance,
  bigHours,
  climbComparison,
  DAY_NAMES,
  distanceComparison,
  groupThousands,
  hourLabel,
  MONTH_NAMES,
  timeComparison,
  workComparison,
  type WrappedSummary,
} from '@core/community/wrapped'
import type { UnitSystem } from '@core/units'
import { awardsEarnedIn, loadWrapped, wrappedYear } from '../../community/wrapped-data'
import { useCommunity } from '../../community/runtime'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { formatDate, formatDurationShort } from '../../ui/format'
import { PageHeader } from '../../ui/PageHeader'
import { Segmented } from '../../ui/Segmented'
import { WrappedHogbucks } from '../hogbucks/WrappedHogbucks'
import { useWrappedRides, WRAPPED_RIDES_OPTIONS } from './wrapped-rides'

const POWER_LABEL: Record<number, string> = { 5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min' }

/** `?year=2025` as a year, or null. */
function parseYear(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null
}

/**
 * CrankHog Wrapped: the rider's year in review, one fact to a card. Nothing
 * here moves, so there's nothing for Reduce Motion to stop.
 */
export function WrappedPage() {
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const [now] = useState(() => Date.now())
  const year = parseYear(search.year) ?? wrappedYear(now) ?? new Date(now).getFullYear()
  const units = useSettings((s) => s.units)
  const [which, setWhich] = useWrappedRides()
  // every ride, and CrankHog's alone: the switch shows only when they differ (rides from intervals.icu or imported files)
  const both = useLiveQuery(async () => {
    const awards = await awardsEarnedIn(year).catch(() => 0)
    const [all, own] = await Promise.all([loadWrapped(year, awards), loadWrapped(year, awards, { rides: 'crankhog' })])
    return { all, own: own.rides !== all.rides ? own : null }
  }, [year])
  const summary = both && (both.own && which === 'crankhog' ? both.own : both.all)

  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 md:px-8" data-testid="wrapped-page">
      <PageHeader
        title={`Your ${year} in review`}
        subtitle="Every number here is from your own rides. Simulated ones don’t count."
        actions={both?.own && <Segmented value={which} onChange={setWhich} options={WRAPPED_RIDES_OPTIONS} ariaLabel="Rides counted" />}
      />
      {!summary ? <p className="text-sm text-ink-dim">Adding up your year…</p> : summary.rides === 0 ? <EmptyYear year={year} /> : <Cards w={summary} units={units} />}
    </div>
  )
}

function EmptyYear({ year }: { year: number }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center" data-testid="wrapped-empty">
      <div className="font-display text-xl font-bold">No rides in {year}</div>
      <p className="mx-auto mt-2 max-w-md text-sm text-ink-dim">Your year in review fills in as you ride: distance, climbing, best powers, your longest streak and the rest.</p>
      <Button asChild variant="primary" size="sm" className="mt-4">
        <Link to="/ride">
          <Play className="size-4 fill-current" /> Start riding
        </Link>
      </Button>
    </div>
  )
}

function Cards({ w, units }: { w: WrappedSummary; units: UnitSystem }) {
  // the year's Hogbucks, from the database (signed in, in a build with a cloud project)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const dist = bigDistance(w.distanceM, units)
  const climb = bigClimb(w.climbM, units)
  const ftpDelta = w.ftp.from !== null && w.ftp.to !== null ? w.ftp.to - w.ftp.from : null
  const sports = (
    [
      ['Run', w.otherSports.run],
      ['Swim', w.otherSports.swim],
      ['Other', w.otherSports.other],
    ] as const
  ).filter(([, h]) => h > 0)

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Fact label="Distance" className="md:col-span-2" testId="wrapped-distance">
        <Big value={dist.value} unit={dist.unit} size="hero" />
        <Line>{distanceComparison(w.distanceM, units)}</Line>
        <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
          <Mini label="Rides" value={groupThousands(w.rides)} />
          {w.activeDays !== undefined && <Mini label="Days ridden" value={groupThousands(w.activeDays)} />}
          <Mini label="Average ride" value={formatDurationShort(w.movingS / w.rides)} />
        </dl>
      </Fact>

      <Fact label="Time on the bike" title="Time well spent, probably">
        <Big value={bigHours(w.movingS)} unit="h" />
        <Line>{timeComparison(w.movingS) ?? `Across ${w.rides} ride${w.rides === 1 ? '' : 's'}.`}</Line>
      </Fact>

      {w.climbM > 0 && (
        <Fact label="Climbing">
          <Big value={climb.value} unit={climb.unit} />
          <Line>{climbComparison(w.climbM, units)}</Line>
        </Fact>
      )}

      {w.kj > 0 && (
        <Fact label="Work">
          <Big value={groupThousands(w.kj)} unit="kJ" />
          <Line>{workComparison(w.kj)}</Line>
          <p className="mt-2 text-xs text-ink-faint">On a bike, a kJ of work costs you about a kcal.</p>
        </Fact>
      )}

      {w.topMonth && (
        <Fact label="Top month">
          <div className="mt-2 font-display text-4xl font-bold leading-none md:text-5xl">{MONTH_NAMES[w.topMonth.month]}</div>
          <Line>
            {bigDistance(w.topMonth.distanceM, units).value} {dist.unit}, your most in any month.
          </Line>
          {w.monthDistanceM && <MonthBars months={w.monthDistanceM} top={w.topMonth.month} units={units} />}
        </Fact>
      )}

      {w.longest && (
        <Fact label="Longest ride">
          <div className="mt-2 font-display text-2xl font-bold leading-tight">{w.longest.name}</div>
          <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
            <Mini label="Distance" value={`${bigDistance(w.longest.distanceM, units).value} ${dist.unit}`} />
            <Mini label="Time" value={formatDurationShort(w.longest.movingS)} />
          </dl>
          <p className="mt-3 text-xs text-ink-faint">{formatDate(w.longest.at)}</p>
        </Fact>
      )}

      {w.biggestClimb && (
        <Fact label="Biggest climb">
          <Big value={bigClimb(w.biggestClimb.climbM, units).value} unit={climb.unit} />
          <Line>In one ride: {w.biggestClimb.name}.</Line>
          <p className="mt-2 text-xs text-ink-faint">{formatDate(w.biggestClimb.at)}</p>
        </Fact>
      )}

      {w.bestPower.length > 0 && (
        <Fact label="Best power" className={w.bestPower.length > 2 ? 'md:col-span-2' : undefined}>
          <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {w.bestPower.map((p) => (
              <div key={p.s}>
                <dt className="eyebrow text-ink-faint">{POWER_LABEL[p.s] ?? `${p.s} s`}</dt>
                <dd className="mt-1 flex items-baseline gap-1.5">
                  <span className="tabular font-display text-4xl font-bold leading-none">{p.w}</span>
                  <span className="text-sm font-medium text-ink-dim">W</span>
                </dd>
              </div>
            ))}
          </dl>
        </Fact>
      )}

      {w.ftp.to !== null && (
        <Fact label="FTP" title={ftpDelta !== null && ftpDelta > 0 ? 'Stronger than you started' : undefined}>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular font-display text-5xl font-bold leading-none md:text-6xl">{w.ftp.from !== null && w.ftp.from !== w.ftp.to ? `${w.ftp.from} → ${w.ftp.to}` : w.ftp.to}</span>
            <span className="text-lg font-medium text-ink-dim">W</span>
          </div>
          <Line>
            {ftpDelta === null || ftpDelta === 0 ? `${w.ftp.to} W all year.` : ftpDelta > 0 ? `Up ${ftpDelta} W over the year.` : `Down ${-ftpDelta} W over the year.`}
          </Line>
        </Fact>
      )}

      <Fact label="Longest streak" title="Showing up">
        <Big value={String(w.streakDays)} unit={w.streakDays === 1 ? 'day' : 'days in a row'} />
        <Line>{w.streakDays === 1 ? 'No two days in a row this year.' : 'Your longest run of days with a ride.'}</Line>
      </Fact>

      {w.favouriteDay !== null && w.favouriteHour !== null && (
        <Fact label="Your habits">
          <dl className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <dt className="eyebrow text-ink-faint">Favourite day</dt>
              <dd className="mt-1 font-display text-3xl font-bold leading-tight">{DAY_NAMES[w.favouriteDay]}</dd>
            </div>
            <div>
              <dt className="eyebrow text-ink-faint">Favourite hour</dt>
              <dd className="tabular mt-1 font-display text-3xl font-bold leading-tight">{hourLabel(w.favouriteHour)}</dd>
            </div>
          </dl>
          <Line>The day you rode most, and the hour your rides most often started.</Line>
        </Fact>
      )}

      {w.journeysFinished.length > 0 && (
        <Fact label="Journeys finished">
          <Big value={String(w.journeysFinished.length)} unit={w.journeysFinished.length === 1 ? 'journey' : 'journeys'} />
          <ul className="mt-3 space-y-1 text-sm text-ink-dim">
            {w.journeysFinished.map((name, i) => (
              <li key={`${name}-${i}`}>{name}</li>
            ))}
          </ul>
        </Fact>
      )}

      {w.awards > 0 && (
        <Fact label="Awards">
          <Big value={String(w.awards)} unit={w.awards === 1 ? 'award' : 'awards'} />
          <Line>Earned this year.</Line>
        </Fact>
      )}

      {w.coach && (
        <Fact label="Coach">
          <div className="mt-2 font-display text-3xl font-bold leading-tight">{w.coach}</div>
          <Line>The voice in your ear.</Line>
        </Fact>
      )}

      {sports.length > 0 && (
        <Fact label="Off the bike">
          <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
            {sports.map(([label, h]) => (
              <Mini key={label} label={label} value={`${h} h`} />
            ))}
          </dl>
          <Line>Runs, swims and everything else you logged.</Line>
        </Fact>
      )}

      <WrappedHogbucks userId={me} year={w.year} />
    </div>
  )
}

/** One fact, one card. */
function Fact({ label, title, className, testId, children }: { label: string; title?: string; className?: string; testId?: string; children: ReactNode }) {
  return (
    <section className={cn('rounded-2xl border border-line bg-panel px-5 py-5 md:px-6 md:py-6', className)} aria-label={label} data-testid={testId}>
      <div className="eyebrow text-ink-faint">{label}</div>
      {title && <h2 className="mt-1 font-display text-lg font-semibold">{title}</h2>}
      {children}
    </section>
  )
}

function Big({ value, unit, size = 'md' }: { value: string; unit: string; size?: 'md' | 'hero' }) {
  return (
    <div className="mt-2 flex items-baseline gap-2">
      <span className={cn('tabular font-display font-bold leading-none tracking-tight', size === 'hero' ? 'text-7xl md:text-8xl' : 'text-5xl md:text-6xl')}>{value}</span>
      <span className={cn('font-medium text-ink-dim', size === 'hero' ? 'text-2xl' : 'text-lg')}>{unit}</span>
    </div>
  )
}

function Line({ children }: { children: ReactNode }) {
  return children ? <p className="mt-3 text-sm text-ink-dim">{children}</p> : null
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="eyebrow text-ink-faint">{label}</dt>
      <dd className="tabular mt-0.5 font-display text-2xl font-bold">{value}</dd>
    </div>
  )
}

/** Distance by month, the top one picked out (and named in the card, so the shade isn't the only sign). */
function MonthBars({ months, top, units }: { months: readonly number[]; top: number; units: UnitSystem }) {
  const max = Math.max(...months, 1)
  const unit = bigDistance(0, units).unit
  return (
    <div className="mt-4" role="img" aria-label={`Distance by month: ${months.map((m, i) => `${MONTH_NAMES[i]} ${bigDistance(m, units).value} ${unit}`).join(', ')}`}>
      <div className="flex h-16 items-end gap-1">
        {months.map((m, i) => (
          <div key={i} className={cn('flex-1 rounded-sm', i === top ? 'bg-ink-dim' : 'bg-panel-3')} style={{ height: `${Math.max(m > 0 ? 6 : 2, (m / max) * 100)}%` }} />
        ))}
      </div>
      <div className="mt-1 flex gap-1" aria-hidden>
        {MONTH_NAMES.map((name, i) => (
          <span key={name} className={cn('flex-1 text-center text-[10px]', i === top ? 'font-semibold text-ink' : 'text-ink-faint')}>
            {name[0]}
          </span>
        ))}
      </div>
    </div>
  )
}
