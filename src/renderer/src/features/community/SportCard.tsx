// A friend's run, swim or other session in the feed (yours too), as Strava has it: who, what, the numbers that sport is
// talked about in, and the route's shape. It's a
// `sport_shares` row: Garmin's, with its device, or one the rider logged themselves.
import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { timeAgo, type Rider } from '@core/community/boards'
import type { SportShare } from '@core/community/garmin-share'
import { sportTitle } from '@core/community/rider-activities'
import { sportStats } from '@core/community/sport-stats'
import type { Route } from '@core/routes/model'
import { community } from '../../community/client'
import { readGarminCopy } from '../../community/garmin-copy'
import { useSettings } from '../../stores/settings'
import { useNow } from '../../ui/useNow'
import { SportIcon } from '../calendar/SportIcon'
import { garminRoute } from '../garmin/garmin-route'
import { GoldName } from '../hogbucks/Flair'
import { RouteOutline } from '../routes/RouteOutline'
import { cn } from '../../ui/cn'
import { SafetyMenu } from './safety'
import { SocialBar, unknown, type Social } from './SocialBar'
import { FeedStat, RiderFace } from './shared'

// each copy is read once a session, however often the feed is opened
const routes = new Map<string, Promise<Route | null>>()
const OUTLINE_POINTS = 400

function routeOf(s: SportShare): Promise<Route | null> {
  let p = routes.get(s.id)
  if (!p) {
    p = community.garminShare(s.id, 'sport').then((r) => {
      const share = r?.bytes ? readGarminCopy(r.bytes) : null
      return share?.streams ? garminRoute(share.streams, { id: `feed:${s.id}`, name: s.name }, OUTLINE_POINTS) : null
    })
    routes.set(s.id, p)
    // a read that failed is tried again next time
    p.catch(() => routes.delete(s.id))
  }
  return p
}

/**
 * The route's shape, read once the card comes near the screen: the copy is the whole activity, so a long feed shouldn't
 * fetch them all. Nothing when there's no route in it. An outline drawn here, so no map service learns where it was.
 */
function RouteShape({ share }: { share: SportShare }) {
  const ref = useRef<HTMLDivElement>(null)
  const [route, setRoute] = useState<Route | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    const seen = new IntersectionObserver(
      (es) => {
        if (!es.some((e) => e.isIntersecting)) return
        seen.disconnect()
        routeOf(share)
          .then((r) => live && setRoute(r))
          .catch(() => undefined)
      },
      { rootMargin: '200px' },
    )
    seen.observe(el)
    return () => {
      live = false
      seen.disconnect()
    }
  }, [share])
  return (
    <div ref={ref}>
      {route && (
        <div className="mt-3 overflow-hidden rounded-xl bg-panel-2">
          <RouteOutline route={route} height={160} title={`${sportTitle(share.name).title}: the route`} testId="feed-route" />
        </div>
      )}
    </div>
  )
}

export function SportCard({ s, names, me, social, pinned = false }: { s: SportShare; names: Map<string, Rider>; me: string | null; social: Social; pinned?: boolean }) {
  const rider = names.get(s.userId) ?? unknown(s.userId)
  const mine = s.userId === me
  const units = useSettings((x) => x.units)
  const speed = useSettings((x) => x.speedUnit)
  const now = useNow()
  const named = sportTitle(s.name)
  return (
    <article className={cn('rounded-2xl border bg-panel p-4 md:p-5', pinned ? 'border-accent' : 'border-line')} data-testid="feed-sport" data-pinned={pinned || undefined}>
      {pinned && <div className="eyebrow mb-2 text-accent">From your Inbox</div>}
      <header className="flex items-center gap-3">
        <Link to="/community/rider/$userId" params={{ userId: s.userId }} aria-label={`${mine ? 'Your' : `${rider.name}’s`} profile`} className="rounded-full">
          <RiderFace rider={rider} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link to="/community/rider/$userId" params={{ userId: s.userId }} className="block truncate text-sm font-semibold hover:text-accent">
            {mine ? 'You' : <GoldName userId={s.userId}>{rider.name}</GoldName>}
          </Link>
          <div className="flex items-center gap-1.5 text-xs text-ink-faint">
            <SportIcon sport={s.sport} className="size-3.5 shrink-0" aria-hidden />
            {/* Garmin's brand rules: the device beside what it recorded */}
            <span className="truncate">
              {timeAgo(s.startedAt, now)}
              {named.credit && ` · ${named.credit}`}
            </span>
          </div>
        </div>
        {/* it holds nothing a rider wrote, so it's the rider that can be reported, or blocked */}
        {!mine && <SafetyMenu rider={{ userId: s.userId, name: rider.name }} onBlocked={() => social.onHide({ userId: s.userId })} className="-mr-1 shrink-0" />}
      </header>
      <h3 className="mt-3 font-display text-xl font-bold">
        {s.hasPage ? (
          <Link to="/community/garmin/$activityId" params={{ activityId: s.id }} search={{ t: 'sport' }} className="hover:text-accent" data-testid="feed-open">
            {named.title}
          </Link>
        ) : (
          named.title
        )}
      </h3>
      <div className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-5">
        {sportStats(s, units, speed).map((x) => (
          <FeedStat key={x.label} {...x} />
        ))}
      </div>
      {/* a pool has no route worth drawing, and a gym none at all */}
      {s.hasPage && s.distanceM > 0 && s.sport !== 'swim' && <RouteShape share={s} />}
      <SocialBar of={s.userId} name={rider.name} names={names} me={me} startOpen={pinned} {...social} />
    </article>
  )
}
