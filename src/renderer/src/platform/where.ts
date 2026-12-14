// Where the rider's data lives, for interface copy: the Mac app keeps it on
// the Mac, the iPhone app on the iPhone; the web app (a phone, usually) keeps
// it in that browser.
import { isNative } from './native'

export const THIS_DEVICE = !__CRANKHOG_WEB__ ? 'this Mac' : isNative() ? 'this iPhone' : 'this device'
