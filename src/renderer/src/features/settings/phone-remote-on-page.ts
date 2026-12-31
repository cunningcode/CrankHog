/** The ride's phone remote dialog, by its test id. On its own so a ride moment can ask without loading the dialog. */
export const PHONE_REMOTE_TESTID = 'phone-remote-dialog'

/** Whether it's up: its code is the key to the rider's remote, so no picture of the window is kept meanwhile. */
export const phoneRemoteOnPage = (): boolean => document.querySelector(`[data-testid="${PHONE_REMOTE_TESTID}"]`) !== null
