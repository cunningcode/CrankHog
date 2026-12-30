import type { ReactNode } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { Plus } from 'lucide-react'
import type { RideSummary } from '@core/ride/types'
import type { OtherActivity } from '../../db/db'
import { useSettings } from '../../stores/settings'
import { cn } from '../../ui/cn'
import { MARK_NAME, type CalendarDay, type PlannedOnDay } from './calendar'
import { dayItems, type DayItem } from './day-items'
import type { DayMode } from './DayDialog'
import { DayItemCard } from './DayItemCard'
import type { WorkoutPreview } from './preview'
import type { PlannedStats } from './use-calendar-data'

/**
 * How a day is drawn. `line`: a day of a closed week in the month, a line a
 * session. `open`: a day of the month's open week, every session a card.
 * `sky`: a column of the week, every session a block as tall as it is long.
 */
export type DayVariant = 'line' | 'open' | 'sky'

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const MAX_LINES = 4
const ITEM = { line: 'line', open: 'card', sky: 'block' } as const

export interface DayCellProps {
  day: CalendarDay
  variant?: DayVariant
  planNames: ReadonlyMap<string, string>
  previews: ReadonlyMap<string, WorkoutPreview>
  /** Each planned entry's length and load, by entry id. */
  stats?: ReadonlyMap<string, PlannedStats>
  /** `sky`: the height of a session of this many seconds. */
  heightOf?: (seconds: number | null) => number
  onRide: (r: RideSummary) => void
  onPlanned: (p: PlannedOnDay) => void
  onActivity: (a: OtherActivity) => void
  onDay?: (day: CalendarDay, mode?: DayMode) => void
}

/** What a card's click does, and where a day's click goes: the same in the month and the week. */
export type CardHandlers = Pick<DayCellProps, 'planNames' | 'previews' | 'stats' | 'onRide' | 'onPlanned' | 'onActivity' | 'onDay'>

/**
 * One day: its rides, other sports and what is still planned, its events and
 * days off. A planned workout dropped on it moves here. A click on the day's
 * free space or its number opens it (`onDay`); the sessions open themselves.
 */
export function DayCell(props: DayCellProps) {
  const { day: d, variant = 'line', planNames, previews, stats, heightOf, onRide, onPlanned, onActivity, onDay } = props
  const { setNodeRef, isOver } = useDroppable({ id: d.key })
  const units = useSettings((s) => s.units)
  const items = dayItems(d, { units, previews, stats, planNames })
  const shown = variant === 'line' ? items.slice(0, items.length > MAX_LINES ? MAX_LINES - 1 : MAX_LINES) : items
  const open = (it: DayItem) => () => (it.kind === 'ride' ? onRide(it.ride) : it.kind === 'activity' ? onActivity(it.activity) : onPlanned(it.planned))

  const parts = [d.rides.length === 0 ? 'no rides' : `${d.rides.length} ride${d.rides.length === 1 ? '' : 's'}, ${Math.round(d.tss)} TSS`]
  if (d.activities.length > 0) parts.push(`${d.activities.length} other activit${d.activities.length === 1 ? 'y' : 'ies'}`)
  if (d.planned.length > 0) parts.push(`${d.planned.length} planned`)
  for (const mk of d.marks) parts.push(mk.kind === 'event' ? `event: ${mk.name ?? ''}` : MARK_NAME[mk.kind])

  const shell = {
    ref: setNodeRef,
    role: 'gridcell',
    'aria-label': `${DAY.format(d.date)}${d.isToday ? ' (today)' : ''}: ${parts.join(', ')}`,
    // a click on the day's free space picks a workout for it; the cards and buttons on it do their own thing
    onClick: onDay && ((e: React.MouseEvent) => !(e.target as Element).closest('button, a') && onDay(d)),
    'data-testid': d.rides.length > 0 ? 'calendar-ride-day' : undefined,
    'data-date': d.key,
    'data-past': d.isPast || undefined,
    'data-today': d.isToday || undefined,
  }
  const marks = d.marks.length > 0 && (
    <div className={cn('space-y-0.5', variant === 'line' && 'mb-0.5')}>
      {d.marks.map((mk) => (
        <button
          key={mk.id}
          type="button"
          onClick={() => onDay?.(d, 'mark')}
          title={mk.kind === 'event' ? mk.name : undefined}
          className={cn(
            'no-drag block w-full rounded-sm px-1.5 py-0.5 text-left text-xs font-semibold',
            variant === 'line' ? 'truncate' : 'break-words',
            mk.kind === 'event' ? 'bg-accent text-on-accent' : 'bg-panel-3 text-ink-dim',
          )}
          data-testid="calendar-mark"
          data-kind={mk.kind}
        >
          {mk.kind === 'event' ? `${mk.priority ?? 'A'} · ${mk.name ?? 'Event'}` : MARK_NAME[mk.kind]}
        </button>
      ))}
    </div>
  )
  const cards: ReactNode = shown.map((it) => <DayItemCard key={it.id} item={it} variant={ITEM[variant]} {...(heightOf ? { heightPx: heightOf(it.seconds) } : {})} onOpen={open(it)} />)

  if (variant === 'sky')
    return (
      <div
        {...shell}
        className={cn(
          'group flex gap-3 border-b border-line p-2 last:border-b-0 @5xl:flex-col-reverse @5xl:gap-0 @5xl:border-b-0 @5xl:p-0',
          isOver && 'outline-2 -outline-offset-2 outline-accent',
          onDay && 'cursor-pointer',
        )}
      >
        <div className="flex w-16 shrink-0 flex-col items-start @5xl:h-20 @5xl:w-full @5xl:items-center @5xl:border-t @5xl:border-line-strong @5xl:pt-2">
          <DayHead {...props} big />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 @5xl:justify-end @5xl:px-1.5 @5xl:pt-8">
          {marks}
          {cards}
        </div>
      </div>
    )

  return (
    <div
      {...shell}
      className={cn(
        'group min-w-0',
        variant === 'open' ? 'col-span-7 flex gap-3 px-2 py-2 md:col-span-1 md:block md:min-h-40 md:px-1.5' : 'min-h-16 px-0.5 py-1.5 md:min-h-24 md:px-1',
        !d.inMonth && variant === 'line' && 'opacity-50',
        isOver && 'rounded-md outline-2 -outline-offset-2 outline-accent',
        onDay && 'cursor-pointer',
      )}
    >
      <div className={cn('flex shrink-0 items-center', variant === 'open' ? 'w-16 md:mb-1.5 md:w-auto' : 'mb-1 justify-center md:justify-start')}>
        <DayHead {...props} />
      </div>
      <div className={cn('min-w-0 flex-1', variant === 'open' ? 'space-y-1.5' : 'space-y-px')}>
        {marks}
        {cards}
        {items.length > shown.length && <div className="px-1 text-center text-xs text-ink-faint md:text-left">+{items.length - shown.length} more</div>}
        {variant === 'open' && items.length === 0 && d.marks.length === 0 && <div className="py-1 text-xs text-ink-faint">{d.isPast ? 'Nothing done' : 'Rest'}</div>}
      </div>
    </div>
  )
}

/** The day's number, which opens it, and a plus beside it on hover. */
function DayHead({ day: d, variant, onDay, big = false }: DayCellProps & { big?: boolean }) {
  return (
    <>
      {variant !== 'line' && (
        <span className={cn('eyebrow text-ink-faint', big ? '' : 'mr-1.5 md:hidden')} aria-hidden>
          {WEEKDAY.format(d.date)}
        </span>
      )}
      <span className="relative flex items-center">
        <button
          type="button"
          onClick={() => onDay?.(d)}
          disabled={!onDay}
          className={cn(
            'grid place-items-center rounded-full font-display tabular',
            big ? 'h-10 min-w-10 px-1 text-2xl font-semibold' : 'size-7 text-sm font-semibold',
            d.isToday ? 'bg-accent text-on-accent' : d.isPast ? 'text-ink-faint' : 'text-ink',
            onDay && !d.isToday && 'hover:bg-panel-3',
          )}
          aria-label={`${DAY.format(d.date)}: add a workout, a session, an event or a day off`}
          data-testid="calendar-day-menu"
        >
          {d.day}
        </button>
        {onDay && (
          <button
            type="button"
            onClick={() => onDay(d)}
            className="no-drag absolute left-full ml-0.5 hidden size-6 place-items-center rounded-md text-ink-faint opacity-0 hover:bg-panel-3 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 md:grid"
            aria-label={`Add a workout on ${DAY.format(d.date)}`}
            title="Add a workout"
            data-testid="calendar-day-add"
          >
            <Plus className="size-4" />
          </button>
        )}
      </span>
    </>
  )
}
