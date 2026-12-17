// Home's velodrome: each friend's riding this week, from the feed (every ride they share, synced ones as their totals,
// `community.activities`), read when Home opens and again whenever the friends list comes back after a sync, so a
// friend's new ride turns up without a reload. Only the numbers the feed already shows friends.
import { useEffect, useMemo, useState } from 'react'
import type { FeedActivity } from '@core/community/activity'
import { useCloud } from '../cloud/runtime'
import { friendWeeks, weekStart, type WeekTotals } from '@core/home/week-totals'
import { community } from './client'
import { useCommunity } from './runtime'

const DAY = 86_400_000

/** Each accepted friend who rode since Monday, by user id; empty signed out or with no friends. */
export function useFriendWeeks(now: number): Map<string, WeekTotals> {
  const signedIn = useCloud((s) => s.status.signedIn)
  const friends = useCommunity((s) => s.friends)
  const ids = useMemo(() => new Set(friends.filter((f) => f.direction === 'friend').map((f) => f.userId)), [friends])
  const from = weekStart(now)
  const on = signedIn && ids.size > 0
  const [rows, setRows] = useState<FeedActivity[]>([])
  useEffect(() => {
    if (!on) return
    let live = true
    community
      .activities(from, Date.now() + DAY)
      .then((a) => live && setRows(a))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [on, ids, from])
  // signed out, or no friends left: nobody's week, whatever was read before
  return useMemo(() => (on ? friendWeeks(rows, ids, now) : new Map<string, WeekTotals>()), [on, rows, ids, now])
}
