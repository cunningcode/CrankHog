import type { ProjectedPmcRow } from '@core/metrics/pmc'
import { formatSportDistance } from '@core/sport/format'
import { SPORT_GROUP_LABEL } from '@core/sport/group'
import type { UnitSystem } from '@core/units'
import { sportsIn, type SportVolume, type VolumeTotals } from '@core/workout/volume'
import { useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { formatDurationShort } from '../../ui/format'
import { SportIcon } from './SportIcon'

/** Completed against planned, as a bar: green when the planned volume is met. */
function Bar({ done, planned, label }: { done: number; planned: number; label: string }) {
  const pct = planned > 0 ? Math.min(100, (done / planned) * 100) : done > 0 ? 100 : 0
  return (
    <div className="h-1.5 rounded-full bg-panel-3" role="img" aria-label={label}>
      <div className={cn('h-1.5 rounded-full', planned > 0 && done >= planned ? 'bg-good' : 'bg-accent')} style={{ width: `${pct}%` }} />
    </div>
  )
}

const time = (s: number) => (s > 0 ? formatDurationShort(s) : '0m')
const load = (v: number) => String(Math.round(v))
/** "45 min", never "45m", next to a swim's "1,800 m". */
const swimTime = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : formatDurationShort(s))
/** A swim side in distance, plus the time of swims with no distance: "1,800 m + 45 min". */
const swimSide = (s: SportVolume, units: UnitSystem) =>
  [s.distanceM > 0 || s.timeOnlyS === 0 ? formatSportDistance(s.distanceM, 'swim', units) : null, s.timeOnlyS > 0 ? swimTime(s.timeOnlyS) : null].filter(Boolean).join(' + ')

/**
 * Ride, Run, Swim and Other, one line each for the sports with anything
 * planned or done: time done against time planned, and the distance done.
 * A swim is counted in distance instead, since swims are often planned with
 * no time, and a swim with no distance adds its time: "1,800 m + 45 min".
 */
function SportRows({ v, narrow = false }: { v: VolumeTotals; narrow?: boolean }) {
  const units = useSettings((s) => s.units)
  const sports = sportsIn(v)
  if (sports.length === 0) return null
  return (
    <ul className="space-y-0.5" data-testid="sport-volume">
      {sports.map((g) => {
        const done = v.completed.bySport[g]
        const planned = v.planned.bySport[g]
        return (
          <li key={g} className={cn('gap-1.5', narrow ? 'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-y-0 py-0.5' : 'flex items-center')} data-sport={g}>
            <SportIcon sport={g} className="size-3 shrink-0 text-ink-dim" aria-hidden />
            <span className={narrow ? 'sr-only' : 'w-10 shrink-0 text-ink-dim'}>{SPORT_GROUP_LABEL[g]}</span>
            {g === 'swim' ? (
              <>
                <span className="tabular">
                  {swimSide(done, units)}
                  {planned.sessions > 0 && <span className="text-ink-faint"> / {swimSide(planned, units)}</span>}
                </span>
                {done.distanceM > 0 && done.durationS > 0 && <span className={cn('tabular text-ink-faint', narrow ? 'col-start-2' : 'ml-auto')}>{swimTime(done.durationS)}</span>}
              </>
            ) : (
              <>
                <span className="tabular">
                  {time(done.durationS)}
                  {planned.sessions > 0 && <span className="text-ink-faint"> / {time(planned.durationS)}</span>}
                </span>
                {done.distanceM > 0 && g !== 'other' && <span className={cn('tabular text-ink-faint', narrow ? 'col-start-2' : 'ml-auto')}>{formatSportDistance(done.distanceM, g, units)}</span>}
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Fitness (CTL), fatigue (ATL) and form (TSB) at the end of the week; dashed when projected from planned workouts. */
function Fitness({ row }: { row: ProjectedPmcRow }) {
  const sign = (n: number) => (Math.round(n) > 0 ? `+${Math.round(n)}` : String(Math.round(n)))
  return (
    <div
      className={cn('mt-1 flex flex-wrap justify-between gap-x-2 rounded-md px-1.5 py-1 tabular', row.projected ? 'border border-dashed border-line-strong text-ink-dim' : 'bg-panel-2')}
      title={`${row.projected ? 'Projected from your planned workouts. ' : ''}Fitness (CTL) is your 6-week load, fatigue (ATL) your last week's, and form (TSB) the difference: below -20 is a lot of fatigue, above +5 fresh.`}
      data-testid="week-fitness"
      data-projected={row.projected || undefined}
    >
      <span>
        <span className="eyebrow text-ink-faint">Fitness</span> {Math.round(row.ctl)}
      </span>
      <span>
        <span className="eyebrow text-ink-faint">Fatigue</span> {Math.round(row.atl)}
      </span>
      <span>
        <span className="eyebrow text-ink-faint">Form</span> {sign(row.tsb)}
      </span>
    </div>
  )
}

/** What an open week adds: its sports, how many sessions are done, then fitness and form. */
export function VolumeDetails({ v, fitness }: { v: VolumeTotals; fitness?: ProjectedPmcRow }) {
  return (
    <>
      <SportRows v={v} narrow />
      <div className="text-ink-dim">
        {v.completed.sessions} done · {v.planned.sessions} planned
      </div>
      {v.compliance !== null && <div className="tabular text-ink-dim">{Math.round(v.compliance * 100)} % on plan</div>}
      {fitness && <Fitness row={fitness} />}
    </>
  )
}

/** The month's or the week's totals, under it; a week adds fitness and form at its end. */
export function PeriodVolume({ v, fitness, testId = 'month-volume' }: { v: VolumeTotals; fitness?: ProjectedPmcRow; testId?: string }) {
  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="eyebrow text-ink-faint">Planned</div>
          <div className="font-display text-lg font-semibold tabular">{time(v.planned.durationS)}</div>
          <div className="text-xs text-ink-dim tabular">
            {load(v.planned.load)} TSS · {v.planned.sessions} session{v.planned.sessions === 1 ? '' : 's'}
          </div>
        </div>
        <div>
          <div className="eyebrow text-ink-faint">Done</div>
          <div className="font-display text-lg font-semibold tabular">{time(v.completed.durationS)}</div>
          <div className="text-xs text-ink-dim tabular">
            {load(v.completed.load)} TSS · {v.completed.sessions} session{v.completed.sessions === 1 ? '' : 's'}
          </div>
        </div>
      </div>
      <Bar done={v.completed.durationS} planned={v.planned.durationS} label={`${time(v.completed.durationS)} of ${time(v.planned.durationS)} planned`} />
      <div className="text-xs">
        <SportRows v={v} />
      </div>
      {v.compliance !== null && <div className="text-xs text-ink-dim">{Math.round(v.compliance * 100)} % of planned sessions done so far</div>}
      {fitness && (
        <div className="text-xs">
          <Fitness row={fitness} />
        </div>
      )}
    </div>
  )
}
