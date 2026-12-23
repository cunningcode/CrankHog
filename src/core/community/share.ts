// What a friend sees when they open one of your rides: by default the same
// page you see in History (the numbers, laps, zones, power curve, notes and
// debrief, and the power, cadence, heart-rate and speed charts), minus
// whatever the rider turned off in Settings → Community. Never local file
// paths, upload state, the workout file, or positions. What the rider wrote
// (the title, workout name, notes) and the debrief go through the word filter.
import type { RideStreams } from '../ride/streams'
import type { RideSummary } from '../ride/types'
import { cleanText } from './filter'

/** Settings → Community. Everything starts on. */
export interface SharePrefs {
  /** The full ride page: numbers, laps, zones, power curve. Off: the feed card only. */
  details: boolean
  /** The charts through the ride: power, cadence, heart rate (if shared) and speed. */
  charts: boolean
  heartRate: boolean
  /** FTP, weight, W/kg and intensity (IF), in the profile and on each ride. */
  ftpWeight: boolean
  /** Your effort rating, how it felt, your notes and the AI debrief. */
  notes: boolean
}

export const DEFAULT_SHARE: SharePrefs = { details: true, charts: true, heartRate: true, ftpWeight: true, notes: true }

/** A ride's page as a friend gets it. */
export type SharedRide = Omit<RideSummary, 'id' | 'fit' | 'uploads' | 'workoutJson' | 'recovered' | 'createdAt' | 'updatedAt' | 'simulated'>

export function sharedRide(ride: RideSummary, p: SharePrefs): SharedRide | null {
  if (!p.details) return null
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, fit, uploads, workoutJson, recovered, createdAt, updatedAt, simulated, ...rest } = ride
  let r: SharedRide = { ...rest, ...(ride.imported ? { imported: { fileName: '', ...(ride.imported.device ? { device: ride.imported.device } : {}) } } : {}) }
  r = { ...r, name: cleanText(r.name) }
  // friends see the time in each zone, never that the max behind it came from the rider's WHOOP (no page of theirs says
  // where zones came from; they only need to know the seconds are in the five zones)
  if (r.hrZonesFrom === 'whoop') r.hrZonesFrom = 'set'
  if (r.workoutName) r.workoutName = cleanText(r.workoutName)
  if (r.notes) r.notes = cleanText(r.notes)
  if (r.debrief) r.debrief = cleanText(r.debrief)
  if (!p.heartRate) {
    const athlete = { ...r.athlete }
    delete athlete.lthr
    delete athlete.maxHr
    delete athlete.restHr
    // never on a saved ride (finalize leaves the zones off), but never to friends either way
    delete athlete.hrZones
    r = { ...r, avgHr: null, maxHr: null, hrZonesS: [], ef: null, decouplingPct: null, laps: r.laps.map((l) => ({ ...l, avgHr: null, maxHr: null })), athlete }
    delete r.hrZonesFrom
  }
  if (!p.ftpWeight) {
    r = { ...r, wkg: null, intensityFactor: null, athlete: { ftpW: 0, weightKg: 0 } }
    delete r.ftpTest
  }
  if (!p.notes) {
    r = { ...r }
    delete r.notes
    delete r.rpe
    delete r.feel
    delete r.debrief
  }
  return r
}

/**
 * The columns the ride page charts, as a friend gets them: power, cadence,
 * speed, and heart rate when it's shared. Everything else (positions, RR
 * intervals, targets, temperatures) is left empty. Null when charts are off.
 */
export function sharedStreams(s: RideStreams, p: SharePrefs): RideStreams | null {
  if (!p.charts) return null
  const none32 = new Float32Array(0)
  return {
    rideId: s.rideId,
    length: s.length,
    ts: new Float64Array(0),
    power: s.power,
    cadence: s.cadence,
    hr: p.heartRate ? s.hr : none32,
    speed: s.speed,
    distance: none32,
    altitude: none32,
    grade: none32,
    targetW: none32,
    lrBalance: none32,
    coreTemp: none32,
    skinTemp: none32,
    smo2: none32,
    lap: new Uint16Array(0),
    rr: none32,
    rrOffsets: new Uint32Array(0),
  }
}

/** Where a ride's shared charts live in its rider's Storage folder (the community migration checks this exact path). */
export const sharedStreamsPath = (rideId: string) => `community/${rideId}.json.gz`
