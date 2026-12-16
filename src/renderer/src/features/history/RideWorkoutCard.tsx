import { useMemo } from 'react'
import { isMaxHr, zoneBottoms, type HrZones } from '@core/metrics/hr-zones5'
import { column, type RideStreams } from '@core/ride/streams'
import type { RideSummary } from '@core/ride/types'
import { workoutOverlay } from '@core/ride/workout-overlay'
import { WorkoutChart } from '../../charts/WorkoutChart'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { profileBlocks } from '../../workouts/profile'

/**
 * A saved workout ride on its workout's blocks, as the ride screen drew it: the target blocks, the ride's power, and
 * its heart rate as a line in its zones' colours on a scale of its own (core/ride/workout-overlay.ts). The zones are
 * the ride's own max heart rate's when it has one, else the rider's zones now (`now`). Nothing when the ride followed
 * no workout or didn't ride it straight through.
 */
export function RideWorkoutCard({ ride, streams, now }: { ride: RideSummary; streams: RideStreams; now: HrZones | null }) {
  const ftpW = ride.athlete.ftpW
  const overlay = useMemo(
    () =>
      workoutOverlay({
        workoutJson: ride.workoutJson,
        ftpW,
        power: column(streams, 'power'),
        hr: column(streams, 'hr'),
        targetW: column(streams, 'targetW'),
      }),
    [ride.workoutJson, ftpW, streams],
  )
  const blocks = useMemo(() => (overlay ? profileBlocks(overlay.timeline, ftpW) : []), [overlay, ftpW])
  const maxHr = ride.athlete.maxHr
  const hrBottoms = useMemo(() => (isMaxHr(maxHr) ? zoneBottoms(Math.round(maxHr)) : (now?.bottoms ?? null)), [maxHr, now])
  if (!overlay) return null
  const hasHr = overlay.hr.some((v) => v !== null && v > 0)
  return (
    <Card className="mt-4" data-testid="ride-workout">
      <CardHeader
        title={ride.workoutName ?? 'Workout'}
        subtitle={hasHr ? 'Your power and heart rate over the workout’s blocks. Hover to read them.' : 'Your power over the workout’s blocks. Hover to read it.'}
      />
      <CardBody>
        <WorkoutChart
          blocks={blocks}
          durationS={overlay.timeline.durationS}
          ftpW={ftpW}
          actual={overlay.power}
          hr={overlay.hr}
          hrBottoms={hrBottoms}
          height={220}
          title={`${ride.workoutName ?? 'Workout'}: power and heart rate over its blocks`}
        />
      </CardBody>
    </Card>
  )
}
