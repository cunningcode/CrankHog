import { Fragment } from 'react'
import { DISCIPLINES, type Discipline } from '@core/sport/discipline'
import { isBikeWorkout, type DateKey } from '@core/workout/schedule'
import { WorkoutThumb } from '../../charts/WorkoutThumb'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { formatDurationShort } from '../../ui/format'
import { PlanDetails } from '../plan/PlanDetails'
import type { CalendarWeek, PlannedOnDay } from './calendar'
import { dayItems, type DayItem } from './day-items'
import { DayCell, type CardHandlers } from './DayCell'
import { DisciplineIcon } from './discipline'
import { DISCIPLINE_COLOR, wash } from './discipline-color'

const SKY_PX = 320
const HEAD_PX = 80
/** A day shorter than this never fills the sky, so an easy week looks easy. */
const MIN_SKY_S = 2 * 3600
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const WEEK_OF = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

const secondsOf = (items: readonly DayItem[]) => items.reduce((n, it) => n + (it.seconds ?? 0), 0)
const useItems = (cards: CardHandlers) => {
  const units = useSettings((s) => s.units)
  return (w: CalendarWeek) => w.days.map((d) => dayItems(d, { units, previews: cards.previews, stats: cards.stats, planNames: cards.planNames }))
}

/** The week: a column a day, each session as tall as it is long, on one scale. A row a day where there's no room for that. */
export function WeekView({ week, title, cards }: { week: CalendarWeek; title: string; cards: CardHandlers }) {
  const items = useItems(cards)(week)
  const topS = Math.max(MIN_SKY_S, ...items.map(secondsOf))
  const px = (s: number) => (s / topS) * SKY_PX
  // a line every half hour, or every hour on a week with a very long day
  const stepS = topS > 6 * 3600 ? 3600 : 1800
  const lines = Array.from({ length: Math.floor(topS / stepS) }, (_, i) => (i + 1) * stepS)
  return (
    <div className="relative @5xl:pl-9" data-testid="week-sky">
      <div className="pointer-events-none absolute inset-0 hidden @5xl:block" aria-hidden>
        {lines.map((s) => (
          <Fragment key={s}>
            <span className={cn('absolute left-9 right-0 border-t', s % 3600 === 0 ? 'border-line' : 'border-line/50')} style={{ bottom: HEAD_PX + px(s) }} />
            {s % 3600 === 0 && (
              <span className="absolute left-0 w-7 translate-y-1/2 text-right font-display text-xs tabular text-ink-faint" style={{ bottom: HEAD_PX + px(s) }}>
                {s / 3600}h
              </span>
            )}
          </Fragment>
        ))}
      </div>
      <div className="relative grid grid-cols-1 @5xl:min-h-[440px] @5xl:grid-cols-7" role="grid" aria-label={`Calendar for ${title}`}>
        <div className="contents" role="row">
          {week.days.map((d) => (
            <DayCell key={d.key} day={d} variant="sky" heightOf={(s) => px(s ?? 0)} {...cards} />
          ))}
        </div>
      </div>
    </div>
  )
}

/** The first session of these weeks still to do, from today on. */
function nextPlanned(weeks: readonly CalendarWeek[]): PlannedOnDay | null {
  for (const w of weeks) for (const d of w.days) for (const p of d.planned) if (p.status !== 'missed') return p
  return null
}

/** The next session, large: what it is, how long, and its whole shape or steps. */
export function NextUp({ week, cards }: { week: CalendarWeek; cards: CardHandlers }) {
  const units = useSettings((s) => s.units)
  const p = nextPlanned([week])
  if (!p) return null
  const day = week.days.find((d) => d.key === p.entry.date)!
  const item = dayItems(day, { units, previews: cards.previews, stats: cards.stats, planNames: cards.planNames }).find((it) => it.id === p.entry.id)!
  return (
    <section className="min-w-0 space-y-3 rounded-lg border border-line bg-panel-2 p-4" aria-label="Next up" data-testid="calendar-next-up">
      <div className="flex items-start gap-3">
        <DisciplineIcon discipline={item.discipline} workout={isBikeWorkout(p.entry)} className="mt-1 size-5 shrink-0" style={{ color: DISCIPLINE_COLOR[item.discipline] }} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-ink-faint">Next up · {p.status === 'today' ? 'today' : DAY.format(day.date)}</div>
          <div className="break-words font-display text-xl font-semibold">{p.entry.name}</div>
          <div className="text-sm tabular text-ink-dim">{[...item.stats, ...(item.note ? [item.note] : [])].join(' · ')}</div>
        </div>
        <Button variant="primary" size="sm" onClick={() => cards.onPlanned(p)}>
          Open
        </Button>
      </div>
      {item.preview ? <WorkoutThumb blocks={item.preview.blocks} durationS={item.preview.durationS} height={96} /> : <div className="max-h-48 overflow-y-auto"><PlanDetails entry={p.entry} /></div>}
    </section>
  )
}

/** The weeks either side, each a small skyline of its own, to go to one. */
export function WeekTiles({ weeks, current, hours, cards, onWeek }: { weeks: readonly CalendarWeek[]; current: DateKey; hours: (w: CalendarWeek) => number; cards: CardHandlers; onWeek: (monday: DateKey) => void }) {
  const itemsOf = useItems(cards)
  const all = weeks.map((w) => ({ w, days: itemsOf(w) }))
  const topS = Math.max(MIN_SKY_S, ...all.flatMap(({ days }) => days.map(secondsOf)))
  return (
    <div className="grid grid-cols-2 gap-2 @xl:grid-cols-3 @3xl:grid-cols-5" data-testid="week-tiles">
      {all.map(({ w, days }) => {
        const on = w.startKey === current
        return (
          <button
            key={w.startKey}
            type="button"
            onClick={() => onWeek(w.startKey)}
            aria-current={on || undefined}
            aria-label={`Week of ${WEEK_OF.format(w.days[0]!.date)}, ${formatDurationShort(hours(w))}`}
            className={cn('no-drag rounded-lg border p-3 text-left hover:border-accent', on ? 'border-line-strong bg-panel-3' : 'border-line bg-panel-2')}
          >
            <span className="flex h-12 items-end gap-1" aria-hidden>
              {days.map((items, i) => (
                <span key={i} className="flex min-h-px flex-1 flex-col-reverse gap-px border-b border-line-strong">
                  {DISCIPLINES.flatMap((d) => bars(items, d)).map((b) => (
                    <span key={b.key} className="block rounded-xs" style={{ height: Math.max(2, (b.s / topS) * 44), background: b.color }} />
                  ))}
                </span>
              ))}
            </span>
            <span className="mt-2 flex items-baseline justify-between gap-2 text-xs">
              <span className={on ? 'font-semibold text-ink' : 'text-ink-dim'}>{WEEK_OF.format(w.days[0]!.date)}</span>
              <span className="font-display tabular text-ink-dim">{hours(w) > 0 ? formatDurationShort(hours(w)) : 'Nothing yet'}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

const bars = (items: readonly DayItem[], d: Discipline) =>
  items
    .filter((it) => it.discipline === d && it.state !== 'missed' && it.seconds)
    .map((it) => ({ key: it.id, s: it.seconds!, color: it.state === 'done' ? DISCIPLINE_COLOR[d] : wash(d, 45) }))
