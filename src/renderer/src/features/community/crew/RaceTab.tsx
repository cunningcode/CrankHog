// The crew's Home tab. With a race: its poster (countdown, legs, weather),
// joining it, the briefing with the race week and packing lists, the line-up
// of everyone's predicted bike splits, this rider's own pacing plan, Road to
// race day (everyone's training hours beside their lines), the courses, and
// after the race the results and the podium. Without one: how the crew's week
// is going, the latest from the smack board, and the way to set a race.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CalendarDays, Eye, Flag, HandCoins, LogOut, Pencil, Trash2 } from 'lucide-react'
import type { Crew } from '@cloud/community'
import type { CrewRace, RaceEntry } from '@cloud/crew-race'
import type { AvatarCard } from '@core/avatar/card'
import { effortPct } from '@core/crew-race/calibrate'
import { daysOut, resultsDueAt } from '@core/crew-race/card'
import { hasHeights, type CourseHeights } from '@core/crew-race/info'
import type { Route } from '@core/routes/model'
import { displayElevation, elevationUnit, type UnitSystem } from '@core/units'
import type { DayMark } from '@core/workout/plan'
import { addDays, dateKey } from '@core/workout/schedule'
import { community } from '../../../community/client'
import { bikeRoute, keepRaceOnCalendar, myPrediction, myRiderModel, publishRaceCard, raceBasis, raceMarkId, runRoute, swimRoute, type MyPrediction } from '../../../community/crew-race'
import { swimDistance } from './format'
import { openReport } from '../../../community/safety'
import { removeMark } from '../../../plan/day-marks-repo'
import { Button } from '../../../ui/Button'
import { Card, CardBody, CardHeader } from '../../../ui/Card'
import { cn } from '../../../ui/cn'
import { HoverLabel } from '../../../ui/HoverLabel'
import { Input, Select } from '../../../ui/form'
import { Segmented } from '../../../ui/Segmented'
import { useNow } from '../../../ui/useNow'
import { patchSettings, settingsStore, useSettings } from '../../../stores/settings'
import { useReducedMotion } from '../../../ui/use-reduced-motion'
import { ElevationChart } from '../../routes/ElevationChart'
import { RouteOutline } from '../../routes/RouteOutline'
import { Empty } from '../shared'
import { CourseActions } from './CourseActions'
import { CrewPulse } from './CrewPulse'
import { RacePoster, type PosterRider } from './RacePoster'
import { RaceLists } from './RaceLists'
import { RaceSetup } from './RaceSetup'
import { Podium, PredictionList, ProjectedLine, ResultsList } from './RaceStandings'
import { RoadToRaceDay } from './RoadToRaceDay'
import { StravaRouteCard } from './StravaRouteCard'
import { ESTIMATE_WORDS, PACING_OPTIONS } from '../pacing'
import { bookShown, type useCrewRace } from './use-crew-race'

const CourseMap = lazy(() => import('./CourseMap').then((m) => ({ default: m.CourseMap })))
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * A refusal in words fit for where it's shown: where the book is left out (the iPhone), the database's reasons that
 * talk about bets are said without them. Anything else (a network failure, say) as it is.
 */
function plainRefusal(e: unknown, clearsOnText?: string): string {
  const text = errorText(e)
  if (bookShown()) return text
  if (text.includes('There are bets on you, so you stay in the book')) return 'Your prediction stays with the crew until the race.'
  if (text.includes('There are bets on you, so you stay in the race')) return 'You stay in the race until it’s run.'
  if (text.includes('The race has bets on it')) return clearsOnText ? `The race stays until ${clearsOnText}.` : 'The race stays up a month after race day.'
  return text
}

/** How long a press of the call-out's "Join the race" still brings the join box into view, ms. */
const JOIN_ASK_FRESH_MS = 3000

/**
 * Joining: share the prediction or not, be in the book or not (its own choice, and only where the book is: a device
 * without it never puts a rider in it), and what kind of race it is for this rider. Asked for from the call-out under
 * the banner (`askedAt`, when it was pressed), it's brought into view with the focus on it, once, and only straight
 * after the press: a box that turns up later (the race failed to load, then a poll brought it) never jumps the page.
 */
export function JoinRace({ race, me, onJoined, askedAt = 0, onAsked }: { race: CrewRace; me: string | null; onJoined: () => void; askedAt?: number; onAsked?: () => void }) {
  const box = useRef<HTMLDivElement | null>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (askedAt <= 0) return
    if (Date.now() - askedAt <= JOIN_ASK_FRESH_MS) {
      // optional calls: jsdom has neither
      box.current?.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
      box.current?.focus?.({ preventScroll: true })
    }
    // handled, or too late: coming back to Home later doesn't jump to it
    onAsked?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedAt])
  const [shares, setShares] = useState(true)
  const [inBook, setInBook] = useState(bookShown())
  const [priority, setPriority] = useState<NonNullable<DayMark['priority']>>('A')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const join = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await community.joinCrewRace(race.id, shares, shares && inBook && bookShown())
      await keepRaceOnCalendar(race, priority)
      const mine = (await community.raceEntries(race.id)).find((e) => e.userId === me)
      if (mine) await publishRaceCard(race, mine).catch(() => undefined)
      onJoined()
    } catch (e) {
      setMsg(plainRefusal(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label="Join the race" className="space-y-3 rounded-2xl border border-accent/40 bg-accent/5 p-4 outline-none focus-visible:ring-2 focus-visible:ring-accent" data-testid="race-join">
      <div className="font-semibold">Join the race</div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={shares} onChange={(e) => setShares(e.target.checked)} />
        <span>
          Share my predicted bike split with the crew.
          <span className="block text-xs text-ink-dim">
            They see the prediction, how it moves as you train, a word on how training’s going and, if you have AI, a weekly note from your coach with no numbers in it. Never your rides, power, FTP or weight. Everyone in the race also sees the hours you ride each week, the last twelve weeks too.
          </span>
        </span>
      </label>
      {bookShown() && shares && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={inBook} onChange={(e) => setInBook(e.target.checked)} />
          <span>
            Open a book on me.
            <span className="block text-xs text-ink-dim">The crew can bet on your bike split, with odds from your prediction.</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-dim">On my calendar as</span>
        <Select value={priority} onChange={(e) => setPriority(e.target.value as 'A' | 'B' | 'C')} aria-label="Race priority" className="w-auto">
          <option value="A">an A race</option>
          <option value="B">a B race</option>
          <option value="C">a C race</option>
        </Select>
        <Button variant="primary" disabled={busy} onClick={() => void join()} data-testid="race-join-button">
          Join the race
        </Button>
      </div>
      {msg && <p className="text-sm text-bad">{msg}</p>}
    </div>
  )
}

/** This rider's bike split, from race day on. */
function ResultEntry({ race, mine, onSaved }: { race: CrewRace; mine: RaceEntry; onSaved: () => void }) {
  const was = mine.result
  const [status, setStatus] = useState<'finished' | 'dnf' | 'dns'>(was?.status ?? 'finished')
  const s = was?.seconds ?? null
  const [h, setH] = useState(s ? String(Math.floor(s / 3600)) : '')
  const [m, setM] = useState(s ? String(Math.floor((s % 3600) / 60)) : '')
  const [sec, setSec] = useState(s ? String(s % 60) : '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const save = async () => {
    setMsg(null)
    const total = Number(h || 0) * 3600 + Number(m || 0) * 60 + Number(sec || 0)
    if (status === 'finished' && !(total >= 60 && total <= 172_800)) return setMsg('Give your bike split as hours, minutes and seconds.')
    setBusy(true)
    try {
      await community.saveRaceResult(race.id, status, status === 'finished' ? total : null)
      onSaved()
    } catch (e) {
      setMsg(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const num = 'w-16 text-center tabular-nums'
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="race-result-entry">
      <Segmented
        ariaLabel="How it went"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'finished', label: 'Finished' },
          { value: 'dnf', label: 'Didn’t finish' },
          { value: 'dns', label: 'Didn’t start' },
        ]}
      />
      {status === 'finished' && (
        <span className="flex items-center gap-1">
          <Input className={num} inputMode="numeric" value={h} onChange={(e) => setH(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Hours" placeholder="h" />:
          <Input className={num} inputMode="numeric" value={m} onChange={(e) => setM(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Minutes" placeholder="mm" />:
          <Input className={num} inputMode="numeric" value={sec} onChange={(e) => setSec(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Seconds" placeholder="ss" />
        </span>
      )}
      <Button variant="primary" disabled={busy} onClick={() => void save()}>
        {was ? 'Update' : 'Save my result'}
      </Button>
      {msg && <span className="text-sm text-bad">{msg}</span>}
    </div>
  )
}

type CourseLeg = 'swim' | 'bike' | 'run'
const COURSE_LABEL: Record<CourseLeg, string> = { swim: 'Swim', bike: 'Bike', run: 'Run' }

/**
 * A course's start, finish and gain, each as the race's facts give it (the guide's, or the owner's), or as the course
 * file has it where they say nothing. A file with no heights in it (every point at 0 m) gives none.
 */
function Heights({ facts, route, units }: { facts: CourseHeights | null | undefined; route: Route | null; units: UnitSystem }) {
  const file = route && route.profile.some((p) => p.ele !== 0) ? route : null
  const pick = (f: number | null | undefined, c: number | null | undefined) => (f != null ? { m: f, from: 'facts' } : c != null ? { m: c, from: 'file' } : null)
  const values = [
    { label: 'Start', v: pick(facts?.startElevM, file?.profile[0]?.ele) },
    { label: 'Finish', v: pick(facts?.finishElevM, file?.profile.at(-1)?.ele) },
    { label: 'Gain', v: pick(facts?.gainM, file?.elevationGainM) },
  ].filter((x): x is { label: string; v: { m: number; from: string } } => x.v !== null)
  if (values.length === 0) return null
  const from = new Set(values.map((x) => x.v.from))
  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm" data-testid="course-heights">
      {values.map(({ label, v }) => (
        <div key={label}>
          <span className="text-ink-dim">{label} </span>
          <span className="font-display font-semibold tabular-nums">
            {/* no −0 on a course at sea level */}
            {(Math.round(displayElevation(v.m, units)) || 0).toLocaleString()} {elevationUnit(units)}
          </span>
        </div>
      ))}
      <span className="text-xs text-ink-faint">{from.size > 1 ? 'From the race’s facts and the course file' : from.has('facts') ? 'From the race’s facts' : 'From the course file'}</span>
    </div>
  )
}

/** How this device shows a course that's a Strava route: Strava's own card (the default) or CrankHog's map. */
type CourseView = 'strava' | 'map'
const COURSE_VIEW_KEY = 'freegaz.web.crew.courseView'
function useCourseView(): [CourseView, (v: CourseView) => void] {
  const [view, setView] = useState<CourseView>(() => {
    try {
      return localStorage.getItem(COURSE_VIEW_KEY) === 'map' ? 'map' : 'strava'
    } catch {
      return 'strava'
    }
  })
  const set = (v: CourseView) => {
    setView(v)
    try {
      localStorage.setItem(COURSE_VIEW_KEY, v)
    } catch {
      // kept for this visit only
    }
  }
  return [view, set]
}

/**
 * The race's courses. A leg that's a Strava route shows Strava's own card for it (crew/StravaRouteCard.tsx), and the
 * eye in the corner flips this device to CrankHog's map and back; any other leg, or with Real map off, or when
 * Strava's card doesn't come, shows the map (or the outline drawn offline) and the climbing (not for the swim:
 * water is flat).
 */
export function Courses({ race }: { race: CrewRace }) {
  const units = useSettings((s) => s.units)
  const routes = { swim: swimRoute(race), bike: bikeRoute(race), run: runRoute(race) }
  const facts = { swim: null, bike: race.info.bike, run: race.info.run }
  // a leg with a course file, a Strava route, or heights in the race's facts (the guide's numbers show without a file)
  const legs = (['swim', 'bike', 'run'] as const).filter((l) => routes[l] || race.info.strava?.[l] || hasHeights(facts[l]))
  const [picked, setPicked] = useState<CourseLeg>('bike')
  const [failed, setFailed] = useState(false)
  const [view, setView] = useCourseView()
  // a Strava route whose card didn't come (offline, or Strava down): its leg shows the map instead
  const [stravaFailed, setStravaFailed] = useState<string | null>(null)
  // Settings → Journeys → Real map, off: no tile server is asked, here either (a race course is a public route, so
  // the other two settings both show it), and no Strava card either
  const realMap = useSettings((s) => s.journeys.realMap)
  const offline = failed || realMap === 'off'
  const leg: CourseLeg = legs.includes(picked) ? picked : (legs[0] ?? 'bike')
  const route = routes[leg]
  const strava = race.info.strava?.[leg] ?? null
  const canStrava = !!strava && realMap !== 'off' && stravaFailed !== strava
  const showStrava = canStrava && view === 'strava'
  if (legs.length === 0) return null
  const eyeLabel = showStrava ? 'Show CrankHog’s map' : 'Show Strava’s card'
  const eye = canStrava && (
    <HoverLabel label={eyeLabel} align="end">
      <Button size="iconSm" variant="ghost" aria-label={eyeLabel} className={cn(!showStrava && 'bg-panel-2 text-ink')} onClick={() => setView(showStrava ? 'map' : 'strava')} data-testid="course-view">
        <Eye className="size-4" />
      </Button>
    </HoverLabel>
  )
  return (
    <Card>
      <CardHeader title="The course" actions={eye || undefined} />
      <CardBody>
        <div className="space-y-3">
          {legs.length > 1 && <Segmented ariaLabel="Course" value={leg} onChange={setPicked} options={legs.map((l) => ({ value: l, label: `${COURSE_LABEL[l]} course` }))} />}
          {showStrava ? (
            <StravaRouteCard key={strava} routeId={strava} title={route?.name ?? `${COURSE_LABEL[leg]} course`} onFail={() => setStravaFailed(strava)} />
          ) : (
            <>
              {route &&
                (offline ? (
                  <RouteOutline route={route} height={260} title={route.name} />
                ) : (
                  <Suspense fallback={<div className="h-[340px] rounded-2xl border border-line" />}>
                    <CourseMap key={route.id} route={route} onFail={() => setFailed(true)} />
                  </Suspense>
                ))}
              {leg === 'swim' ? (
                route && (
                  <p className="text-sm text-ink-dim">
                    {route.name}: {swimDistance(route.distanceM, units === 'imperial')}
                    {race.info.swim?.venue ? ` in the ${race.info.swim.venue.toLowerCase()}` : ''}.
                  </p>
                )
              ) : (
                <>
                  <Heights facts={facts[leg]} route={route} units={units} />
                  {route && <ElevationChart route={route} height={140} title={`${COURSE_LABEL[leg]} course elevation`} />}
                </>
              )}
            </>
          )}
          {/* ride it, or take its file: under the course in either view */}
          <CourseActions key={leg} race={race} leg={leg} />
        </div>
      </CardBody>
    </Card>
  )
}

/** Where the effort the line is ridden at came from, in a sentence. */
function effortWords(p: MyPrediction): string {
  const share = effortPct(p.effort.share)
  if (p.pace.chosen && p.pace.result) return `Ridden at your own past race pace by grade, about ${share} of FTP.`
  if (p.effort.from === 'own') return `Ridden at the effort you set, ${share} of FTP.`
  if (p.effort.from === 'races') return `Ridden at ${share} of FTP, the effort your ${p.effort.races === 1 ? 'past race of this kind shows' : `${p.effort.races} past races of this kind show`}.`
  if (p.effort.from === 'others') return `Ridden at ${share} of FTP, the usual for a race this long, moved by your races of other kinds.`
  return `Ridden at ${share} of FTP, what riders in crews usually hold for a race this long.`
}

function MyPlan({ race }: { race: CrewRace }) {
  const navigate = useNavigate()
  const pacingStyle = useSettings((s) => s.community.prediction.pacing)
  const [p, setP] = useState<MyPrediction | null | 'no-rider' | undefined>(undefined)
  // worked out again when what it rides on changes (and every few minutes, for a new FTP or weight), not every time
  // the race is fetched; at once when the rider adds a past race, turns one off or sets a number of their own
  const pastRaces = useSettings((s) => JSON.stringify([s.community.pastRaces, s.community.pastRacesOff, s.community.prediction]))
  const basis = `${race.id}|${raceBasis(race)}`
  const tick = useNow(5 * 60_000)
  useEffect(() => {
    let live = true
    void myRiderModel().then(async (rider) => {
      const r = rider ? await myPrediction(race) : 'no-rider'
      if (live) setP(r)
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basis, tick, pastRaces])
  if (p === 'no-rider')
    return (
      <p className="rounded-2xl border border-line p-3 text-sm text-ink-dim" data-testid="race-my-plan">
        Your prediction and pacing plan need your FTP and weight: add them in Settings → Athlete &amp; FTP.
      </p>
    )
  if (!p) return null
  const { pacing, avgPowerW, intensity } = p.prediction
  const { setW, estimatedW, autoW, usedW } = p.ftp
  const bits = [pacing.upW ? `${pacing.upW} W up the climbs` : null, pacing.flatW ? `${pacing.flatW} W on the flat and rollers` : null, pacing.downW ? `${pacing.downW} W down the descents` : null].filter(Boolean)
  return (
    <div className="rounded-2xl border border-line p-3 text-sm" data-testid="race-my-plan">
      <div className="font-semibold">Your pacing plan</div>
      <p className="text-ink-dim">
        {avgPowerW} W average ({Math.round(intensity * 100)} % of FTP){bits.length ? `: ${bits.join(', ')}` : ''}. Only you see this.
      </p>
      <p className="mt-1 text-ink-dim" data-testid="race-effort-note">
        {effortWords(p)}
      </p>
      {usedW !== autoW ? (
        <p className="mt-1 text-ink-dim" data-testid="race-ftp-note">
          Paced from the FTP you set for racing, {Math.round(usedW)} W.
        </p>
      ) : (
        usedW !== setW &&
        estimatedW !== null &&
        p.ftp.estimatedFrom && (
          <p className="mt-1 text-ink-dim" data-testid="race-ftp-note">
            Paced from an FTP of {Math.round(usedW)} W, halfway between yours ({Math.round(setW)} W) and the {estimatedW} W {ESTIMATE_WORDS[p.ftp.estimatedFrom]}. A test settles it.
          </p>
        )
      )}
      <div className="mt-3">
        <Segmented ariaLabel="Pacing" value={pacingStyle} onChange={(v) => void patchSettings({ community: { prediction: { ...settingsStore.getState().community.prediction, pacing: v } } })} options={PACING_OPTIONS} />
      </div>
      <Button className="mt-2" variant="ghost" size="sm" onClick={() => void navigate({ to: '/settings', search: { tab: 'community', predictions: 'open' } })} data-testid="race-adjust">
        Adjust your prediction
      </Button>
    </div>
  )
}

export function RaceTab({
  crew,
  me,
  avatars,
  riders = null,
  joinAskedAt = 0,
  onJoinAsked,
  data,
  onTab,
}: {
  crew: Crew
  me: string | null
  avatars: ReadonlyMap<string, AvatarCard | null>
  /** Everyone in the crew, as the banner stands them (null while the board loads). */
  riders?: readonly PosterRider[] | null
  /** When the call-out under the banner asked for the join box (0: it hasn't; see JoinRace). */
  joinAskedAt?: number
  onJoinAsked?: () => void
  data: ReturnType<typeof useCrewRace>
  onTab: (tab: 'book' | 'smack' | 'board') => void
}) {
  const { state, error, reload } = data
  const now = useNow(60_000)
  const [setup, setSetup] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const owner = crew.owner === me

  if (error) return <Empty title="Couldn’t load the race">{error}</Empty>
  if (state === undefined) return <div className="py-16 text-center text-sm text-ink-dim">Loading…</div>
  const race = state?.race ?? null

  if (!race)
    return (
      <div className="space-y-4" data-testid="race-tab">
        <CrewPulse crew={crew} me={me} avatars={avatars} onTab={onTab} />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong p-4">
          <div>
            <div className="font-semibold">Training for something?</div>
            <p className="text-sm text-ink-dim">
              {owner
                ? `Set the crew’s race: everyone gets a countdown, a predicted bike split, and race week and packing lists${bookShown() ? ', and a book to bet on' : ''}.`
                : 'Whoever runs the crew can set the race you’re all training for.'}
            </p>
          </div>
          {owner && (
            <Button variant="primary" onClick={() => setSetup(true)} data-testid="race-set">
              <Flag className="size-4" /> Set the crew’s race
            </Button>
          )}
        </div>
        {setup && <RaceSetup crewId={crew.id} race={null} open={setup} onOpenChange={setSetup} onSaved={() => void reload()} />}
      </div>
    )

  const entries = state!.entries
  const mine = entries.find((e) => e.userId === me) ?? null
  const days = daysOut(dateKey(now), race.raceOn)
  // the start is the one time everyone agrees on, whatever the time zone
  const raced = now >= race.startsAt
  const anyResults = entries.some((e) => e.result)
  // a race with bets taken stays a month after race day, for everyone to settle up (supabase clear_crew_race)
  const clearsOn = addDays(race.raceOn, 31)
  const betsTaken = state!.betsTaken
  const clearLocked = raced && dateKey(now) < clearsOn
  const clearsOnText = new Date(`${clearsOn}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      await reload()
    } catch (e) {
      setMsg(plainRefusal(e, clearsOnText))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4" data-testid="race-tab">
      <Card>
        <CardBody className="space-y-4">
          <RacePoster race={race} entries={entries} me={me} now={now} crewMates={riders} avatars={avatars} />
          {/* straight under the poster: in the crew but not the race is the easy step to miss */}
          {!mine && !raced && <JoinRace race={race} me={me} onJoined={() => void reload()} askedAt={joinAskedAt} onAsked={onJoinAsked} />}
          <div className="flex flex-wrap gap-2 pointer-coarse:[&_button]:min-h-11">
            {bookShown() && !raced && (
              <Button size="sm" variant="ghost" onClick={() => onTab('book')}>
                <HandCoins className="size-3.5" /> Open the book
              </Button>
            )}
            {owner && (
              <>
                <Button size="sm" variant="ghost" onClick={() => setSetup(true)}>
                  <Pencil className="size-3.5" /> Change the race
                </Button>
                {!(clearLocked && betsTaken) && (
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
                    <Trash2 className="size-3.5" /> Clear it
                  </Button>
                )}
              </>
            )}
            {mine && (
              <>
                {!raced && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.joinCrewRace(race.id, !mine.shares, !mine.shares && mine.inBook).then(() => publishRaceCard(race, { ...mine, shares: !mine.shares })))}>
                    {mine.shares ? 'Keep my prediction to myself' : 'Share my prediction'}
                  </Button>
                )}
                {!raced && bookShown() && mine.shares && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => community.joinCrewRace(race.id, true, !mine.inBook))}>
                    {mine.inBook ? 'Close the book on me' : 'Open a book on me'}
                  </Button>
                )}
                {!raced && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setLeaving(true)}>
                    <LogOut className="size-3.5" /> Leave the race
                  </Button>
                )}
                <span className="inline-flex items-center gap-1 text-xs text-ink-faint">
                  <CalendarDays className="size-3.5" /> On your calendar
                </span>
              </>
            )}
            {race.setBy && race.setBy !== me && (
              <Button size="sm" variant="ghost" onClick={() => openReport({ kind: 'crew_race', id: race.id, rider: { userId: race.setBy!, name: 'whoever set the race' } }, () => void reload())}>
                <Flag className="size-3.5" /> Report
              </Button>
            )}
          </div>
          {leaving && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-sm pointer-coarse:[&_button]:min-h-11" role="alertdialog">
              <span className="flex-1">Leave the race? Your prediction comes off the board and the race off your calendar.</span>
              <Button size="sm" variant="danger" autoFocus disabled={busy} onClick={() => void act(async () => (await community.leaveCrewRace(race.id), await removeMark(raceMarkId(race.id)))).then(() => setLeaving(false))}>
                Leave the race
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setLeaving(false)}>
                Stay in
              </Button>
            </div>
          )}
          {confirm && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-sm pointer-coarse:[&_button]:min-h-11" role="alertdialog">
              <span className="flex-1">Clear the race for everyone? Its predictions{bookShown() ? ', bets' : ''} and results go with it.</span>
              <Button
                size="sm"
                variant="danger"
                autoFocus
                disabled={busy}
                onClick={() => void act(() => community.clearCrewRace(crew.id)).then(() => setConfirm(false))}
              >
                Clear the race
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                Keep it
              </Button>
            </div>
          )}
          {msg && <p className="text-sm text-bad">{msg}</p>}
          {owner && now > resultsDueAt(race.raceOn) && (
            <p className="text-sm text-ink-dim">
              {betsTaken && clearLocked
                ? bookShown()
                  ? `The race is over. You can clear it from ${clearsOnText}, once everyone has settled up, and set the next one.`
                  : `The race is over. You can clear it from ${clearsOnText} and set the next one.`
                : 'The race is over. Clear it when you’re ready, and set the next one.'}
            </p>
          )}
          <RaceLists race={race} me={me} owner={owner} lines={state!.list} bikeS={mine?.card?.line?.centerS ?? null} onChanged={() => void reload()} />
        </CardBody>
      </Card>

      {(raced || anyResults) && (
        <Card>
          <CardHeader title="Results" subtitle="Bike splits, as each rider gave theirs" />
          <CardBody className="space-y-4">
            {mine && raced && days >= -7 && <ResultEntry race={race} mine={mine} onSaved={() => void reload()} />}
            <Podium entries={entries} me={me} />
            <ResultsList entries={entries} me={me} />
          </CardBody>
        </Card>
      )}

      {!raced && (
        <Card>
          <CardHeader title="The projected line" subtitle="Everyone’s predicted bike split. Lines move with every ride, FTP and weight change; the change is this week’s." />
          <CardBody className="space-y-4">
            {race.bikeCourse ? <ProjectedLine entries={entries} me={me} /> : <p className="text-sm text-ink-dim">Predictions come once the race has a bike course.</p>}
            <PredictionList entries={entries} me={me} />
            {mine && race.bikeCourse && <MyPlan race={race} />}
          </CardBody>
        </Card>
      )}

      {entries.length > 0 && (
        <Card>
          <CardHeader title="Road to race day" subtitle="The hours everyone’s putting in, and what it’s doing to their lines" />
          <CardBody>
            <RoadToRaceDay raceOn={race.raceOn} entries={entries} hours={state!.hours} me={me} />
          </CardBody>
        </Card>
      )}

      {(race.bikeCourse || race.runCourse || race.swimCourse || race.info.strava || hasHeights(race.info.bike) || hasHeights(race.info.run)) && <Courses race={race} />}

      {setup && <RaceSetup crewId={crew.id} race={race} open={setup} onOpenChange={setSetup} onSaved={() => void reload()} />}
    </div>
  )
}
