import { useEffect } from 'react'
import { createStore, useStore } from 'zustand'
import type { UpdateStatus } from '@shared/ipc/contract'
import { nextProgressAt, requiredUpdate, updateCheckDue, type RequiredUpdate } from '@core/updates/required'
import { bridge } from '../platform/bridge'
import { useNow } from '../ui/useNow'
import { rideStore, useRide } from './ride'

/** Mirror of the main-process updater's status. */
export const updateStore = createStore<UpdateStatus>(() => ({ state: 'idle', checkedAt: null }))

/** When the download last moved (null when nothing's downloading), so a stalled one stops holding rides up. */
let progressAt: number | null = null
/** When this window last asked for a check on the way into a ride or Community. */
let askedAt: number | null = null

function setStatus(next: UpdateStatus): void {
  progressAt = nextProgressAt(updateStore.getState(), next, progressAt, Date.now())
  updateStore.setState(next, true)
}

export function useUpdateStatus<T>(selector: (s: UpdateStatus) => T): T {
  return useStore(updateStore, selector)
}

export function startUpdateStatus(): void {
  bridge().on('update.status', setStatus)
  void bridge()
    .invoke('update.status', {})
    .then(setStatus)
    .catch(() => undefined)
}

export async function checkForUpdates(): Promise<void> {
  setStatus(await bridge().invoke('update.check', {}))
}

export async function downloadUpdate(): Promise<void> {
  setStatus(await bridge().invoke('update.download', {}))
}

export async function installUpdate(): Promise<boolean> {
  return (await bridge().invoke('update.install', {})).ok
}

/** The update a new ride or Community waits for right now, or null (src/core/updates/required.ts has the rules). */
export function requiredUpdateNow(): RequiredUpdate | null {
  return requiredUpdate(updateStore.getState(), { riding: rideStore.getState().active, progressAt, now: Date.now() })
}

/** Asks GitHub again on the way into a ride or Community, unless it was asked lately or something's under way. */
export function checkForUpdatesIfDue(): void {
  const now = Date.now()
  if (!updateCheckDue(updateStore.getState(), askedAt, now)) return
  askedAt = now
  void checkForUpdates().catch(() => undefined)
}

/**
 * The update the page waits for, kept current as the download moves (and lets go if it stalls). With `check`, asks
 * for a check on the way in when one is due.
 */
export function useRequiredUpdate({ check = false }: { check?: boolean } = {}): RequiredUpdate | null {
  const status = useUpdateStatus((s) => s)
  const riding = useRide((s) => s.active)
  // only a download can stall, so only a download needs the clock
  const now = useNow(status.state === 'downloading' ? 15_000 : 3_600_000)
  useEffect(() => {
    if (check) checkForUpdatesIfDue()
  }, [check])
  return requiredUpdate(status, { riding, progressAt, now })
}
