// The profiles on this device, as the page sees them (src/core/profiles): the
// list, the one open, and whether "Who's riding?" is up. The Mac keeps the
// list in main (src/main/profiles.ts); the web and iPhone apps in the page
// (platform/web-profiles.ts); both answer the same profiles.* channels.

import { createStore, useStore } from 'zustand'
import type { ProfilesState } from '@shared/ipc/contract'
import { profileLabel } from '@core/profiles/registry'
import { rideHold } from '@core/web/stale-build'
import { bridge } from '../platform/bridge'
import { rideStore } from '../stores/ride'

interface ProfilesStore {
  state: ProfilesState | null
  /** "Who's riding?" is open. */
  asking: boolean
  /** The profile CrankHog is restarting into. */
  switching: string | null
}

export const profilesStore = createStore<ProfilesStore>(() => ({ state: null, asking: false, switching: null }))

export function useProfiles<T>(select: (s: ProfilesStore) => T): T {
  return useStore(profilesStore, select)
}

/** The open profile's name, if it has one. */
export function useProfileName(): string | null {
  return useProfiles((s) => s.state?.profiles.find((p) => p.id === s.state?.current)?.name ?? null)
}

export const nameOf = (s: ProfilesState, id: string): string => {
  const p = s.profiles.find((x) => x.id === id)
  return p ? profileLabel(p) : 'that profile'
}

export async function loadProfiles(): Promise<ProfilesState | null> {
  try {
    const state = await bridge().invoke('profiles.list', {})
    profilesStore.setState({ state })
    return state
  } catch {
    return null
  }
}

/** At launch: loads the list, and asks who's riding when there's more than one profile. */
export async function startProfiles(): Promise<void> {
  const state = await loadProfiles()
  if (state?.ask) profilesStore.setState({ asking: true })
}

type Result = { ok: boolean; problem?: string }

const fail = (e: unknown): Result => ({ ok: false, problem: e instanceof Error ? e.message : String(e) })

export async function createProfile(name: string): Promise<Result & { id?: string }> {
  try {
    const r = await bridge().invoke('profiles.create', { name })
    await loadProfiles()
    return r
  } catch (e) {
    return fail(e)
  }
}

export async function renameProfile(id: string, name: string): Promise<Result> {
  try {
    const r = await bridge().invoke('profiles.rename', { id, name })
    await loadProfiles()
    return r
  } catch (e) {
    return fail(e)
  }
}

export async function removeProfile(id: string): Promise<Result> {
  try {
    const r = await bridge().invoke('profiles.remove', { id })
    await loadProfiles()
    return r
  } catch (e) {
    return fail(e)
  }
}

/** Why the page can't switch now (a ride, or an FTP test's result waiting), or null. */
export function switchBlocked(): string | null {
  const hold = rideHold(rideStore.getState())
  if (hold === 'riding') return 'Finish the ride first: switching profiles starts CrankHog again.'
  if (hold === 'ftp-choice') return 'Keep or skip the new FTP first: switching profiles starts CrankHog again.'
  return null
}

/**
 * Opens a profile: CrankHog starts again in it (the Mac) or reloads (web and
 * iPhone). Choosing the profile already open just answers "Who's riding?".
 */
export async function switchToProfile(id: string): Promise<Result> {
  const current = profilesStore.getState().state?.current
  if (id !== current) {
    const blocked = switchBlocked()
    if (blocked) return { ok: false, problem: blocked }
  }
  profilesStore.setState({ switching: id === current ? null : id })
  try {
    const r = await bridge().invoke('profiles.switch', { id })
    if (!r.ok || !r.restarting) profilesStore.setState({ switching: null })
    if (r.ok && !r.restarting) profilesStore.setState({ asking: false })
    return r
  } catch (e) {
    profilesStore.setState({ switching: null })
    return fail(e)
  }
}
