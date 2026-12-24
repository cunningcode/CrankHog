// What a planned session is, wherever it's looked at: its numbers and its
// steps, or a bike workout's shape and numbers at the rider's FTP. In the
// window of one still to do, and beside what was done.
import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { parseSession } from '@core/multisport/parse'
import { formatSportDistance } from '@core/sport/format'
import { SPORT_GROUP_LABEL } from '@core/sport/group'
import { EFFORT_LABEL } from '@core/sport/load'
import { entrySport, isBikeWorkout, type ScheduledWorkout } from '@core/workout/schedule'
import { WorkoutChart } from '../../charts/WorkoutChart'
import { useFtp } from '../../db/use-athlete'
import { useSettings } from '../../stores/settings'
import { formatDurationShort } from '../../ui/format'
import { describeWorkout, getWorkout } from '../../workouts/library'
import { profileBlocks } from '../../workouts/profile'
import { sessionSteps } from '../../workouts/sessions-repo'
import { SessionSteps } from '../sessions/SessionSteps'

const Rows = ({ rows, testId }: { rows: [string, string][]; testId: string }) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm" data-testid={testId}>
    {rows.map(([k, v]) => (
      <div key={k} className="contents">
        <dt className="text-ink-dim">{k}</dt>
        <dd className="tabular whitespace-pre-line">{v}</dd>
      </div>
    ))}
  </dl>
)

/** The planned workout in full. */
export function PlanDetails({ entry }: { entry: ScheduledWorkout }) {
  return isBikeWorkout(entry) ? <BikeDetails entry={entry} /> : <SessionDetails entry={entry} />
}

function SessionDetails({ entry }: { entry: ScheduledWorkout }) {
  const units = useSettings((s) => s.units)
  const sport = entrySport(entry)
  const s = entry.session ?? {}
  const text = useLiveQuery(() => (entry.session ? sessionSteps(entry.name, entry.session).catch(() => null) : null), [entry]) ?? null
  const sections = useMemo(() => (text ? parseSession(entry.name, sport === 'other' ? `sport: other\n\n${text}` : text).sections : []), [text, entry.name, sport])
  const rows: [string, string][] = [
    ['Sport', s.label ? `${SPORT_GROUP_LABEL[sport]}: ${s.label}` : SPORT_GROUP_LABEL[sport]],
    ...(s.durationS ? [['Time', formatDurationShort(s.durationS)] as [string, string]] : []),
    ...(s.distanceM ? [['Distance', formatSportDistance(s.distanceM, sport, units)] as [string, string]] : []),
    ...(s.effort ? [['How hard', EFFORT_LABEL[s.effort]] as [string, string]] : []),
    ...(typeof s.load === 'number' ? [['Planned load', `${Math.round(s.load)} TSS`] as [string, string]] : []),
    ...(s.notes ? [['Notes', s.notes] as [string, string]] : []),
  ]
  return (
    <div className="space-y-3">
      <Rows rows={rows} testId="planned-session-details" />
      {text && (
        <div className="rounded-xl border border-line bg-panel-2 px-3 py-2.5" data-testid="planned-steps">
          {/* words the importer finds no steps in still say what to do */}
          {sections.length > 0 ? <SessionSteps sections={sections} /> : <p className="whitespace-pre-line text-sm">{text}</p>}
        </div>
      )}
    </div>
  )
}

function BikeDetails({ entry }: { entry: ScheduledWorkout }) {
  const { ftpW } = useFtp()
  const workout = useLiveQuery(async () => entry.workout ?? (entry.workoutId ? ((await getWorkout(entry.workoutId)) ?? null) : null), [entry])
  const shape = useMemo(() => {
    if (!workout) return null
    const d = describeWorkout(workout, ftpW)
    return { ...d, blocks: profileBlocks(d.timeline, ftpW) }
  }, [workout, ftpW])
  if (workout === null) return <p className="text-sm text-ink-dim">Its steps can’t be shown: the workout has left the library.</p>
  if (!workout || !shape) return null
  const rows: [string, string][] = [
    ['Time', formatDurationShort(shape.stats.durationS)],
    ...(shape.stats.tss !== null ? [['Planned load', `${Math.round(shape.stats.tss)} TSS`] as [string, string]] : []),
    ...(shape.stats.if ? [['Intensity', `${Math.round(shape.stats.if * 100)}% of FTP (${Math.round(ftpW)} W)`] as [string, string]] : []),
    ...(workout.description ? [['Notes', workout.description] as [string, string]] : []),
  ]
  return (
    <div className="space-y-3" data-testid="planned-bike-details">
      <WorkoutChart blocks={shape.blocks} durationS={shape.timeline.durationS} ftpW={ftpW} height={140} title={`${entry.name} profile`} />
      <Rows rows={rows} testId="planned-session-details" />
    </div>
  )
}
