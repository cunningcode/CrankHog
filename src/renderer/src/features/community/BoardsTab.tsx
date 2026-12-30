import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useNow } from '../../ui/useNow'
import { BOARD_SPORTS, boardEntries, countWords, leaderboard, metricsFor, mixWords, periodWindow, type BoardEntry, type BoardMetric, type BoardPeriod, type BoardSport } from '@core/community/boards'
import { formatSportDistance } from '@core/sport/format'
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

const BOARD_NOTE = { run: 'The runs', swim: 'The swims', other: 'Strength, squash, yoga and everything else' } as const

/** This week's or month's totals, of every sport or one, or FTP per kilo, for you and your friends. */
export function BoardsTab() {
  const state = useCommunity((s) => s)
  const riders = ridersOf(state)
  const me = state.profile?.userId
  const units = useSettings((s) => s.units)
  const [period, setPeriod] = useState<BoardPeriod>('week')
  const [sport, setSport] = useState<BoardSport>('all')
  const [picked, setMetric] = useState<BoardMetric>('time')
  const [data, setData] = useState<{ key: string; acts: BoardEntry[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { from, to } = periodWindow(period, useNow())
  const metrics = metricsFor(sport)
  // what was picked for one sport may not fit the next (distance over every sport): time then, and back to it after
  const metric = metrics.some((m) => m.id === picked) ? picked : 'time'
  const key = `${from}-${to}`
  const acts = data?.key === key ? data.acts : null

  useEffect(() => {
    let live = true
    Promise.all([community.activities(from, to), community.sportShares(from, to, undefined, true)])
      .then(([rides, sports]) => live && setData({ key: `${from}-${to}`, acts: boardEntries(rides, sports) }))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [from, to])

  const show = (v: number | null): string => {
    if (v === null) return '—'
    if (metric === 'time') return formatDurationShort(v)
    if (metric === 'sessions') return String(v)
    if (metric === 'distance') return formatSportDistance(v, sport === 'all' ? 'ride' : sport, units)
    if (metric === 'kj') return `${Math.round(v).toLocaleString()} kJ`
    if (metric === 'tss') return String(Math.round(v))
    return `${v.toFixed(2)} W/kg`
  }

  if (error) return <Empty title="Couldn't load the boards">{error}</Empty>
  const rows = acts ? leaderboard(riders, acts, sport, metric, from, to) : []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented ariaLabel="Sport" value={sport} onChange={setSport} options={BOARD_SPORTS} />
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
          {metrics.map((m) => (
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
              {/* the count goes under the name: "2 rides · 1 run · 3 other" beside it leaves a phone no room for the name */}
              <div className="min-w-0 flex-1">
                <Link to="/community/rider/$userId" params={{ userId: r.rider.userId }} className="block truncate text-sm font-medium hover:text-accent">
                  <GoldName userId={r.rider.userId}>{r.rider.name}</GoldName>
                  {r.rider.userId === me && ' (you)'}
                </Link>
                {metric !== 'wkg' && <div className="text-xs text-ink-faint">{(sport === 'all' ? mixWords(r.counts) : null) ?? countWords(r.sessions, sport)}</div>}
              </div>
              <span className="shrink-0 text-right font-display text-lg font-bold tabular-nums">{show(r.value)}</span>
            </li>
          ))}
        </ol>
      )}
      {sport !== 'ride' && (
        <p className="text-xs text-ink-faint" data-testid="boards-counts">
          {sport === 'all' ? 'Rides, plus the runs, swims and other sessions' : BOARD_NOTE[sport]} friends share from Garmin Connect or log themselves (Settings → Community).
        </p>
      )}
      <HillBoard />
      <HogsOfTheWeek />
      <HogBoards />
      <GarminTotalsCredit />
    </div>
  )
}
