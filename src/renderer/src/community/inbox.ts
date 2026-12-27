// The Inbox's Recent list. What the cloud is asked for on its own (kudos, reactions and comments on this rider's
// rides, friend requests of theirs accepted, cheers, waves, and the bets on their crews' races that concern them,
// where the book is) is read after each sync pass and on opening the Inbox (runtime.ts refreshRecent), never on every
// Community refresh; what the store already has (smack board mentions, workouts friends sent that were answered) is
// worked out from it as it changes. Grouping, wording and what's new are core/community/inbox.ts; when the rider last
// looked is kept per device (per profile), like the smack board's was.
import { betEvents, INBOX_WINDOW_MS, type InboxEvent } from '@core/community/inbox'
import { profileKey } from '../platform/web-profiles'
import { settingsStore } from '../stores/settings'
import { community } from './client'
import { bookShown } from './crew-race'
import type { CommunityState } from './runtime'

/** Waves are kept two days. */
const WAVES_MS = 2 * 86_400_000
/** A race's bets stay in Recent this long after it starts (results come in, the crew settles up). */
const BETS_AFTER_START_MS = 30 * 86_400_000

const SEEN = profileKey('crankhog.community.inboxSeenAt')

/**
 * When this device last showed the rider their Inbox. The first time there's none, it's now: an update never opens
 * on a month of old kudos all counted as new.
 */
export function inboxSeenAt(now = Date.now()): number {
  try {
    const had = Number(localStorage.getItem(SEEN))
    if (had > 0) return had
    localStorage.setItem(SEEN, String(now))
  } catch {
    // a device that keeps nothing counts from now each time
  }
  return now
}

/** The rider has seen everything up to `at`. */
export function writeInboxSeen(at: number): boolean {
  try {
    if (at <= inboxSeenAt()) return false
    localStorage.setItem(SEEN, String(at))
    return true
  } catch {
    return false
  }
}

/** Recent's events from what the store already holds: smack board mentions, and workouts friends sent once answered. */
export function stateEvents(s: Pick<CommunityState, 'profile' | 'mentions' | 'gifts'>, now = Date.now()): InboxEvent[] {
  const me = s.profile?.userId
  if (!me) return []
  const since = now - INBOX_WINDOW_MS
  const out: InboxEvent[] = []
  for (const m of s.mentions) out.push({ id: `mention:${m.id}`, kind: 'mention', from: m.author, fromName: m.name, at: m.at, crewId: m.crewId, crewName: m.crewName, ...(m.body ? { body: m.body } : {}) })
  for (const g of s.gifts) {
    if (g.to !== me || g.status === 'pending' || g.at < since) continue
    out.push({ id: `gift:${g.id}`, kind: 'gift', from: g.from, at: g.at, workoutName: g.name, accepted: g.status === 'accepted', ...(g.note ? { body: g.note } : {}) })
  }
  return out
}

/** Everything in Recent: the store's own, and what was last read for it (`recent`). */
export function inboxEvents(s: Pick<CommunityState, 'profile' | 'mentions' | 'gifts' | 'recent'>, now = Date.now()): InboxEvent[] {
  return [...stateEvents(s, now), ...s.recent]
}

/** What Recent asks the cloud for itself, with the crews and friends the store has. */
export async function loadRecent(s: Pick<CommunityState, 'profile' | 'friends' | 'crews'>, now = Date.now()): Promise<InboxEvent[]> {
  const me = s.profile?.userId
  if (!me) return []
  const since = now - INBOX_WINDOW_MS
  const out: InboxEvent[] = []

  // each part on its own: one failing (an older database, no network for a moment) leaves the rest
  const [activity, cheers, waves, bets] = await Promise.all([
    community.inboxActivity(since).catch(() => null),
    community.cheers().catch(() => []),
    settingsStore.getState().community.waves ? community.waves(now - WAVES_MS).catch(() => []) : Promise.resolve([]),
    bookShown() ? crewBets(s, me, now).catch(() => []) : Promise.resolve([]),
  ])
  for (const r of activity?.onMyRides ?? []) {
    const id = r.kind === 'comment' ? `comment:${r.id}` : r.kind === 'kudos' ? `kudos:${r.activityId}:${r.userId}` : `reaction:${r.activityId}:${r.userId}:${r.reaction}`
    out.push({ id, kind: r.kind, from: r.userId, at: r.at, rideId: r.activityId, ...(r.rideName ? { rideName: r.rideName } : {}), ...(r.sport ? { sport: r.sport } : {}), ...(r.body ? { body: r.body } : {}), ...(r.reaction ? { reaction: r.reaction } : {}) })
  }
  for (const f of activity?.accepted ?? []) out.push({ id: `friend:${f.userId}`, kind: 'friend', from: f.userId, at: f.at })
  for (const c of cheers) {
    if (c.to !== me || c.at < since) continue
    out.push({ id: `cheer:${c.id}`, kind: 'cheer', from: c.from, at: c.at, body: c.body, ...(c.raceName ? { raceName: c.raceName } : {}) })
  }
  for (const w of waves) out.push({ id: `wave:${w.id}`, kind: 'wave', from: w.from, fromName: w.name, at: w.at, back: w.back })
  out.push(...bets)
  return out
}

/** The bets on this rider's crews' races that concern them, named from each race's entries (crew-mates aren't all friends). */
async function crewBets(s: Pick<CommunityState, 'friends' | 'crews'>, me: string, now: number): Promise<InboxEvent[]> {
  const crews = s.crews.filter((c) => c.myStatus === 'member')
  const per = await Promise.all(
    crews.map(async (crew): Promise<InboxEvent[]> => {
      // one crew's race failing (an older database, a race just cleared) leaves the others' bets
      try {
        const race = await community.crewRace(crew.id)
        if (!race || now > race.startsAt + BETS_AFTER_START_MS) return []
        const [bets, entries] = await Promise.all([community.raceBets(race.id), community.raceEntries(race.id).catch(() => [])])
        const names = new Map([...s.friends.map((f) => [f.userId, f.name] as const), ...entries.map((e) => [e.userId, e.name] as const)])
        const name = (id: string) => names.get(id) ?? 'A crew-mate'
        return betEvents(bets, me, { crewId: crew.id, crewName: crew.name, raceName: race.name }, name).map((e) => ({ ...e, fromName: name(e.from) }))
      } catch {
        return []
      }
    }),
  )
  return per.flat()
}
