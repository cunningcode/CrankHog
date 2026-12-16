// The profile channels on the Mac (src/main/profiles.ts has where each profile lives).
import { app, shell } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addProfile, PROFILE_PROBLEM_TEXT, removeProfile, renameProfile, switchProfile, type RegistryChange } from '@core/profiles/registry'
import { newProfileSettings } from '@shared/settings-sync'
import type { SettingsStore } from '../store/settings-store'
import { activeProfile, profileDataDir, profileDocumentsDir, profilesBase, readRegistry, writeRegistry } from '../profiles'
import { env } from '../env'
import { handle } from './register'

const refused = (r: Extract<RegistryChange, { ok: false }>) => ({ ok: false, problem: PROFILE_PROBLEM_TEXT[r.problem] })

export function registerProfileHandlers(deps: {
  settings: SettingsStore
  riding: () => boolean
  /**
   * Installs an update that's downloaded and waiting (quitAndInstall, which starts the new version); false if there's
   * none, or it would need a password (it waits for Restart to update, and nothing installs on the relaunch).
   */
  installUpdate: () => Promise<boolean>
}): void {
  const base = profilesBase()
  const restart = async () => {
    if (await deps.installUpdate().catch(() => false)) return
    if (!env.isTest) app.relaunch()
    app.quit()
  }

  handle('profiles.list', () => {
    const reg = readRegistry(base)
    return { current: activeProfile().id, profiles: reg.profiles, ask: activeProfile().ask && reg.profiles.length > 1 }
  })

  handle('profiles.create', ({ name }) => {
    const change = addProfile(readRegistry(base), name, Date.now(), randomBytes(3).toString('hex'))
    if (!change.ok) return refused(change)
    // its settings first, so the profile is never listed without them: this Mac's trainer, screen and updates
    const dir = profileDataDir(base, change.profile.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(newProfileSettings(deps.settings.get()), null, 2), 'utf8')
    writeRegistry(base, change.registry)
    return { ok: true, id: change.profile.id }
  })

  handle('profiles.rename', ({ id, name }) => {
    const change = renameProfile(readRegistry(base), id, name)
    if (!change.ok) return refused(change)
    writeRegistry(base, change.registry)
    return { ok: true }
  })

  handle('profiles.switch', ({ id }) => {
    if (id === activeProfile().id) {
      // the rider said it's them: this launch has its answer
      activeProfile().ask = false
      return { ok: true, restarting: false }
    }
    if (deps.riding()) return { ok: false, problem: 'Finish the ride first: switching profiles restarts CrankHog.' }
    const change = switchProfile(readRegistry(base), id)
    if (!change.ok) return refused(change)
    writeRegistry(base, change.registry)
    // after the answer reaches the page. An update waiting to install goes in now and starts the new version, which
    // opens the chosen profile: a relaunch as well would race Squirrel swapping the app out at the quit, and could start
    // the old binary mid-swap. Otherwise start again, quitting (not exiting) so everything closes as at any quit.
    // (E2E runs only quit: the spec launches the next one itself, and a relaunch would escape it.)
    setTimeout(() => void restart(), 150)
    return { ok: true, restarting: true }
  })

  handle('profiles.remove', async ({ id }) => {
    const reg = readRegistry(base)
    const change = removeProfile({ ...reg, current: activeProfile().id }, id)
    if (!change.ok) return refused(change)
    // to the Trash, never deleted: a profile removed by mistake comes back from there
    for (const dir of [profileDataDir(base, id), profileDocumentsDir(app.getPath('documents'), id)]) {
      if (!existsSync(dir)) continue
      try {
        await shell.trashItem(dir)
      } catch (e) {
        console.error('[profiles] could not move a folder to the Trash', dir, e)
        return { ok: false, problem: 'Couldn’t move the profile’s folders to the Trash.' }
      }
    }
    writeRegistry(base, { ...change.registry, current: reg.current })
    return { ok: true }
  })
}
