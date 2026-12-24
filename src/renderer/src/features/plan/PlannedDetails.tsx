// What a planned session holds, on the calendar's dialog: a bike workout's shape, numbers and steps, or a run, swim or
// other session's steps, read as Send to Garmin reads them.
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { parseSession } from '@core/multisport/parse'
import { toIntervalsText } from '@core/workout/io/intervals-text'
import { entrySport, type ScheduledWorkout } from '@core/workout/schedule'
import { WorkoutChart } from '../../charts/WorkoutChart'
import { useFtp } from '../../db/use-athlete'
import { formatDurationShort } from '../../ui/format'
import { describeWorkout, getWorkout, plannedStatsOf } from '../../workouts/library'
import { profileBlocks } from '../../workouts/profile'
import { sessionSteps } from '../../workouts/sessions-repo'
import { SessionSteps } from '../sessions/SessionSteps'

/** A run, swim or other session's steps; as written when CrankHog can't read every line; a line saying so when it has none. */
export function PlannedSteps({ entry }: { entry: ScheduledWorkout }) {
  const text = useLiveQuery(() => (entry.session ? sessionSteps(entry.name, entry.session) : Promise.resolve(null)), [entry])
  const parsed = useMemo(() => (text ? parseSession(entry.name, `sport: ${entrySport(entry)}\n\n${text}`) : null), [entry, text])
  if (text === undefined) return null
  if (!text || !parsed) {
    return (
      <p className="text-sm text-ink-faint" data-testid="planned-no-steps">
        No steps: only what’s above was planned.
      </p>
    )
  }
  const readable = parsed.errors.length === 0 && parsed.sections.some((s) => s.steps.length > 0)
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3 py-2" data-testid="planned-steps">
      {readable ? <SessionSteps sections={parsed.sections} /> : <p className="whitespace-pre-line text-sm">{text}</p>}
    </div>
  )
}

/** A bike workout's shape, length and load at the rider's FTP now, and its steps. */
export function PlannedBike({ entry }: { entry: ScheduledWorkout }) {
  const { ftpW } = useFtp()
  const workout = useLiveQuery(async () => entry.workout ?? (entry.workoutId ? await getWorkout(entry.workoutId) : null), [entry])
  const shown = useMemo(() => {
    if (!workout) return null
    const { timeline, stats } = describeWorkout(workout, ftpW)
    return { timeline, blocks: profileBlocks(timeline, ftpW), planned: plannedStatsOf(workout, stats), steps: toIntervalsText(workout).trim() }
  }, [workout, ftpW])
  if (!workout || !shown) return null
  const { planned } = shown
  return (
    <div className="space-y-3" data-testid="planned-bike-details">
      <WorkoutChart blocks={shown.blocks} durationS={shown.timeline.durationS} ftpW={ftpW} height={140} title={`${entry.name} profile`} />
      <p className="tabular text-sm text-ink-dim">
        {formatDurationShort(planned.durationS)}
        {planned.tss !== null && ` · ${Math.round(planned.tss)} TSS`} · at your FTP of {ftpW} W
      </p>
      {workout.description && <p className="text-sm text-ink-dim">{workout.description}</p>}
      <p className="max-h-60 overflow-y-auto whitespace-pre-line rounded-xl border border-line bg-panel-2 px-3 py-2 font-display text-sm tabular" data-testid="planned-steps">
        {shown.steps.replace(/^- /gm, '')}
      </p>
    </div>
  )
}
