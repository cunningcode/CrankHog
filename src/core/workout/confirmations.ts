// A session the rider marked done by hand, and the recording of it that arrives
// later (a watch that syncs in the evening, a FIT file dropped in): the two are
// one session, so the recording takes the hand entry's place and nothing counts
// twice. Which recording is which hand entry's is worked out here;
// renderer plan/session-done.ts carries it out.
import type { SportGroup } from '../sport/group'
import { dateKey } from './schedule'

/** A session as the match sees it: when, what sport, how long. */
export interface SessionSpan {
  id: string
  startedAt: number
  group: SportGroup
  movingS: number
}

export interface ConfirmedSpan extends SessionSpan {
  /** The calendar entry it marked done. */
  entryId: string
}

/** The plan's sessions of a sport on a day, `day|sport`: how many. */
export type PlannedCounts = ReadonlyMap<string, number>

export const dayAndSport = (day: string, sport: SportGroup) => `${day}|${sport}`

/** A recording this many times longer or shorter than what the rider typed is some other session. */
const LENGTH_FACTOR = 2

/**
 * Hand entry id → the recording that takes its place: the same day and sport, a length in the same region, the nearest
 * length first, each recording once. `taken`: recordings the rider already said were another session. With more
 * sessions of the sport planned that day than recorded, nothing is matched yet: the recording may be the other one's.
 */
export function matchConfirmed(confirmed: readonly ConfirmedSpan[], recorded: readonly SessionSpan[], opts: { planned: PlannedCounts; taken?: ReadonlySet<string> }): Map<string, string> {
  const key = (s: SessionSpan) => dayAndSport(dateKey(s.startedAt), s.group)
  const free = new Map<string, SessionSpan[]>()
  const all = new Map<string, number>()
  for (const r of recorded) {
    all.set(key(r), (all.get(key(r)) ?? 0) + 1)
    if (!opts.taken?.has(r.id)) free.set(key(r), [...(free.get(key(r)) ?? []), r])
  }
  const pairs = confirmed.flatMap((c) =>
    (opts.planned.get(key(c)) ?? 0) > (all.get(key(c)) ?? 0)
      ? []
      : (free.get(key(c)) ?? []).flatMap((r) => {
          const off = c.movingS > 0 && r.movingS > 0 ? Math.max(c.movingS / r.movingS, r.movingS / c.movingS) : Infinity
          return off <= LENGTH_FACTOR ? [{ c, r, off }] : []
        }),
  )
  const out = new Map<string, string>()
  const used = new Set<string>()
  for (const { c, r } of pairs.sort((a, b) => a.off - b.off || a.c.startedAt - b.c.startedAt || a.r.id.localeCompare(b.r.id))) {
    if (out.has(c.id) || used.has(r.id)) continue
    out.set(c.id, r.id)
    used.add(r.id)
  }
  return out
}
