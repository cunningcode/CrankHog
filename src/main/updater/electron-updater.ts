import { app } from 'electron'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { env } from '../env'
import { makeReplaceable, replaceAccess } from './hand-over'
import { whyNoUpdater, type Unsupported, type Updater } from './update-service'

/** Releases come from this repo; electron-builder's `publish` config writes the matching latest-mac.yml. */
const FEED = { provider: 'github', owner: 'raytfitzgerald', repo: 'CrankHog' } as const
/** electron-builder.yml's appId, which never changes (CLAUDE.md); Squirrel keeps its cache under it. */
const APP_ID = 'io.github.raytfitzgerald.freegaz'

/**
 * The real updater, or why this build can't have one. Squirrel.Mac only
 * accepts an update signed by the same Developer ID as the running app, so
 * dev, test and ad-hoc (`npm run dist`) builds never check. Anywhere else it
 * runs (hand-over.ts `replaceAccess` says how it installs): `beforeInstall`
 * makes the app the rider's to replace, or moves it into Applications, just
 * before installing, and `installOnQuit` is false wherever it has to.
 */
export async function loadUpdater(): Promise<{
  updater: Updater | null
  reason: Unsupported
  beforeInstall?: (version: string) => Promise<boolean | 'moving'>
  installOnQuit?: boolean
  moves?: boolean
}> {
  const reason = await whyNoUpdater({
    platform: process.platform,
    packaged: app.isPackaged && !env.isTest,
    signed: () => isDeveloperIdSigned(appBundlePath()),
  })
  if (reason) return { updater: null, reason }
  const { autoUpdater } = await import('electron-updater')
  autoUpdater.logger = {
    info: (m: unknown) => console.info('[update]', m),
    warn: (m: unknown) => console.warn('[update]', m),
    error: (m: unknown) => console.error('[update]', m),
    debug: () => {},
  }
  autoUpdater.setFeedURL(FEED)
  const bundle = appBundlePath()
  const access = await replaceAccess(bundle, app.isInApplicationsFolder())
  return {
    updater: autoUpdater as unknown as Updater,
    reason: 'dev',
    beforeInstall: async () =>
      (await replaceAccess(bundle, app.isInApplicationsFolder())) === 'move' ? moveIntoApplications() : makeReplaceable(bundle, join(homedir(), 'Library', 'Caches', `${APP_ID}.ShipIt`)),
    installOnQuit: access === 'mine',
    moves: access === 'move',
  }
}

/**
 * Moves the app into Applications and opens it from there (Electron's own move: from a disk image it copies, from a
 * translocated download it moves the original, asking for an admin's password only where Applications needs one; an
 * older copy there that isn't running goes to the Trash). `moving` once it's under way: the app quits by itself.
 */
function moveIntoApplications(): 'moving' | false {
  try {
    return app.moveToApplicationsFolder() ? 'moving' : false
  } catch (err) {
    console.warn('[update] couldn’t move CrankHog into Applications', err)
    return false
  }
}

/** …/CrankHog.app from …/CrankHog.app/Contents/MacOS/CrankHog. */
function appBundlePath(): string {
  return resolve(dirname(process.execPath), '..', '..')
}

function isDeveloperIdSigned(bundle: string): Promise<boolean> {
  return new Promise((done) => {
    // codesign prints the signature details on stderr
    execFile('/usr/bin/codesign', ['-dv', '--verbose=2', bundle], { timeout: 5000 }, (err, _stdout, stderr) => {
      done(!err && /^Authority=Developer ID Application:/m.test(String(stderr)))
    })
  })
}
