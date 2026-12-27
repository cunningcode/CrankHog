// The Inbox's Recent list: what friends and crew-mates did that concerns this rider (kudos, reactions and comments on
// their rides, cheers, smack board mentions, waves, accepted requests, workouts they sent, bets), grouped and worded,
// and which of it is new since the rider last looked. Pure: the page gathers the events (renderer/src/community/inbox.ts).
import { describeBet } from '../crew-race/book'
import type { Bet } from '../crew-race/types'
import type { ReactionKind } from './social'

/** How far back Recent reaches. */
export const INBOX_WINDOW_MS = 30 * 86_400_000
/** The most items Recent lists. */
export const INBOX_MAX_ITEMS = 60

export type InboxKind = 'kudos' | 'reaction' | 'comment' | 'cheer' | 'mention' | 'wave' | 'friend' | 'gift' | 'bet-taken' | 'bet-offered' | 'bet-on-you' | 'book-bet'

/** One thing that happened, from one rider. */
export interface InboxEvent {
  /** Stable across refreshes (a row's own id, or what it's about and who). */
  id: string
  kind: InboxKind
  from: string
  /** Their name, where the row came with it (crew-mates who aren't friends); otherwise the friends list names them. */
  fromName?: string
  at: number
  /** The ride it's about: the shared activity's id and name. */
  rideId?: string
  rideName?: string
  /** It's on a run, swim or other session of theirs, not a ride: `rideId` and `rideName` are that session's. */
  sport?: 'run' | 'swim' | 'other'
  reaction?: ReactionKind
  /** What they wrote: a comment, a cheer, a smack board post, a gift's note. */
  body?: string
  crewId?: string
  crewName?: string
  raceName?: string
  /** A workout they sent, and whether it went into the library. */
  workoutName?: string
  accepted?: boolean
  /** A wave back at the rider's own. */
  back?: boolean
  /** A bet's legs, worded with the rider as "you" (`describeBet`), and its stake. */
  bet?: string
  stake?: number
  /** The stake is Hogbucks, not dollars. */
  hog?: boolean
}

/** A line in Recent: one event, or several riders doing the same to one ride (kudos, reactions). */
export interface InboxItem {
  key: string
  kind: InboxKind
  /** Who, newest first, each once. */
  from: string[]
  /** The newest event's time. */
  at: number
  /** The newest event, which says what it's about. */
  lead: InboxEvent
  events: InboxEvent[]
  /** Something in it came after the rider last looked. */
  unseen: boolean
}

/**
 * What counts as new. Waves were already shown as they came (a toast, a notification on the Mac), and a workout a
 * friend sent counted while it waited for an answer: both are listed, never counted again. A bet put up for the whole
 * crew isn't aimed at the rider, and a busy book would keep the badge lit: listed, not counted.
 */
const COUNTS: Record<InboxKind, boolean> = {
  kudos: true,
  reaction: true,
  comment: true,
  cheer: true,
  mention: true,
  wave: false,
  friend: true,
  gift: false,
  'bet-taken': true,
  'bet-offered': false,
  'bet-on-you': true,
  'book-bet': true,
}

/** Kudos and reactions on one ride make one line; everything else is a line of its own. */
const groupKey = (e: InboxEvent): string => (e.kind === 'kudos' || e.kind === 'reaction' ? `${e.kind}:${e.rideId ?? ''}` : `${e.kind}:${e.id}`)

/** Recent, newest first: events in the window grouped into lines, each marked new when it has anything after `seenAt`. */
export function groupInbox(events: readonly InboxEvent[], seenAt: number, now: number): InboxItem[] {
  const from = now - INBOX_WINDOW_MS
  const seen = new Set<string>()
  const groups = new Map<string, InboxEvent[]>()
  for (const e of [...events].sort((a, b) => b.at - a.at)) {
    if (e.at < from || seen.has(e.id)) continue
    seen.add(e.id)
    const k = groupKey(e)
    const g = groups.get(k)
    if (g) g.push(e)
    else groups.set(k, [e])
  }
  const items: InboxItem[] = []
  for (const [key, es] of groups) {
    const lead = es[0]!
    items.push({ key, kind: lead.kind, from: [...new Set(es.map((e) => e.from))], at: lead.at, lead, events: es, unseen: COUNTS[lead.kind] && lead.at > seenAt })
  }
  return items.sort((a, b) => b.at - a.at).slice(0, INBOX_MAX_ITEMS)
}

/** How many lines of Recent are new: what the badges add to what's waiting. */
export function unseenCount(events: readonly InboxEvent[], seenAt: number, now: number): number {
  return groupInbox(events, seenAt, now).filter((i) => i.unseen).length
}

/** 'Jax', 'Jax and Sam', 'Jax, Sam and Kim', 'Jax, Sam and 3 others'. */
export function namesLine(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? 'Someone'
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`
}

const ride = (e: InboxEvent) => {
  if (e.sport === 'run' || e.sport === 'swim') return `your ${e.sport}`
  if (e.sport) return e.rideName && e.rideName !== 'Workout' ? `your session ${e.rideName}` : 'your workout'
  return e.rideName ? `your ride ${e.rideName}` : 'your ride'
}
const money = (stake: number | undefined, hog?: boolean) => (stake ? (hog ? ` (${stake.toLocaleString('en-US')} Hogbucks)` : ` ($${stake})`) : '')

/** What a line says after the names: 'gave kudos to your ride Morning Ride'. Quotes (a comment, a cheer) go under it. */
export function inboxWhat(item: Pick<InboxItem, 'kind' | 'lead'>): string {
  const e = item.lead
  switch (item.kind) {
    case 'kudos':
      return `gave kudos to ${ride(e)}`
    case 'reaction':
      return `reacted to ${ride(e)}`
    case 'comment':
      return `commented on ${ride(e)}`
    case 'cheer':
      return `cheered you on for ${e.raceName ?? 'your race'}`
    case 'mention':
      return `mentioned you on ${e.crewName ? `${e.crewName}’s` : 'the'} smack board`
    case 'wave':
      return e.back ? 'waved back' : 'waved at you'
    case 'friend':
      return 'accepted your friend request'
    case 'gift':
      return e.accepted ? `sent you ${e.workoutName ?? 'a workout'}, now in your library under Custom` : `sent you ${e.workoutName ?? 'a workout'}`
    case 'bet-taken':
      return `took your bet${money(e.stake, e.hog)}: ${e.bet ?? ''}`
    case 'bet-offered':
      return `put up a bet${e.crewName ? ` in ${e.crewName}` : ''}${money(e.stake, e.hog)}: ${e.bet ?? ''}`
    case 'bet-on-you':
      return `bet on you${money(e.stake, e.hog)}: ${e.bet ?? ''}`
    case 'book-bet':
      return `bet with your book${money(e.stake, e.hog)}: ${e.bet ?? ''}`
  }
}

/** The race a crew's bets are on, for the events they make. */
export interface BetRace {
  crewId: string
  crewName: string
  raceName: string
}

/**
 * The bets on a crew race that concern this rider, as events: an offer of theirs someone took, an offer up for the
 * crew they could take, a bet that names them, and a bet with the book they run. Their own bets otherwise say nothing.
 */
export function betEvents(bets: readonly Bet[], me: string, race: BetRace, name: (id: string) => string): InboxEvent[] {
  const words = (b: Bet) => describeBet(b, (id) => (id === me ? 'you' : name(id)))
  const out: InboxEvent[] = []
  const base = { crewId: race.crewId, crewName: race.crewName, raceName: race.raceName }
  for (const b of bets) {
    const hog = b.currency === 'hog' ? { hog: true } : {}
    const names = b.legs.some((l) => l.rider === me || (l.market === 'h2h' && l.other === me))
    if (b.bettor === me) {
      if (b.via === 'offer' && b.counter && b.counter !== me) out.push({ ...base, id: `bet-taken:${b.id}`, kind: 'bet-taken', from: b.counter, at: b.takenAt ?? b.at, bet: words(b), stake: b.stake, ...hog })
      continue
    }
    if (b.via === 'book' && b.counter === me) out.push({ ...base, id: `book-bet:${b.id}`, kind: 'book-bet', from: b.bettor, at: b.at, bet: words(b), stake: b.stake, ...hog })
    else if (names) out.push({ ...base, id: `bet-on-you:${b.id}`, kind: 'bet-on-you', from: b.bettor, at: b.at, bet: words(b), stake: b.stake, ...hog })
    else if (b.via === 'offer' && b.counter === null) out.push({ ...base, id: `bet-offered:${b.id}`, kind: 'bet-offered', from: b.bettor, at: b.at, bet: words(b), stake: b.stake, ...hog })
  }
  return out
}
