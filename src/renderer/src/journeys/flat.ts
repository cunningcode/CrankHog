// The flat course Flat rides go round (@core/journeys/flat-courses), picked in the route chooser's Flat group or on the
// Routes page.
import { patchSettings, settingsStore } from '../stores/settings'
import { chooseJourney } from './choice'

export const setFlatCourse = (id: string) => patchSettings({ journeys: { ...settingsStore.getState().journeys, flatCourse: id } })

/** The next ride goes round this flat course, whatever kind of ride it is. */
export async function rideOnFlatCourse(id: string): Promise<void> {
  await setFlatCourse(id)
  chooseJourney({ kind: 'none' })
}
