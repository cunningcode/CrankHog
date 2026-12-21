// Fuel logs (core/metrics/fuel.ts), one kv row a session (`fuel.<ride or
// activity id>`), so each syncs and backs up by itself, whatever the session
// came from: a ride here, a FIT file, intervals.icu, Garmin Connect or by hand.
import { readFuelLog, type FuelledSession, type FuelLog } from '@core/metrics/fuel'
import { db } from './db'

const PREFIX = 'fuel.'
export const fuelKey = (sessionId: string) => `${PREFIX}${sessionId}`

export async function fuelOf(sessionId: string): Promise<FuelLog | null> {
  return readFuelLog((await db().kv.get(fuelKey(sessionId)))?.value)
}

/** Keeps the log, or with nothing in it takes it away. */
export async function saveFuel(sessionId: string, log: FuelLog): Promise<void> {
  const clean = readFuelLog(log)
  if (clean) await db().kv.put({ key: fuelKey(sessionId), value: clean })
  else await db().kv.delete(fuelKey(sessionId))
}

/** Every log, by its session's id. */
export async function allFuel(): Promise<Map<string, FuelLog>> {
  const out = new Map<string, FuelLog>()
  for (const row of await db().kv.where('key').startsWith(PREFIX).toArray()) {
    const log = readFuelLog(row.value)
    if (log) out.set(row.key.slice(PREFIX.length), log)
  }
  return out
}

/** The sessions with a log, newest first (one whose ride or activity is gone is left out). */
export async function fuelledSessions(): Promise<FuelledSession[]> {
  const logs = await allFuel()
  const ids = [...logs.keys()]
  const [rides, activities] = await Promise.all([db().rides.bulkGet(ids), db().activities.bulkGet(ids)])
  return [...rides, ...activities]
    .flatMap((s) => (s && !('simulated' in s && s.simulated) ? [{ id: s.id, name: ('label' in s && s.label) || s.name, startedAt: s.startedAt, movingS: s.movingS, log: logs.get(s.id)! }] : []))
    .sort((a, b) => b.startedAt - a.startedAt)
}
