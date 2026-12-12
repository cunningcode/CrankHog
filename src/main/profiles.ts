// Profiles on this Mac (src/core/profiles/registry.ts). Each profile is a
// whole userData folder of its own, so its IndexedDB, settings, secret store
// (keys, tokens, the cloud session), journals and Claude socket are apart from
// every other profile's without any code below knowing about profiles; and a
// Documents folder of its own, which its cloud account syncs.
//
// The default profile is the userData folder from before profiles came
// (…/Application Support/CrankHog) and ~/Documents/CrankHog, untouched. Others
// live in userData/Profiles/<id> and ~/Documents/CrankHog Profiles/<id>: never
// inside ~/Documents/CrankHog, which the default profile's account syncs.
//
// Which one opens is decided once, before anything reads userData; switching
// writes the choice down and starts the app again.

import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { atLaunch, DEFAULT_PROFILE_ID, parseRegistry, type ProfileRegistry } from '@core/profiles/registry'

const REGISTRY_FILE = 'profiles.json'
export const PROFILES_FOLDER = 'Profiles'
export const PROFILE_DOCUMENTS_FOLDER = 'CrankHog Profiles'

export function readRegistry(base: string): ProfileRegistry {
  try {
    return parseRegistry(JSON.parse(readFileSync(join(base, REGISTRY_FILE), 'utf8')))
  } catch {
    return parseRegistry(null)
  }
}

/** Atomic, like the settings file: a crash mid-write never leaves half a list. */
export function writeRegistry(base: string, reg: ProfileRegistry): void {
  mkdirSync(base, { recursive: true })
  const file = join(base, REGISTRY_FILE)
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(reg, null, 2), 'utf8')
  renameSync(tmp, file)
}

/** A profile's userData: the base itself for the default. */
export function profileDataDir(base: string, id: string): string {
  return id === DEFAULT_PROFILE_ID ? base : join(base, PROFILES_FOLDER, id)
}

/** A profile's own folder in Documents (exports, saved files, what its account syncs). */
export function profileDocumentsDir(documents: string, id: string): string {
  return id === DEFAULT_PROFILE_ID ? join(documents, 'CrankHog') : join(documents, PROFILE_DOCUMENTS_FOLDER, id)
}

/**
 * Which profile opens, from the registry in `base` (where the default profile
 * lives). Clears a switch's mark so the next plain launch asks again. Pure but
 * for the files in `base`, for tests.
 */
export function chooseProfile(base: string): { id: string; dir: string; ask: boolean } {
  const read = readRegistry(base)
  const { ask, registry } = atLaunch(read)
  if (read.switched) {
    try {
      writeRegistry(base, registry)
    } catch (e) {
      console.error('[profiles] could not clear the switch mark', e)
    }
  }
  return { id: registry.current, dir: profileDataDir(base, registry.current), ask }
}

const active = { base: '', id: DEFAULT_PROFILE_ID, ask: false }

/**
 * Opens the profile the registry names: call it once `base` (the default
 * profile's userData) is settled and before anything else reads userData.
 */
export function openProfile(base: string): void {
  const { id, dir, ask } = chooseProfile(base)
  Object.assign(active, { base, id, ask })
  if (id !== DEFAULT_PROFILE_ID) {
    mkdirSync(dir, { recursive: true })
    app.setPath('userData', dir)
    console.log(`[profiles] opened ${id}`)
  }
}

/** The default profile's userData, where the list of profiles is kept (and the natural voices, shared by all). */
export const profilesBase = (): string => active.base || app.getPath('userData')

/** ~/Documents/CrankHog for the default profile; its own folder for any other. */
export const crankhogDocuments = (): string => profileDocumentsDir(app.getPath('documents'), active.id)

/** The profile open now and whether this launch should ask who's riding (cleared once the rider answers). */
export const activeProfile = (): { readonly id: string; ask: boolean } => active
