import type { ReactNode } from 'react'
import { bigClimb, bigDistance, bigHours, groupThousands, MONTH_NAMES, type WrappedSummary } from '@core/community/wrapped'
import { useSettings } from '../../stores/settings'
import { formatDurationShort } from '../../ui/format'
import { Segmented } from '../../ui/Segmented'
import { WrappedHogbucksRow } from '../hogbucks/WrappedHogbucks'
import { useWrappedRides, WRAPPED_RIDES_OPTIONS } from './wrapped-rides'

/**
 * A rider's year in review, for their profile (`mine`: your own, "Your 2026"): the headline numbers, in your units.
 * `own` is the same year counting only rides ridden in CrankHog; given, a switch flips between it and every ride
 * (imported files and rides synced from intervals.icu, outdoors or in another app). Given the rider's `userId`, it
 * carries their Hogbucks for the year too (a friend's only while they show their meter).
 */
export function WrappedCard({ summary, own = null, name, mine = false, userId }: { summary: WrappedSummary; own?: WrappedSummary | null; name: string; mine?: boolean; userId?: string }) {
  const units = useSettings((s) => s.units)
  const [which, setWhich] = useWrappedRides()
  const shown = own && which === 'crankhog' ? own : summary
  const year = shown.year
  const heading = mine ? `Your ${year}` : `${name}’s ${year}`
  const head = (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div>
        <div className="eyebrow text-ink-faint">Year in review</div>
        <h2 className="mt-1 font-display text-lg font-semibold">{heading}</h2>
      </div>
      {own && (
        <Segmented
          value={which}
          onChange={setWhich}
          options={WRAPPED_RIDES_OPTIONS}
          ariaLabel="Rides counted"
        />
      )}
    </div>
  )
  if (shown.rides === 0) {
    return (
      <section className="rounded-2xl border border-line bg-panel px-5 py-4" aria-label={heading} data-testid="wrapped-card">
        {head}
        <p className="mt-2 text-sm text-ink-dim">No rides in {year} yet.</p>
      </section>
    )
  }

  const dist = bigDistance(shown.distanceM, units)
  const climb = bigClimb(shown.climbM, units)
  const best20 = shown.bestPower?.find((p) => p.s === 1200)?.w ?? null
  const longest = shown.longest
  return (
    <section className="rounded-2xl border border-line bg-panel px-5 py-4" aria-label={heading} data-testid="wrapped-card">
      {head}
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <Num label="Distance" value={dist.value} unit={dist.unit} />
        <Num label="Time" value={bigHours(shown.movingS)} unit="h" />
        <Num label="Climbing" value={climb.value} unit={climb.unit} />
        <Num label="Rides" value={groupThousands(shown.rides)} />
      </dl>
      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-line pt-3 text-sm sm:grid-cols-3">
        {shown.topMonth && (
          <Fact label="Top month">
            {MONTH_NAMES[shown.topMonth.month]}, <span className="tabular">{bigDistance(shown.topMonth.distanceM, units).value}</span> {dist.unit}
          </Fact>
        )}
        {longest && (
          <Fact label="Longest ride">
            <span className="tabular">{bigDistance(longest.distanceM, units).value}</span> {dist.unit} in <span className="tabular">{formatDurationShort(longest.movingS)}</span>
          </Fact>
        )}
        {best20 !== null && (
          <Fact label="Best 20 minutes">
            <span className="tabular">{best20}</span> W
          </Fact>
        )}
      </dl>
      {userId && <WrappedHogbucksRow userId={userId} year={year} mine={mine} />}
    </section>
  )
}

function Num({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div>
      <dt className="eyebrow text-ink-faint">{label}</dt>
      <dd className="tabular mt-0.5 font-display text-2xl font-bold">
        {value}
        {unit && <span className="ml-1 text-sm font-medium text-ink-dim">{unit}</span>}
      </dd>
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow text-ink-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-ink">{children}</dd>
    </div>
  )
}
