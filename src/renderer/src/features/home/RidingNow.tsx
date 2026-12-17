import { Link } from '@tanstack/react-router'
import { useMemo } from 'react'
import { ridingNow } from '@core/community/riding'
import { useFreshPresence } from '../../community/fresh-presence'
import { useCommunity } from '../../community/runtime'
import { RiderFace } from '../community/shared'
import { WatchButton } from '../watch/WatchButton'

/** At most this many rows under the countdown; the rest are a link to the Friends tab. */
const MOST = 4

/**
 * Under Home's countdown: your friends on the bike right now ("Riding now", core/community/riding.ts), each a way to
 * their profile and, while they let friends watch, to watching them live. Nothing while nobody is riding, signed out,
 * or in a build without Community.
 */
export function RidingNow({ now }: { now: number }) {
  const friends = useCommunity((s) => s.friends)
  const stamps = useCommunity((s) => s.now)
  const hasFriends = friends.some((f) => f.direction === 'friend')
  // read who's riding every minute while Home is up, as a friend's face does
  useFreshPresence(hasFriends)
  const riding = useMemo(() => {
    const at = new Map(stamps.map((n) => [n.userId, n.ridingAt]))
    return friends.filter((f) => f.direction === 'friend' && ridingNow(at.get(f.userId) ?? null, now)).sort((a, b) => a.name.localeCompare(b.name))
  }, [friends, stamps, now])
  if (riding.length === 0) return null
  const shown = riding.slice(0, MOST)
  const more = riding.length - shown.length
  return (
    <div className="mt-4 max-w-md text-sm" data-testid="hero-riding-now">
      <div className="eyebrow flex items-center gap-2 text-ink-faint">
        <span className="size-2 rounded-full bg-good" aria-hidden />
        Riding now
      </div>
      <ul className="mt-1.5 space-y-1.5">
        {shown.map((f) => (
          <li key={f.userId} className="flex items-center gap-3" data-testid="hero-riding-friend">
            <RiderFace rider={f} size="sm" />
            <Link to="/community/rider/$userId" params={{ userId: f.userId }} className="min-w-0 flex-1 truncate font-semibold hover:underline">
              {f.name}
            </Link>
            <WatchButton userId={f.userId} name={f.name} short />
          </li>
        ))}
      </ul>
      {more > 0 && (
        <Link to="/community" search={{ tab: 'friends' }} className="mt-1.5 inline-block text-xs text-accent underline">
          {more} more riding now
        </Link>
      )}
    </div>
  )
}
