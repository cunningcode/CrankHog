// A friend's Garmin activity (December 2026): the page the rider sees in their own History
// (features/garmin/GarminActivityPage.tsx), built from the copy they shared (core/community/garmin-share.ts) with
// whatever Settings → Community left in. A ride opens from its feed card, anything else from their profile. The route
// is only ever an outline drawn here; every page credits Garmin and the device under its title.
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { FeedActivity } from '@core/community/activity'
import type { GarminShare, SportShare } from '@core/community/garmin-share'
import type { OtherActivity } from '../../db/db'
import { community } from '../../community/client'
import { readGarminCopy } from '../../community/garmin-copy'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { Button } from '../../ui/Button'
import { ActivityView } from '../garmin/GarminActivityPage'
import { SafetyDialogs, SafetyMenu } from './safety'
import { Empty } from './shared'
import { TermsGate } from './TermsGate'

interface Loaded {
  ride: FeedActivity | null
  sport: SportShare | null
  share: GarminShare | null
  /** The row says there's a copy, but it couldn't be read. */
  unread: boolean
}

/** The activity as the page reads it: the copy's numbers, or the row's alone. */
function asActivity(id: string, got: Loaded): OtherActivity {
  const row = got.ride ?? got.sport!
  const s = got.share?.a
  // the row's name is "Run · Garmin Forerunner 265": the device after the dot
  const device = s?.device ?? (row.name.includes(' · Garmin') ? row.name.slice(row.name.indexOf(' · ') + 3).replace(/^Garmin\s*/, '') || null : null)
  return {
    id,
    startedAt: s?.startedAt ?? row.startedAt,
    sport: s?.sport ?? (got.ride ? 'Ride' : got.sport!.sport === 'run' ? 'Run' : got.sport!.sport === 'swim' ? 'Swim' : 'Workout'),
    subSport: s?.subSport ?? null,
    name: row.name,
    movingS: s?.movingS ?? row.movingS,
    distanceM: s?.distanceM ?? (row.distanceM || null),
    avgHr: s ? s.avgHr : (got.ride?.avgHr ?? null),
    maxHr: s?.maxHr ?? null,
    hrLoad: null,
    trainingEffect: s?.trainingEffect ?? null,
    garminLoad: s?.garminLoad ?? null,
    device,
    source: 'garmin',
    group: s?.group ?? (got.ride ? 'ride' : got.sport!.sport),
    climbM: s?.climbM ?? row.climbM,
    elapsedS: s?.elapsedS ?? null,
    avgW: s ? s.avgW : (got.ride?.avgPower ?? null),
    npW: s ? s.npW : (got.ride?.np ?? null),
    garmin: s?.garmin ?? {},
  }
}

export function FriendGarminPage() {
  return (
    <TermsGate
      back={
        <Button asChild size="sm" variant="ghost" className="-ml-2">
          <Link to="/community" search={{ tab: 'feed' }}>
            <ArrowLeft className="size-3.5" /> Community
          </Link>
        </Button>
      }
    >
      <FriendGarmin />
      <SafetyDialogs />
    </TermsGate>
  )
}

function FriendGarmin() {
  const { activityId } = useParams({ from: '/community/garmin/$activityId' })
  const { t } = useSearch({ from: '/community/garmin/$activityId' })
  const from = t === 'sport' ? 'sport' : 'ride'
  const navigate = useNavigate()
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const [got, setGot] = useState<Loaded | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [reported, setReported] = useState(false)

  useEffect(() => {
    let live = true
    community
      .garminShare(activityId, from)
      .then((r) => {
        if (!live) return
        if (!r) return setGot(null)
        const share = r.bytes ? readGarminCopy(r.bytes) : null
        setGot({ ride: r.ride, sport: r.sport, share, unread: !!r.bytes && !share })
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      live = false
    }
  }, [activityId, from])

  const wrap = (body: React.ReactNode) => <div className="mx-auto max-w-6xl px-4 pb-12 md:px-8">{body}</div>
  const userId = got ? (got.ride ?? got.sport)!.userId : null
  const back =
    from === 'sport' && userId ? (
      <Button asChild size="sm" variant="ghost">
        <Link to="/community/rider/$userId" params={{ userId }}>
          <ArrowLeft className="size-3.5" /> Profile
        </Link>
      </Button>
    ) : (
      <Button asChild size="sm" variant="ghost">
        <Link to="/community" search={{ tab: 'feed' }}>
          <ArrowLeft className="size-3.5" /> Community
        </Link>
      </Button>
    )

  if (error) return wrap(<Empty title="Couldn't load this activity">{error}</Empty>)
  if (reported)
    return wrap(
      <Empty title="Reported">
        This activity is hidden for you now, and the developer will act on your report within 24 hours.
        <div className="mt-4">{back}</div>
      </Empty>,
    )
  if (got === undefined) return wrap(<div className="p-10 text-ink-faint">Loading…</div>)
  if (got === null || !userId) return wrap(<Empty title="This activity isn't shared with you">Its rider may have stopped sharing it, or you're no longer friends.</Empty>)

  const mine = userId === state.profile?.userId
  const name = names.get(userId)?.name ?? (mine ? (state.profile?.displayName ?? 'You') : 'A friend')
  const a = asActivity(activityId, got)
  const menu = mine ? undefined : (
    <SafetyMenu
      rider={{ userId, name }}
      // a ride's card can be reported as a ride; anything else holds nothing a rider wrote, so it's the rider or a block
      activityId={got.ride ? got.ride.id : undefined}
      onReported={(kind) => kind === 'ride' && setReported(true)}
      onBlocked={() => void navigate({ to: '/community', search: { tab: 'feed' } })}
    />
  )
  return wrap(
    <>
      <ActivityView
        a={a}
        detail={got.share ? { streams: got.share.streams, fit: got.share.fit, problem: null } : null}
        friend={{ name, zones: got.share?.zones ?? null, hidden: got.share?.hidden ?? null, back, menu }}
      />
      {mine && <p className="mt-6 text-sm text-ink-faint">This is what your friends see. Settings → Community chooses what goes.</p>}
      {!got.share && (
        <p className="mt-6 text-sm text-ink-faint" data-testid="garmin-card-only">
          {got.unread ? 'The rest of this one didn’t load. It may come from a newer version of CrankHog.' : `${name} shares the card for their Garmin activities, not the whole page.`}
        </p>
      )}
    </>,
  )
}
