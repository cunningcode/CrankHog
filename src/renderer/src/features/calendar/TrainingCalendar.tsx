import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { RideSummary } from '@core/ride/types'
import { addDays, dateKey, dateKeyToMs, isDateKey, type DateKey } from '@core/workout/schedule'
import { volumeBetween } from '@core/workout/volume'
import type { AppSettings } from '@shared/settings'
import type { OtherActivity } from '../../db/db'
import { moveScheduled } from '../../plan/schedule-repo'
import { patchSettings, useSettings } from '../../stores/settings'
import { track } from '../../usage/track'
import { Button } from '../../ui/Button'
import { Segmented, type SegmentedOption } from '../../ui/Segmented'
import { formatDurationShort } from '../../ui/format'
import { useNow } from '../../ui/useNow'
import { PlannedWorkoutDialog } from '../plan/PlannedWorkoutDialog'
import { ActivityDialog } from './ActivityDialog'
import { calendarMonth, calendarWeek, monthCursor, shiftMonth, weekCursor, weekStart, type CalendarDay, type CalendarMonth, type CalendarWeek, type PlannedOnDay } from './calendar'
import type { CardHandlers } from './DayCell'
import type { DayMode } from './DayDialog'
import { DisciplineLegend } from './discipline'
import { MonthView } from './MonthView'
import { PlanOverview } from './PlanOverview'
import { useCalendarData } from './use-calendar-data'
import { daysBetween, planWeekNumber, usePlanOverviews } from './use-plan-overview'
import { PeriodVolume } from './VolumePane'
import { NextUp, WeekTiles, WeekView } from './WeekView'

type CalendarView = AppSettings['calendar']['view']

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
const WEEK = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const VIEWS: SegmentedOption<CalendarView | 'plan'>[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'plan', label: 'Plan' },
]

/**
 * The training calendar: a month, a week or the whole plan. The month opens
 * one week into full cards and keeps the rest to a line a session; the week
 * stands each session as tall as it is long; the plan has a bar for every
 * week, by sport, under its training blocks. Month or week is the rider's
 * choice, kept for this device. Drag a planned workout to another day to move
 * it, or click it to ride it, move it or remove it. Click a day itself to put
 * a workout on it (`onDay`), or its event or day off to change those.
 */
export function TrainingCalendar({ onDay }: { onDay?: (day: CalendarDay, mode?: DayMode) => void }) {
  const view = useSettings((s) => s.calendar.view)
  const nowMs = useNow()
  const today = dateKey(nowMs)
  // the day the calendar is on: the month view shows its month, the week view its week
  const [cursor, setCursor] = useState<DateKey>(today)
  // on today at midnight (a week left open into Monday, say): stay on today
  const [seenToday, setSeenToday] = useState(today)
  if (seenToday !== today) {
    setSeenToday(today)
    if (cursor === seenToday) setCursor(today)
  }
  // the plan is looked at now and then, so it isn't kept as the view to open on
  const [showPlan, setShowPlan] = useState(false)
  // the month's open week: this one, or the first of another month, until the rider opens another
  const [opened, setOpened] = useState<{ month: string; week: DateKey | null } | null>(null)
  const navigate = useNavigate()
  const [openPlanned, setOpenPlanned] = useState<PlannedOnDay | null>(null)
  const [openActivity, setOpenActivity] = useState<OtherActivity | null>(null)

  const at = new Date(dateKeyToMs(cursor))
  const [year, month] = [at.getFullYear(), at.getMonth()]
  const monday = weekStart(cursor)
  // the month grid reaches a few days into the months either side
  const from = view === 'month' ? new Date(year, month, -7).getTime() : dateKeyToMs(addDays(monday, -14))
  const to = view === 'month' ? new Date(year, month + 1, 8).getTime() : dateKeyToMs(addDays(monday, 21))
  const data = useCalendarData(from, to, today)
  const overviews = usePlanOverviews(today, data.plans, data.library)
  const plan = overviews?.find((o) => planWeekNumber(o, weekStart(today)) !== null) ?? overviews?.[0]
  const input = { rides: data.rides ?? [], schedule: data.schedule ?? [], activities: data.activities ?? [], marks: data.marks ?? [], now: nowMs }
  const shown: { view: 'month'; grid: CalendarMonth } | { view: 'week'; grid: CalendarWeek } =
    view === 'month' ? { view, grid: calendarMonth(year, month, input) } : { view, grid: calendarWeek(monday, input) }
  const volumeInput = { ...data.volumeInput, today }
  const [firstKey, lastKey] =
    shown.view === 'month' ? [dateKey(new Date(year, month, 1).getTime()), dateKey(new Date(year, month + 1, 0).getTime())] : [shown.grid.startKey, shown.grid.endKey]
  const volume = volumeBetween(firstKey, lastKey, volumeInput)
  const title = shown.view === 'month' ? MONTH.format(new Date(year, month, 1)) : WEEK.formatRange(dateKeyToMs(firstKey), dateKeyToMs(lastKey))
  const isNow = shown.view === 'month' ? cursor.slice(0, 7) === today.slice(0, 7) : monday === weekStart(today)
  const step = (by: number) => setCursor(view === 'month' ? monthCursor(...shiftMonth(year, month, by), today) : weekCursor(addDays(monday, 7 * by), today))

  // a small move first, so a click on a chip still opens it
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor))
  const onDragEnd = (e: DragEndEvent) => {
    const target = e.over?.id
    const p = e.active.data.current as PlannedOnDay | undefined
    if (typeof target === 'string' && isDateKey(target) && p && p.entry.date !== target) void moveScheduled(p.entry.id, target)
  }
  const cards: CardHandlers = {
    planNames: data.planNames,
    previews: data.previews,
    stats: data.stats,
    onRide: (r: RideSummary) => void navigate({ to: '/history/$rideId', params: { rideId: r.id } }),
    onPlanned: setOpenPlanned,
    onActivity: setOpenActivity,
    onDay,
  }

  const goTo = (week: DateKey) => {
    setShowPlan(false)
    setCursor(weekCursor(week, today))
    void patchSettings({ calendar: { view: 'week' } })
  }
  const pick = (v: CalendarView | 'plan') => {
    setShowPlan(v === 'plan')
    if (v === 'plan') track('screen', { screen: '/calendar', tab: 'plan' })
    else void patchSettings({ calendar: { view: v } })
  }
  const monthKey = cursor.slice(0, 7)
  const openWeek = opened?.month === monthKey ? opened.week : monday
  const days = shown.view === 'month' ? shown.grid.weeks.flatMap((w) => w.days.filter((d) => d.inMonth)) : shown.grid.days
  const addOn = days.find((d) => !d.isPast)
  const n = plan ? planWeekNumber(plan, view === 'month' && openWeek ? openWeek : monday) : null
  const toRace = plan?.race && plan.race.date >= today ? daysBetween(today, plan.race.date) : null
  const context = [
    n !== null && `Week ${n} of ${plan!.weeks.length}`,
    toRace !== null && `${toRace} day${toRace === 1 ? '' : 's'} to ${plan!.race!.name ?? 'your race'}`,
  ].filter(Boolean)

  return (
    <div className="@container rounded-lg border border-line bg-panel" data-testid="ride-calendar" data-view={showPlan ? 'plan' : view}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line px-4 py-3">
        {showPlan ? (
          <h2 className="font-display text-2xl font-semibold">Training plan</h2>
        ) : (
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1">
              <h2 className="mr-1 font-display text-2xl font-semibold tabular" data-testid={shown.view === 'month' ? 'calendar-month' : 'calendar-week'}>
                {title}
              </h2>
              <Button size="iconSm" variant="ghost" onClick={() => step(-1)} aria-label={`Previous ${view}`} data-testid="calendar-prev">
                <ChevronLeft className="size-4" />
              </Button>
              <Button size="iconSm" variant="ghost" onClick={() => step(1)} aria-label={`Next ${view}`} data-testid="calendar-next">
                <ChevronRight className="size-4" />
              </Button>
              {!isNow && (
                <Button size="sm" variant="ghost" onClick={() => setCursor(today)}>
                  {view === 'month' ? 'Today' : 'This week'}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-x-2 text-sm tabular text-ink-dim">
              {context.length > 0 && <span data-testid="calendar-context">{context.join(' · ')}</span>}
              {context.length > 0 && <span aria-hidden>·</span>}
              <span data-testid="calendar-summary">
                {shown.grid.rides} ride{shown.grid.rides === 1 ? '' : 's'}
                {volume.completed.sessions > shown.grid.rides && ` + ${volume.completed.sessions - shown.grid.rides} other`} · {formatDurationShort(volume.completed.durationS)} ·{' '}
                {Math.round(volume.completed.load)} TSS
                {shown.grid.planned > 0 && ` · ${shown.grid.planned} planned`}
              </span>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Segmented ariaLabel="Calendar view" value={showPlan ? 'plan' : view} onChange={pick} options={VIEWS} />
          {!showPlan && onDay && addOn && (
            <Button size="sm" onClick={() => onDay(addOn)} data-testid="calendar-add">
              <Plus className="size-3.5" /> Add
            </Button>
          )}
        </div>
      </div>

      {showPlan ? (
        <PlanOverview overviews={overviews} today={today} onWeek={goTo} />
      ) : (
        <>
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            {shown.view === 'month' ? (
              <MonthView
                month={shown.grid}
                title={title}
                cards={cards}
                open={openWeek}
                onOpen={(week) => setOpened({ month: monthKey, week })}
                volume={(w) => volumeBetween(w.startKey, w.endKey, volumeInput)}
                fitness={data.fitness}
                weekNumber={(m) => planWeekNumber(plan, m)}
              />
            ) : (
              <WeekView week={shown.grid} title={title} cards={cards} />
            )}
          </DndContext>
          {shown.view === 'month' ? (
            <div className="grid gap-4 border-t border-line p-4 @3xl:grid-cols-[minmax(0,1fr)_24rem]">
              <DisciplineLegend states={false} className="self-end" />
              <PeriodVolume v={volume} />
            </div>
          ) : (
            <div className="space-y-4 border-t border-line p-4">
              <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_22rem]">
                <NextUp week={shown.grid} cards={cards} />
                <PeriodVolume v={volume} fitness={data.fitness.get(lastKey)} testId="week-summary" />
              </div>
              <WeekTiles
                weeks={[-14, -7, 0, 7, 14].map((by) => calendarWeek(addDays(monday, by), input))}
                current={monday}
                hours={(w) => {
                  const v = volumeBetween(w.startKey, w.endKey, volumeInput)
                  return w.endKey < today ? v.completed.durationS : Math.max(v.planned.durationS, v.completed.durationS)
                }}
                cards={cards}
                onWeek={(m) => setCursor(weekCursor(m, today))}
              />
              <DisciplineLegend />
            </div>
          )}
        </>
      )}

      {openPlanned && <PlannedWorkoutDialog entry={openPlanned.entry} status={openPlanned.status} planName={openPlanned.entry.planId ? data.planNames.get(openPlanned.entry.planId) : undefined} onClose={() => setOpenPlanned(null)} />}
      {openActivity && <ActivityDialog activity={openActivity} onClose={() => setOpenActivity(null)} />}
    </div>
  )
}

