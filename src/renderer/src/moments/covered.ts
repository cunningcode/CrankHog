// Whether something is over the whole window that a ride moment's picture must
// never have in it: the pulled pork (or its ripple), the fuel alarm's flash, or
// the phone remote's code, which lets whoever has it onto the rider's remote.
import { pulledPorkOnPage } from '../brand/hog/pulled-pork-on-page'
import { phoneRemoteOnPage } from '../features/settings/phone-remote-on-page'
import { rideStore } from '../stores/ride'

export const windowCovered = (): boolean => pulledPorkOnPage() || rideStore.getState().fuelAlarm !== null || phoneRemoteOnPage()
