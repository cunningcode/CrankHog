import type { ProjectedPmcRow } from '@core/metrics/pmc'
import { addDays, type DateKey } from '@core/workout/schedule'
import type { VolumeTotals } from '@core/workout/volume'
import { cn } from '../../ui/cn'
import type { CalendarMonth, CalendarWeek } from './calendar'
import { DayCell, type CardHandlers } from './DayCell'
import { WeekRail } from './WeekRail'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const WEEK_OF = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const COLUMNS = 'grid grid-cols-7 md:grid-cols-[172px_repeat(7,minmax(0,1fr))]'

interface Props {
  month: CalendarMonth
  title: string
  cards: CardHandlers
  /** The Monday of the week that's open, or null with every week closed. */
  open: DateKey | null
  onOpen: (monday: DateKey | null) => void
  volume: (w: CalendarWeek) => VolumeTotals
  fitness: ReadonlyMap<DateKey, ProjectedPmcRow>
  /** A week's number in the plan under way, by its Monday. */
  weekNumber: (monday: DateKey) => number | null
}

/** The month: a row a week, its hours at the start. The open week shows whole cards; the rest say what each day has in a line. */
export function MonthView({ month: m, title, cards, open, onOpen, volume, fitness, weekNumber }: Props) {
  return (
    <div role="grid" aria-label={`Calendar for ${title}`}>
      <div className={COLUMNS} role="row">
        <div className="eyebrow hidden px-3 py-2 text-ink-faint md:block" role="columnheader">
          Week
        </div>
        {WEEKDAYS.map((d) => (
          <div key={d} className="eyebrow px-0.5 py-2 text-center text-ink-faint md:px-2.5 md:text-left" role="columnheader">
            {d}
          </div>
        ))}
      </div>
      {m.weeks.map((w) => {
        const isOpen = open === w.startKey
        const n = weekNumber(w.startKey)
        const dates = WEEK_OF.formatRange(w.days[0]!.date, w.days[6]!.date)
        return (
          <div key={w.startKey} className={cn(COLUMNS, 'border-t border-line', isOpen && 'bg-panel-2')} role="row" data-open={isOpen || undefined} data-week={w.startKey}>
            <div className="col-span-7 md:col-span-1" role="gridcell" aria-label={`Week of ${WEEK_OF.format(w.days[0]!.date)}`}>
              <WeekRail name={n === null ? dates : `Week ${n}`} dates={dates} v={volume(w)} fitness={fitness.get(addDays(w.startKey, 6))} open={isOpen} onToggle={() => onOpen(isOpen ? null : w.startKey)} />
            </div>
            {w.days.map((d) => (
              <DayCell key={d.key} day={d} variant={isOpen ? 'open' : 'line'} {...cards} />
            ))}
          </div>
        )
      })}
    </div>
  )
}
