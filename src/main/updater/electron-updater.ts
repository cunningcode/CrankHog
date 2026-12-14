import { app } from 'electron'
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { env } from '../env'
import { whyNoUpdater, type Unsupported, type Updater } from './update-service'

/** Releases come from this repo; electron-builder's `publish` config writes the matching latest-mac.yml. */
const FEED = { provider: 'github', owner: 'raytfitzgerald', repo: 'CrankHog' } as const

/**
 * The real updater, or why this build can't have one. Squirrel.Mac only
 * accepts an update signed by the same Developer ID as the running app, so
 * dev, test and ad-hoc (`npm run dist`) builds never check.
 */
export async function loadUpdater(): Promise<{ updater: Updater | null; reason: Unsupported }> {
  const reason = await whyNoUpdater({
    platform: process.platform,
    packaged: app.isPackaged && !env.isTest,
    signed: () => isDeveloperIdSigned(appBundlePath()),
    inApplications: () => app.isInApplicationsFolder(),
    replaceable: () => canReplace(appBundlePath()),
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
  return { updater: autoUpdater as unknown as Updater, reason: 'dev' }
}

/** …/CrankHog.app from …/CrankHog.app/Contents/MacOS/CrankHog. */
function appBundlePath(): string {
  return resolve(dirname(process.execPath), '..', '..')
}

/** Whether this user can move the bundle out and a new one in: write access to it and to the folder holding it. */
async function canReplace(bundle: string): Promise<boolean> {
  try {
    await Promise.all([access(bundle, constants.W_OK), access(dirname(bundle), constants.W_OK)])
    return true
  } catch {
    return false
  }
}

function isDeveloperIdSigned(bundle: string): Promise<boolean> {
  return new Promise((done) => {
    // codesign prints the signature details on stderr
    execFile('/usr/bin/codesign', ['-dv', '--verbose=2', bundle], { timeout: 5000 }, (err, _stdout, stderr) => {
      done(!err && /^Authority=Developer ID Application:/m.test(String(stderr)))
    })
  })
}
