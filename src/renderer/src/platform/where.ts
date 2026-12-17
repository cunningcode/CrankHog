// Where the rider's data lives, for interface copy: the desktop app keeps it
// on the Mac or PC, the iPhone app on the iPhone; the web app (a phone, usually) keeps
// it in that browser.
import { isNative } from './native'

/** The desktop app on Windows. The web app in a Windows browser isn't: there it's a browser like any other. */
export const IS_WINDOWS = !__CRANKHOG_WEB__ && /Windows NT/.test(navigator.userAgent)

/** What the desktop app runs on. */
export const COMPUTER = IS_WINDOWS ? 'PC' : 'Mac'
export const SYSTEM = IS_WINDOWS ? 'Windows' : 'macOS'
/** What the desktop app's secret store is encrypted with (Electron's safeStorage). */
export const KEYCHAIN = IS_WINDOWS ? 'Windows account' : 'macOS Keychain'
export const SECRET_HINT = IS_WINDOWS ? 'Stored encrypted with your Windows account; never shown again.' : 'Stored encrypted in your Keychain; never shown again.'

export const THIS_DEVICE = !__CRANKHOG_WEB__ ? `this ${COMPUTER}` : isNative() ? 'this iPhone' : 'this device'
