import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { Check, ChevronRight, Copy, Inbox, UserCircle, UserPlus, X } from 'lucide-react'
import { formatFriendCode } from '@core/community/boards'
import type { Rank } from '@core/hogbucks/ranks'
import type { AddFriendResult, FriendRow } from '@cloud/community'
import { community } from '../../community/client'
import { refreshCommunity, useCommunity, useWaitingCount } from '../../community/runtime'
import { useFreshPresence } from '../../community/fresh-presence'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section } from '../../ui/form'
import { ContactEmail } from '../support/ContactEmail'
import { SafetyMenu } from './safety'
import { WaveButton } from './WaveButton'
import { WatchButton } from '../watch/WatchButton'
import { Empty, RiderFace } from './shared'
import { CrewmatesSection } from './CrewmateFriends'
import { RiderSearch } from './RiderSearch'
import { PresenceDot, PresenceWords } from './Presence'
import { usePresence } from '../../community/use-presence'
import { useHogRanks } from '../../hogbucks/social'
import { GoldName, RiderTitle } from '../hogbucks/Flair'
import { RankBadge } from '../hogbucks/HogCoin'

const SAID: Record<AddFriendResult, string> = {
  requested: 'Request sent. They’ll see it in their Community Inbox.',
  accepted: 'You’re friends now: they had already asked.',
  pending: 'You’ve already asked them. It’s up to them now.',
  already: 'You’re already friends.',
  self: 'That’s you.',
  not_found: 'No CrankHog rider with that email or code. They need to sign in to the app once first.',
  no_profile: 'Give it a moment: your profile is still on its way up. Try again shortly.',
  blocked: 'You blocked them. Unblock them in Settings → Community first.',
  banned: 'Your Community account was closed for breaking the Community terms.',
}

function FriendLine({ f, rank, children }: { f: FriendRow; rank?: Rank; children: React.ReactNode }) {
  const live = useCommunity((s) => s.now.find((n) => n.userId === f.userId))
  const friend = f.direction === 'friend'
  // riding, on CrankHog, or when they last were (friends only: friends_now has nobody else)
  const p = usePresence(f.userId)
  const riding = p?.kind === 'riding'
  const who = (
    <>
      <span className="relative">
        {/* the dot here only for a friend, with the words beside it */}
        <RiderFace rider={f} presence={false} />
        <PresenceDot p={friend ? p : null} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">
          <GoldName userId={friend ? f.userId : null}>{f.name}</GoldName>
          {friend && rank && (
            <span className="ml-2 inline-flex items-center gap-1 align-bottom text-xs font-normal text-ink-dim" title="Hogbucks rank, by everything they’ve earned" data-testid="friend-rank">
              <RankBadge rank={rank.id} size={18} />
              {/* on a phone the badge says it, and the row keeps its room */}
              <span className="max-sm:sr-only">{rank.name}</span>
            </span>
          )}
          <PresenceWords p={friend ? p : null} className="ml-2 text-xs font-normal" />
        </div>
        {friend && <RiderTitle userId={f.userId} className="truncate" />}
        {friend && live?.status ? <div className="truncate text-xs text-ink-dim">{live.status}</div> : null}
        {friend && f.ftpW && f.weightKg ? (
          <div className="text-xs text-ink-faint">
            FTP {f.ftpW} W, {(f.ftpW / f.weightKg).toFixed(2)} W/kg
          </div>
        ) : null}
      </div>
    </>
  )
  return (
    <li className="flex items-center gap-3 py-2" data-testid={`friend-${f.direction}`}>
      {friend ? (
        <Link to="/community/rider/$userId" params={{ userId: f.userId }} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg hover:text-accent" data-testid="friend-open">
          {who}
        </Link>
      ) : (
        who
      )}
      <div className="flex shrink-0 items-center gap-1">
        {friend && riding && <WatchButton userId={f.userId} name={f.name} variant="ghost" short />}
        {friend && riding && <WaveButton userId={f.userId} name={f.name} variant="ghost" />}
        {children}
        <SafetyMenu rider={{ userId: f.userId, name: f.name }} />
      </div>
    </li>
  )
}

/** Your friend code, finding and adding friends, requests either way, and your friends; a way to the Inbox while anything waits there. */
export function FriendsTab({ onInbox }: { onInbox: () => void }) {
  const navigate = useNavigate()
  const waiting = useWaitingCount()
  const profile = useCommunity((s) => s.profile)
  const friends = useCommunity((s) => s.friends)
  const share = useSettings((s) => s.community.shareRides)
  useFreshPresence()
  const [who, setWho] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
      await refreshCommunity()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const add = () =>
    act(async () => {
      const r = await community.addFriend(who.trim())
      setMsg(SAID[r])
      if (r === 'requested' || r === 'accepted') setWho('')
    })
  const copy = async () => {
    if (!profile) return
    await navigator.clipboard.writeText(formatFriendCode(profile.friendCode)).catch(() => undefined)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const incoming = friends.filter((f) => f.direction === 'incoming')
  const outgoing = friends.filter((f) => f.direction === 'outgoing')
  const mates = friends.filter((f) => f.direction === 'friend')
  const ranks = useHogRanks(
    mates
      .map((f) => f.userId)
      .sort()
      .join(','),
  )

  return (
    <div className="space-y-6">
      {profile && (
        <Link to="/you" className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3 hover:border-line-strong" data-testid="my-profile">
          <RiderFace rider={{ userId: profile.userId, name: profile.displayName, photo: profile.photo }} presence={false} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Your profile</div>
            <div className="text-xs text-ink-dim">Your trophy case, totals and passport, as friends see them</div>
          </div>
          <UserCircle className="size-4 text-ink-faint" />
        </Link>
      )}
      {waiting > 0 && (
        <button type="button" onClick={onInbox} className="flex w-full items-center gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-3 text-left text-sm hover:border-accent" data-testid="inbox-waiting">
          <Inbox className="size-4 text-accent" />
          <span className="min-w-0 flex-1">
            {waiting === 1 ? 'One thing is' : `${waiting} things are`} waiting for you in your Inbox.
          </span>
          <ChevronRight className="size-4 text-ink-faint" />
        </button>
      )}
      {profile?.displayName === 'Rider' && (
        <div className="rounded-xl border border-accent/40 bg-accent/5 px-4 py-3 text-sm">
          Friends see you as “Rider”.{' '}
          <button type="button" className="text-accent underline underline-offset-2" onClick={() => void navigate({ to: '/you' })}>
            Add your name and a photo
          </button>{' '}
          on your profile.
        </div>
      )}

      <Section title="Add a friend" description="Search for riders by name, or add someone by the email they signed in with or their friend code. They get a request to accept.">
        <Field label="Search by name" hint="Riders who let others find them, and anyone you already know.">
          <RiderSearch />
        </Field>
        <Field label="Your friend code" hint="Give it to a friend so they can add you.">
          <div className="flex items-center gap-2 pt-1">
            <span className="font-display text-2xl font-bold tracking-widest" data-testid="friend-code">
              {profile ? formatFriendCode(profile.friendCode) : '…'}
            </span>
            <Button size="sm" variant="ghost" disabled={!profile} onClick={() => void copy()}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Field>
        <Field label="Email or friend code">
          <div className="flex flex-wrap gap-2">
            <Input value={who} onChange={(e) => setWho(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && who.trim() && void add()} placeholder="friend@example.com or ABCD-EFGH" aria-label="Email or friend code" className="max-w-xs" />
            <Button size="md" variant="primary" disabled={busy || !who.trim()} onClick={() => void add()} data-testid="add-friend">
              <UserPlus className="size-4" /> Add
            </Button>
          </div>
        </Field>
        {msg && (
          <div className="py-2 text-sm text-ink-dim" role="status">
            {msg}
          </div>
        )}
      </Section>

      <CrewmatesSection />

      {incoming.length > 0 && (
        <Section title="Requests for you">
          <ul className="divide-y divide-line">
            {incoming.map((f) => (
              <FriendLine key={f.userId} f={f}>
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void act(() => community.answerFriend(f.userId, true))}>
                  Accept
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.answerFriend(f.userId, false))}>
                  Decline
                </Button>
              </FriendLine>
            ))}
          </ul>
        </Section>
      )}

      <Section title={mates.length > 0 ? `Friends (${mates.length})` : 'Friends'}>
        {mates.length === 0 && outgoing.length === 0 ? (
          <Empty title="No friends yet">Add someone above. Once they accept, you see each other’s rides, boards and challenges.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {mates.map((f) => (
              <FriendLine key={f.userId} f={f} rank={ranks.get(f.userId)}>
                {removing === f.userId ? (
                  <>
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => void act(() => community.removeFriend(f.userId)).then(() => setRemoving(null))}>
                      Remove
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                      Keep
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => setRemoving(f.userId)} aria-label={`Remove ${f.name}`}>
                    <X className="size-3.5" />
                  </Button>
                )}
              </FriendLine>
            ))}
            {outgoing.map((f) => (
              <FriendLine key={f.userId} f={f}>
                <span className="self-center text-xs text-ink-faint">Asked</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.removeFriend(f.userId))}>
                  Cancel
                </Button>
              </FriendLine>
            ))}
          </ul>
        )}
      </Section>

      <p className="text-sm text-ink-dim" data-testid="sharing-link">
        {share ? 'Your friends see your rides as you do in History.' : 'Your rides are hidden from your friends.'}{' '}
        <button type="button" className="text-accent underline underline-offset-2" onClick={() => void navigate({ to: '/settings', search: { tab: 'community' } })}>
          Change what they see
        </button>{' '}
        in Settings → Community.
      </p>
      <p className="text-sm text-ink-dim">
        Someone bothering you? Report or block them from the menu by their name, or write to <ContactEmail subject="CrankHog Community" />.
      </p>
    </div>
  )
}
