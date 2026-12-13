import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useNow } from '../../ui/useNow'
import type { FeedActivity } from '@core/community/activity'
import { BOARD_METRICS, leaderboard, periodWindow, type BoardMetric, type BoardPeriod } from '@core/community/boards'
import { distanceUnit, formatLongDistance } from '@core/units'
import { community } from '../../community/client'
import { ridersOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { useSettings } from '../../stores/settings'
import { Segmented } from '../../ui/Segmented'
import { formatDurationShort } from '../../ui/format'
import { cn } from '../../ui/cn'
import { HillBoard } from './HillBoard'
import { GarminTotalsCredit } from '../garmin/GarminCredit'
import { HogBoards } from '../hogbucks/HogBoards'
import { HogsOfTheWeek } from '../hogbucks/HogsOfTheWeek'
import { Empty, RiderFace } from './shared'
import { GoldName } from '../hogbucks/Flair'

/** This week's or month's totals, or FTP per kilo, for you and your friends. */
export function BoardsTab() {
  const state = useCommunity((s) => s)
  const riders = ridersOf(state)
  const me = state.profile?.userId
  const units = useSettings((s) => s.units)
  const [period, setPeriod] = useState<BoardPeriod>('week')
  const [metric, setMetric] = useState<BoardMetric>('time')
  const [data, setData] = useState<{ key: string; acts: FeedActivity[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { from, to } = periodWindow(period, useNow())
  const key = `${from}-${to}`
  const acts = data?.key === key ? data.acts : null

  useEffect(() => {
    let live = true
    community
      .activities(from, to)
      .then((a) => live && setData({ key: `${from}-${to}`, acts: a }))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [from, to])

  const show = (v: number | null): string => {
    if (v === null) return '—'
    if (metric === 'time') return formatDurationShort(v)
    if (metric === 'distance') return `${formatLongDistance(v, units)} ${distanceUnit(units)}`
    if (metric === 'kj') return `${Math.round(v).toLocaleString()} kJ`
    if (metric === 'tss') return String(Math.round(v))
    return `${v.toFixed(2)} W/kg`
  }

  if (error) return <Empty title="Couldn't load the boards">{error}</Empty>
  const rows = acts ? leaderboard(riders, acts, metric, from, to) : []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {metric !== 'wkg' && (
          <Segmented
            ariaLabel="Period"
            value={period}
            onChange={setPeriod}
            options={[
              { value: 'week', label: 'This week' },
              { value: 'month', label: 'This month' },
            ]}
          />
        )}
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="What to rank">
          {BOARD_METRICS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={metric === m.id}
              onClick={() => setMetric(m.id)}
              className={cn('rounded-full border px-3 py-1 text-sm', metric === m.id ? 'border-accent bg-accent/10 text-ink' : 'border-line text-ink-dim hover:text-ink')}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      {!acts ? (
        <div className="py-10 text-center text-sm text-ink-dim">Loading…</div>
      ) : riders.length <= 1 ? (
        <Empty title="Add friends to compete">The boards rank you against your friends.</Empty>
      ) : (
        <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel" data-testid="leaderboard">
          {rows.map((r) => (
            <li key={r.rider.userId} className={cn('flex items-center gap-3 px-4 py-3', r.rider.userId === me && 'bg-accent/5')}>
              <span className="w-6 text-center font-display text-lg font-bold tabular-nums text-ink-dim">{r.rank || '·'}</span>
              <RiderFace rider={r.rider} size="sm" />
              <Link to="/community/rider/$userId" params={{ userId: r.rider.userId }} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-accent">
                <GoldName userId={r.rider.userId}>{r.rider.name}</GoldName>
                {r.rider.userId === me && ' (you)'}
              </Link>
              {metric !== 'wkg' && <span className="text-xs text-ink-faint">{r.rides === 1 ? '1 ride' : `${r.rides} rides`}</span>}
              <span className="w-28 text-right font-display text-lg font-bold tabular-nums">{show(r.value)}</span>
            </li>
          ))}
        </ol>
      )}
      <HillBoard />
      <HogsOfTheWeek />
      <HogBoards />
      <GarminTotalsCredit />
    </div>
  )
}
