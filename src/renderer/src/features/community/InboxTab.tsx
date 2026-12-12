// The Inbox tab: what's waiting on the rider's answer (WaitingForYou.tsx), then
// Recent, what friends and crew-mates did that concerns them (kudos, reactions
// and comments on their rides, cheers, mentions, waves, accepted requests,
// workouts sent, bets), each a way to where it happened. Opening it marks
// Recent seen on this device; what came since the last look keeps its dot for
// the visit.
import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { AtSign, Gift, Hand, HandCoins, MessageCircle, PartyPopper, ThumbsUp, UserCheck } from 'lucide-react'
import { timeAgo } from '@core/community/boards'
import { groupInbox, inboxWhat, namesLine, type InboxItem, type InboxKind } from '@core/community/inbox'
import { bookShown } from '../../community/crew-race'
import { inboxEvents, inboxSeenAt } from '../../community/inbox'
import { namesOf } from '../../community/riders'
import { markInboxSeen, refreshRecent, useCommunity } from '../../community/runtime'
import { Section } from '../../ui/form'
import { useNow } from '../../ui/useNow'
import { ReactionIcon } from './reaction-icons'
import { Empty, RiderFace } from './shared'
import { WaitingForYou } from './WaitingForYou'

const ICON: Record<InboxKind, typeof ThumbsUp> = {
  kudos: ThumbsUp,
  reaction: ThumbsUp,
  comment: MessageCircle,
  cheer: PartyPopper,
  mention: AtSign,
  wave: Hand,
  friend: UserCheck,
  gift: Gift,
  'bet-taken': HandCoins,
  'bet-offered': HandCoins,
  'bet-on-you': HandCoins,
  'book-bet': HandCoins,
}

export function InboxTab() {
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const now = useNow(60_000)
  // what was new when the tab opened keeps its dot while it's open; the badges clear at once
  const [lastLook] = useState(() => inboxSeenAt())
  const items = groupInbox(inboxEvents(state, now), lastLook, now)
  const newest = items[0]?.at ?? 0
  // Recent is read after each sync, and again on opening the Inbox
  useEffect(() => {
    void refreshRecent()
  }, [])
  useEffect(() => {
    // the database's clock can be a little ahead of this device's: never leave its newest line counted as new
    markInboxSeen(Math.max(Date.now(), newest))
  }, [newest])

  return (
    <div className="space-y-6">
      <WaitingForYou />
      <Section title="Recent">
        {items.length === 0 ? (
          <div className="py-2">
            <Empty title="Nothing yet">
              Kudos and comments on your rides, cheers, mentions on a crew’s smack board{bookShown() ? ', workouts friends send you and bets on your races' : ' and workouts friends send you'} show up here.
            </Empty>
          </div>
        ) : (
          <ul className="divide-y divide-line" data-testid="inbox-recent">
            {items.map((item) => (
              <RecentLine key={item.key} item={item} names={names} now={now} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  )
}

function RecentLine({ item, names, now }: { item: InboxItem; names: ReturnType<typeof namesOf>; now: number }) {
  const navigate = useNavigate()
  const e = item.lead
  // someone no longer a friend: a crew-mate, where it's a crew's (their name comes with it), otherwise just someone
  const stranger = item.kind === 'mention' || item.kind.startsWith('bet') || item.kind === 'book-bet' ? 'A crew-mate' : 'Someone'
  const riders = item.from.map((id) => names.get(id) ?? { userId: id, name: item.events.find((x) => x.from === id)?.fromName ?? stranger, photo: null })
  const Icon = ICON[item.kind]
  const reactions = item.kind === 'reaction' ? [...new Set(item.events.map((x) => x.reaction).filter((k) => k !== undefined))] : []
  const quote = item.kind === 'comment' || item.kind === 'cheer' || item.kind === 'mention' || item.kind === 'gift' ? e.body : undefined

  const open = () => {
    switch (item.kind) {
      case 'kudos':
      case 'reaction':
      case 'comment':
        // the ride's feed card, first: its kudos, reactions and comments, and a reply
        if (e.rideId) void navigate({ to: '/community', search: { tab: 'feed', ride: e.rideId } })
        return
      case 'mention':
      case 'bet-taken':
      case 'bet-offered':
      case 'bet-on-you':
      case 'book-bet':
        if (e.crewId) void navigate({ to: '/community/crew/$crewId', params: { crewId: e.crewId }, search: { tab: item.kind === 'mention' ? 'smack' : 'book' } })
        return
      case 'cheer':
        // a friend's cheers for the rider's next race are on Home
        void navigate({ to: '/' })
        return
      case 'gift':
        void navigate({ to: '/workouts' })
        return
      case 'wave':
      case 'friend':
        void navigate({ to: '/community/rider/$userId', params: { userId: e.from } })
        return
    }
  }

  return (
    <li data-testid="inbox-line" data-kind={item.kind} data-unseen={item.unseen || undefined}>
      <button type="button" onClick={open} className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-lg px-2 py-3 text-left text-sm hover:bg-panel-2">
        <RiderFace rider={riders[0]!} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block">
            <span className="font-semibold">{namesLine(riders.map((r) => r.name))}</span> {inboxWhat(item)}
            {reactions.length > 0 && (
              <span className="ml-1.5 inline-flex translate-y-0.5 gap-1 text-ink-dim">
                {reactions.map((k) => (
                  <ReactionIcon key={k} kind={k} className="size-3.5" />
                ))}
              </span>
            )}
          </span>
          {quote && <span className="mt-0.5 line-clamp-2 block text-ink-dim">“{quote}”</span>}
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-faint">
            <Icon className="size-3" aria-hidden />
            {timeAgo(item.at, now)}
          </span>
        </span>
        {item.unseen && <span className="mt-2 size-2 shrink-0 rounded-full bg-accent" role="img" aria-label="New" />}
      </button>
    </li>
  )
}
