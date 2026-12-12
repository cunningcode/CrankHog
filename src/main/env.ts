import { app } from 'electron'
import { join } from 'node:path'
import { migrateFromFreeGaz } from './user-data'
import { openProfile } from './profiles'

/** Process-wide flags, resolved once at startup. */
export const env = {
  /** True when launched by the Playwright E2E suite. Enables test hooks. */
  isTest: process.env.CRANKHOG_TEST === '1',
  /** Start with simulated devices instead of Bluetooth. */
  sim: process.env.CRANKHOG_SIM === '1',
  /** Time-warp factor for simulated rides (tests use 20-30x). */
  warp: Math.max(1, Number(process.env.CRANKHOG_WARP ?? '1') || 1),
  /** Dev server URL injected by electron-vite in `npm run dev`. */
  devServerUrl: process.env.ELECTRON_RENDERER_URL,
}

/**
 * Dev and test runs get their own userData so they never touch real rides.
 * IndexedDB is keyed by origin + userData, so this separation is load-bearing.
 * E2E runs (CRANKHOG_TEST with a CRANKHOG_USER_DATA profile) get a private Documents too.
 * A packaged launch also carries any FreeGaz profile over first (user-data.ts).
 * Each then opens the profile the rider chose (profiles.ts), which for any
 * profile but the first moves userData again, into that profile's own folder.
 */
export function configureUserData(): void {
  const override = process.env.CRANKHOG_USER_DATA
  if (override) {
    app.setPath('userData', override)
    // Test runs also get their own Documents, so FIT exports and Zwift
    // workout files land in the throwaway profile, never the rider's folders.
    if (env.isTest) app.setPath('documents', join(override, 'Documents'))
    openProfile(override)
    return
  }
  if (!app.isPackaged) {
    const dev = join(app.getPath('appData'), 'CrankHog-dev')
    app.setPath('userData', dev)
    openProfile(dev)
    return
  }
  // Electron was given the profile's location with --user-data-dir, so this is
  // not the standard one and the rename below is not ours to do.
  // Profiles (profiles.ts) aren't offered there either: that folder is the one it opens.
  if (app.commandLine.hasSwitch('user-data-dir')) return
  // A real install: carry a FreeGaz profile over before anything reads it.
  //
  // Work the profile path out rather than asking for it. `app.getPath('userData')`
  // CREATES the folder it names, and migrateDir reads an existing destination as
  // "the rename already happened" — so the asking is what blocks the rename.
  // 0.6.0 shipped exactly that: every upgrade quietly left its rides behind in
  // Application Support/FreeGaz and opened on an empty one. `appData` is the OS
  // folder, not ours, so naming it costs nothing.
  const userData = join(app.getPath('appData'), app.getName())
  const outcome = migrateFromFreeGaz({ userData, documents: app.getPath('documents') })
  for (const [what, result] of Object.entries(outcome)) {
    if (result.moved) console.log(`[user-data] moved ${what}: ${result.from} → ${result.to}`)
    else if (result.reason === 'failed') console.error(`[user-data] could not move ${what}: ${result.error}`)
    else if (result.reason === 'both-exist') console.warn(`[user-data] both FreeGaz and CrankHog ${what} folders exist; using CrankHog and leaving FreeGaz alone`)
  }
  // then the profile the rider chose (src/main/profiles.ts): the default is this folder itself
  openProfile(userData)
}
