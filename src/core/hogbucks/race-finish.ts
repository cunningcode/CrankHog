// Crew race finish (Ray's picks, December 2026): finishing the crew's race
// earns 500 (wallet only), and the crew sees it. The database pays it only once
// results are final (a week after race day), and only when it can back the
// finish with a long enough paid workout on race day, and posts it on the
// crew's smack board with the bike split the rider gave (hogbucks_race_finish,
// supabase/migrations/*_hogbucks_bets.sql). Nothing of the workout goes up:
// crew-mates who aren't friends read the smack board, and a Garmin ride's
// numbers may only go where disconnecting Garmin takes them down.

import { cleanText } from '../community/filter'

/** A crew race finish as the smack board has it. */
export interface RaceFinish {
  raceId: string
  name: string
  /** The race's kind (core/crew-race/types.ts RaceKind). */
  kind: string
  /** The bike split they gave, s. */
  seconds: number
}

/** A finish as the database sent it (hogbucks_race_finish's `details`, the smack board line's data), or null. */
export function readRaceFinish(v: unknown): RaceFinish | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const raceId = typeof o.raceId === 'string' ? o.raceId : typeof o.race === 'string' ? o.race : null
  const seconds = typeof o.seconds === 'number' && Number.isFinite(o.seconds) ? Math.round(o.seconds) : null
  if (!raceId || !/^[0-9a-f-]{36}$/.test(raceId) || typeof o.name !== 'string' || seconds === null || seconds < 60) return null
  // the race's name is the crew's own words: masked like everything else crew-mates read (the iPhone too)
  return { raceId, name: cleanText(o.name).slice(0, 80), kind: typeof o.kind === 'string' ? o.kind.slice(0, 20) : 'other', seconds }
}
