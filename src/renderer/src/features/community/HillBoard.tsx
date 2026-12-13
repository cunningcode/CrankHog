// Hog of the hill: the fastest friend up each climb on CrankHog's journeys,
// from everyone's best times on their profile cards.
import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Crown } from 'lucide-react'
import { hillBoard, type HillRow } from '@core/community/social'
import { climbInfo } from '../../community/course-outline'
import { namesOf } from '../../community/riders'
import { myHillTimes, useCommunity } from '../../community/runtime'
import { useSettings } from '../../stores/settings'
import { formatElevation } from '@core/units'
import { formatDurationShort } from '../../ui/format'
import { RiderFace } from './shared'
import { useClimbName } from '../../hogbucks/silly'

interface Named extends HillRow {
  climb: string
  course: string
  gainM: number
}

export function HillBoard() {
  const state = useCommunity((s) => s)
  const units = useSettings((s) => s.units)
  const names = namesOf(state)
  const me = state.profile?.userId ?? null
  const [rows, setRows] = useState<Named[] | null>(null)
  // a climb a friend (or you) named with the Hogbucks shop goes by that name here
  const climbName = useClimbName()
  useEffect(() => {
    let live = true
    void (async () => {
      const mine = me ? await myHillTimes() : []
      const board = hillBoard([...(me ? [{ userId: me, hills: mine }] : []), ...state.now.map((f) => ({ userId: f.userId, hills: f.hills }))])
      const out: Named[] = []
      for (const r of board) {
        const info = await climbInfo(r.courseId, r.climbId)
        if (info) out.push({ ...r, climb: climbName(r.courseId, r.climbId, info.climb.name), course: info.course, gainM: info.climb.gainM })
      }
      if (live) setRows(out)
    })()
    return () => {
      live = false
    }
  }, [me, state.now, climbName])
  return (
    <section className="mt-8" data-testid="hill-board">
      <h2 className="font-display text-xl font-bold">Hog of the hill</h2>
      <p className="mb-3 text-sm text-ink-dim">The fastest friend up each climb on CrankHog’s journeys. Climbs are timed from rides since December 2026, foot to top in one go.</p>
      {!rows ? (
        <div className="py-6 text-center text-sm text-ink-dim">Loading…</div>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong bg-panel px-6 py-6 text-center text-sm text-ink-dim">
          No climbs timed yet. Ride a journey with a climb (Stelvio, Alpe d’Huez, Ventoux…) and your time goes up here.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
          {rows.map((r) => {
            const top = r.times[0]!
            const holder = names.get(top.userId)
            return (
              <li key={`${r.courseId}|${r.climbId}`} className="flex items-center gap-3 px-4 py-3">
                <Crown className="size-4 shrink-0 text-ink-faint" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{r.climb}</div>
                  <div className="text-xs text-ink-faint">
                    {r.course} · {formatElevation(r.gainM, units)} up · {r.times.length} {r.times.length === 1 ? 'rider' : 'riders'}
                  </div>
                </div>
                {holder && <RiderFace rider={holder} size="sm" />}
                <Link to="/community/rider/$userId" params={{ userId: top.userId }} className="w-28 truncate text-sm hover:text-accent">
                  {top.userId === me ? 'You' : (holder?.name ?? 'A friend')}
                </Link>
                <span className="w-20 text-right font-display text-lg font-bold tabular-nums">{formatDurationShort(top.seconds)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
