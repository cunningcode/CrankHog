import type { ProjectedPmcRow } from '@core/metrics/pmc'
import type { VolumeTotals } from '@core/workout/volume'
import { cn } from '../../ui/cn'
import { formatDurationShort } from '../../ui/format'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { VolumeDetails } from './VolumePane'

const time = (s: number) => (s > 0 ? formatDurationShort(s) : '0m')

/**
 * The start of a month's week: which one it is, the hours done of those
 * planned, and its load. Pressed, the week opens into cards, and says more:
 * its sports, and fitness, fatigue and form at its end.
 */
export function WeekRail({ name, dates, v, fitness, open, onToggle }: { name: string; dates: string; v: VolumeTotals; fitness?: ProjectedPmcRow; open: boolean; onToggle: () => void }) {
  const planned = v.planned.durationS
  const done = v.completed.durationS
  const pct = planned > 0 ? Math.min(100, (done / planned) * 100) : done > 0 ? 100 : 0
  const nothing = v.planned.sessions === 0 && v.completed.sessions === 0
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className="space-y-1.5 px-3 py-2 text-xs" data-testid="week-volume">
      <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} the week of ${dates}`} className="no-drag group/rail flex w-full items-center gap-1 rounded-sm text-left">
        <span className={cn('eyebrow group-hover/rail:text-ink', open ? 'text-ink' : 'text-ink-faint')}>{name}</span>
        <Chevron className="size-3.5 text-ink-faint group-hover/rail:text-ink" aria-hidden />
      </button>
      {nothing ? (
        <div className="text-ink-faint">Nothing planned or done</div>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-2 md:block">
          <div className={cn('font-display font-semibold tabular', open ? 'text-2xl leading-tight' : 'text-lg leading-tight')}>{time(done > 0 || planned === 0 ? done : planned)}</div>
          <div className="text-ink-dim tabular">{planned > 0 ? (done > 0 ? `of ${time(planned)} planned` : 'planned') : 'done'}</div>
          {planned > 0 && (
            <div className="my-1.5 h-1 w-full rounded-full bg-panel-3" role="img" aria-label={`${time(done)} of ${time(planned)} planned`}>
              <div className={cn('h-1 rounded-full', done >= planned ? 'bg-good' : 'bg-accent')} style={{ width: `${pct}%` }} />
            </div>
          )}
          <div className="text-ink-dim tabular">
            {Math.round(v.completed.load > 0 || v.planned.load === 0 ? v.completed.load : v.planned.load)}
            {v.completed.load > 0 && v.planned.load > 0 && ` of ${Math.round(v.planned.load)}`} TSS
          </div>
        </div>
      )}
      {open && <VolumeDetails v={v} fitness={fitness} />}
    </div>
  )
}
