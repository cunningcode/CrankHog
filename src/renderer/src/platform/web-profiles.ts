// Profiles on one device in the web app and the iPhone app
// (src/core/profiles/registry.ts). The Mac gives each profile a userData folder
// of its own (src/main/profiles.ts), so its page never sees another profile;
// here every profile shares one origin, so each keeps its own database, its own
// storage keys and its own files folder (src/core/profiles/web-keys.ts), and
// switching reloads the page into the other one.
//
// Which profile is open is read once per page load.

import Dexie from 'dexie'
import type { InvokeReq, InvokeRes } from '@shared/ipc/contract'
import type { AppSettings } from '@shared/settings'
import { newProfileSettings } from '@shared/settings-sync'
import { addProfile, atLaunch, DEFAULT_PROFILE_ID, parseRegistry, PROFILE_PROBLEM_TEXT, removeProfile, renameProfile, switchProfile, type ProfileRegistry, type RegistryChange } from '@core/profiles/registry'
import { cloudAuthKeyFor, phoneFilesPlaceFor, phoneFilesRootFor, profileDbNameFor, profileKeyFor, WEB_PROFILES_KEY, webProfilePrefix } from '@core/profiles/web-keys'

function read(): ProfileRegistry {
  try {
    return parseRegistry(JSON.parse(localStorage.getItem(WEB_PROFILES_KEY) ?? 'null'))
  } catch {
    return parseRegistry(null)
  }
}

function write(reg: ProfileRegistry): void {
  localStorage.setItem(WEB_PROFILES_KEY, JSON.stringify(reg))
}

let launch: { id: string; ask: boolean } | null = null

/** The profile this page load opened (always the first in the Mac app, whose folders keep profiles apart). */
function opened(): { id: string; ask: boolean } {
  if (launch) return launch
  if (!__CRANKHOG_WEB__) return (launch = { id: DEFAULT_PROFILE_ID, ask: false })
  const reg = read()
  const { ask, registry } = atLaunch(reg)
  if (reg.switched) {
    try {
      write(registry)
    } catch {
      // storage unavailable: it asks again next time, nothing worse
    }
  }
  return (launch = { id: registry.current, ask })
}

export const webProfileId = (): string => opened().id

/** A localStorage key in the open profile (the key itself in the first profile). */
export const profileKey = (key: string): string => profileKeyFor(webProfileId(), key)

/** The open profile's supabase-js storage key, from the first profile's (`base`). */
export const cloudAuthKey = (base: string): string => cloudAuthKeyFor(webProfileId(), base)

/** The open profile's IndexedDB database name. */
export const profileDbName = (): string => profileDbNameFor(webProfileId())

/** The open profile's folder in the iPhone app's Documents. */
export const phoneFilesRoot = (): string => phoneFilesRootFor(webProfileId())

/** One of the open profile's folders as the Files app shows it (`Files → On My iPhone → CrankHog → CrankHog → Rides`). */
export const phoneFilesPlace = (folder?: string): string => phoneFilesPlaceFor(webProfileId(), folder)

type ProfileChannel = 'profiles.list' | 'profiles.create' | 'profiles.rename' | 'profiles.switch' | 'profiles.remove'
type ProfileHandlers = { [C in ProfileChannel]: (req: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C> }

const refused = (r: Extract<RegistryChange, { ok: false }>) => ({ ok: false, problem: PROFILE_PROBLEM_TEXT[r.problem] })
const randomHex = () => [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, '0')).join('')
const noStorage = { ok: false, problem: 'This browser isn’t keeping anything for CrankHog (a private window?), so it can’t keep profiles.' }

/** The profile channels, for the web shim. `riding`: a ride's journal is open. */
export function webProfileHandlers(deps: { settings: () => AppSettings; riding: () => boolean; reload?: () => void; native?: () => boolean }): ProfileHandlers {
  const reload = deps.reload ?? (() => location.reload())
  return {
    'profiles.list': () => {
      const reg = read()
      return { current: webProfileId(), profiles: reg.profiles, ask: opened().ask && reg.profiles.length > 1 }
    },
    'profiles.create': ({ name }) => {
      const change = addProfile(read(), name, Date.now(), randomHex())
      if (!change.ok) return refused(change)
      try {
        // its settings first, so it's never listed without them: this device's trainer, screen and updates
        localStorage.setItem(profileKeyFor(change.profile.id, 'freegaz.web.settings'), JSON.stringify(newProfileSettings(deps.settings())))
        write(change.registry)
      } catch {
        return noStorage
      }
      return { ok: true, id: change.profile.id }
    },
    'profiles.rename': ({ id, name }) => {
      const change = renameProfile(read(), id, name)
      if (!change.ok) return refused(change)
      try {
        write(change.registry)
      } catch {
        return noStorage
      }
      return { ok: true }
    },
    'profiles.switch': ({ id }) => {
      if (id === webProfileId()) {
        opened().ask = false
        return { ok: true, restarting: false }
      }
      if (deps.riding()) return { ok: false, problem: 'Finish the ride first: switching profiles reloads CrankHog.' }
      const change = switchProfile(read(), id)
      if (!change.ok) return refused(change)
      try {
        write(change.registry)
      } catch {
        return noStorage
      }
      // after the answer reaches the page
      setTimeout(reload, 150)
      return { ok: true, restarting: true }
    },
    'profiles.remove': async ({ id }) => {
      const reg = read()
      const change = removeProfile({ ...reg, current: webProfileId() }, id)
      if (!change.ok) return refused(change)
      try {
        await Dexie.delete(profileDbNameFor(id))
        const prefix = webProfilePrefix(id)
        for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k)
        if (deps.native?.()) {
          const { Directory, Filesystem } = await import('@capacitor/filesystem')
          await Filesystem.rmdir({ path: phoneFilesRootFor(id), directory: Directory.Documents, recursive: true }).catch(() => undefined)
        }
        write({ ...change.registry, current: reg.current })
      } catch {
        return { ok: false, problem: 'Couldn’t remove that profile’s data. Try again.' }
      }
      return { ok: true }
    },
  }
}
