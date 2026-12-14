import { WorkoutPlan } from '@core/ride/workout-plan'
import type { Workout } from '@core/workout/model'
import { athleteSnapshot } from '../../db/athlete-repo'
import { getRuntime } from '../../runtime/composition'
import { requiredUpdateNow } from '../../stores/updates'
import { chooseRide } from '../ride/setup'

/**
 * Starts recording a ride that plays `workout` at the rider's current FTP. With an update to install first, starts
 * nothing and puts the Ride page back on its picker, where every caller goes next: it offers the update there.
 */
export async function startWorkout(workout: Workout): Promise<void> {
  const rt = getRuntime()
  if (rt.rides.active) throw new Error('Finish the ride in progress first.')
  if (requiredUpdateNow()) return chooseRide(null)
  const { ftpW } = await athleteSnapshot()
  await rt.rides.start({ plan: new WorkoutPlan(workout, { ftpW }) })
}
