// Hogbucks during a ride: the ride screen's counter (features/hogbucks/LiveChip.tsx)
// adds up this ride's seconds in each zone as it goes, from the live heart rate
// (power where the strap is quiet), against the zones pay uses. Only a guide:
// the database pays the saved ride from its own seconds after it syncs.
import { createStore, useStore } from 'zustand'
import { powerZoneOf } from '@core/hogbucks/earn'
import { noZoneSeconds, Z2 } from '@core/hogbucks/rates'
import { GUESS_MAX_HR, hrZoneOf, zoneBottoms } from '@core/hogbucks/zones'
import { currentFtp } from '../db/athlete-repo'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { hogbucksStore } from './store'

export interface LiveHogbucks {
  rideId: string | null
  zoneS: number[]
  /** The zone the rider is in now (0–4), or null before the first second. */
  zone: number | null
}

export const liveHogbucks = createStore<LiveHogbucks>(() => ({ rideId: null, zoneS: noZoneSeconds(), zone: null }))
export const useLiveHogbucks = <T>(pick: (s: LiveHogbucks) => T): T => useStore(liveHogbucks, pick)

/** The zone (0–4) a second pays in: heart rate against the zones' bottoms, else power against FTP, else Zone 2. */
export function liveZone(hr: number | null, power: number | null, bottoms: readonly number[], ftpW: number | null): number {
  if (hr !== null && hr > 0) return hrZoneOf(hr, bottoms)
  if (power !== null && power >= 0 && ftpW) return powerZoneOf(power, ftpW)
  return Z2
}

const GUESS_BOTTOMS = zoneBottoms(GUESS_MAX_HR)

let timer: ReturnType<typeof setInterval> | null = null
let ftpW: number | null = null

/** Counts while a ride records, once a second of riding (never while paused or waiting, never on simulated devices). */
export function startLiveHogbucks(opts: { simulated?: boolean } = {}): void {
  // simulated devices (a dev build) ride simulated rides, which never pay
  if (opts.simulated) return
  rideStore.subscribe((s, prev) => {
    if (s.active && s.rideId !== liveHogbucks.getState().rideId) {
      liveHogbucks.setState({ rideId: s.rideId, zoneS: noZoneSeconds(), zone: null })
      void currentFtp().then((f) => (ftpW = f?.ftpW ?? null))
    }
    if (s.active && !timer) {
      timer = setInterval(() => {
        const r = rideStore.getState()
        if (!r.active || r.snapshot?.state !== 'riding') return
        const f = liveStore.getState()
        const bottoms = hogbucksStore.getState().payZones?.bottoms ?? GUESS_BOTTOMS
        const z = liveZone(f.hr, f.power, bottoms, ftpW)
        const zoneS = [...liveHogbucks.getState().zoneS]
        zoneS[z] = (zoneS[z] ?? 0) + 1
        liveHogbucks.setState({ zoneS, zone: z })
      }, 1000)
    }
    if (!s.active && prev.active && timer) {
      clearInterval(timer)
      timer = null
    }
  })
}
