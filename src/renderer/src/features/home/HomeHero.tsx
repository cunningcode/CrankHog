import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Play } from 'lucide-react'
import { previewLine } from '@core/coach'
import { daysToGo, type Countdown } from '@core/home/countdown'
import { heroWords, type HeroInput } from '@core/home/hero'
import { rivalTaunt } from '@core/home/rival'
import { CRANK_BLUR_MS, CRANK_IDLE, crankHog, crankLevel, crankSpeed, type Crank } from '@core/mascot/crank'
import { HOG, TRACK_QUIPS, hogLine } from '@core/mascot/hog'
import type { RideSummary } from '@core/ride/types'
import type { Workout } from '@core/workout/model'
import { HogHead } from '../../brand/hog/HogHead'
import { onDemand } from '../../brand/hog/on-demand'
import { RiderHead } from '../../coach/heads'
import { riderInitials, useRider } from '../../db/rider'
import { useCoachPack } from '../../coach/custom'
import { useSettings } from '../../stores/settings'
import { isNative } from '../../platform/native'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { myWeek } from '@core/home/week-totals'
import type { OtherActivity } from '../../db/db'
import { useFriendCards, useFriendWeeks, useWeekHogbucks } from '../../community/friend-weeks'
import { friendLook } from '../../wardrobe/friend-look'
import { useWardrobe } from '../../wardrobe/store'
import { AvatarHead } from './AvatarHead'
import { useCommunity } from '../../community/runtime'
import { HOG_LANE, HOG_LAP_S, HOG_SCALE, weekTrack } from './track'
import { RidingNow } from './RidingNow'
import type { ScheduledWorkout } from '@core/workout/schedule'
import { PlannedWorkoutDialog } from '../plan/PlannedWorkoutDialog'
import { Velodrome } from './Velodrome'
import { CoachBubble } from './InfieldCoach'
import { BribeButton } from '../hogbucks/BribeButton'
import { useCoachBody, useCoachTalk } from './use-coach-talk'

// Only fetched when someone cranks him all the way.
const TwoWolves = onDemand(() => import('../../brand/hog/TwoWolves').then((m) => m.TwoWolves))

/**
 * The top of Home: the velodrome with this week's rides lapping it, a
 * headline that reads your form, a line from your coach, and the two things
 * you came for: ride now, or ride what's suggested.
 */
export function HomeHero({
  rides,
  activities = [],
  tsb,
  day = null,
  plan = null,
  reading = false,
  now,
  suggested,
  reason,
  today = null,
  countdown = null,
}: {
  rides: readonly RideSummary[]
  /** This week's activities: the rides among them synced from intervals.icu or Garmin Connect count toward your week. */
  activities?: readonly OtherActivity[]
  tsb: number | null
  /** Today's call, shared with the suggestion and the readiness card. */
  day?: HeroInput['day']
  /** Today's session as the words read it (the hardest, or the longest, when there's more than one). */
  plan?: HeroInput['plan']
  /** Last night's recovery is still being read. */
  reading?: boolean
  now: number
  suggested: Workout | null
  reason: string | null
  /** A workout planned for today and not ridden yet: it takes the suggestion's place. */
  today?: ScheduledWorkout | null
  /** The races ahead on the calendar, nearest first. */
  countdown?: Countdown | null
}) {
  const [planOpen, setPlanOpen] = useState(false)
  const coach = useSettings((s) => s.coach)
  const persona = useCoachPack(coach.personaId)
  const rider = useRider()
  const units = useSettings((s) => s.units)
  // one head for everyone who rode this week, you and your friends, each with the Hogbucks they earned this week
  const friendRows = useCommunity((s) => s.friends)
  const myId = useCommunity((s) => s.profile?.userId ?? null)
  const weeks = useFriendWeeks(now)
  const coins = useWeekHogbucks(now)
  const cardIds = useMemo(() => friendRows.filter((f) => f.direction === 'friend' && !f.photo && weeks.has(f.userId)).map((f) => f.userId), [friendRows, weeks])
  const cards = useFriendCards(cardIds)
  const myLook = useWardrobe((s) => s.look)
  // your week counts rides here and rides synced from elsewhere alike, so the words agree with your head on the track
  const me = useMemo(() => myWeek(rides, activities, now), [rides, activities, now])
  const mine = me?.rides ?? 0
  const riders = useMemo(() => {
    // a friend's photo, else their avatar's head and shoulders, else (until it's in) their initials
    const friends = friendRows
      .filter((f) => f.direction === 'friend' && weeks.has(f.userId))
      .map((f) => {
        const initials = <RiderHead photo={f.photo} initials={riderInitials(f.name)} />
        const card = f.photo ? undefined : cards.get(f.userId)
        return {
          id: f.userId,
          name: f.name.split(/\s+/)[0] || f.name,
          week: weeks.get(f.userId)!,
          hogbucks: coins?.get(f.userId) ?? null,
          head: card ? <AvatarHead look={friendLook(card)} fallback={initials} /> : initials,
        }
      })
    const mine = me ? { id: 'me', name: 'You', week: me, hogbucks: (myId ? coins?.get(myId) : undefined) ?? null } : null
    return weekTrack(mine, friends, units, { hogbucks: coins !== null })
  }, [me, myId, friendRows, weeks, coins, cards, units])
  // your own head: your photo, else your avatar as you're dressed now
  const myInitials = <RiderHead photo={rider.photo} initials={riderInitials(rider.name)} />
  const myHead = rider.photo ? myInitials : <AvatarHead look={myLook} fallback={myInitials} />
  const words = heroWords({ now: new Date(now), ridesThisWeek: mine, ridesEver: Math.max(mine, rides.filter((r) => !r.simulated).length), tsb, day, plan, reading })
  const first = rider.name?.split(/\s+/)[0] ?? null
  // Sir Loin is up on the stayers' line every week; on a week with no rides of
  // your own he has the place to himself, and your coach yells at him (and you)
  const [hogLabel] = useState(() => hogLine(TRACK_QUIPS))
  const hog = { id: HOG.id, label: mine === 0 ? `${HOG.name}, doing laps while you don't` : hogLabel, lapS: HOG_LAP_S, lane: HOG_LANE, scale: HOG_SCALE, head: <HogHead /> }
  // fresh lines from whoever the rider picked, shouted from the infield: on a week with no rides, half of them at Sir
  // Loin (and you), the rest the coach's own get-on-the-bike lines, so a coach with few taunts isn't stuck on them
  const noRides = mine === 0
  const nextLine = useCallback(() => {
    const own = previewLine(persona, { spice: coach.spice, profanity: coach.profanity, trigger: 'ride_start', rideKinds: ['workout'], withoutFacts: ['workoutName'] })?.text ?? null
    return noRides && (own === null || Math.random() < 0.5) ? rivalTaunt(persona.meta.id) : own
  }, [noRides, persona, coach.spice, coach.profanity])
  const talk = useCoachTalk(persona.meta.id, coach.enabled ? nextLine : null)
  const body = useCoachBody(persona.meta.id, persona.meta.name)
  const { crankable, hogSpeed, onCrank, wolves, closeWolves } = useCrank()

  return (
    <section className="mb-6 grid grid-cols-[minmax(0,1fr)] items-center gap-6 overflow-hidden rounded-3xl border border-line bg-panel p-5 md:p-6 lg:grid-cols-[1.05fr_1fr] lg:p-8" data-testid="home-hero" aria-label="This week">
      <div className="min-w-0">
        <div className="eyebrow text-ink-faint">
          {words.eyebrow}
          {first && `, ${first}`}
        </div>
        <h1 className="mt-2 font-display text-3xl font-bold md:text-4xl leading-tight lg:text-5xl" data-testid="hero-title">
          {words.title}
        </h1>
        <p className="mt-2 max-w-md text-ink-dim">{words.sub}</p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button asChild variant="primary" size="lg">
            <Link to="/ride" data-testid="hero-ride">
              <Play className="size-4 fill-current" /> Start riding
            </Link>
          </Button>
          {today && (
            <Button variant="secondary" size="lg" onClick={() => setPlanOpen(true)} data-testid="hero-today">
              <span className="eyebrow text-ink-faint">Today</span> {today.name} <ArrowRight className="size-4" />
            </Button>
          )}
          {!today && suggested && (
            <Button asChild variant="secondary" size="lg">
              <Link to="/workouts" search={{ open: suggested.id }} title={reason ?? undefined} data-testid="hero-suggested">
                <span className="eyebrow text-ink-faint">Suggested</span> {suggested.name} <ArrowRight className="size-4" />
              </Link>
            </Button>
          )}
        </div>
        {today ? (
          <p className="mt-2 flex max-w-md flex-wrap items-baseline gap-x-3 text-xs text-ink-faint">
            On your plan for today.
            <BribeButton entry={today} onSaid={(line) => talk?.talk.say(line, performance.now())} />
          </p>
        ) : (
          suggested && reason && <p className="mt-2 max-w-md text-xs text-ink-faint">{reason}</p>
        )}
        {countdown && countdown.events.length > 0 && <RaceCountdown countdown={countdown} />}
        <RidingNow now={now} />
        {today && planOpen && <PlannedWorkoutDialog entry={today} status="today" onClose={() => setPlanOpen(false)} />}
      </div>
      <div className="mx-auto flex w-full max-w-xl flex-col items-center">
        {/* the coach, in the infield, shouting at you to get on the bike: the bubble sits above the track, so nothing on the boards is hidden */}
        {talk && <CoachBubble talk={talk.talk} name={persona.meta.name} />}
        <Velodrome
          riders={riders}
          hog={hog}
          head={myHead}
          coach={talk ? { talk: talk.talk, body, onClick: talk.again, label: `Another line from ${persona.meta.name}` } : undefined}
          hogSpeed={hogSpeed}
          onCrank={crankable ? onCrank : undefined}
          className="w-full"
        />
        {wolves && (
          <Suspense fallback={null}>
            <TwoWolves onClose={closeWolves} />
          </Suspense>
        )}
      </div>
    </section>
  )
}

/** Every race ahead, nearest first, each with its priority (the A in the accent) and the days to go. */
function RaceCountdown({ countdown }: { countdown: Countdown }) {
  return (
    <div className="mt-4 max-w-md text-sm" data-testid="hero-event">
      <div className="eyebrow text-ink-faint">Countdown</div>
      <ul className="mt-1.5 grid w-fit max-w-full grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1">
        {countdown.events.map((e) => (
          <li key={e.id} className="contents" data-testid="hero-event-race">
            <span className={cn('font-display font-bold', e.priority === 'A' ? 'text-accent' : 'text-ink-faint')} title={`${e.priority} event`}>
              {e.priority}
            </span>
            <span className="truncate font-semibold">{e.name ?? 'Your event'}</span>
            <span className="text-right font-display tabular-nums text-ink-dim">{daysToGo(e.days)}</span>
          </li>
        ))}
      </ul>
      {countdown.more > 0 && (
        <Link to="/calendar" className="mt-1.5 inline-block text-xs text-accent underline" data-testid="hero-event-more">
          {countdown.more} more on the calendar
        </Link>
      )}
    </div>
  )
}

/**
 * Cranking Sir Loin round the velodrome (`@core/mascot/crank`), and the two
 * wolves when he's wound all the way up. Not in the iPhone build: the picture
 * is a photo of a real person, and App Review can turn that down the same way
 * it can the parody coaches (`coach/available.ts`).
 */
function useCrank() {
  const [crankable] = useState(() => !isNative())
  const crank = useRef<Crank>(CRANK_IDLE)
  const [wolves, setWolves] = useState(false)
  // set from the click that winds him all the way until the wolves are closed, so a click while he's a blur can't set it off twice
  const going = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const onCrank = useCallback((onHog: boolean) => {
    const now = performance.now()
    // the first click has to land on him; once he's going, anywhere on the track will do
    if (going.current || (!onHog && crankLevel(crank.current, now) === 0)) return
    const r = crankHog(crank.current, now)
    crank.current = r.crank
    if (!r.fired) return
    going.current = true
    // a moment as a blur on the boards, then the curtain
    timer.current = setTimeout(() => setWolves(true), CRANK_BLUR_MS)
  }, [])
  const hogSpeed = useCallback((now: number) => crankSpeed(crankLevel(crank.current, now)), [])
  const closeWolves = useCallback(() => {
    going.current = false
    setWolves(false)
  }, [])

  return { crankable, hogSpeed, onCrank, wolves, closeWolves }
}
