// Where each profile keeps its data in the web app and the iPhone app, which
// share one origin (src/renderer/src/platform/web-profiles.ts). The first
// profile keeps every name it had before profiles came, so nothing stored then
// moves; any other gets its own. Never rename these: they're persisted keys.

import { DEFAULT_PROFILE_ID } from './registry'

/** The list of profiles itself, outside every profile. */
export const WEB_PROFILES_KEY = 'freegaz.web.profiles'

const WEB = 'freegaz.web.'

/** Every key of a profile but the first starts with this, so removing one clears them all. */
export const webProfilePrefix = (id: string): string => `${WEB}p.${id}.`

/** A localStorage key in a profile: `freegaz.web.settings` stays itself in the first, `freegaz.web.p.<id>.settings` in another. */
export function profileKeyFor(id: string, key: string): string {
  if (id === DEFAULT_PROFILE_ID) return key
  return webProfilePrefix(id) + (key.startsWith(WEB) ? key.slice(WEB.length) : key)
}

/**
 * The profile's supabase-js storage key (src/cloud/api.ts `CLOUD_AUTH_KEY` for the first). supabase-js names its
 * BroadcastChannel and lock after it, and tells every other tab of the same key about each sign-in, sign-out and token
 * refresh; with one key, a tab on another profile would take that session's email as its own.
 */
export const cloudAuthKeyFor = (id: string, base: string): string => (id === DEFAULT_PROFILE_ID ? base : `${base}.${id}`)

/** The profile's IndexedDB database (src/renderer/src/db/db.ts): `freegaz` for the first. */
export const profileDbNameFor = (id: string): string => (id === DEFAULT_PROFILE_ID ? 'freegaz' : `freegaz.p.${id}`)

/** The profile's folder in the iPhone app's Documents: `CrankHog` for the first, never inside it for another (it syncs). */
export const phoneFilesRootFor = (id: string): string => (id === DEFAULT_PROFILE_ID ? 'CrankHog' : `CrankHog Profiles/${id}`)

/**
 * How the Files app shows one of the profile's folders, for interface copy: the app's own Documents are "On My iPhone →
 * CrankHog", and the profile's folder is inside them (`Files → On My iPhone → CrankHog → CrankHog → Rides` for the first).
 */
export const phoneFilesPlaceFor = (id: string, folder?: string): string =>
  ['Files', 'On My iPhone', 'CrankHog', ...phoneFilesRootFor(id).split('/'), ...(folder ? [folder] : [])].join(' → ')
