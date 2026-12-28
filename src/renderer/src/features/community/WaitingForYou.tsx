// What's waiting on the rider's answer in Community, at the top of the Inbox
// tab: friend requests, duels a friend started, workouts friends sent, and
// invitations to crews, challenges and the book. What friends did that needs
// no answer is Recent, under it (InboxTab.tsx).
import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Check, Flag, Gift as GiftIcon, HandCoins, ListPlus, Swords, Trophy, UserPlus, Users, X } from 'lucide-react'
import type { Gift } from '@cloud/community'
import { giftMinutes, workoutFromGift } from '@core/community/gift'
import { METRIC_LABEL } from '@core/community/social'
import { METRIC_WORDS, waitingOnMe } from '@core/hogbucks/bets'
import { hogbucks } from '@core/hogbucks/ranks'
import { bookShown } from '../../community/crew-race'
import { hogbucksCloud } from '../../hogbucks/client'
import { refreshBets, useBets } from '../../hogbucks/bets'
import { useGameWaiting } from '@game/state'
import { GameWaitingLines } from '@game/ui'
import { dateKey } from '@core/workout/schedule'
import { community } from '../../community/client'
import { namesOf } from '../../community/riders'
import { refreshCommunity, useCommunity } from '../../community/runtime'
import { openReport } from '../../community/safety'
import { SafetyMenu } from './safety'
import { currentFtp } from '../../db/athlete-repo'
import { scheduleWorkout } from '../../plan/schedule-repo'
import { saveWorkout } from '../../workouts/library'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'
import { Section } from '../../ui/form'
import { useNow } from '../../ui/useNow'
import { RiderFace } from './shared'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

function GiftLine({ g, from }: { g: Gift; from: { userId: string; name: string; photo: string | null } }) {
  const now = useNow(60_000)
  const today = dateKey(now)
  const [day, setDay] = useState(today)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const minutes = giftMinutes(g.workout)
  const take = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const w = workoutFromGift(g.workout, g.name, from.name, Date.now())
      if (!w) throw new Error('That workout didn’t come through in a form CrankHog can ride. Ask them to send it again.')
      const ftp = await currentFtp()
      const saved = await saveWorkout(w, ftp?.ftpW ?? 200)
      if (day) await scheduleWorkout(day, { id: saved.id, name: saved.name })
      await community.answerGift(g.id, true)
      await refreshCommunity()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const decline = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await community.answerGift(g.id, false)
      await refreshCommunity()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="py-3" data-testid="gift">
      <div className="flex items-start gap-3">
        <RiderFace rider={from} size="sm" />
        <div className="min-w-0 flex-1 text-sm">
          <div>
            <span className="font-semibold">{from.name}</span> sent you <span className="font-semibold">{g.name}</span>
            {minutes ? <span className="text-ink-faint"> ({minutes} min)</span> : null}
          </div>
          {g.note && <p className="mt-0.5 text-ink-dim">“{g.note}”</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} aria-label="Day to ride it" className="w-auto" />
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void take()}>
              <Check className="size-3.5" /> Add to my calendar
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decline()}>
              No thanks
            </Button>
            <button
              type="button"
              onClick={() => openReport({ kind: 'gift', id: g.id, rider: { userId: from.userId, name: from.name } }, () => void refreshCommunity())}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-faint hover:text-bad pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:p-1"
              aria-label="Report this workout"
            >
              <Flag className="size-3.5" />
            </button>
          </div>
          {msg && <p className="mt-1 text-xs text-bad">{msg}</p>}
        </div>
      </div>
    </li>
  )
}

/** Friend requests, duels, gifts and invitations waiting for an answer; nothing when there are none. */
export function WaitingForYou() {
  const navigate = useNavigate()
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const me = state.profile?.userId
  const now = useNow(60_000)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // a friend's Hogbucks challenge, where bets are (never the iPhone)
  const myBets = useBets((s) => s.mine)
  const hogAsks = bookShown() && me ? waitingOnMe(myBets?.bets ?? [], me) : []
  const game = useGameWaiting(me)
  const duels = state.duels.filter((d) => d.status === 'pending' && d.opponent === me && d.endsAt > now)
  const gifts = state.gifts.filter((g) => g.status === 'pending' && g.to === me)
  const crews = state.crews.filter((c) => c.myStatus === 'invited')
  const challenges = state.challenges.filter((c) => c.myStatus === 'invited' && c.endsAt > now)
  const asks = state.bookieAsks
  const listAsks = state.listAsks
  const requests = state.friends.filter((f) => f.direction === 'incoming')
  if (requests.length + duels.length + hogAsks.length + game + gifts.length + crews.length + challenges.length + asks.length + listAsks.length === 0)
    return null
  const who = (id: string) => names.get(id) ?? { userId: id, name: 'A friend', photo: null, ftpW: null, weightKg: null }
  const answer = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      await refreshCommunity()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section title="Waiting for you">
      <ul className="divide-y divide-line pointer-coarse:[&_button]:min-h-11 pointer-coarse:[&_button]:min-w-11">
        {requests.map((f) => (
          <li key={f.userId} className="flex flex-wrap items-center gap-3 py-3 text-sm" data-testid="friend-request">
            <RiderFace rider={f} size="sm" />
            <span className="min-w-0 flex-1 basis-48">
              <span className="font-semibold">{f.name}</span> wants to be friends.
            </span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void answer(() => community.answerFriend(f.userId, true))}>
              <UserPlus className="size-3.5" /> Accept
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void answer(() => community.answerFriend(f.userId, false))}
              aria-label={`Decline ${f.name}’s request`}
            >
              <X className="size-3.5" />
            </Button>
            {/* a stranger's name and photo are first seen here: report or block them as on the Friends tab */}
            <SafetyMenu rider={{ userId: f.userId, name: f.name }} onBlocked={() => void refreshCommunity()} />
          </li>
        ))}
        {duels.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-3 text-sm" data-testid="duel-invite">
            <Swords className="size-4 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 basis-48">
              <span className="font-semibold">{who(d.challenger).name}</span> challenged you to a duel this week: most {METRIC_LABEL[d.metric].toLowerCase()} by
              Monday. The loser owes a coffee.
            </span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void answer(() => community.answerDuel(d.id, true))}>
              <Check className="size-3.5" /> Take it on
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void answer(() => community.answerDuel(d.id, false))}
              aria-label="Turn the duel down"
            >
              <X className="size-3.5" />
            </Button>
          </li>
        ))}
        {hogAsks.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-3 py-3 text-sm" data-testid="hogbucks-challenge">
            <Swords className="size-4 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 basis-48">
              <span className="font-semibold">{b.riders.find((r) => r.userId === b.owner)?.name ?? 'A friend'}</span> challenged you to a head to head:{' '}
              {METRIC_WORDS[b.metric].challenge.toLowerCase()}
              {b.metric === 'ftp20' && b.target ? ` (${Math.round(b.target)} W)` : ''}, {hogbucks(b.stake)} each, to the end of the week.
            </span>
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void answer(() => hogbucksCloud.answerChallenge(b.id, true).then(() => refreshBets()))}
            >
              <Check className="size-3.5" /> Take it
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void answer(() => hogbucksCloud.answerChallenge(b.id, false).then(() => refreshBets()))}
              aria-label="Turn the challenge down"
            >
              <X className="size-3.5" />
            </Button>
          </li>
        ))}
        <GameWaitingLines me={me} nameOf={(id) => who(id).name} />
        {gifts.map((g) => (
          <GiftLine key={g.id} g={g} from={who(g.from)} />
        ))}
        {crews.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
            <Users className="size-4 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 basis-48">
              {c.invitedBy ?? 'A friend'} asked you into the crew <span className="font-semibold">{c.name}</span>.
            </span>
            <Button size="sm" variant="secondary" onClick={() => void navigate({ to: '/community', search: { tab: 'crews' } })}>
              See it
            </Button>
            <button
              type="button"
              onClick={() => openReport({ kind: 'crew', id: c.id, rider: { userId: c.owner, name: 'the crew’s founder' } }, () => void refreshCommunity())}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-faint hover:text-bad pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:p-1"
              aria-label="Report this crew’s name"
            >
              <Flag className="size-3.5" />
            </button>
          </li>
        ))}
        {asks.map((a) => (
          <li key={a.raceId} className="flex flex-wrap items-center gap-3 py-3 text-sm" data-testid="bookie-ask">
            <HandCoins className="size-4 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 basis-48">
              <span className="font-semibold">{a.crewName}</span> wants you to run the book on <span className="font-semibold">{a.raceName}</span>: every bet
              placed with the book is against you. Play money, settled between you.
            </span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void answer(() => community.answerBookie(a.raceId, true))}>
              <Check className="size-3.5" /> Run the book
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void answer(() => community.answerBookie(a.raceId, false))}
              aria-label="Turn it down"
            >
              <X className="size-3.5" />
            </Button>
          </li>
        ))}
        {listAsks.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-3 text-sm" data-testid="race-list-ask">
            <ListPlus className="size-4 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 basis-48">
              <span className="font-semibold">{a.authorName}</span> asked to add “{a.body}” to the {a.list === 'week' ? 'race week list' : 'packing list'} for{' '}
              <span className="font-semibold">{a.raceName}</span> ({a.crewName}).
            </span>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void answer(() => community.answerRaceListItem(a.id, true))}>
              <Check className="size-3.5" /> Add it
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer(() => community.answerRaceListItem(a.id, false))} aria-label="Say no">
              <X className="size-3.5" />
            </Button>
            <button
              type="button"
              onClick={() => openReport({ kind: 'crew_list_item', id: a.id, rider: { userId: a.author, name: a.authorName } }, () => void refreshCommunity())}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-faint hover:text-bad pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:p-1"
              aria-label="Report this line"
            >
              <Flag className="size-3.5" />
            </button>
          </li>
        ))}
        {challenges.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
            <Trophy className="size-4 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 basis-48">
              {c.ownerName} asked you to the challenge <span className="font-semibold">{c.title}</span>.
            </span>
            <Button size="sm" variant="secondary" onClick={() => void navigate({ to: '/community', search: { tab: 'challenges' } })}>
              See it
            </Button>
            <button
              type="button"
              onClick={() => openReport({ kind: 'challenge', id: c.id, rider: { userId: c.owner, name: c.ownerName } }, () => void refreshCommunity())}
              className="grid min-h-11 min-w-11 place-items-center rounded-lg text-ink-faint hover:text-bad pointer-fine:min-h-0 pointer-fine:min-w-0 pointer-fine:p-1"
              aria-label="Report this challenge’s name"
              data-testid="challenge-invite-report"
            >
              <Flag className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {msg && (
        <p className="pt-1 text-sm text-bad" role="alert">
          {msg}
        </p>
      )}
      {gifts.length > 0 && (
        <p className="pt-1 text-xs text-ink-faint">
          <GiftIcon className="mr-1 inline size-3" />A gifted workout goes into your library under Custom, tagged “gift”.
        </p>
      )}
    </Section>
  )
}
