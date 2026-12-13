import { useEffect, useState } from 'react'
import { useNow } from '../../ui/useNow'
import type { FeedActivity } from '@core/community/activity'
import { challengeProgress, challengesFor, daysLeft, monthKey, monthOfKey, nextMonthStart, type Challenge, type ChallengeKind } from '@core/community/boards'
import { displayElevation, distanceUnit, elevationUnit, formatLongDistance, type UnitSystem } from '@core/units'
import { community } from '../../community/client'
import { ridersOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { CustomChallenges } from './CustomChallenges'
import { GarminTotalsCredit } from '../garmin/GarminCredit'
import { Empty, RiderFace } from './shared'

const amount = (kind: ChallengeKind, v: number, units: UnitSystem): string =>
  kind === 'distance'
    ? `${Number(formatLongDistance(v, units, 0)).toLocaleString()} ${distanceUnit(units)}`
    : kind === 'time'
      ? `${(v / 3600).toFixed(1)} h`
      : `${Math.round(displayElevation(v, units)).toLocaleString()} ${elevationUnit(units)}`

/** The title and line in the rider's own units: 500 km is 311 mi, Everest is 29,032 ft. */
function words(c: Challenge, units: UnitSystem): { title: string; blurb: string } {
  if (c.kind === 'distance') return { title: amount(c.kind, c.goal, units), blurb: `Ride ${amount(c.kind, c.goal, units)} this month.` }
  if (c.kind === 'climb') return { title: c.title, blurb: `Climb ${amount(c.kind, c.goal, units)} this month, the height of Everest.` }
  return { title: c.title, blurb: c.blurb }
}

function Bar({ value, goal }: { value: number; goal: number }) {
  const pct = Math.min(100, (value / goal) * 100)
  return (
    <div className="h-2 overflow-hidden rounded-full bg-panel-3" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={pct >= 100 ? 'h-full bg-good' : 'h-full bg-accent'} style={{ width: `${pct}%` }} />
    </div>
  )
}

/** This month's three challenges: your progress, who joined, and how far they got. */
export function ChallengesTab() {
  const state = useCommunity((s) => s)
  const riders = ridersOf(state)
  const me = state.profile?.userId ?? ''
  const units = useSettings((s) => s.units)
  const now = useNow()
  const month = monthKey(now)
  const challenges = challengesFor(month)
  const [acts, setActs] = useState<FeedActivity[] | null>(null)
  const [entries, setEntries] = useState<{ challengeId: string; userId: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    const start = monthOfKey(month)
    Promise.all([community.activities(start, nextMonthStart(start)), community.entries(challengesFor(month).map((c) => c.id))])
      .then(([a, e]) => {
        if (!live) return
        setActs(a)
        setEntries(e)
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [month])

  const toggle = async (c: Challenge, on: boolean) => {
    setBusy(c.id)
    try {
      await community.join(c.id, on)
      setEntries((es) => (on ? [...es, { challengeId: c.id, userId: me }] : es.filter((e) => !(e.challengeId === c.id && e.userId === me))))
    } finally {
      setBusy(null)
    }
  }

  if (error) return <Empty title="Couldn't load the challenges">{error}</Empty>
  if (!acts) return <div className="py-10 text-center text-sm text-ink-dim">Loading…</div>
  return (
    <>
    <div className="grid gap-4 lg:grid-cols-3">
      {challenges.map((c) => {
        const joined = entries.some((e) => e.challengeId === c.id && e.userId === me)
        const mine = challengeProgress(c, acts, me)
        const board = riders
          .filter((r) => entries.some((e) => e.challengeId === c.id && e.userId === r.userId))
          .map((r) => ({ r, v: challengeProgress(c, acts, r.userId) }))
          .sort((a, b) => b.v - a.v)
        return (
          <section key={c.id} className="flex flex-col rounded-2xl border border-line bg-panel p-5" data-testid="challenge">
            <div className="eyebrow">{daysLeft(c, now) === 1 ? 'Last day' : `${daysLeft(c, now)} days left`}</div>
            <h3 className="mt-1 font-display text-2xl font-bold">{words(c, units).title}</h3>
            <p className="text-sm text-ink-dim">{words(c, units).blurb}</p>
            <div className="mt-4">
              <div className="mb-1 flex justify-between text-sm">
                <span className="font-semibold">You</span>
                <span className="font-display font-bold tabular-nums">
                  {amount(c.kind, mine, units)} <span className="text-ink-faint">of {amount(c.kind, c.goal, units)}</span>
                </span>
              </div>
              <Bar value={mine} goal={c.goal} />
            </div>
            {board.filter((b) => b.r.userId !== me).length > 0 && (
              <ul className="mt-4 space-y-2">
                {board
                  .filter((b) => b.r.userId !== me)
                  .map(({ r, v }) => (
                    <li key={r.userId} className="flex items-center gap-2 text-sm">
                      <RiderFace rider={r} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between">
                          <span className="truncate">{r.name}</span>
                          <span className="font-display font-bold tabular-nums">{amount(c.kind, v, units)}</span>
                        </div>
                        <Bar value={v} goal={c.goal} />
                      </div>
                    </li>
                  ))}
              </ul>
            )}
            <div className="mt-auto pt-4">
              <Button size="sm" variant={joined ? 'ghost' : 'primary'} disabled={busy === c.id} onClick={() => void toggle(c, !joined)} data-testid="challenge-join">
                {joined ? 'Leave' : 'Join'}
              </Button>
              {!joined && <span className="ml-2 text-xs text-ink-faint">Joining puts you on your friends' board.</span>}
            </div>
          </section>
        )
      })}
    </div>
    <CustomChallenges />
    <GarminTotalsCredit />
    </>
  )
}
