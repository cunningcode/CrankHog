// Hogbucks: pinning the zones pay uses. The rider's zones are the app's one model
// (core/metrics/hr-zones5.ts), read in db/hr-zones.ts; pinned zones live in the
// synced kv, so every device of the rider's pays by the same ones.
import { flooredForPay, nextPayZones, resolveHrZones, readPayZones, storedPayZones, type HrZones, type PayZones } from '@core/hogbucks/zones'
import { currentProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { zoneInputsFor } from '../db/hr-zones'

// what the zones are learned from lives with them now (it serves every heart-rate zone); Hogbucks' callers find it here
export { GARMIN_EDGES_KEY, GARMIN_ZONES_KEY, SEEN_KEY, rememberGarminZones, rememberSeen, seenMax, type SeenMax } from '../db/hr-zones'

/**
 * The zones pay uses (PayZones: Garmin's five, by max heart rate), synced. A key of its own, started afresh: 2.3.0
 * devices still pin their LTHR for Friel's seven zones under `hogbucks.payZones`, and the two never meet.
 */
export const PAY_ZONES_KEY = 'hogbucks.payZones2'

/** The best zones the rider's numbers give for pay (never under a max their strap has seen twice), and the zones pay uses from now (pinned, synced). */
export async function payZonesNow(now = Date.now()): Promise<{ best: HrZones; pay: PayZones }> {
  const inputs = await zoneInputsFor(await currentProfile(now), now)
  const best = flooredForPay(resolveHrZones(inputs), inputs.seen)
  const prev = readPayZones((await db().kv.get(PAY_ZONES_KEY))?.value)
  const pay = nextPayZones(prev, best, now)
  if (pay !== prev) await db().kv.put({ key: PAY_ZONES_KEY, value: storedPayZones(pay) })
  return { best, pay }
}
