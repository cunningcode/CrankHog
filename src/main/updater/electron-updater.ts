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
 * dev, test and ad-hoc (`npm run dist`) builds never check. `beforeInstall`
 * makes the app the rider's to replace, when it isn't, just before installing;
 * `installOnQuit` is false then (hand-over.ts says why).
 */
export async function loadUpdater(): Promise<{ updater: Updater | null; reason: Unsupported; beforeInstall?: () => Promise<boolean>; installOnQuit?: boolean }> {
  const reason = await whyNoUpdater({
    platform: process.platform,
    packaged: app.isPackaged && !env.isTest,
    signed: () => isDeveloperIdSigned(appBundlePath()),
    inApplications: () => app.isInApplicationsFolder(),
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
  return {
    updater: autoUpdater as unknown as Updater,
    reason: 'dev',
    beforeInstall: () => makeReplaceable(appBundlePath(), join(homedir(), 'Library', 'Caches', `${APP_ID}.ShipIt`)),
    installOnQuit: (await replaceAccess(appBundlePath())) === 'mine',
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
