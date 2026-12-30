// How long a planned run or swim takes when the calendar has no time for it:
// swims written in metres by a rider with no threshold pace set, mostly.
// Worked out at an ordinary pace, and always said to be a guess (`assumed`).
import { entrySport, type ScheduledWorkout } from '../workout/schedule'
import { estimateSession, type SessionThresholds } from './estimate'
import { parseSession } from './parse'

/** An ordinary pace where the rider has none set: 2:00/100 m swimming, 6:00/km running. */
const ORDINARY: SessionThresholds = { swimCssSPer100m: 120, runPaceSPerKm: 360 }

export function assumedLengthS(e: Pick<ScheduledWorkout, 'sport' | 'name' | 'session'>): number | null {
  const sport = entrySport(e)
  if (sport !== 'run' && sport !== 'swim') return null
  const s = e.session
  if (s?.text?.trim()) {
    const parsed = parseSession(`${e.name}.txt`, s.text)
    const { durationS } = estimateSession(sport, parsed.sections, parsed.header, ORDINARY)
    if (durationS) return durationS
  }
  if (!s?.distanceM) return null
  return Math.round(sport === 'swim' ? (s.distanceM / 100) * 120 : (s.distanceM / 1000) * 360)
}
