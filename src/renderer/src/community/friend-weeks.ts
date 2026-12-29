// Home's velodrome: each friend's riding this week, from the feed (every ride they share, synced ones as their totals,
// `community.activities`), read when Home opens and again whenever the friends list comes back after a sync, so a
// friend's new ride turns up without a reload. Only the numbers the feed already shows friends. Beside it, the
// Hogbucks everyone earned this week (hogbucks_week_track: yours, and a friend's only while they show their meter),
// and friends' avatar cards, so a friend with no photo still has a face.
import { useEffect, useMemo, useState } from 'react'
import type { AvatarCard } from '@core/avatar/card'
import type { FeedActivity } from '@core/community/activity'
import { useCloud } from '../cloud/runtime'
import { friendWeeks, weekStart, type WeekTotals } from '@core/home/week-totals'
import { hogbucksSocial } from '../hogbucks/social'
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

/**
 * Hogbucks earned since Monday, by user id: the rider's own and each friend's who shows their meter. Null signed out,
 * in a build without the cloud, or until the first read comes back (the track shows distance until then). Read again
 * as the friends list comes back after each sync, which is also when new Hogbucks have been paid.
 */
export function useWeekHogbucks(now: number): Map<string, number> | null {
  const signedIn = useCloud((s) => s.status.signedIn)
  const friends = useCommunity((s) => s.friends)
  const from = weekStart(now)
  const [got, setGot] = useState<{ from: number; earned: Map<string, number> } | null>(null)
  useEffect(() => {
    if (!signedIn) return
    let live = true
    hogbucksSocial
      .week(from)
      .then((b) => live && setGot({ from, earned: new Map(b.riders.map((r) => [r.userId, r.meter])) }))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [signedIn, friends, from])
  return signedIn && got?.from === from ? got.earned : null
}

// a friend's avatar card changes rarely: read once a session each, and shared by every Home visit
const cards = new Map<string, Promise<AvatarCard | null>>()
// the ones that are in, so a face shown again has its picture from the first frame
const cardsIn = new Map<string, AvatarCard>()

function readCard(id: string): Promise<AvatarCard | null> {
  const known = cards.get(id)
  if (known) return known
  const p = community
    .riderAvatar(id)
    .then((card) => {
      if (card) cardsIn.set(id, card)
      return card
    })
    .catch(() => {
      cards.delete(id)
      return null
    })
  cards.set(id, p)
  return p
}

/** One friend's avatar card, or null until it's in, without one, or for no `id` (nothing is asked). */
export function useFriendCard(id: string | null): AvatarCard | null {
  const [got, setGot] = useState<{ id: string; card: AvatarCard | null } | null>(null)
  useEffect(() => {
    if (!id) return
    let live = true
    void readCard(id).then((card) => live && setGot({ id, card }))
    return () => {
      live = false
    }
  }, [id])
  if (!id) return null
  return got?.id === id ? got.card : (cardsIn.get(id) ?? null)
}

/** Friends' avatar cards by user id, as they come in; a friend without one (or not read yet) isn't in the map. */
export function useFriendCards(ids: readonly string[]): Map<string, AvatarCard> {
  const [got, setGot] = useState<Map<string, AvatarCard>>(() => new Map())
  const key = [...ids].sort().join(',')
  useEffect(() => {
    let live = true
    for (const id of key ? key.split(',') : []) {
      void readCard(id).then((card) => {
        if (live && card) setGot((m) => (m.get(id) === card ? m : new Map(m).set(id, card)))
      })
    }
    return () => {
      live = false
    }
  }, [key])
  return got
}
