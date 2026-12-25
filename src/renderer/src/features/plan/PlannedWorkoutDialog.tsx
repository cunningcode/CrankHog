import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Play, Send, Trash2 } from 'lucide-react'
import { formatSportDistance } from '@core/sport/format'
import { SPORT_GROUP_LABEL, type SportGroup } from '@core/sport/group'
import { dateKeyToMs, entrySport, isBikeWorkout, isDateKey, type ScheduleStatus, type ScheduledWorkout } from '@core/workout/schedule'
import { sendToIntervals } from '../../plan/intervals-push'
import { garminDayParts, garminSendState, garminSentWith, sendDayToGarmin, sendToGarmin } from '../../plan/garmin-push'
import { moveScheduled, removeScheduled } from '../../plan/schedule-repo'
import { canMarkDone, countAs, markDone, recordedFor } from '../../plan/session-done'
import { currentFtp, DEFAULT_FTP_W } from '../../db/athlete-repo'
import { bridge } from '../../platform/bridge'
import { useRide } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, Input } from '../../ui/form'
import { formatDurationShort } from '../../ui/format'
import { describeWorkout, getWorkout } from '../../workouts/library'
import { emptyDraft, readDraft, type SessionDraft } from '../calendar/session-draft'
import { SessionFields } from '../calendar/SessionFields'
import { startWorkout } from '../workouts/start'
import { RouteCard } from '../journeys/RouteCard'
import { RideWithFriendsLine } from '../ride/RidingWithFriends'
import { PlanDetails } from './PlanDetails'

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const STATUS: Record<Exclude<ScheduleStatus, 'done'>, string> = { planned: 'Planned', today: 'Planned for today', missed: 'Missed' }

/** How it went, starting from the plan: the rider changes what was different. */
async function draftFrom(entry: ScheduledWorkout, units: 'metric' | 'imperial'): Promise<SessionDraft> {
  const group = entrySport(entry)
  let durationS = entry.session?.durationS ?? null
  let load = entry.session?.load ?? null
  if (isBikeWorkout(entry)) {
    const w = entry.workout ?? (entry.workoutId ? await getWorkout(entry.workoutId) : null)
    const stats = w ? describeWorkout(w, (await currentFtp())?.ftpW ?? DEFAULT_FTP_W).stats : null
    durationS = stats?.durationS ?? null
    load = stats?.tss ?? null
  }
  const distanceM = entry.session?.distanceM
  return {
    ...emptyDraft(group),
    label: entry.name.slice(0, 60),
    time: durationS ? String(Math.round(durationS / 60)) : '',
    distance: distanceM ? formatSportDistance(distanceM, group, units) : '',
    effort: entry.session?.effort ?? 'moderate',
    load: load !== null ? String(Math.round(load)) : '',
  }
}

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
/** What ticks a session of each sport off, in a sentence. */
const A_SESSION: Record<SportGroup, string> = { ride: 'a ride', run: 'a run', swim: 'a swim', other: 'an activity that isn’t a ride, run or swim' }

/** A planned workout from the calendar: what it is, ride it, mark it done, send it, move it to another day, or take it off. */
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
  const units = useSettings((s) => s.units)
  const [garmin, setGarmin] = useState(false)
  /** Why it can't go to Garmin, with Garmin Connect connected. */
  const [garminWhy, setGarminWhy] = useState<string | null>(null)
  const [garminId, setGarminId] = useState(entry.garminWorkoutId ?? null)
  /** The day's sessions that could go with this one as a multisport, and those it was sent with. */
  const [dayParts, setDayParts] = useState<ScheduledWorkout[]>([])
  const [sentWith, setSentWith] = useState<ScheduledWorkout[]>([])
  useEffect(() => {
    if (sport === 'ride' && !bike) return
    let live = true
    void garminSendState(entry.id).then(async (s) => {
      const ok = s.state === 'ok'
      if (!live) return
      setGarmin(ok)
      setGarminWhy(s.state === 'no' ? s.why : null)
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

  // marking it done: how it went, from the plan, or one of the day's recordings that ticked nothing off
  const doable = canMarkDone(entry)
  const recorded = useLiveQuery(() => (doable ? recordedFor(entry) : []), [doable, entry]) ?? []
  const [draft, setDraft] = useState<SessionDraft | null>(null)
  const mark = () => act(async () => setDraft(await draftFrom(entry, units)))
  const saveDone = () =>
    act(async () => {
      const v = readDraft(draft!, units, { needTime: true })
      await markDone(entry.id, { group: v.group, label: v.label, durationS: v.durationS!, distanceM: v.distanceM, effort: v.effort, load: v.load, notes: v.notes })
      onClose()
    })
  const itWas = (id: string) =>
    act(async () => {
      await countAs(entry.id, id)
      onClose()
    })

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

  if (draft) {
    return (
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        title={`Mark done: ${entry.name}`}
        description={`${DAY.format(dateKeyToMs(entry.date))}. Filled in from the plan: change what was different.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
              Back
            </Button>
            <Button variant="primary" onClick={() => void saveDone()} disabled={busy} data-testid="planned-done-save">
              <Check className="size-3.5" /> Done
            </Button>
          </>
        }
      >
        <SessionFields draft={draft} onChange={setDraft} idPrefix="done" />
        <p className="mt-2 text-xs text-ink-faint">If a recording of it comes in later (Garmin Connect, intervals.icu or a FIT file), it takes this one’s place, so it counts once.</p>
        {error && <p className="mt-2 text-sm text-bad">{error}</p>}
      </Dialog>
    )
  }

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
          {doable && (
            <Button onClick={() => void mark()} disabled={busy} data-testid="planned-done">
              <Check className="size-3.5" /> Mark as done
            </Button>
          )}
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
        <PlanDetails entry={entry} />
        {recorded.length > 0 && (
          <Field label="Recorded that day" hint="If one of these was this session, say so and it’s done.">
            <ul className="space-y-1.5" data-testid="planned-recorded">
              {recorded.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {r.name} <span className="tabular text-ink-dim">{TIME.format(r.startedAt)}, {formatDurationShort(r.movingS)}</span>
                  </span>
                  <Button size="sm" onClick={() => void itWas(r.id)} disabled={busy} data-testid="planned-it-was">
                    This was it
                  </Button>
                </li>
              ))}
            </ul>
          </Field>
        )}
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
        {!garmin && garminWhy && entry.source !== 'intervals' && (
          <p className="text-xs text-ink-faint" data-testid="planned-garmin-why">
            Not on your Garmin: {garminWhy}
          </p>
        )}
        <p className="text-xs text-ink-faint">
          {bike ? 'It’s done once you ride it here on its day, or when you mark it done.' : `It’s done once ${A_SESSION[sport]} lands on its day, from Garmin Connect, intervals.icu, a FIT file or logged by hand, or when you mark it done.`}
        </p>
        {bike && riding && <p className="text-xs text-ink-dim">Finish the ride in progress to start this one.</p>}
        {error && <p className="text-sm text-bad">{error}</p>}
      </div>
    </Dialog>
  )
}
