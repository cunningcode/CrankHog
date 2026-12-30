import { useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Flag, Pencil } from 'lucide-react'
import { DISCIPLINE_LABEL, DISCIPLINES, type Discipline } from '@core/sport/discipline'
import type { DisciplineSeconds, PlanWeek } from '@core/workout/plan-blocks'
import { dateKeyToMs, type DateKey } from '@core/workout/schedule'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { Select } from '../../ui/form'
import { formatDurationShort } from '../../ui/format'
import { BlocksDialog } from './BlocksDialog'
import { DisciplineIcon, DisciplineLegend } from './discipline'
import { DISCIPLINE_COLOR, wash } from './discipline-color'
import { daysBetween, type PlanOverviewData } from './use-plan-overview'

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const MONTH = new Intl.DateTimeFormat(undefined, { month: 'short' })
const range = (from: DateKey, to: DateKey) => DAY.formatRange(dateKeyToMs(from), dateKeyToMs(to))
const time = (s: number) => (s > 0 ? formatDurationShort(s) : '0m')
const CHART_H = 240

/** Round hours for the axis, three to five of them. */
function ticks(maxS: number): number[] {
  const h = Math.max(1, maxS / 3600)
  const step = [0.5, 1, 2, 3, 4, 5, 10].find((s) => h / s <= 5) ?? 20
  return Array.from({ length: Math.ceil(h / step) + 1 }, (_, i) => i * step)
}

const inWords = (d: DisciplineSeconds) =>
  DISCIPLINES.filter((k) => d[k] > 0)
    .map((k) => `${DISCIPLINE_LABEL[k]} ${time(d[k])}`)
    .join(', ')

/** A stack of the disciplines: what's done filled, what's still ahead washed on top. */
function Stack({ done, ahead, px }: { done: DisciplineSeconds; ahead: DisciplineSeconds; px: (s: number) => number }) {
  const parts = [...DISCIPLINES.map((d) => ({ d, s: done[d], filled: true })), ...DISCIPLINES.map((d) => ({ d, s: ahead[d], filled: false }))].filter((p) => p.s > 0)
  return (
    <span className="flex w-full flex-col-reverse gap-px" aria-hidden>
      {parts.map((p) => (
        <span key={`${p.d}${p.filled}`} className="block w-full first:rounded-b-xs last:rounded-t-xs" style={{ height: Math.max(1, px(p.s) - 1), background: p.filled ? DISCIPLINE_COLOR[p.d] : wash(p.d, 45) }} data-discipline={p.d} />
      ))}
    </span>
  )
}

/**
 * The whole plan at a glance: a bar for every week, stacked by discipline and
 * grouped under the plan's training blocks, then each block's totals. A week
 * picked shows its numbers and opens in the week view.
 */
export function PlanOverview({ overviews, today, onWeek }: { overviews: readonly PlanOverviewData[] | undefined; today: DateKey; onWeek: (monday: DateKey) => void }) {
  const [planId, setPlanId] = useState<string | null>(null)
  const [picked, setPicked] = useState<DateKey | null>(null)
  const [hovered, setHovered] = useState<DateKey | null>(null)
  const [editing, setEditing] = useState(false)
  if (!overviews) return <div className="min-h-96" />
  const o = overviews.find((x) => x.plan?.id === planId) ?? overviews[0]
  if (!o)
    return (
      <div className="space-y-2 px-6 py-16 text-center" data-testid="plan-overview-empty">
        <p className="font-display text-lg font-semibold">No plan on your calendar</p>
        <p className="mx-auto max-w-md text-sm text-ink-dim">
          Put a training plan on the calendar and this shows every week of it, by sport and by block. Build or import one in{' '}
          <Link to="/builder" className="text-accent hover:underline">
            the builder
          </Link>
          , or ask{' '}
          <Link to="/coach" className="text-accent hover:underline">
            your coach
          </Link>{' '}
          for one.
        </p>
      </div>
    )

  const axis = ticks(Math.max(...o.weeks.map((w) => Math.max(w.plannedS, w.doneS + w.aheadS))))
  const topS = axis.at(-1)! * 3600
  const px = (s: number) => (s / topS) * CHART_H
  const now = o.weeks.findIndex((w) => w.start <= today && w.end >= today)
  const shownKey = hovered ?? picked
  const shownAt = shownKey ? o.weeks.findIndex((w) => w.start === shownKey) : -1
  const at = shownAt >= 0 ? shownAt : Math.max(0, now)
  const week = o.weeks[at]!
  const used = DISCIPLINES.filter((d) => o.weeks.some((w) => w.planned[d] + w.done[d] > 0))
  const biggest = Math.max(1, ...o.groups.map((g) => Math.max(g.plannedS, g.doneS)))
  const toRace = o.race ? daysBetween(today, o.race.date) : null

  return (
    <div className="space-y-6 p-4" data-testid="plan-overview">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {overviews.length > 1 ? (
            <Select value={o.plan?.id ?? ''} onChange={(e) => { setPlanId(e.target.value); setPicked(null) }} aria-label="Plan">
              {overviews.map((x) => (
                <option key={x.plan?.id ?? ''} value={x.plan?.id ?? ''}>
                  {x.name}
                </option>
              ))}
            </Select>
          ) : (
            <h3 className="font-display text-xl font-semibold">{o.name}</h3>
          )}
          <p className="mt-1 text-sm tabular text-ink-dim">
            {o.weeks.length} week{o.weeks.length === 1 ? '' : 's'} · {range(o.weeks[0]!.start, o.weeks.at(-1)!.end)}
            {now >= 0 && ` · week ${now + 1} now`}
            {toRace !== null && toRace >= 0 && ` · ${toRace} day${toRace === 1 ? '' : 's'} to ${o.race!.name ?? 'the race'}`}
          </p>
        </div>
        {o.plan && (
          <Button size="sm" onClick={() => setEditing(true)} data-testid="plan-blocks-edit">
            <Pencil className="size-3.5" /> Edit blocks
          </Button>
        )}
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="eyebrow text-ink-faint">Hours a week</h4>
          <DisciplineLegend shown={used} />
        </div>
        <div className="flex gap-2">
          <div className="relative mt-12 w-7 shrink-0" style={{ height: CHART_H }} aria-hidden>
            {axis.map((h) => (
              <span key={h} className="absolute right-0 translate-y-1/2 font-display text-xs tabular text-ink-faint" style={{ bottom: px(h * 3600) }}>
                {h}
              </span>
            ))}
          </div>
          {/* top padding keeps the race's flag and focus rings inside the scroller */}
          <div className="min-w-0 flex-1 overflow-x-auto pb-1" onMouseLeave={() => setHovered(null)}>
            <div className="flex gap-3">
              {o.groups.map((g, gi) => (
                <section key={g.start} aria-label={`${g.name}, ${time(g.plannedS)} planned`} className="min-w-20" style={{ flex: `${g.weeks.length} 1 0`, minWidth: Math.max(80, g.weeks.length * 20) }} data-testid="plan-block">
                  <div className="mb-2 h-10 border-t-2 border-line-strong pt-1">
                    <div className="truncate font-display text-sm font-semibold" title={g.name}>
                      {g.name}
                    </div>
                    <div className="truncate text-xs tabular text-ink-faint">{time(g.plannedS)}</div>
                  </div>
                  <div className="relative" style={{ height: CHART_H }}>
                    {axis.map((h) => (
                      <span key={h} className={cn('pointer-events-none absolute inset-x-0 border-t', h === 0 ? 'border-line-strong' : 'border-line/60')} style={{ bottom: px(h * 3600) }} aria-hidden />
                    ))}
                    <div className="absolute inset-0 flex items-stretch gap-[3px]">
                      {g.weeks.map((w, i) => (
                        <WeekBar
                          key={w.start}
                          w={w}
                          n={g.firstWeek + i}
                          px={px}
                          current={w.start === o.weeks[now]?.start}
                          selected={w.start === week.start}
                          onHover={() => setHovered(w.start)}
                          onPick={() => setPicked(w.start)}
                        />
                      ))}
                    </div>
                    {o.race && gi === o.groups.length - 1 && (
                      <span className="pointer-events-none absolute right-0 top-0 flex max-w-full items-center gap-1 rounded-sm bg-accent px-1.5 py-0.5 text-xs font-semibold text-on-accent">
                        <Flag className="size-3 shrink-0" aria-hidden /> <span className="truncate">{DAY.format(dateKeyToMs(o.race.date))}</span>
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex gap-[3px]" aria-hidden>
                    {g.weeks.map((w, i) => {
                      const prev = o.weeks[g.firstWeek + i - 2]
                      const month = !prev || prev.start.slice(0, 7) !== w.start.slice(0, 7)
                      return (
                        <span key={w.start} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-xs text-ink-faint">
                          {month ? MONTH.format(dateKeyToMs(w.start)) : ''}
                        </span>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm" data-testid="plan-week">
          <span className="font-display font-semibold tabular">
            Week {at + 1} <span className="font-normal text-ink-dim">{range(week.start, week.end)}</span>
          </span>
          <span className="tabular text-ink-dim">
            {week.start <= today && `${time(week.doneS)} done of `}
            {time(week.plannedS)} planned
          </span>
          <Hours seconds={week.start <= today && week.doneS > 0 ? week.done : week.planned} />
          {week.untimed > 0 && <span className="text-ink-faint">+ {week.untimed} with no time set</span>}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onWeek(week.start)}>
            Open week
          </Button>
        </div>
      </div>

      <div>
        <h4 className="eyebrow mb-2 text-ink-faint">Hours by block</h4>
        <ul className="divide-y divide-line border-y border-line">
          {o.groups.map((g) => (
            <li key={g.start} className="grid gap-x-4 gap-y-1.5 py-3 @3xl:grid-cols-[14rem_minmax(0,1fr)_6.5rem]" data-testid="plan-block-row">
              <div className="min-w-0">
                <div className="truncate font-display font-semibold">{g.name}</div>
                <div className="text-xs tabular text-ink-dim">
                  {g.weeks.length === 1 ? `Week ${g.firstWeek}` : `Weeks ${g.firstWeek} to ${g.firstWeek + g.weeks.length - 1}`} · {range(g.start, g.weeks.at(-1)!.end)}
                </div>
              </div>
              <div className="min-w-0 space-y-1.5 self-center">
                <div className="flex h-3 gap-px" style={{ width: `${(g.plannedS / biggest) * 100}%` }} role="img" aria-label={`Planned: ${inWords(g.planned) || 'nothing'}`}>
                  {DISCIPLINES.filter((d) => g.planned[d] > 0).map((d) => (
                    <span key={d} className="first:rounded-l-xs last:rounded-r-xs" style={{ flex: `${g.planned[d]} 1 0`, background: DISCIPLINE_COLOR[d] }} />
                  ))}
                </div>
                <Hours seconds={g.planned} />
              </div>
              <div className="self-center text-sm tabular @3xl:text-right">
                <span className="font-display text-lg font-semibold">{time(g.plannedS)}</span>
                <span className="ml-2 text-xs text-ink-dim @3xl:ml-0 @3xl:block">{time(g.plannedS / g.weeks.length)} a week</span>
                {g.doneS > 0 && <span className="ml-2 text-xs text-ink-dim @3xl:ml-0 @3xl:block">{time(g.doneS)} done</span>}
              </div>
            </li>
          ))}
        </ul>
        <Notes o={o} />
      </div>

      {editing && o.plan && <BlocksDialog key={o.plan.id} overview={o} plan={o.plan} onClose={() => setEditing(false)} />}
    </div>
  )
}

/** What the reader should know about where these numbers come from. */
function Notes({ o }: { o: PlanOverviewData }) {
  const notes: ReactNode[] = []
  if (o.weeks.some((w) => w.doneS > 0)) notes.push('A dotted line is what a week was planned at, where what you did came out different.')
  if (o.derived)
    notes.push(o.plan ? 'This plan came with no named blocks, so CrankHog split it at its lighter weeks. Edit blocks to use your own.' : 'These sessions aren’t from a plan with blocks, so CrankHog split them at the lighter weeks.')
  if (o.assumed > 0)
    notes.push(
      <>
        {o.assumed} session{o.assumed === 1 ? ' has' : 's have'} a distance and no time, so {o.assumed === 1 ? 'its' : 'their'} length is a guess: 2:00 per 100 m swimming, 6:00 per km running. The month and the week leave {o.assumed === 1 ? 'it' : 'them'} out of their hours. Set your own paces in{' '}
        <Link to="/settings" search={{ tab: 'athlete' }} className="text-accent hover:underline">
          Settings
        </Link>
        .
      </>,
    )
  if (o.untimed > 0) notes.push(`${o.untimed} session${o.untimed === 1 ? ' has' : 's have'} no time or distance, so ${o.untimed === 1 ? 'it isn’t' : 'they aren’t'} in the bars.`)
  if (notes.length === 0) return null
  return (
    <ul className="mt-3 space-y-1 text-xs text-ink-dim" data-testid="plan-notes">
      {notes.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  )
}

function Hours({ seconds }: { seconds: DisciplineSeconds }) {
  const shown: Discipline[] = DISCIPLINES.filter((d) => seconds[d] > 0)
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-dim">
      {shown.map((d) => (
        <span key={d} className="flex items-center gap-1 whitespace-nowrap">
          <DisciplineIcon discipline={d} className="size-3.5" style={{ color: DISCIPLINE_COLOR[d] }} aria-hidden />
          {DISCIPLINE_LABEL[d]} <span className="font-display tabular text-ink">{time(seconds[d])}</span>
        </span>
      ))}
    </span>
  )
}

function WeekBar({ w, n, px, current, selected, onHover, onPick }: { w: PlanWeek; n: number; px: (s: number) => number; current: boolean; selected: boolean; onHover: () => void; onPick: () => void }) {
  const showPlan = w.plannedS > 0 && Math.abs(w.plannedS - (w.doneS + w.aheadS)) > 60
  return (
    <button
      type="button"
      onClick={onPick}
      onMouseEnter={onHover}
      onFocus={onPick}
      aria-pressed={selected}
      aria-label={`Week ${n}${current ? ', this week' : ''}, ${range(w.start, w.end)}: ${time(w.plannedS)} planned${w.doneS > 0 ? `, ${time(w.doneS)} done` : ''}${w.plannedS > 0 ? ` (${inWords(w.planned)})` : ''}`}
      className={cn('no-drag relative flex min-w-0 flex-1 items-end rounded-t-sm', selected ? 'bg-ink/10' : 'hover:bg-ink/5')}
      data-testid="plan-week-bar"
    >
      <Stack done={w.done} ahead={w.ahead} px={px} />
      {/* where the plan had the week, when what was done (and is still to do) isn't that */}
      {showPlan && <span className="absolute inset-x-0 border-t-2 border-dotted border-ink-dim" style={{ bottom: px(w.plannedS) }} aria-hidden />}
      {current && <span className="absolute inset-x-0 -bottom-1 h-1 rounded-full bg-accent" aria-hidden />}
    </button>
  )
}
