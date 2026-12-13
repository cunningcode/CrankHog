// Hogbucks during a ride: the ride screen's counter (features/hogbucks/LiveChip.tsx)
// adds up this ride's seconds in each zone as it goes, from the live heart rate
// (power where the strap is quiet), against the zones pay uses. Only a guide:
// the database pays the saved ride from its own seconds after it syncs.
import { createStore, useStore } from 'zustand'
import { COGGAN_POWER, FRIEL_HR_LTHR, zoneFor } from '@core/metrics/zones'
import { noZoneSeconds, Z2 } from '@core/hogbucks/rates'
import { GUESS_MAX_HR, LTHR_OF_MAX } from '@core/hogbucks/zones'
import { currentFtp } from '../db/athlete-repo'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { hogbucksStore } from './store'

export interface LiveHogbucks {
  rideId: string | null
  zoneS: number[]
  /** The zone the rider is in now (0–6), or null before the first second. */
  zone: number | null
}

export const liveHogbucks = createStore<LiveHogbucks>(() => ({ rideId: null, zoneS: noZoneSeconds(), zone: null }))
export const useLiveHogbucks = <T>(pick: (s: LiveHogbucks) => T): T => useStore(liveHogbucks, pick)

/** The zone (0–6) a second pays in: heart rate against the LTHR, else power against FTP, else Zone 2. */
export function liveZone(hr: number | null, power: number | null, lthr: number, ftpW: number | null): number {
  if (hr !== null && hr > 0) return (zoneFor(hr, FRIEL_HR_LTHR, lthr)?.id ?? 1) - 1
  if (power !== null && power >= 0 && ftpW) return (zoneFor(power, COGGAN_POWER, ftpW)?.id ?? 1) - 1
  return Z2
}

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
        const lthr = hogbucksStore.getState().payZones?.lthr ?? Math.round(GUESS_MAX_HR * LTHR_OF_MAX)
        const z = liveZone(f.hr, f.power, lthr, ftpW)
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
