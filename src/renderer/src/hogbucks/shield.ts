import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

// The rider's shield (Ray, December 2026, in place of After I wave): off, and
// anything a watcher sends goes; on, and nothing that changes the resistance
// does, tailwinds included, only what's just for show. It starts off for every
// ride, is set beside the start button (features/ride/RidingWithFriends.tsx)
// and any time during the ride (the button by the door, or holding W), and
// stays as it is until the rider changes it or the ride ends
// (community/watch-host.ts). Kept on this device only, never in settings.

export const shieldStore = createStore<{ on: boolean }>(() => ({ on: false }))
export const useShield = (): boolean => useStore(shieldStore, (s) => s.on)

export function setShield(on: boolean): void {
  if (shieldStore.getState().on !== on) shieldStore.setState({ on })
}
