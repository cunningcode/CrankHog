// The Big Hog's size unlocks as this device knows them (core/hogbucks/big-hog-unlocks.ts):
// read from the database after each sync while signed in and when the Big Hog's
// panel opens, and kept on the device (per profile) so the golden statue
// still stands on the road offline or signed out. The database alone decides
// when each size is reached and pays Hog Day's doubling; this is only what the
// road and the panel show.
import { createStore, useStore } from 'zustand'
import { readUnlocks, statueUnlocked, type BigHogUnlock } from '@core/hogbucks/big-hog-unlocks'
import { profileKey } from '../platform/web-profiles'
import { cloudStore } from '../cloud/runtime'
import { hogbucksCloud } from './client'

export interface UnlocksState {
  unlocks: BigHogUnlock[]
  /** The community's total as last read. */
  total: number | null
}

const KEY = 'crankhog.hogbucks.bigHogUnlocks'

function remembered(): UnlocksState {
  try {
    const raw = localStorage.getItem(profileKey(KEY))
    if (raw) {
      const o = JSON.parse(raw) as { unlocks?: unknown; total?: unknown }
      return { unlocks: readUnlocks(o.unlocks), total: typeof o.total === 'number' ? o.total : null }
    }
  } catch {
    // storage blocked or junk: start from the defaults
  }
  return { unlocks: readUnlocks(null), total: null }
}

export const unlocksStore = createStore<UnlocksState>(() => remembered())
export const useUnlocks = <T>(pick: (s: UnlocksState) => T): T => useStore(unlocksStore, pick)

/** Whether the golden statue stands on every road (for the Pixel Road and the 3D view, read outside React too). */
export const statueOn = (): boolean => statueUnlocked(unlocksStore.getState().unlocks)
export const useStatueOn = (): boolean => useStore(unlocksStore, (s) => statueUnlocked(s.unlocks))

/** Reads the unlocks again (the database marks any size reached as it's asked). */
export async function refreshUnlocks(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  let r: UnlocksState
  try {
    r = await hogbucksCloud.bigHogUnlocks()
  } catch {
    return // offline or refused: what the device remembers stands
  }
  unlocksStore.setState(r)
  try {
    localStorage.setItem(profileKey(KEY), JSON.stringify({ unlocks: r.unlocks.map((u) => ({ id: u.id, kind: u.kind, at_total: u.atTotal, reached_at: u.reachedAt ? new Date(u.reachedAt).toISOString() : null, weekend: u.weekend })), total: r.total }))
  } catch {
    // remembered next time instead
  }
}
