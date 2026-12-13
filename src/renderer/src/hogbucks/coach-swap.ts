// The coach swap prank (core/hogbucks/tray.ts): for five minutes another coach
// rides beside the rider and talks in their place. Which coach rides now is
// the swapped one while it lasts, else the rider's own; the Pixel Road and the
// 3D view draw that one, and the coach's lines come in their voice
// (watch-host.ts swaps the ride's persona and back).
import { useStore } from 'zustand'
import { watchHostStore } from '../community/watch-host'
import { settingsStore, useSettings } from '../stores/settings'

/** The coach riding now: a swapped one while the prank lasts, else the rider's own. */
export function rideCoachId(now = Date.now()): string {
  const swap = watchHostStore.getState().swap
  return swap && swap.until > now ? swap.personaId : settingsStore.getState().coach.personaId
}

/** The same, as a hook: re-renders as a swap starts and ends (the host clears it as its five minutes run out). */
export function useRideCoachId(): string {
  const own = useSettings((s) => s.coach.personaId)
  const swap = useStore(watchHostStore, (s) => s.swap)
  return swap ? swap.personaId : own
}
