// A rider's profile's Activities tab, as Strava's profile has: everything they've
// shared, newest first, by month with each month's totals, by sport, a page at
// a time (core/community/rider-activities.ts). Rides open their page (your own
// open in History), Garmin activities theirs, credited to Garmin and the device.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Activity, Bike, Footprints, MessageCircle, ThumbsUp, Waves, type LucideIcon } from 'lucide-react'
import { byMonth, withPage, type ActivityFilter, type ActivitySport, type RiderActivity, type TotalsKind } from '@core/community/rider-activities'
import { displayElevation, distanceUnit, elevationUnit, formatLongDistance, type UnitSystem } from '@core/units'
import { community } from '../../../community/client'
import { useSettings } from '../../../stores/settings'
import { Button } from '../../../ui/Button'
import { Card } from '../../../ui/Card'
import { Segmented } from '../../../ui/Segmented'
import { formatDurationShort } from '../../../ui/format'
import { Empty } from '../shared'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const SPORT_ICON: Record<ActivitySport, LucideIcon> = { ride: Bike, run: Footprints, swim: Waves, other: Activity }
const SPORT_WORD: Record<ActivitySport, string> = { ride: 'Ride', run: 'Run', swim: 'Swim', other: 'Activity' }
const FILTERS: { value: ActivityFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'ride', label: 'Rides' },
  { value: 'run', label: 'Runs' },
  { value: 'swim', label: 'Swims' },
  { value: 'other', label: 'Other' },
]
const NONE_OF: Record<ActivityFilter, string> = { all: 'activities', ride: 'rides', run: 'runs', swim: 'swims', other: 'other activities' }

/** A distance in the rider's units: a swim in metres or yards, anything else in kilometres or miles. */
function distanceText(sport: ActivitySport | null, m: number, units: UnitSystem): string {
  if (sport === 'swim') return `${Math.round(units === 'imperial' ? m / 0.9144 : m).toLocaleString()} ${units === 'imperial' ? 'yd' : 'm'}`
  return `${formatLongDistance(m, units)} ${distanceUnit(units)}`
}

/** What a page of the list is: what's listed, where the next page starts, and what's going on. */
interface Listed {
  items: RiderActivity[]
  before: number | null
  state: 'loading' | 'ready' | 'more' | 'error'
  error: string | null
}

/** `hide`: the totals-only rides the rider keeps off their list (rider-activities.ts hiddenKinds). */
export function ActivitiesTab({ userId, mine, name, hide }: { userId: string; mine: boolean; name: string; hide: readonly TotalsKind[] }) {
  const [filter, setFilter] = useState<ActivityFilter>('all')
  return (
    <div className="space-y-4" data-testid="activities-tab">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<ActivityFilter> value={filter} onChange={setFilter} options={FILTERS} ariaLabel="Sport" />
        <p className="text-xs text-ink-faint">{mine ? 'What friends see of yours, as you share it in Settings → Community.' : `Everything ${name} shares with friends.`}</p>
      </div>
      {/* another sport (or rider, or what they keep off it) starts the list afresh */}
      <ActivityList key={`${userId}:${filter}:${hide.join(',')}`} userId={userId} filter={filter} mine={mine} name={name} hide={hide} />
    </div>
  )
}

function ActivityList({ userId, filter, mine, name, hide }: { userId: string; filter: ActivityFilter; mine: boolean; name: string; hide: readonly TotalsKind[] }) {
  const units = useSettings((s) => s.units)
  const [listed, setListed] = useState<Listed>({ items: [], before: null, state: 'loading', error: null })
  // an answer that comes after the list has gone (another sport picked) is dropped
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  // the kinds kept off, as a key: the same for this list's whole life (it's in the list's key)
  const hidden = hide.join(',')
  const fetchPage = useCallback(
    (from: number | null, keep: RiderActivity[]) =>
      community.riderActivities(userId, filter, undefined, from, hidden ? (hidden.split(',') as TotalsKind[]) : []).then(
        (page) => live.current && setListed({ items: withPage(keep, page.items), before: page.before, state: 'ready', error: null }),
        (e: unknown) => live.current && setListed({ items: keep, before: from, state: 'error', error: errorText(e) }),
      ),
    [userId, filter, hidden],
  )
  useEffect(() => {
    void fetchPage(null, [])
  }, [fetchPage])
  const retry = () => {
    setListed({ items: [], before: null, state: 'loading', error: null })
    void fetchPage(null, [])
  }
  const more = () => {
    setListed((l) => ({ ...l, state: 'more', error: null }))
    void fetchPage(listed.before, listed.items)
  }

  const complete = listed.state === 'ready' && listed.before === null
  const months = useMemo(() => byMonth(listed.items, complete), [listed.items, complete])
  const sport = filter === 'all' ? null : filter

  return (
    <>
      {listed.state === 'loading' ? (
        <div className="py-16 text-center text-sm text-ink-dim">Loading…</div>
      ) : listed.items.length === 0 && listed.state === 'error' ? (
        <Empty title="Couldn’t load the activities">
          {listed.error}
          <div className="mt-3">
            <Button size="sm" variant="secondary" onClick={retry}>
              Try again
            </Button>
          </div>
        </Empty>
      ) : listed.items.length === 0 ? (
        <Empty title={`No ${NONE_OF[filter]} yet`}>
          {mine ? 'Your rides go up for friends with each sync, and Garmin activities too when you share them.' : `${name} hasn’t shared any ${NONE_OF[filter]}.`}
        </Empty>
      ) : (
        <>
          {months.map((m) => (
            <Card key={m.key} data-testid="activities-month">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-5 py-3">
                <h2 className="font-display text-lg font-bold">{new Date(m.start).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
                {m.totals && (
                  <div className="flex flex-wrap gap-x-4 text-xs text-ink-dim" data-testid="month-totals">
                    <span>
                      <span className="font-display font-semibold tabular-nums text-ink">{m.totals.count}</span> {m.totals.count === 1 ? 'activity' : 'activities'}
                    </span>
                    <span className="font-display tabular-nums">{formatDurationShort(m.totals.movingS)}</span>
                    {/* distances and climbing add up within one sport only */}
                    {sport && m.totals.distanceM > 0 && <span className="font-display tabular-nums">{distanceText(sport, m.totals.distanceM, units)}</span>}
                    {sport && sport !== 'swim' && m.totals.climbM > 0 && (
                      <span className="font-display tabular-nums">
                        {Math.round(displayElevation(m.totals.climbM, units)).toLocaleString()} {elevationUnit(units)}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <ul className="divide-y divide-line">
                {m.items.map((a) => (
                  <ActivityRow key={a.key} a={a} units={units} />
                ))}
              </ul>
            </Card>
          ))}
          {listed.state === 'error' && (
            <p className="text-sm text-bad" role="alert">
              {listed.error}
            </p>
          )}
          {listed.before !== null && (
            <div className="flex justify-center">
              <Button size="sm" variant="secondary" disabled={listed.state === 'more'} onClick={more} data-testid="activities-more">
                {listed.state === 'more' ? 'Loading…' : 'Show older'}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  )
}

function ActivityRow({ a, units }: { a: RiderActivity; units: UnitSystem }) {
  const Icon = SPORT_ICON[a.sport]
  const when = new Date(a.startedAt)
  // a ride that went up as its totals has nothing more to open
  const title = (
    <span className="truncate" title={a.totalsOnly ? 'Only its time, distance and climbing are shared' : undefined}>
      {a.name}
    </span>
  )
  const climb = a.climbM && a.sport !== 'swim' ? `${Math.round(displayElevation(a.climbM, units)).toLocaleString()} ${elevationUnit(units)}` : ''
  const distance = a.distanceM > 0 ? distanceText(a.sport, a.distanceM, units) : ''
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5" data-testid="activity-row">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-panel-2 text-ink-dim" title={SPORT_WORD[a.sport]}>
        <Icon className="size-4" aria-label={SPORT_WORD[a.sport]} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 font-semibold">
          {a.page?.to === 'ride' ? (
            <Link to="/community/ride/$activityId" params={{ activityId: a.page.activityId }} className="flex min-w-0 hover:text-accent">
              {title}
            </Link>
          ) : a.page?.to === 'history' ? (
            <Link to="/history/$rideId" params={{ rideId: a.page.rideId }} className="flex min-w-0 hover:text-accent">
              {title}
            </Link>
          ) : a.page?.to === 'garmin' ? (
            <Link to="/community/garmin/$activityId" params={{ activityId: a.page.activityId }} search={a.page.sport ? { t: 'sport' } : {}} className="flex min-w-0 hover:text-accent">
              {title}
            </Link>
          ) : (
            title
          )}
        </div>
        {/* Garmin's brand rules: "Garmin [device model]" under every Garmin activity's title */}
        {a.credit && (
          <div className="truncate text-xs text-ink-dim" data-testid="activity-credit">
            {a.credit}
          </div>
        )}
        <div className="flex flex-wrap gap-x-3 font-display tabular-nums sm:hidden">
          {distance && <span>{distance}</span>}
          <span className="text-ink-dim">{formatDurationShort(a.movingS)}</span>
          {climb && <span className="text-ink-dim">{climb}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 text-xs text-ink-faint">
          <span>
            {when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, {when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
          </span>
          {!!a.kudos && (
            <span className="inline-flex items-center gap-1" title="Kudos">
              <ThumbsUp className="size-3" aria-hidden /> {a.kudos}
            </span>
          )}
          {!!a.comments && (
            <span className="inline-flex items-center gap-1" title="Comments">
              <MessageCircle className="size-3" aria-hidden /> {a.comments}
            </span>
          )}
        </div>
      </div>
      {/* the numbers in columns; on a phone, under the name (sm:hidden above) */}
      <div className="hidden w-20 text-right font-display tabular-nums text-ink-dim sm:block">{climb}</div>
      <div className="hidden w-20 text-right font-display tabular-nums sm:block">{distance}</div>
      <div className="hidden w-16 text-right font-display tabular-nums text-ink-dim sm:block">{formatDurationShort(a.movingS)}</div>
    </li>
  )
}
