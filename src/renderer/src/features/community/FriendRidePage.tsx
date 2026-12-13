import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { gunzipSync, strFromU8 } from 'fflate'
import { ArrowLeft, Ghost } from 'lucide-react'
import type { SharedActivity } from '@core/community/activity'
import type { RideStreams } from '@core/ride/streams'
import type { RideSummary } from '@core/ride/types'
import { decodeStreams } from '../../db/backup'
import { community } from '../../community/client'
import { startGhostRace } from '../../community/ghost'
import { namesOf } from '../../community/riders'
import { useCommunity } from '../../community/runtime'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Markdown } from '../../ui/Markdown'
import { PageHeader } from '../../ui/PageHeader'
import { formatDateTime, formatDuration } from '../../ui/format'
import { FtpTestNote, HrZonesCard, Laps, Streams, SummaryGrid, Zones } from '../history/RideDetailPage'
import { SafetyDialogs, SafetyMenu } from './safety'
import { Empty } from './shared'
import { TermsGate } from './TermsGate'

/** The page fields a shared ride may leave out, filled so History's parts can show it. */
function asSummary(a: SharedActivity): RideSummary | null {
  if (!a.detail) return null
  return { ...a.detail, id: a.rideId, simulated: false, createdAt: a.startedAt, updatedAt: a.startedAt } as RideSummary
}

function TheirNotes({ r, name }: { r: RideSummary; name: string }) {
  if (r.rpe === undefined && !r.notes && !r.debrief) return null
  return (
    <Card className="mt-4">
      <CardHeader title={`How it felt for ${name}`} subtitle={r.rpe !== undefined ? `Effort ${r.rpe} out of 10` : undefined} />
      <CardBody className="space-y-3 text-sm">
        {r.notes && <p className="whitespace-pre-wrap">{r.notes}</p>}
        {r.debrief && (
          <div>
            <div className="eyebrow mb-1">Coach debrief</div>
            <Markdown text={r.debrief} />
          </div>
        )}
      </CardBody>
    </Card>
  )
}

/** A friend's ride, the way they see it in their History: whatever they share of it. */
export function FriendRidePage() {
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
      <FriendRide />
      <SafetyDialogs />
    </TermsGate>
  )
}

function FriendRide() {
  const { activityId } = useParams({ from: '/community/ride/$activityId' })
  const navigate = useNavigate()
  const state = useCommunity((s) => s)
  const names = namesOf(state)
  const [reported, setReported] = useState(false)
  const [activity, setActivity] = useState<SharedActivity | null | undefined>(undefined)
  const [streams, setStreams] = useState<RideStreams | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [racing, setRacing] = useState(false)
  const [raceError, setRaceError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    community
      .ride(activityId)
      .then((a) => live && setActivity(a))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)))
    community
      .rideStreams(activityId)
      .then((bytes) => live && setStreams(bytes ? decodeStreams(JSON.parse(strFromU8(gunzipSync(bytes)))) : null))
      .catch(() => live && setStreams(null))
    return () => {
      live = false
    }
  }, [activityId])

  const back = (
    <Button asChild size="sm" variant="ghost">
      <Link to="/community" search={{ tab: 'feed' }}>
        <ArrowLeft className="size-3.5" /> Community
      </Link>
    </Button>
  )
  const wrap = (body: React.ReactNode) => <div className="mx-auto max-w-6xl px-4 pb-12 md:px-8">{body}</div>

  if (error) return wrap(<Empty title="Couldn't load this ride">{error}</Empty>)
  if (reported)
    return wrap(
      <Empty title="Reported">
        This ride is hidden for you now, and the developer will act on your report within 24 hours.
        <div className="mt-4">{back}</div>
      </Empty>,
    )
  if (activity === undefined) return wrap(<div className="p-10 text-ink-faint">Loading…</div>)
  if (activity === null) return wrap(<Empty title="This ride isn't shared with you">Its rider may have stopped sharing it, or you're no longer friends.</Empty>)

  const name = names.get(activity.userId)?.name ?? 'A friend'
  const mine = activity.userId === state.profile?.userId
  const ride = asSummary(activity)
  const race = async () => {
    setRacing(true)
    setRaceError(null)
    try {
      await startGhostRace(activity.id, name, { rideName: activity.name, distanceM: activity.distanceM, movingS: activity.movingS })
    } catch (e) {
      setRaceError(e instanceof Error ? e.message : String(e))
      setRacing(false)
    }
  }
  const actions = (
    <div className="flex items-center gap-1">
      {back}
      {!mine && activity.distanceM > 0 && (
        <Button size="sm" variant="secondary" disabled={racing} onClick={() => void race()} title={`Your next free ride or workout races ${name}’s ghost from this ride, second by second`} data-testid="race-ghost">
          <Ghost className="size-3.5" /> Race this ride
        </Button>
      )}
      {!mine && (
        <SafetyMenu
          rider={{ userId: activity.userId, name }}
          activityId={activity.id}
          onReported={(kind) => kind === 'ride' && setReported(true)}
          onBlocked={() => void navigate({ to: '/community', search: { tab: 'feed' } })}
        />
      )}
    </div>
  )
  return wrap(
    <>
      <PageHeader
        title={activity.name}
        subtitle={`${name} · ${formatDateTime(activity.startedAt)} · ${formatDuration(activity.movingS)} moving`}
        actions={actions}
      />
      {raceError && (
        <p className="-mt-3 mb-4 text-sm text-bad" role="alert">
          {raceError}
        </p>
      )}
      {!ride ? (
        <Empty title="Just the summary">{name} shares the feed card for their rides, not the whole ride.</Empty>
      ) : (
        <>
          {ride.ftpTest && <FtpTestNote t={ride.ftpTest} />}
          <SummaryGrid r={ride} />
          {streams ? (
            <Streams streams={streams} ride={ride} />
          ) : streams === null ? (
            <div className="py-10 text-center text-ink-faint">{activity.hasStreams ? 'The charts for this ride didn’t load.' : `${name} doesn’t share the charts for their rides.`}</div>
          ) : (
            <div className="py-10 text-center text-ink-faint">Loading the charts…</div>
          )}
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {ride.laps.length > 0 && <Laps r={ride} />}
            {ride.powerZonesS.some((s) => s > 0) && <Zones r={ride} />}
            {/* their zones aren't known here: an older ride without its max heart rate shows none */}
            <HrZonesCard r={ride} hr={streams?.hr} now={null} friend />
          </div>
          <TheirNotes r={ride} name={name} />
        </>
      )}
    </>,
  )
}
