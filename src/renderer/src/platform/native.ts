// The iPhone app (Capacitor): what it can do that a browser can't, behind
// small helpers the web shim calls. Everything is loaded on first use, so the
// Mac app and the web app never pull the native plugins in.
import { Capacitor } from '@capacitor/core'
import { phoneFilesRoot } from './web-profiles'

/** True inside the App Store build (a native iOS shell around the web app). */
export const isNative = (): boolean => Capacitor.isNativePlatform()

/**
 * An iPhone or iPad, in the app or in any browser there (all of them are WebKit). An iPad's browser calls itself a
 * Mac, and no Mac has a touch screen.
 */
export const onIos = (nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): boolean =>
  /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)

/**
 * Stops iOS zooming the page in whenever a text box is focused. It does that for any input under 16px, and most
 * boxes here are 14px, so the first screen (the sign-in) zoomed in and ran off the right edge, and so did the Watch
 * page in an iPhone's browser as a rider typed a cheer, and it stayed that way. Only on iOS (`onIos`): Safari there
 * keeps pinch-zoom whatever `maximum-scale` says, but on Android it would take it away.
 */
export function stopFocusZoom(doc: Document = document): void {
  const meta = doc.querySelector('meta[name="viewport"]')
  const content = meta?.getAttribute('content')
  if (!meta || !content || /maximum-scale/.test(content)) return
  meta.setAttribute('content', `${content}, maximum-scale=1`)
}

const toBase64 = (bytes: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/**
 * Saves into the app's Documents folder, which the Files app shows under
 * "On My iPhone → CrankHog". With `share`, the share sheet opens too, so the
 * file can go to AirDrop, Files, Mail or Strava's own app.
 */
export async function saveFile(folder: string, fileName: string, bytes: Uint8Array, share = false): Promise<string> {
  const { Directory, Filesystem } = await import('@capacitor/filesystem')
  // the open profile's folder (web-profiles.ts): CrankHog for the first
  const path = `${phoneFilesRoot()}/${folder ? `${folder}/` : ''}${fileName}`
  const { uri } = await Filesystem.writeFile({ path, data: toBase64(bytes), directory: Directory.Documents, recursive: true })
  if (share) {
    const { Share } = await import('@capacitor/share')
    await Share.share({ title: fileName, files: [uri] }).catch(() => undefined)
  }
  return path
}

/** A file saveFile wrote, as base64 (a ride's FIT file going to Strava); null when it's gone. */
export async function readFileBase64(path: string): Promise<string | null> {
  const { Directory, Filesystem } = await import('@capacitor/filesystem')
  try {
    const { data } = await Filesystem.readFile({ path, directory: Directory.Documents })
    return typeof data === 'string' ? data : toBase64(new Uint8Array(await data.arrayBuffer()))
  } catch {
    return null
  }
}

/** Opens the share sheet for a file saveFile wrote (Save to Files, AirDrop, Garmin Connect's import on a computer…). */
export async function shareFile(path: string): Promise<boolean> {
  const { Directory, Filesystem } = await import('@capacitor/filesystem')
  try {
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Documents })
    const { Share } = await import('@capacitor/share')
    await Share.share({ title: path.split('/').pop(), files: [uri] })
    return true
  } catch {
    return false
  }
}

/** Opens a link in an in-app Safari sheet (Strava, GitHub, Garmin…). */
export async function openUrl(url: string): Promise<void> {
  const { Browser } = await import('@capacitor/browser')
  await Browser.open({ url })
}

/** Keeps the screen on during a ride. */
export async function keepAwake(on: boolean): Promise<void> {
  const { KeepAwake } = await import('@capacitor-community/keep-awake')
  await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep())
}
