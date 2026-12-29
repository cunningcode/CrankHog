import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useNow } from '../../ui/useNow'
import { SportIcon } from '../calendar/SportIcon'
import { activityWkg, type FeedActivity } from '@core/community/activity'
import { GARMIN_KIND } from '@core/community/garmin-share'
import { type ReactionKind } from '@core/community/social'
import { timeAgo, type Rider } from '@core/community/boards'
import { formatElevation, formatLongDistance, distanceUnit } from '@core/units'
import type { Feed, SocialOn } from '@cloud/community'
import { RideSnapshot } from '../pixel-road/RideSnapshot'
import { community } from '../../community/client'
import { friendCoach } from '../../community/friend-coach'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { withRide } from '../../community/with-ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { formatDurationShort } from '../../ui/format'
import { cn } from '../../ui/cn'
import { SafetyMenu } from './safety'
import { SocialBar, unknown, type Social } from './SocialBar'
import { SportCard } from './SportCard'
import { Empty, FeedStat, FriendCoachAvatar, PowerSpark, RiderFace } from './shared'
import { GoldName } from '../hogbucks/Flair'
import { GameFeedCard } from '@game/ui'

function ActivityCard({
  a,
  names,
  me,
  social,
  pinned = false,
}: {
  a: FeedActivity
  names: Map<string, Rider>
  me: string | null
  social: Social
  /** Opened from the Inbox: first, marked, its comments open. */
  pinned?: boolean
}) {
  const units = useSettings((s) => s.units)
  const now = useNow()
  const rider = names.get(a.userId) ?? unknown(a.userId)
  const mine = a.userId === me
  const wkg = activityWkg(a)
  const { onHide } = social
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
          <div className="flex items-center gap-1.5 text-xs text-ink-faint">
            <SportIcon sport="ride" className="size-3.5" aria-hidden />
            {timeAgo(a.startedAt, now)}
          </div>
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
        <FeedStat label="Time" value={formatDurationShort(a.movingS)} />
        <FeedStat label="Distance" value={`${formatLongDistance(a.distanceM, units)} ${distanceUnit(units)}`} />
        <FeedStat label="Avg power" value={a.avgPower ? `${Math.round(a.avgPower)} W` : '—'} />
        <FeedStat label="W/kg" value={wkg ? wkg.toFixed(2) : '—'} />
        <FeedStat label={a.tss !== null ? 'TSS' : 'Climb'} value={a.tss !== null ? String(Math.round(a.tss)) : a.climbM ? formatElevation(a.climbM, units) : '—'} />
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
      <SocialBar of={a.userId} name={rider.name} names={names} me={me} startOpen={pinned} {...social} />
    </article>
  )
}

/**
 * Friends' training and your own, every sport, newest first: rides, and the runs, swims and the rest
 * from Garmin Connect or logged by the rider, each with kudos and comments; `focus` (one from the Inbox) first, marked.
 */
export function FeedTab({ onFindFriends, focus }: { onFindFriends: () => void; focus?: string | undefined }) {
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const me = state.profile?.userId ?? null
  const friendCount = state.friends.filter((f) => f.direction === 'friend').length
  const anyFriendCard = (feed: Feed) => [...feed.activities, ...feed.sports].some((a) => a.userId !== me)
  const [feed, setFeed] = useState<Feed | null>(null)
  const [error, setError] = useState<string | null>(null)

  // the ride from the Inbox may be older than the first page: it's read on its own (one gone since leaves the feed as it is)
  const fetchFeed = async () => {
    const [f, one] = await Promise.all([community.feed(30), focus ? community.feedRide(focus).catch(() => null) : Promise.resolve(null)])
    return withRide(f, one)
  }
  const load = async () => {
    try {
      setFeed(await fetchFeed())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => {
    let live = true
    fetchFeed()
      .then((f) => live && setFeed(f))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchFeed reads only `focus`
  }, [focus])

  const loadMore = async () => {
    if (!feed || feed.before === null) return
    const next = await community.feed(30, feed.before)
    // that ride comes round again in its place: it's already here, with its kudos and comments
    const had = new Set([...feed.activities, ...feed.sports].map((a) => a.id))
    const fresh = <T extends { activityId: string }>(xs: T[]) => xs.filter((x) => !had.has(x.activityId))
    setFeed({
      activities: [...feed.activities, ...next.activities.filter((a) => !had.has(a.id))],
      sports: [...feed.sports, ...next.sports.filter((a) => !had.has(a.id))],
      before: next.before,
      kudos: [...feed.kudos, ...fresh(next.kudos)],
      comments: [...feed.comments, ...fresh(next.comments)],
      reactions: [...feed.reactions, ...fresh(next.reactions)],
    })
  }

  const kudos = async (id: string, of: SocialOn, on: boolean) => {
    if (!feed || !me) return
    setFeed({ ...feed, kudos: on ? [...feed.kudos, { activityId: id, userId: me }] : feed.kudos.filter((k) => !(k.activityId === id && k.userId === me)) })
    await community.kudos(id, on, of).catch(() => void load())
  }
  const react = async (id: string, of: SocialOn, kind: ReactionKind, on: boolean) => {
    if (!feed || !me) return
    setFeed({
      ...feed,
      reactions: on ? [...feed.reactions, { activityId: id, userId: me, kind }] : feed.reactions.filter((r) => !(r.activityId === id && r.userId === me && r.kind === kind)),
    })
    await community.react(id, kind, on, of).catch(() => void load())
  }
  const comment = async (id: string, of: SocialOn, body: string) => {
    const c = await community.comment(id, body, of)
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
            ...f,
            activities: f.activities.filter((x) => x.id !== activityId && x.userId !== userId),
            sports: f.sports.filter((x) => x.userId !== userId),
            kudos: f.kudos.filter((k) => k.userId !== userId),
            comments: f.comments.filter((c) => c.id !== commentId && c.userId !== userId),
            reactions: f.reactions.filter((r) => r.userId !== userId),
          }
        : f,
    )

  /** A card's kudos, comments and reactions, and what giving them does. */
  const socialOf = (f: Feed, id: string, of: SocialOn): Social => ({
    kudos: f.kudos.filter((k) => k.activityId === id),
    comments: f.comments.filter((c) => c.activityId === id),
    reactions: f.reactions.filter((r) => r.activityId === id),
    onKudos: (on) => void kudos(id, of, on),
    onReact: (kind, on) => void react(id, of, kind, on),
    onComment: (body) => comment(id, of, body),
    onDeleteComment: (c) => void deleteComment(c),
    onHide: hide,
  })

  if (error) return <Empty title="Couldn't load the feed">{error}</Empty>
  if (!feed) return <div className="py-10 text-center text-sm text-ink-dim">Loading the feed…</div>
  // every sport in one list, the ride from the Inbox first
  const cards = [...feed.activities.map((ride) => ({ startedAt: ride.startedAt, ride, sport: null })), ...feed.sports.map((sport) => ({ startedAt: sport.startedAt, ride: null, sport }))].sort(
    (a, b) => Number(!!focus && (b.ride ?? b.sport).id === focus) - Number(!!focus && (a.ride ?? a.sport).id === focus) || b.startedAt - a.startedAt,
  )
  return (
    <div className="space-y-4">
      {state.loaded && friendCount === 0 && !anyFriendCard(feed) && (
        <Empty title="Train with friends">
          Add friends to see their rides, runs and swims here, give kudos and leave comments.{' '}
          <button type="button" className="text-accent underline underline-offset-2" onClick={onFindFriends}>
            Add a friend
          </button>
        </Empty>
      )}
      <GameFeedCard me={me} nameOf={(id) => names.get(id)?.name ?? 'A friend'} />
      {cards.length === 0 && friendCount > 0 && <Empty title="Nothing here yet">Rides, runs, swims and other sessions show up here: yours and your friends’.</Empty>}
      {cards.map(({ ride: a, sport }) =>
        sport ? (
          <SportCard key={sport.id} pinned={sport.id === focus} s={sport} names={names} me={me} social={socialOf(feed, sport.id, 'sport')} />
        ) : (
          <ActivityCard key={a.id} pinned={a.id === focus} a={a} names={names} me={me} social={socialOf(feed, a.id, 'ride')} />
        ),
      )}
      {feed.before !== null && (
        <div className="text-center">
          <Button size="sm" variant="ghost" onClick={() => void loadMore()}>
            Older activities
          </Button>
        </div>
      )}
    </div>
  )
}
