// The heart-rate zones set on the rider's Garmin, from Garmin Connect: each activity's FIT file carries where the
// watch's five zones end, and Zone 5 ends at its max heart rate. CrankHog's server already keeps them with what it
// reads from the file (plan/garmin-detail.ts), so with Use my heart rate from Garmin Connect on they become the
// rider's zones by themselves, as importing the file by hand has always done (db/hr-zones.ts puts the newer first).
import { watchZones } from '@core/health/garmin-heart'
import { groupOfIntervalsType } from '@core/sport/group'
import { connectZones, rememberConnectZones } from '../db/hr-zones'
import { db, type OtherActivity } from '../db/db'
import { bridge } from '../platform/bridge'
import { GARMIN_HEART_KEY, garminConsent } from '../plan/garmin-consent'
import { loadGarminDetail } from '../plan/garmin-detail'

/** How far back it looks for an activity with zones. */
const DAYS_BACK = 90
/** Files read in one pass, at most. */
const READS = 4

/** Activities read that carried no zones, by id and files, while the app runs. */
const without = new Set<string>()

const hasFit = (a: OtherActivity) => !!(a.garmin?.files?.fit || (a.garmin?.files?.fitParent && a.garminParentId))
const keyOf = (a: OtherActivity) => `${a.id}:${JSON.stringify(a.garmin?.files ?? {})}`

/** The activities to read them from, best first: a watch can hold zones of their own for each sport, so rides before the rest, then the newest. */
async function candidates(now: number): Promise<OtherActivity[]> {
  const rows = await db().activities.where('source').equals('garmin').toArray()
  const ride = (a: OtherActivity) => (groupOfIntervalsType(a.sport) === 'ride' ? 1 : 0)
  return rows.filter((a) => a.garminId && hasFit(a) && a.startedAt <= now && now - a.startedAt <= DAYS_BACK * 86_400_000).sort((a, b) => ride(b) - ride(a) || b.startedAt - a.startedAt)
}

let following: Promise<boolean> | null = null

/** Keeps the zones of the newest Garmin activity that has them, while the switch is on. Run after each Garmin read and when the switch goes on. Returns whether they changed. */
export function followGarminZones(now = Date.now()): Promise<boolean> {
  following ??= followOnce(now).finally(() => {
    following = null
  })
  return following
}

async function followOnce(now: number): Promise<boolean> {
  if (!(await garminConsent(GARMIN_HEART_KEY))) return false
  const status = await bridge().invoke('garmin', { op: 'status' })
  // nobody can say: what's kept stays
  if (!status.ok) return false
  const s = status.data as { connected: boolean; permissions?: string[] }
  if (!s.connected || (s.permissions && !s.permissions.includes('ACTIVITY_EXPORT'))) {
    await forgetGarminZones()
    return false
  }
  const kept = await connectZones()
  let reads = 0
  for (const a of await candidates(now)) {
    if (kept?.activityId === a.id) return false
    if (without.has(keyOf(a))) continue
    if (reads++ >= READS) return false
    const { fit, problem } = await loadGarminDetail(a)
    // offline, or a file that wouldn't come: the next pass tries again
    if (problem) return false
    const edges = fit?.zones.map((z) => watchZones(z.hrTop ?? [])).find((z) => z !== null) ?? null
    if (!edges) {
      without.add(keyOf(a))
      continue
    }
    // turned off, or disconnected, while the file was on its way
    if (!(await garminConsent(GARMIN_HEART_KEY)) || !(await db().activities.get(a.id))) return false
    await rememberConnectZones({ activityId: a.id, at: a.startedAt, ...edges })
    return true
  }
  return false
}

/** Garmin was disconnected (here or in Garmin Connect), or no longer shares activities: its zones go. */
export async function forgetGarminZones(): Promise<void> {
  without.clear()
  await rememberConnectZones(null)
}
