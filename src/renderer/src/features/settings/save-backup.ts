// Saving a backup of everything CrankHog holds on this device (db/backup.ts):
// Settings → Data & backup, and the iPhone's sign-in for a rider who can't get
// in (HostedGate.tsx). On the iPhone the share sheet opens with it.
import { createBackup } from '../../db/backup'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { phoneFilesPlace } from '../../platform/web-profiles'

/** Saves a backup where the rider says. What was saved, for a line under the button, or null when they cancelled. */
export async function saveBackup(): Promise<string | null> {
  const zip = await createBackup()
  const stamp = new Date().toISOString().slice(0, 10)
  const name = `CrankHog backup ${stamp}.zip`
  const res = await bridge().invoke('files.saveAs', { defaultName: name, bytes: new Uint8Array(zip), filters: [{ name: 'CrankHog backup', extensions: ['zip'] }] })
  if (!res.path) return null
  const size = `${(zip.byteLength / 1024 / 1024).toFixed(1)} MB`
  // the iPhone saves into the profile's own folder in its Documents: say where the Files app shows it, not that path
  return isNative() ? `Saved ${size} as “${name}” in ${phoneFilesPlace()}` : `Saved ${size} to ${res.path}`
}
