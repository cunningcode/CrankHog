// Whether something is over the whole window that a ride moment's picture must
// never have in it: the pulled pork (or its ripple), or the fuel alarm's flash.
import { pulledPorkOnPage } from '../brand/hog/pulled-pork-on-page'
import { rideStore } from '../stores/ride'

export const windowCovered = (): boolean => pulledPorkOnPage() || rideStore.getState().fuelAlarm !== null
