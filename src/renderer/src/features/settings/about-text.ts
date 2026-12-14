// What About (and Home's footer) say about this copy of CrankHog. The iPhone
// app has no Electron or Chrome to name, keeps its database on the phone, and
// puts its ride files in the Files app; the Mac and web apps say what main (or
// the web shim) reports.
import type { InvokeRes } from '@shared/ipc/contract'

type AppInfo = InvokeRes<'app.info'>

/** The version line. `node`: name Node's version too (About does, Home's footer doesn't). */
export function versionLine(info: AppInfo, iphone: boolean, { node = true }: { node?: boolean } = {}): string {
  if (iphone) return `${info.version.replace(/-ios$/, '')} · iPhone app`
  return [info.version, `Electron ${info.electron}`, `Chrome ${info.chrome}`, ...(node ? [`Node ${info.node}`] : [])].join(' · ')
}

/** Where the app's data and the ride files are. `ridesOnPhone`: the ride folder as the Files app shows it (web-profiles.ts `phoneFilesPlace`). */
export function dataPlaces(info: AppInfo, iphone: boolean, ridesOnPhone: string): { app: string; rides: string } {
  if (iphone) return { app: 'On this iPhone', rides: ridesOnPhone }
  return { app: info.userData, rides: `${info.documents}/CrankHog/Rides` }
}
