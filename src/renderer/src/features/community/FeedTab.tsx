import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useNow } from '../../ui/useNow'
import { MessageCircle, ThumbsUp, Trash2 } from 'lucide-react'
import { activityWkg, type FeedActivity } from '@core/community/activity'
import { GARMIN_KIND } from '@core/community/garmin-share'
import { REACTION_KINDS, REACTION_LABEL, type ReactionKind } from '@core/community/social'
import { timeAgo, type Rider } from '@core/community/boards'
import { hasBlockedWords } from '@core/community/filter'
import { formatElevation, formatLongDistance, distanceUnit } from '@core/units'
import { COMMENT_REFUSED, type Comment, type Feed, type Kudos, type Reaction } from '@cloud/community'
import { RideSnapshot } from '../pixel-road/RideSnapshot'
import { community } from '../../community/client'
import { friendCoach } from '../../community/friend-coach'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { withRide } from '../../community/with-ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/form'
import { formatDurationShort } from '../../ui/format'
import { cn } from '../../ui/cn'
import { ReactionIcon } from './reaction-icons'
import { ReportCommentButton, SafetyMenu } from './safety'
import { Empty, FriendCoachAvatar, PowerSpark, RiderFace } from './shared'
import { GoldName } from '../hogbucks/Flair'
import { GameFeedCard } from '@game/ui'

const unknown = (userId: string): Rider => ({ userId, name: 'A friend', photo: null, ftpW: null, weightKg: null })

/** Reactions beside kudos: one of each per rider, on anyone's ride but your own. */
function Reactions({ reactions, me, mine, names, onReact }: { reactions: Reaction[]; me: string | null; mine: boolean; names: Map<string, Rider>; onReact: (kind: ReactionKind, on: boolean) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Reactions">
      {REACTION_KINDS.map((k) => {
        const these = reactions.filter((r) => r.kind === k)
        const gave = these.some((r) => r.userId === me)
        if (mine && these.length === 0) return null
        const who = these.map((r) => (r.userId === me ? 'you' : (names.get(r.userId)?.name ?? 'a friend'))).join(', ')
        return (
          <button
            key={k}
            type="button"
            disabled={mine}
            onClick={() => onReact(k, !gave)}
            aria-pressed={gave}
            aria-label={`${REACTION_LABEL[k]}${these.length ? `, from ${who}` : ''}`}
            title={these.length ? `${REACTION_LABEL[k]}: ${who}` : REACTION_LABEL[k]}
            className={cn('flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-ink-dim hover:bg-panel-2 disabled:hover:bg-transparent', gave && 'bg-panel-3 text-ink')}
            data-testid={`react-${k}`}
          >
            <ReactionIcon kind={k} className={cn('size-3.5', gave && k !== 'hog' && 'text-accent')} />
            {these.length > 0 && <span className="tabular-nums">{these.length}</span>}
          </button>
        )
      })}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div className="font-display text-lg font-bold tabular-nums">{value}</div>
    </div>
  )
}

function ActivityCard({
  a,
  names,
  me,
  kudos,
  comments,
  reactions,
  onKudos,
  onReact,
  onComment,
  onDeleteComment,
  onHide,
  pinned = false,
}: {
  a: FeedActivity
  names: Map<string, Rider>
  me: string | null
  kudos: Kudos[]
  comments: Comment[]
  reactions: Reaction[]
  onKudos: (on: boolean) => void
  onReact: (kind: ReactionKind, on: boolean) => void
  onComment: (body: string) => Promise<void>
  onDeleteComment: (id: string) => void
  /** After a report or a block: take the ride, a comment, or everything of a rider's off the feed. */
  onHide: (what: { activityId?: string; commentId?: string; userId?: string }) => void
  /** Opened from the Inbox: first, marked, its comments open. */
  pinned?: boolean
}) {
  const units = useSettings((s) => s.units)
  const now = useNow()
  const rider = names.get(a.userId) ?? unknown(a.userId)
  const mine = a.userId === me
  const gave = kudos.some((k) => k.userId === me)
  const [open, setOpen] = useState(pinned || comments.length > 0)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const wkg = activityWkg(a)
  const send = async () => {
    if (!draft.trim()) return
    if (hasBlockedWords(draft)) {
      setSaid(COMMENT_REFUSED)
      return
    }
    setBusy(true)
    setSaid(null)
    try {
      await onComment(draft.trim())
      setDraft('')
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const riderRef = { userId: a.userId, name: rider.name }
  return (
    <article className={cn('rounded-2xl border bg-panel p-4 md:p-5', pinned ? 'border-accent' : 'border-line')} data-testid="feed-card" data-pinned={pinned || undefined}>
      {pinned && <div className="eyebrow mb-2 text-accent">From your Inbox</div>}
      <header className="flex items-center gap-3">
        <Link to="/community/rider/$userId" params={{ userId: a.userId }} aria-label={`${mine ? 'Your' : `${rider.name}’s`} profile`} className="rounded-full">
          <RiderFace rider={rider} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link to="/community/rider/$userId" params={{ userId: a.userId }} className="block truncate text-sm font-semibold hover:text-accent" data-testid="feed-rider">
            {mine ? 'You' : <GoldName userId={a.userId}>{rider.name}</GoldName>}
          </Link>
          <div className="text-xs text-ink-faint">{timeAgo(a.startedAt, now)}</div>
        </div>
        {!mine && (
          <SafetyMenu
            rider={riderRef}
            activityId={a.id}
            onReported={(kind) => kind === 'ride' && onHide({ activityId: a.id })}
            onBlocked={() => onHide({ userId: a.userId })}
            className="-mr-1 shrink-0"
          />
        )}
      </header>
      <h3 className="mt-3 font-display text-xl font-bold">
        {a.kind === GARMIN_KIND ? (
          // a Garmin activity (yours too: what friends see of it), credited to Garmin and the device in its name
          a.hasStreams ? (
            <Link to="/community/garmin/$activityId" params={{ activityId: a.id }} className="hover:text-accent" data-testid="feed-open">
              {a.name}
            </Link>
          ) : (
            a.name
          )
        ) : mine ? (
          <Link to="/history/$rideId" params={{ rideId: a.rideId }} className="hover:text-accent" data-testid="feed-open">
            {a.name}
          </Link>
        ) : a.hasDetail ? (
          <Link to="/community/ride/$activityId" params={{ activityId: a.id }} className="hover:text-accent" data-testid="feed-open">
            {a.name}
          </Link>
        ) : (
          a.name
        )}
      </h3>
      <div className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-5">
        <Stat label="Time" value={formatDurationShort(a.movingS)} />
        <Stat label="Distance" value={`${formatLongDistance(a.distanceM, units)} ${distanceUnit(units)}`} />
        <Stat label="Avg power" value={a.avgPower ? `${Math.round(a.avgPower)} W` : '—'} />
        <Stat label="W/kg" value={wkg ? wkg.toFixed(2) : '—'} />
        <Stat label={a.tss !== null ? 'TSS' : 'Climb'} value={a.tss !== null ? String(Math.round(a.tss)) : a.climbM ? formatElevation(a.climbM, units) : '—'} />
      </div>
      {a.powerTrace && a.powerTrace.length > 1 && <PowerSpark trace={a.powerTrace} className="mt-3" />}
      <RideSnapshot rideId={a.rideId} distanceM={a.distanceM} movingS={a.movingS} endedAt={a.startedAt + a.movingS * 1000} hog={a.extras?.hog?.lead === 'you'} className="mt-3" height={64} />
      {(a.extras?.hog || a.extras?.bridges || (a.extras?.climbs?.length ?? 0) > 0) && (
        <p className="mt-2 text-xs text-ink-faint">
          {[
            a.extras?.hog && a.extras.hog.seconds >= 60 ? (a.extras.hog.lead === 'you' ? 'Beat Sir Loin' : a.extras.hog.lead === 'hog' ? 'Sir Loin got away' : 'Level with Sir Loin') : null,
            a.extras?.bridges ? `${a.extras.bridges} ${a.extras.bridges === 1 ? 'bridge' : 'bridges'} crossed` : null,
            a.extras?.climbs?.length ? `${a.extras.climbs.length} ${a.extras.climbs.length === 1 ? 'climb' : 'climbs'} timed` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {/* a coach this build leaves out (the iPhone's parodies of real people) doesn't speak here either, not even as "Their coach" */}
      {a.extras?.shoutout && !friendCoach({ id: a.extras.shoutout.coachId, name: a.extras.shoutout.coachName }).hidden && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-panel-2 px-3 py-2 text-sm" data-testid="shoutout">
          <FriendCoachAvatar coach={{ id: a.extras.shoutout.coachId, name: a.extras.shoutout.coachName }} />
          <div className="min-w-0">
            <div className="eyebrow">{a.extras.shoutout.coachName}</div>
            <p>{a.extras.shoutout.text}</p>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-2">
        <Button size="sm" variant="ghost" disabled={mine} onClick={() => onKudos(!gave)} className={cn(gave && 'text-accent')} aria-pressed={gave} data-testid="kudos">
          <ThumbsUp className={cn('size-3.5', gave && 'fill-current')} /> {kudos.length > 0 ? `${kudos.length} kudos` : 'Kudos'}
        </Button>
        <Reactions reactions={reactions} me={me} mine={mine} names={names} onReact={onReact} />
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
          <MessageCircle className="size-3.5" /> {comments.length > 0 ? comments.length : 'Comment'}
        </Button>
        {kudos.length > 0 && (
          <span className="ml-auto truncate text-xs text-ink-faint" title={kudos.map((k) => (k.userId === me ? 'You' : (names.get(k.userId)?.name ?? 'A friend'))).join(', ')}>
            from {kudos.map((k) => (k.userId === me ? 'you' : (names.get(k.userId)?.name ?? 'a friend'))).join(', ')}
          </span>
        )}
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          {comments.map((c) => (
            <div key={c.id} className="flex items-start gap-2 text-sm" data-testid="comment">
              <RiderFace rider={names.get(c.userId) ?? unknown(c.userId)} size="sm" />
              <div className="min-w-0 flex-1 rounded-xl bg-panel-2 px-3 py-2">
                <span className="font-semibold">{c.userId === me ? 'You' : (names.get(c.userId)?.name ?? 'A friend')}</span> {c.body}
              </div>
              {c.userId !== me && (
                <ReportCommentButton
                  commentId={c.id}
                  rider={{ userId: c.userId, name: names.get(c.userId)?.name ?? 'A friend' }}
                  onDone={(blocked) => onHide(blocked ? { userId: c.userId } : { commentId: c.id })}
                />
              )}
              {(c.userId === me || mine) && (
                <button type="button" onClick={() => onDeleteComment(c.id)} className="p-1 text-ink-faint hover:text-bad" aria-label="Delete comment">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value.slice(0, 500))}
              onKeyDown={(e) => e.key === 'Enter' && void send()}
              placeholder={mine ? 'Add a note' : `Say something to ${rider.name}`}
              aria-label="Comment"
            />
            <Button size="md" disabled={busy || !draft.trim()} onClick={() => void send()}>
              Post
            </Button>
          </div>
          {said && (
            <p className="text-xs text-bad" role="alert" data-testid="comment-refused">
              {said}
            </p>
          )}
        </div>
      )}
    </article>
  )
}

/** Friends' rides and your own, newest first, with kudos and comments; `focus` (a ride from the Inbox) first, marked. */
export function FeedTab({ onFindFriends, focus }: { onFindFriends: () => void; focus?: string | undefined }) {
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const me = state.profile?.userId ?? null
  const friendCount = state.friends.filter((f) => f.direction === 'friend').length
  const anyFriendRide = (feed: Feed | null) => !!feed?.activities.some((a) => a.userId !== me)
  const [feed, setFeed] = useState<Feed | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [more, setMore] = useState(true)

  // the ride from the Inbox may be older than the first page: it's read on its own (one gone since leaves the feed as it is)
  const fetchFeed = async () => {
    const [f, one] = await Promise.all([community.feed(30), focus ? community.feedRide(focus).catch(() => null) : Promise.resolve(null)])
    return { f: withRide(f, one), full: f.activities.length === 30 }
  }
  const load = async () => {
    try {
      const { f, full } = await fetchFeed()
      setFeed(f)
      setMore(full)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => {
    let live = true
    fetchFeed()
      .then(({ f, full }) => {
        if (!live) return
        setFeed(f)
        setMore(full)
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchFeed reads only `focus`
  }, [focus])

  const loadMore = async () => {
    if (!feed || feed.activities.length === 0) return
    // on from the oldest of the pages, not the ride from the Inbox, which may have been put after them
    const paged = feed.activities.filter((a) => a.id !== focus)
    const next = await community.feed(30, (paged.at(-1) ?? feed.activities.at(-1)!).startedAt)
    setMore(next.activities.length === 30)
    // that ride comes round again in its place: it's already here, with its kudos and comments
    const had = new Set(feed.activities.map((a) => a.id))
    const fresh = <T extends { activityId: string }>(xs: T[]) => xs.filter((x) => !had.has(x.activityId))
    setFeed({
      activities: [...feed.activities, ...next.activities.filter((a) => !had.has(a.id))],
      kudos: [...feed.kudos, ...fresh(next.kudos)],
      comments: [...feed.comments, ...fresh(next.comments)],
      reactions: [...feed.reactions, ...fresh(next.reactions)],
    })
  }

  const kudos = async (a: FeedActivity, on: boolean) => {
    if (!feed || !me) return
    setFeed({ ...feed, kudos: on ? [...feed.kudos, { activityId: a.id, userId: me }] : feed.kudos.filter((k) => !(k.activityId === a.id && k.userId === me)) })
    await community.kudos(a.id, on).catch(() => void load())
  }
  const react = async (a: FeedActivity, kind: ReactionKind, on: boolean) => {
    if (!feed || !me) return
    setFeed({
      ...feed,
      reactions: on ? [...feed.reactions, { activityId: a.id, userId: me, kind }] : feed.reactions.filter((r) => !(r.activityId === a.id && r.userId === me && r.kind === kind)),
    })
    await community.react(a.id, kind, on).catch(() => void load())
  }
  const comment = async (a: FeedActivity, body: string) => {
    const c = await community.comment(a.id, body)
    setFeed((f) => (f ? { ...f, comments: [...f.comments, c] } : f))
  }
  const deleteComment = async (id: string) => {
    setFeed((f) => (f ? { ...f, comments: f.comments.filter((c) => c.id !== id) } : f))
    await community.deleteComment(id).catch(() => void load())
  }
  // the cloud holds them back now too; this only spares a reload
  const hide = ({ activityId, commentId, userId }: { activityId?: string; commentId?: string; userId?: string }) =>
    setFeed((f) =>
      f
        ? {
            activities: f.activities.filter((x) => x.id !== activityId && x.userId !== userId),
            kudos: f.kudos.filter((k) => k.userId !== userId),
            comments: f.comments.filter((c) => c.id !== commentId && c.userId !== userId),
            reactions: f.reactions.filter((r) => r.userId !== userId),
          }
        : f,
    )

  if (error) return <Empty title="Couldn't load the feed">{error}</Empty>
  if (!feed) return <div className="py-10 text-center text-sm text-ink-dim">Loading the feed…</div>
  return (
    <div className="space-y-4">
      {state.loaded && friendCount === 0 && !anyFriendRide(feed) && (
        <Empty title="Ride with friends">
          Add friends to see their rides here, give kudos and leave comments.{' '}
          <button type="button" className="text-accent underline underline-offset-2" onClick={onFindFriends}>
            Add a friend
          </button>
        </Empty>
      )}
      <GameFeedCard me={me} nameOf={(id) => names.get(id)?.name ?? 'A friend'} />
      {feed.activities.length === 0 && friendCount > 0 && <Empty title="No rides yet">Rides from the last five weeks show up here, yours and your friends'.</Empty>}
      {[...feed.activities.filter((a) => a.id === focus), ...feed.activities.filter((a) => a.id !== focus)].map((a) => (
        <ActivityCard
          key={a.id}
          pinned={a.id === focus}
          a={a}
          names={names}
          me={me}
          kudos={feed.kudos.filter((k) => k.activityId === a.id)}
          comments={feed.comments.filter((c) => c.activityId === a.id)}
          reactions={feed.reactions.filter((r) => r.activityId === a.id)}
          onKudos={(on) => void kudos(a, on)}
          onReact={(kind, on) => void react(a, kind, on)}
          onComment={(body) => comment(a, body)}
          onDeleteComment={(id) => void deleteComment(id)}
          onHide={hide}
        />
      ))}
      {more && feed.activities.length > 0 && (
        <div className="text-center">
          <Button size="sm" variant="ghost" onClick={() => void loadMore()}>
            Older rides
          </Button>
        </div>
      )}
    </div>
  )
}
