import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Play, Send, Trash2 } from 'lucide-react'
import { formatSportDistance } from '@core/sport/format'
import { SPORT_GROUP_LABEL } from '@core/sport/group'
import { EFFORT_LABEL } from '@core/sport/load'
import { dateKeyToMs, entrySport, isBikeWorkout, isDateKey, type ScheduleStatus, type ScheduledWorkout } from '@core/workout/schedule'
import { sendToIntervals } from '../../plan/intervals-push'
import { garminDayParts, garminSentWith, garminTakesWorkouts, garminWorkoutFor, sendDayToGarmin, sendToGarmin } from '../../plan/garmin-push'
import { moveScheduled, removeScheduled } from '../../plan/schedule-repo'
import { bridge } from '../../platform/bridge'
import { useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, Input } from '../../ui/form'
import { formatDurationShort } from '../../ui/format'
import { getWorkout } from '../../workouts/library'
import { startWorkout } from '../workouts/start'
import { PlannedBike, PlannedSteps } from './PlannedDetails'
import { RouteCard } from '../journeys/RouteCard'
import { RideWithFriendsLine } from '../ride/RidingWithFriends'

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const STATUS: Record<Exclude<ScheduleStatus, 'done'>, string> = { planned: 'Planned', today: 'Planned for today', missed: 'Missed' }

/** What a planned session of another sport is: its sport, time, distance, how hard, notes. */
function SessionDetails({ entry }: { entry: ScheduledWorkout }) {
  const units = useSettings((s) => s.units)
  const sport = entrySport(entry)
  const s = entry.session ?? {}
  const rows: [string, string][] = [
    ['Sport', s.label ? `${SPORT_GROUP_LABEL[sport]}: ${s.label}` : SPORT_GROUP_LABEL[sport]],
    ...(s.durationS ? [['Time', formatDurationShort(s.durationS)] as [string, string]] : []),
    ...(s.distanceM ? [['Distance', formatSportDistance(s.distanceM, sport, units)] as [string, string]] : []),
    ...(s.effort ? [['How hard', EFFORT_LABEL[s.effort]] as [string, string]] : []),
    ...(typeof s.load === 'number' ? [['Planned load', `${Math.round(s.load)} TSS`] as [string, string]] : []),
    ...(s.notes ? [['Notes', s.notes] as [string, string]] : []),
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm" data-testid="planned-session-details">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-dim">{k}</dt>
          <dd className="tabular">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A planned workout from the calendar: ride it, move it to another day, or take it off. A session of another sport can't be ridden; it is done when an activity of that sport lands on its day. */
export function PlannedWorkoutDialog({ entry, status, planName, onClose }: { entry: ScheduledWorkout; status: Exclude<ScheduleStatus, 'done'>; planName?: string; onClose: () => void }) {
  const navigate = useNavigate()
  const riding = useRide((s) => s.active)
  const bike = isBikeWorkout(entry)
  const [intervals, setIntervals] = useState(false)
  const [sentId, setSentId] = useState(entry.pushedEventId ?? null)
  useEffect(() => {
    if (bike) return
    let live = true
    // no bridge (a test) or no key: no button
    void Promise.resolve()
      .then(() => bridge().invoke('intervals.status', {}))
      .then((s) => live && setIntervals(s.configured))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [bike])
  const send = () =>
    act(async () => {
      setSentId(await sendToIntervals(entry.id))
    })
  // Garmin Connect: bike workouts too (for a Garmin bike computer), runs, swims, gym, yoga and pilates sessions, and a
  // day of two sports or more as one multisport workout
  const sport = entrySport(entry)
  const [garmin, setGarmin] = useState(false)
  const [garminId, setGarminId] = useState(entry.garminWorkoutId ?? null)
  /** The day's sessions that could go with this one as a multisport, and those it was sent with. */
  const [dayParts, setDayParts] = useState<ScheduledWorkout[]>([])
  const [sentWith, setSentWith] = useState<ScheduledWorkout[]>([])
  useEffect(() => {
    if (sport === 'ride' && !bike) return
    let live = true
    void garminTakesWorkouts().then(async (takes) => {
      // another sport goes only when it can (a strength, cardio, yoga or pilates session; never a squash game): the same
      // test the send makes
      const ok = takes && (sport !== 'other' || (await garminWorkoutFor(entry.id)).ok)
      if (!live) return
      setGarmin(ok)
      if (!ok) return
      const [parts, withIt] = await Promise.all([garminDayParts(entry.date), garminSentWith(entry)])
      if (!live) return
      setDayParts(parts.some((p) => p.id === entry.id) ? parts : [])
      setSentWith(withIt)
    })
    return () => {
      live = false
    }
  }, [sport, bike, entry])
  const sendGarmin = () =>
    act(async () => {
      setGarminId(await sendToGarmin(entry.id))
    })
  const sendDay = () =>
    act(async () => {
      setGarminId(await sendDayToGarmin(entry.date))
      setSentWith(dayParts.filter((p) => p.id !== entry.id))
    })
  const together = dayParts.map((p) => SPORT_GROUP_LABEL[entrySport(p)].toLowerCase())
  const [date, setDate] = useState(entry.date)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const ride = () =>
    act(async () => {
      const workout = entry.workout ?? (entry.workoutId ? await getWorkout(entry.workoutId) : null)
      if (!workout) throw new Error('That workout is no longer in your library.')
      await startWorkout(workout)
      onClose()
      await navigate({ to: '/ride' })
    })

  const move = () =>
    act(async () => {
      if (!isDateKey(date)) throw new Error('Pick a day.')
      await moveScheduled(entry.id, date)
      onClose()
    })

  const remove = () =>
    act(async () => {
      await removeScheduled(entry.id)
      onClose()
    })

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={entry.name}
      description={`${STATUS[status]}: ${DAY.format(dateKeyToMs(entry.date))}${planName ? `, from ${planName}` : ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={() => void remove()} disabled={busy} data-testid="planned-remove">
            <Trash2 className="size-3.5" /> Remove
          </Button>
          {bike && (
            <Button variant="primary" onClick={() => void ride()} disabled={busy || riding} data-testid="planned-ride">
              <Play className="size-3.5" /> Ride it now
            </Button>
          )}
          {sport === 'other' && entry.session?.sessionWorkoutId && entry.session.text && (
            <Button
              variant="primary"
              onClick={() => {
                onClose()
                void navigate({ to: '/gym', search: { routine: entry.session!.sessionWorkoutId! } })
              }}
              data-testid="planned-start"
            >
              <Play className="size-3.5" /> Start
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {!bike && <SessionDetails entry={entry} />}
        {!bike && <PlannedSteps entry={entry} />}
        {bike && <PlannedBike entry={entry} />}
        {/* who's out riding now, and this ride's switch, as on the Ride page (Ride it now starts it) */}
        {bike && !riding && <RouteCard className="bg-panel-2" />}
        {bike && !riding && <RideWithFriendsLine className="bg-panel-2" />}
        <Field label="Move to">
          <div className="flex gap-2">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Move to day" className="max-w-48" data-testid="planned-date" />
            <Button onClick={() => void move()} disabled={busy || date === entry.date} data-testid="planned-move">
              Move
            </Button>
          </div>
        </Field>
        {entry.source === 'intervals' && <p className="text-xs text-ink-faint">From your intervals.icu calendar. The next import brings back what is planned there, so move or delete it there to keep the change.</p>}
        {entry.planId && <p className="text-xs text-ink-faint">Moved or removed, it stays that way when the plan changes. The plan keeps it, and can put it back on its own day.</p>}
        {!bike && intervals && entry.source !== 'intervals' && (
          <Field label="intervals.icu" hint="intervals.icu puts it on your Garmin if your Garmin connection there allows planned workouts. It reaches the watch only if intervals.icu read the steps: open it there once to check.">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void send()} disabled={busy} data-testid="planned-send">
                <Send className="size-3.5" /> {sentId ? 'Send again' : 'Send to intervals.icu'}
              </Button>
              {sentId && (
                <span className="text-xs text-good" data-testid="planned-sent">
                  Sent. Moving or removing it here changes it there too.
                </span>
              )}
            </div>
          </Field>
        )}
        {garmin && entry.source !== 'intervals' && (
          // Garmin's agreement §4.5: say where it goes, link Garmin's privacy policy, send only when asked
          <Field
            label="Garmin Connect"
            hint={
              <>
                Puts it on its day in your Garmin Connect calendar, and on your watch or bike computer when it syncs{bike ? ', with the power in watts from your FTP now' : ''}. Its name, day, steps and notes go to Garmin, where{' '}
                <button type="button" className="text-accent underline" onClick={() => void bridge().invoke('files.openUrl', { url: 'https://www.garmin.com/privacy/connect' })}>
                  Garmin’s privacy policy
                </button>{' '}
                applies. Don’t send it if something, such as a law or an employer’s rules, stops you putting data in Garmin Connect.
              </>
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void sendGarmin()} disabled={busy} data-testid="planned-send-garmin">
                <Send className="size-3.5" /> {garminId ? 'Send to Garmin again' : 'Send to Garmin'}
              </Button>
              {dayParts.length >= 2 && sentWith.length === 0 && (
                <Button variant="ghost" onClick={() => void sendDay()} disabled={busy} data-testid="planned-send-garmin-day" title={`The day’s ${together.join(', ')} as one multisport workout, with transitions`}>
                  <Send className="size-3.5" /> Send the day as one workout
                </Button>
              )}
              {garminId && (
                <span className="text-xs text-good" data-testid="planned-sent-garmin">
                  {sentWith.length > 0 ? `Sent as one workout with ${sentWith.map((p) => p.name).join(' and ')}. ` : 'Sent. '}
                  Moving or removing it here changes it there too.
                </span>
              )}
            </div>
          </Field>
        )}
        {!bike && <p className="text-xs text-ink-faint">It turns green once a {SPORT_GROUP_LABEL[entrySport(entry)].toLowerCase()} lands on its day: from a FIT file, from intervals.icu, or logged by hand.</p>}
        {bike && riding && <p className="text-xs text-ink-dim">Finish the ride in progress to start this one.</p>}
        {error && <p className="text-sm text-bad">{error}</p>}
      </div>
    </Dialog>
  )
}
