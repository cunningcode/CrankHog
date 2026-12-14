// Which Settings tabs this build shows (SettingsPage.tsx). A tab left out falls
// back to Athlete & FTP when a link asks for it (`?tab=remote` on the iPhone).

export interface SettingsHere {
  /** The build has a cloud project (accounts). */
  cloud: boolean
  /** The iPhone app. */
  iphone: boolean
}

export function settingsTabShown(id: string, here: SettingsHere): boolean {
  if (id === 'account' || id === 'community') return here.cloud
  // the phone remote and the mini-HUD need the Mac app's window and its server on the local network: stubs on the iPhone
  if (id === 'remote') return !here.iphone
  return true
}
