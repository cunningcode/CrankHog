import { useDraggable, useDroppable } from '@dnd-kit/core'
import { Bike, CircleCheck, FlaskConical, Gauge, Mountain, Plus } from 'lucide-react'
import type { RideSummary } from '@core/ride/types'
import { formatSportDistance } from '@core/sport/format'
import { activityGroup } from '@core/sport/group'
import { activityLoad } from '@core/sport/load'
import { garminCredit } from '@core/sport/garmin-activity'
import { entrySport, isBikeWorkout } from '@core/workout/schedule'
import type { OtherActivity } from '../../db/db'
import { useSettings } from '../../stores/settings'
import { WorkoutThumb } from '../../charts/WorkoutThumb'
import { cn } from '../../ui/cn'
import { formatDurationShort } from '../../ui/format'
import { sportIcon } from './sport'
import { SportIcon } from './SportIcon'
import { MARK_NAME, type CalendarDay, type PlannedOnDay } from './calendar'
import type { DayMode } from './DayDialog'
import { hoursMinutes, type WorkoutPreview } from './preview'
import type { PlannedStats } from './use-calendar-data'

/**
 * How a day is drawn. In the month grid, three cards with their names cut
 * short. In a week, every card in full, with its time, distance and load.
 */
export type DayVariant = 'month' | 'week'

const KIND_ICON = { free: Bike, workout: Gauge, route: Mountain, 'ftp-test': FlaskConical } as const
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const MAX_CHIPS = 3
const PLANNED_CHIP: Record<PlannedOnDay['status'], string> = {
  planned: 'border-dashed border-line-strong text-ink-dim',
  today: 'border-accent bg-accent/10 text-ink',
  missed: 'border-bad/60 bg-bad/10 text-bad',
}
/** A card's box, text and name: small and cut short in the month, roomier and wrapped in a week. */
const CARD: Record<DayVariant, string> = {
  month: 'px-1.5 py-1 text-[11px] leading-tight',
  week: 'px-2 py-1.5 text-[13px] leading-snug',
}
const NAME: Record<DayVariant, string> = { month: 'truncate', week: 'break-words' }
const ICON: Record<DayVariant, string> = { month: 'size-3', week: 'mt-0.5 size-3.5' }

export interface DayCellProps {
  day: CalendarDay
  variant?: DayVariant
  planNames: ReadonlyMap<string, string>
  previews: ReadonlyMap<string, WorkoutPreview>
  /** Each planned entry's length and load, by entry id: the week shows the load. */
  stats?: ReadonlyMap<string, PlannedStats>
  onRide: (r: RideSummary) => void
  onPlanned: (p: PlannedOnDay) => void
  onActivity: (a: OtherActivity) => void
  onDay?: (day: CalendarDay, mode?: DayMode) => void
}

/**
 * One day: its rides, other sports and what is still planned, its events and
 * days off. A planned workout dropped on it moves here. A click on the day's
 * free space or its number opens it (`onDay`); the cards open themselves.
 */
export function DayCell({ day: d, variant = 'month', planNames, previews, stats, onRide, onPlanned, onActivity, onDay }: DayCellProps) {
  const { setNodeRef, isOver } = useDroppable({ id: d.key })
  const units = useSettings((s) => s.units)
  const week = variant === 'week'
  const plannedRides = new Set(d.plannedRideIds)
  const plannedActivities = new Set(d.plannedActivityIds)
  const items = d.rides.length + d.activities.length + d.planned.length
  // rides first, then other sports, then what is still planned; a week shows them all
  const max = week ? Infinity : MAX_CHIPS
  const rides = d.rides.slice(0, max)
  const activities = d.activities.slice(0, Math.max(0, max - rides.length))
  const planned = d.planned.slice(0, Math.max(0, max - rides.length - activities.length))
  const parts = [d.rides.length === 0 ? 'no rides' : `${d.rides.length} ride${d.rides.length === 1 ? '' : 's'}, ${Math.round(d.tss)} TSS`]
  if (d.activities.length > 0) parts.push(`${d.activities.length} other activit${d.activities.length === 1 ? 'y' : 'ies'}`)
  if (d.planned.length > 0) parts.push(`${d.planned.length} planned`)
  for (const mk of d.marks) parts.push(mk.kind === 'event' ? `event: ${mk.name ?? ''}` : MARK_NAME[mk.kind])
  return (
    <div
      ref={setNodeRef}
      role="gridcell"
      aria-label={`${DAY.format(d.date)}${d.isToday ? ' (today)' : ''}: ${parts.join(', ')}`}
      className={cn(
        'group border-b border-line',
        // a week: a row each on narrow screens, seven tall columns once there is room
        week ? 'min-h-16 p-2 @5xl:min-h-80 @5xl:border-b-0 @5xl:border-r @5xl:last:border-r-0' : 'min-h-28 border-r p-1.5',
        d.isPast && d.inMonth && 'bg-panel-2/70',
        !d.inMonth && 'opacity-45',
        d.isToday && 'bg-accent/5 ring-2 ring-inset ring-accent',
        isOver && 'outline-2 -outline-offset-2 outline-accent',
        onDay && 'cursor-pointer',
      )}
      // a click on the day's free space picks a workout for it; the chips and buttons on it do their own thing
      onClick={onDay && ((e) => !(e.target as Element).closest('button, a') && onDay(d))}
      data-testid={d.rides.length > 0 ? 'calendar-ride-day' : undefined}
      data-date={d.key}
      data-past={d.isPast || undefined}
      data-today={d.isToday || undefined}
    >
      <div className={cn('flex items-center justify-between', week ? 'mb-1.5' : 'mb-1')}>
        <span className="flex items-center gap-0.5">
          {week && (
            <span className="eyebrow mr-1 text-ink-faint" aria-hidden>
              {WEEKDAY.format(d.date)}
            </span>
          )}
          <button
            type="button"
            onClick={() => onDay?.(d)}
            disabled={!onDay}
            className={cn(
              'grid place-items-center rounded-full tabular',
              week ? 'size-8 font-display text-base font-semibold' : 'size-6 text-xs',
              d.isToday ? 'bg-accent font-bold text-on-accent' : d.isPast ? 'text-ink-faint' : 'text-ink-dim',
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
              className="no-drag hidden size-5 place-items-center rounded text-ink-faint opacity-0 hover:bg-panel-3 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 md:grid"
              aria-label={`Add a workout on ${DAY.format(d.date)}`}
              title="Add a workout"
              data-testid="calendar-day-add"
            >
              <Plus className="size-3.5" />
            </button>
          )}
        </span>
        {d.tss > 0 && <span className={cn('tabular text-ink-faint', week ? 'font-display text-xs' : 'text-[10px]')}>{Math.round(d.tss)} TSS</span>}
      </div>
      {d.marks.length > 0 && (
        <div className="mb-1 space-y-0.5">
          {d.marks.map((mk) => (
            <button
              key={mk.id}
              type="button"
              onClick={() => onDay?.(d, 'mark')}
              className={cn(
                'no-drag block w-full rounded px-1.5 py-0.5 text-left font-semibold',
                week ? 'break-words text-xs' : 'truncate text-[10px]',
                mk.kind === 'event' ? 'bg-accent text-on-accent' : 'bg-panel-3 text-ink-dim',
              )}
              data-testid="calendar-mark"
              data-kind={mk.kind}
            >
              {mk.kind === 'event' ? `${mk.priority ?? 'A'} · ${mk.name ?? 'Event'}` : MARK_NAME[mk.kind]}
            </button>
          ))}
        </div>
      )}
      <div className={week ? 'grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-1.5 @5xl:grid-cols-1' : 'space-y-1'}>
        {rides.map((r) => {
          const asPlanned = plannedRides.has(r.id)
          const Icon = asPlanned ? CircleCheck : KIND_ICON[r.kind]
          // a ride done as planned keeps the planned workout's card
          const preview = asPlanned && r.workoutId ? previews.get(r.workoutId) : undefined
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onRide(r)}
              title={`${r.name}${preview ? ` · planned ${statsText(preview)}` : ''} · ${formatDurationShort(r.movingS)}${r.tss !== null ? ` · ${Math.round(r.tss)} TSS` : ''}${asPlanned ? ' · done, as planned' : ''}`}
              className={cn('no-drag block w-full overflow-hidden rounded-md border text-left hover:border-accent', CARD[variant], asPlanned ? 'border-good/60 bg-good/10' : 'border-line bg-panel-2')}
              data-testid="calendar-ride"
              data-done={asPlanned || undefined}
            >
              <span className={cn('flex gap-1', week ? 'items-start' : 'items-center')}>
                <Icon className={cn('shrink-0', ICON[variant], asPlanned ? 'text-good' : 'text-accent')} aria-label={asPlanned ? 'Done, as planned' : undefined} aria-hidden={!asPlanned} />
                <span className={cn('min-w-0 flex-1 font-medium', NAME[variant])}>{r.name}</span>
              </span>
              {week ? (
                <>
                  <StatsLine parts={[formatDurationShort(r.movingS), r.distanceM > 0 ? formatSportDistance(r.distanceM, 'ride', units) : null, r.tss !== null ? `${Math.round(r.tss)} TSS` : null]} />
                  {preview && <Shape preview={preview} roomy />}
                </>
              ) : (
                preview && <CardPreview preview={preview} />
              )}
            </button>
          )
        })}
        {activities.map((a) => {
          const asPlanned = plannedActivities.has(a.id)
          const Icon = asPlanned ? CircleCheck : sportIcon(a)
          const load = activityLoad(a)
          const group = activityGroup(a)
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onActivity(a)}
              title={`${a.name} · ${formatDurationShort(a.movingS)}${load !== null ? ` · ${Math.round(load)} TSS` : ''}${a.trainingEffect ? ` · Training Effect ${a.trainingEffect.aerobic.toFixed(1)}` : ''}${asPlanned ? ' · done, as planned' : ''}`}
              className={cn('no-drag block w-full rounded-md border text-left hover:border-accent', CARD[variant], asPlanned ? 'border-good/60 bg-good/10' : 'border-line bg-panel-2')}
              data-testid="calendar-activity"
              data-sport={group}
              data-done={asPlanned || undefined}
            >
              <span className={cn('flex gap-1', week ? 'items-start' : 'items-center')}>
                <Icon className={cn('shrink-0', ICON[variant], asPlanned ? 'text-good' : 'text-ink-dim')} aria-label={asPlanned ? 'Done, as planned' : undefined} aria-hidden={!asPlanned} />
                <span className={cn('min-w-0 flex-1 font-medium', NAME[variant])}>{a.name}</span>
                {!week && load !== null && <span className="shrink-0 tabular text-[10px] text-ink-faint">{Math.round(load)}</span>}
              </span>
              {week && (
                <StatsLine
                  parts={[
                    formatDurationShort(a.movingS),
                    a.distanceM && a.distanceM > 0 && group !== 'other' ? formatSportDistance(a.distanceM, group, units) : null,
                    load !== null ? `${Math.round(load)} TSS` : null,
                    // Garmin's brand rules: each of its activities credited with the device (the page credits them too)
                    a.source === 'garmin' ? garminCredit(a.device) : null,
                  ]}
                />
              )}
            </button>
          )
        })}
        {planned.map((p) => (
          <PlannedChip
            key={p.entry.id}
            planned={p}
            variant={variant}
            preview={previewOf(p.entry, previews)}
            tss={stats?.get(p.entry.id)?.tss ?? null}
            planName={p.entry.planId ? planNames.get(p.entry.planId) : undefined}
            onOpen={() => onPlanned(p)}
          />
        ))}
        {items > max && <div className="px-1 text-[11px] text-ink-faint">+{items - max} more</div>}
      </div>
    </div>
  )
}

const previewOf = (e: PlannedOnDay['entry'], previews: ReadonlyMap<string, WorkoutPreview>) => {
  const id = e.workoutId ?? e.workout?.id
  return id ? previews.get(id) : undefined
}

/** "1:00 · 178 W", or "0:25 ramp" for a ramp test. */
const statsText = (p: WorkoutPreview) => (p.ramp ? `${hoursMinutes(p.plannedS)} ramp` : `${hoursMinutes(p.plannedS)}${p.avgW !== null ? ` · ${p.avgW} W` : ''}`)

/** A line of numbers under a card's name in a week: "1h 02m · 32.1 km · 75 TSS". */
function StatsLine({ parts }: { parts: (string | null)[] }) {
  const shown = parts.filter((x): x is string => !!x)
  if (shown.length === 0) return null
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-1 font-display text-[13px] leading-tight tabular text-ink-dim" data-testid="calendar-card-stats">
      {shown.map((t, i) => (
        <span key={i} className="whitespace-nowrap">
          {i > 0 && (
            <span className="text-ink-faint" aria-hidden>
              ·{' '}
            </span>
          )}
          {t}
        </span>
      ))}
    </span>
  )
}

/** The workout's shape. Phones are too narrow for it in the month; a week's cards have room. */
function Shape({ preview, faded = false, roomy = false }: { preview: WorkoutPreview; faded?: boolean; roomy?: boolean }) {
  return (
    <span className={cn('mt-1 overflow-hidden rounded-sm', roomy ? 'block' : 'hidden md:block', faded && 'opacity-45 saturate-50')} data-testid="calendar-card-shape">
      <WorkoutThumb blocks={preview.blocks} durationS={preview.durationS} height={roomy ? 36 : 28} />
    </span>
  )
}

/**
 * Under a month card's name: length and average planned power, then the
 * workout's shape. Phones are too narrow for the shape, so they show the
 * numbers only.
 */
function CardPreview({ preview, faded = false }: { preview: WorkoutPreview; faded?: boolean }) {
  return (
    <>
      {/* phones: length and watts on two lines */}
      <span className="mt-0.5 flex flex-wrap gap-x-1 font-display text-[11px] leading-tight tabular text-ink-dim md:text-[13px]" data-testid="calendar-card-stats">
        <span className="whitespace-nowrap">{hoursMinutes(preview.plannedS)}</span>
        {preview.ramp ? (
          <span className="text-ink-faint">ramp</span>
        ) : (
          preview.avgW !== null && (
            <>
              <span className="hidden text-ink-faint md:inline" aria-hidden>
                ·
              </span>
              <span className="whitespace-nowrap">{preview.avgW} W</span>
            </>
          )
        )}
      </span>
      <Shape preview={preview} faded={faded} />
    </>
  )
}

/** "45m · 8 km", "1h 00m": a planned session's time and distance. */
function sessionStats(e: PlannedOnDay['entry'], units: 'metric' | 'imperial'): string | null {
  const s = e.session
  if (!s) return null
  const parts = [s.durationS ? formatDurationShort(s.durationS) : null, s.distanceM ? formatSportDistance(s.distanceM, entrySport(e), units) : null].filter((x): x is string => !!x)
  return parts.length > 0 ? parts.join(' · ') : null
}

function PlannedChip({
  planned: p,
  variant,
  preview,
  tss,
  planName,
  onOpen,
}: {
  planned: PlannedOnDay
  variant: DayVariant
  preview?: WorkoutPreview
  /** The planned load, shown in a week. */
  tss: number | null
  planName?: string
  onOpen: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: p.entry.id, data: p })
  const units = useSettings((s) => s.units)
  const week = variant === 'week'
  const bike = isBikeWorkout(p.entry)
  const sessionText = bike ? null : sessionStats(p.entry, units)
  const state = p.status === 'missed' ? 'missed' : p.status === 'today' ? 'planned for today' : 'planned'
  const load = tss !== null && tss > 0 ? `${Math.round(tss)} TSS` : null
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onOpen}
      {...attributes}
      {...listeners}
      title={`${p.entry.name}${preview ? ` · ${statsText(preview)}` : ''}${sessionText ? ` · ${sessionText}` : ''} · ${state}${planName ? ` · ${planName}` : ''}. Drag to another day to move it.`}
      aria-label={`${p.entry.name}, ${state}`}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={cn('no-drag relative block w-full touch-none overflow-hidden rounded-md border text-left hover:border-accent', CARD[variant], PLANNED_CHIP[p.status], isDragging && 'z-20 shadow-lg')}
      data-testid="calendar-planned"
      data-status={p.status}
      data-sport={entrySport(p.entry)}
    >
      <span className={cn('flex gap-1', week ? 'items-start' : 'items-center')}>
        <SportIcon sport={entrySport(p.entry)} workout={bike} className={cn('shrink-0', ICON[variant], p.status === 'missed' ? 'text-bad' : 'text-accent')} aria-hidden />
        <span className={cn('min-w-0 flex-1 font-medium', NAME[variant])}>{p.entry.name}</span>
      </span>
      {week ? (
        <>
          {preview && <StatsLine parts={[hoursMinutes(preview.plannedS), preview.ramp ? 'ramp' : preview.avgW !== null ? `${preview.avgW} W` : null, load]} />}
          {!bike && <StatsLine parts={[sessionText, load]} />}
          {preview && <Shape preview={preview} faded={p.status === 'missed'} roomy />}
          {planName && <span className="mt-1 block text-[11px] leading-tight text-ink-faint">{planName}</span>}
        </>
      ) : (
        <>
          {preview && <CardPreview preview={preview} faded={p.status === 'missed'} />}
          {!bike && sessionText && (
            <span className="mt-0.5 block font-display text-[11px] leading-tight tabular text-ink-dim md:text-[13px]" data-testid="calendar-card-stats">
              {sessionText}
            </span>
          )}
        </>
      )}
    </button>
  )
}
