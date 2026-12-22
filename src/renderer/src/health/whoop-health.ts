// Recovery, sleep and strain from the rider's WHOOP (through their CrankHog
// account: src/cloud/whoop.ts), read when wanted rather than kept here, as
// Garmin's are (garmin-health.ts). The server is asked to look at WHOOP again
// first (it does at most every 15 minutes): its webhooks can go missing, and a
// day's strain has none. Nothing when the rider isn't signed in or connected.
import { readHealthDay, type HealthDay } from '@core/health/readiness'
import { addDays, dateKey } from '@core/workout/schedule'
import { bridge } from '../platform/bridge'
import { followWhoopMax, type WhoopMaxStatus } from './whoop-max'

const DAYS_BACK = 21
const KEEP_MS = 10 * 60_000

const kept = new Map<string, { at: number; days: HealthDay[] }>()

/** Forgets every read: WHOOP was connected or disconnected, so nothing read before may show. */
export function forgetWhoopHealth(): void {
  kept.clear()
}

/** The last `back` days from WHOOP (three weeks unless said), oldest first; empty when there are none to read. Never throws. */
export async function whoopHealthDays(now = Date.now(), back = DAYS_BACK): Promise<HealthDay[]> {
  const from = addDays(dateKey(now), -back)
  try {
    // asked every time, before anything kept is shown: a disconnect on another device shows nothing at once
    const status = await bridge().invoke('whoop', { op: 'status' })
    if (status.ok) await followWhoopMax(status.data as WhoopMaxStatus).catch(() => undefined)
    if (!status.ok || !(status.data as { connected: boolean }).connected) {
      forgetWhoopHealth()
      return []
    }
    const hit = kept.get(from)
    if (hit && now - hit.at < KEEP_MS) return hit.days
    // WHOOP out of reach, or wanting the rider to connect again: the days already here still count
    await bridge().invoke('whoop', { op: 'sync' })
    const r = await bridge().invoke('whoop', { op: 'health', from })
    if (!r.ok) return []
    const days = (r.data as { day: string; data: unknown }[]).map((x) => readHealthDay(x.day, x.data)).filter((d): d is HealthDay => d !== null)
    kept.set(from, { at: now, days })
    return days
  } catch {
    return []
  }
}
