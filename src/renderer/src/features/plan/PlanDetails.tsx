// What a planned session is, wherever it's looked at: its numbers and its steps
// (PlannedDetails.tsx), or a bike workout's shape. In the window of one still
// to do, and beside what was done.
import { formatSportDistance } from '@core/sport/format'
import { SPORT_GROUP_LABEL } from '@core/sport/group'
import { EFFORT_LABEL } from '@core/sport/load'
import { entrySport, isBikeWorkout, type ScheduledWorkout } from '@core/workout/schedule'
import { useSettings } from '../../stores/settings'
import { formatDurationShort } from '../../ui/format'
import { PlannedBike, PlannedSteps } from './PlannedDetails'

/** The planned workout in full. */
export function PlanDetails({ entry }: { entry: ScheduledWorkout }) {
  if (isBikeWorkout(entry)) return <PlannedBike entry={entry} />
  return (
    <div className="space-y-3">
      <SessionDetails entry={entry} />
      <PlannedSteps entry={entry} />
    </div>
  )
}

/** What a session of another sport was planned as: only the fields the plan has. */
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
          <dd className="tabular whitespace-pre-line">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
