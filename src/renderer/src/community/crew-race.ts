// A crew race on this device: after each sync, for every crew race this rider
// is in, their card goes up (core/crew-race/card.ts): the predicted bike split
// from their own FTP, weight and bike on the race's course, ridden at the
// effort their own past races show (core/crew-race/calibrate.ts), or with the
// numbers they set themselves (core/crew-race/inputs.ts), how sure it is, a
// word on their training; their line follows every change in what it's
// worked out from (a ride, the FTP, the weight), with their AI coach's take
// from Monday.
// Their rides, power, FTP and weight never leave the device. The race is kept
// on their calendar too, so Home counts it down and a plan can build to it.
import type { CrewRace, RaceEntry } from '@cloud/crew-race'
import { RaceOddsSchema } from '@core/ai/schemas'
import { boundTake, clipNote, daysOut, earlierWeeks, followDue, LINE_MODEL, lineDue, nextRaceCard, NOTE_MAX, pacesHeld, retuneDue, sameWeek, takeDue, trainingStatus, weeksOut, withEarlierWeeks, type CoachTake, type RaceCard } from '@core/crew-race/card'
import { addedRaceAt, findPastRaces, importedRidesForRaces, isIndoorRide, mergePastRaces, onRaceDay, standInCourse, tuneFromRaces, tuningKey, withFits, type ImportedRide, type PastRace, type Tuning } from '@core/crew-race/calibrate'
import { courseRoute } from '@core/crew-race/course'
import { draftFor, effortFor, inputsKey, withEquipment, withRaceDay, type Hardness, type PredictionInputs } from '@core/crew-race/inputs'
import { ftpFromRide, hardnessFromHr, ridesFtp, RIDE_MIN_S, thresholdHr } from '@core/crew-race/rides'
import { buildPaceCurve, movingTimeFromPace, PACE_TRUST, paceHash, predictFromPace, type PaceCurve, type PacedPiece, type PaceSource } from '@core/crew-race/pace'
import { fetchRacePace, PaceHiccup, PaceRefused, paceFrom, savedPaces } from './race-pace'
import { COURSE_OVERHEAD, coursePieces, effortShare, powerForSplit, predictionSpread, predictSplit, RACE_EFFORT, RACE_PRIOR, raceBike, raceCda, raceCrr, raceDraft, raceFtp, raceIntensity, usableEftp, usableEstimate, type Effort, type Prediction, type RiderModel } from '@core/crew-race/predict'
import { estimateFtp, mergeMmp } from '@core/metrics'
import { activityGroup } from '@core/sport/group'
import { fnv1a32 } from '@core/workout/ids'
import { isTriathlon, RACE_KIND_LABEL } from '@core/crew-race/types'
import { isSyncedRide } from '@core/community/activity'
import { cleanShoutOut } from '@core/community/shoutout'
import { hasBlockedWords } from '@core/community/filter'
import type { ProfilePoint, Route } from '@core/routes/model'
import type { BikeParams } from '@core/physics/bike'
import { CREW_RACE_MARK, isCrewRaceMark, type DayMark } from '@core/workout/plan'
import { dateKey, dateKeyToMs } from '@core/workout/schedule'
import { coachContext, coachVoiceForFriends } from '../ai/client'
import { coachPack } from '../coach/custom'
import { aiReady } from '../coach/quips'
import { currentFtp, currentProfile, ftpHistory } from '../db/athlete-repo'
import { db } from '../db/db'
import { pmcSeries } from '../db/fitness'
import { removeMarks, restoreMark } from '../plan/day-marks-repo'
import { bridge } from '../platform/bridge'
import { isNative } from '../platform/native'
import { settingsStore } from '../stores/settings'
import { community } from './client'

const DAY = 86_400_000

/** The book is play money settled between riders: App Review could take it for gambling, so the iPhone build leaves it out. */
export const bookShown = (): boolean => !isNative()
/** The calendar mark a crew race keeps on this rider's calendar. */
export const raceMarkId = (raceId: string) => `${CREW_RACE_MARK}${raceId}`

/**
 * The FTP this rider's power of the 90 days up to `at` shows, when it's one to weigh against `setW`, or null: their best
 * efforts in CrankHog (a critical power fit, or a best 20 minutes near their FTP: `usableEstimate`), or intervals.icu's
 * eFTP as of their latest ride synced from there, which knows their rides done elsewhere, outdoors too (from 85 % of
 * their FTP: `usableEftp`); the higher of the two, since a low one says how hard they've gone lately, not what they can
 * do. `raceFtp` then weighs it against the FTP they set.
 *
 * For a past race (`race`), nothing from its own day counts: the race's own power (its FIT file in the history, or
 * intervals.icu's eFTP as of its bike leg, which takes in the race) would help set the FTP it's then graded against,
 * pulling its tuning toward no change. An added race's day is its whole date anywhere on Earth (`onRaceDay`); a found
 * one is its bike leg's start, so the 12 hours before it (the swim, a warm-up) go too.
 */
export async function estimatedFtpAt(at: number, setW: number, race?: Pick<PastRace, 'at' | 'day'>): Promise<number | null> {
  return (await estimateAt(at, setW, race))?.w ?? null
}

/** Where an FTP estimate came from: CrankHog's own best efforts, intervals.icu's eFTP, or the rider's outdoor rides. */
export type EstimateFrom = 'efforts' | 'intervals' | 'rides'

/**
 * `estimatedFtpAt` with where it came from. Besides CrankHog's best efforts and intervals.icu's eFTP, the rider's
 * outdoor rides of those 90 days that count (`myOutdoorRides`): the middle FTP they show, held to the same 85 % floor.
 */
export async function estimateAt(at: number, setW: number, race?: Pick<PastRace, 'at' | 'day'>): Promise<{ w: number; from: EstimateFrom } | null> {
  const d = db()
  const [rides, others] = await Promise.all([
    d.rides.where('startedAt').between(at - 90 * DAY, at, true, true).toArray(),
    d.activities.where('startedAt').between(at - 90 * DAY, at, true, true).toArray(),
  ])
  const ownDay = (t: number) => !!race && (race.day ? onRaceDay(race.day, t) : t > race.at - RACE_DAY_BEFORE_MS)
  let mmp: { durationS: number; watts: number }[] = []
  for (const r of rides) if (!r.simulated && !ownDay(r.startedAt)) mmp = mergeMmp(mmp, r.mmp)
  const own = usableEstimate(estimateFtp(mmp), setW)
  const latest = others.filter((a) => a.eftpW && isSyncedRide(a) && !ownDay(a.startedAt)).sort((x, y) => y.startedAt - x.startedAt)[0]
  const icu = latest ? usableEftp(latest.eftpW, setW) : null
  const outdoors = ridesFtp((await myOutdoorRides(at - 90 * DAY, at, ownDay)).flatMap((r) => (r.ftpW !== null ? [r.ftpW] : [])))
  const fromRides = outdoors !== null && outdoors >= 0.85 * setW ? outdoors : null
  const best = [
    { w: own, from: 'efforts' as const },
    { w: icu, from: 'intervals' as const },
    { w: fromRides, from: 'rides' as const },
  ]
    .filter((e): e is { w: number; from: EstimateFrom } => e.w !== null && e.w > 0)
    .sort((a, b) => b.w - a.w)[0]
  return best ? { w: Math.round(best.w), from: best.from } : null
}

/** An outdoor ride synced from intervals.icu, as Race predictions shows it and the FTP estimate reads it. */
export interface OutdoorRide {
  id: string
  name: string
  startedAt: number
  movingS: number
  distanceM: number
  climbM: number
  avgHr: number | null
  /** Its normalized (or average) power from a power meter, or worked out from its speed, climbing and the rider's weight and bike, W; null when it can't be. */
  powerW: number | null
  measured: boolean
  /** How hard it was: what the rider said, or what their heart rate says (`fromHr`), or null. */
  hardness: Hardness | null
  fromHr: boolean
  /** On unless the rider turned it off. */
  counts: boolean
  /** The FTP it shows when it counts, W (rides.ts `ftpFromRide`), or null. */
  ftpW: number | null
}

/** Worked-out powers, by ride and what they rode on (weight, bike, drag), so a page or a sync doesn't ride them again. */
const ridePowers = new Map<string, number | null>()

/**
 * The rider's outdoor rides synced from intervals.icu from `from` to `to` (rides done elsewhere, not on a trainer,
 * 20 minutes or more, never a triathlon's bike leg, and none `skip` leaves out), newest first, each with its power and
 * how hard it was, and the FTP it shows (core/crew-race/rides.ts).
 */
export async function myOutdoorRides(from: number, to: number, skip: (t: number) => boolean = () => false): Promise<OutdoorRide[]> {
  const inputs = predictionInputs()
  const trainer = settingsStore.getState().trainer
  // a day either side, so a race's swim and run are there to find its bike by
  const all = await db()
    .activities.where('startedAt')
    .between(from - DAY, to + DAY, true, true)
    .toArray()
  const legs = new Set(
    findPastRaces(
      all.map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a), indoor: isIndoorRide(a.sport, a.subSport), name: a.label ?? a.name, movingS: a.movingS, elapsedS: a.elapsedS ?? null, distanceM: a.distanceM, climbM: a.climbM ?? null })),
    ).map((r) => r.id),
  )
  const lthr = thresholdHr(await currentProfile(to))
  const out: OutdoorRide[] = []
  for (const a of all) {
    if (a.startedAt < from || a.startedAt > to || skip(a.startedAt) || legs.has(a.id)) continue
    if (!isSyncedRide(a) || a.indoor || isIndoorRide(a.sport, a.subSport) || !a.distanceM || a.distanceM <= 0 || a.movingS < RIDE_MIN_S) continue
    const measuredW = a.npW ?? a.avgW ?? null
    let powerW = measuredW
    if (powerW === null) {
      const weightKg = (await currentProfile(a.startedAt))?.weightKg ?? (await db().profile.orderBy('from').first())?.weightKg ?? null
      const bikeKg = inputs.bikeKg ?? trainer.bikeKg
      const key = `${a.id}|${weightKg}|${bikeKg}|${trainer.cda}`
      if (!ridePowers.has(key)) {
        // ridden on the road in the rider's usual position, as the trainer's virtual speed has it
        const p = weightKg ? powerForSplit(standInCourse(a.distanceM, a.climbM ?? 0), { ftpW: 250, weightKg, bikeKg, cda: trainer.cda }, { kind: 'road', bunch: false, tempC: null }, a.movingS) : null
        ridePowers.set(key, p === null ? null : Math.round(p))
      }
      powerW = ridePowers.get(key) ?? null
    }
    const said = inputs.rides[a.id]
    const fromHr = !said?.hardness ? hardnessFromHr(a.avgHr, lthr) : null
    const hardness = said?.hardness ?? fromHr
    const counts = !said?.off
    out.push({
      id: a.id,
      name: a.label ?? a.name,
      startedAt: a.startedAt,
      movingS: a.movingS,
      distanceM: a.distanceM,
      climbM: a.climbM ?? 0,
      avgHr: a.avgHr ?? null,
      powerW,
      measured: measuredW !== null,
      hardness,
      fromHr: fromHr !== null,
      counts,
      ftpW: counts ? ftpFromRide(powerW, a.movingS, hardness) : null,
    })
  }
  return out.sort((x, y) => y.startedAt - x.startedAt)
}

/** What a found race's day holds before its bike leg starts (the swim, a warm-up), for `estimatedFtpAt`. */
const RACE_DAY_BEFORE_MS = 12 * 3_600_000

/** A race up to this long before the first FTP in CrankHog is ridden with that FTP; older ones can't be. */
const FIRST_FTP_REACH_MS = 365 * DAY

/** The rider as the model rides them at `at`, with the FTPs it was worked out from. */
export interface RiderAt {
  rider: RiderModel
  /** The FTP set in CrankHog then, W. */
  setW: number
  /** What their power showed then, W, or null. */
  estimatedW: number | null
  /** Where that came from. */
  estimatedFrom: EstimateFrom | null
}

/**
 * This rider at `at` for the model: their FTP then checked against their power then (`raceFtp`), their weight then,
 * and their bike, drag and tyres as set now (their own race-day ones when they gave them, `withEquipment`). A past race (`past`) before their first FTP in CrankHog takes that first FTP if
 * it came within a year. A past race (`race`) leaves its own day out of the power (`estimatedFtpAt`). Null without a
 * real FTP and weight: a line from the app's defaults would be a guess the crew bets on.
 */
export async function riderAt(at: number, past = false, race?: Pick<PastRace, 'at' | 'day'>): Promise<RiderAt | null> {
  let ftp = await currentFtp(at)
  if (!ftp && past) {
    const first = await db().ftpHistory.orderBy('date').first()
    if (first && first.date - at <= FIRST_FTP_REACH_MS) ftp = first
  }
  const profile = (await currentProfile(at)) ?? (past ? await db().profile.orderBy('from').first() : null)
  if (!ftp?.ftpW || !profile?.weightKg) return null
  const estimate = await estimateAt(at, ftp.ftpW, race)
  const estimatedW = estimate?.w ?? null
  const trainer = settingsStore.getState().trainer
  const rider = withEquipment({ ftpW: raceFtp(ftp.ftpW, estimatedW), weightKg: profile.weightKg, bikeKg: trainer.bikeKg, cda: trainer.cda }, predictionInputs())
  return { rider, setW: ftp.ftpW, estimatedW, estimatedFrom: estimate?.from ?? null }
}

/** The rider's own numbers for their race line (Race predictions), over the model's. */
export const predictionInputs = (): PredictionInputs => settingsStore.getState().community.prediction

/**
 * This rider's numbers for the model: never sent anywhere. Null without a real FTP and weight: a line from the app's
 * defaults would be a guess the crew bets on.
 */
export async function myRiderModel(now = Date.now()): Promise<RiderModel | null> {
  return (await riderAt(now))?.rider ?? null
}

/** How far back past races are looked for. */
const PAST_RACES_MS = 3 * 365 * DAY

/** The rider's past races: found in their synced rides, and the ones they added in the crew race (settings). */
export async function myPastRaces(now = Date.now()): Promise<PastRace[]> {
  const activities = (await db().activities.where('startedAt').between(now - PAST_RACES_MS, now).toArray()).map((a) => ({
    id: a.id,
    startedAt: a.startedAt,
    group: activityGroup(a),
    indoor: isIndoorRide(a.sport, a.subSport),
    name: a.label ?? a.name,
    movingS: a.movingS,
    elapsedS: a.elapsedS ?? null,
    distanceM: a.distanceM,
    climbM: a.climbM ?? null,
  }))
  // a race bike imported into the history from its FIT file is a ride there, not an activity
  const found = findPastRaces([...activities, ...importedRidesForRaces(await importedRides(now), activities)])
  const added: PastRace[] = settingsStore.getState().community.pastRaces.map((r) => ({
    id: r.id,
    name: r.name,
    // noon UTC on its day: the same time on every device, wherever it is
    at: addedRaceAt(r.on),
    day: r.on,
    kind: r.kind,
    distanceM: r.distanceM,
    climbM: r.climbM,
    splitS: r.splitS,
    from: 'added',
  }))
  return mergePastRaces(found, added)
}

/** A short hash of every ride's id: a ride added, deleted or pulled from another device, wherever in the history, changes it. */
async function ridesFingerprint(): Promise<string> {
  const ids = (await db().rides.toCollection().primaryKeys()).map(String).sort()
  let h = 2166136261
  for (const id of ids) for (let i = 0; i <= id.length; i++) h = Math.imul(h ^ (i < id.length ? id.charCodeAt(i) : 124), 16777619)
  return `${ids.length}:${(h >>> 0).toString(36)}`
}

/**
 * What riderAt reads for a past race, as one string: every FTP and weight row (both tables are tiny, the threshold
 * heart rates in them too), the rides by their ids (the best efforts come from them), intervals.icu's eFTPs, the
 * outdoor rides that give an FTP of their own, and the bike, drag and tyres (the rider's own too).
 */
async function ridersInputs(): Promise<string> {
  const d = db()
  const [ftps, weights, rides, eftps, outdoors] = await Promise.all([
    d.ftpHistory.toArray(),
    d.profile.toArray(),
    ridesFingerprint(),
    d.activities.filter((a) => !!a.eftpW).toArray(),
    // the outdoor rides estimateAt reads (myOutdoorRides): what each says about FTP rides on these
    d.activities.filter((a) => isSyncedRide(a) && !a.indoor).toArray(),
  ])
  const { bikeKg, cda } = settingsStore.getState().trainer
  const own = predictionInputs()
  const byId = (x: readonly unknown[], y: readonly unknown[]) => String(x[0]).localeCompare(String(y[0]))
  return JSON.stringify([
    ftps.map((f) => [f.id, f.date, f.ftpW]),
    weights.map((w) => [w.id, w.from, w.weightKg ?? null, w.lthr ?? null, w.maxHr ?? null]),
    rides,
    eftps.map((a) => [a.id, a.startedAt, a.eftpW]).sort(byId),
    outdoors.map((a) => [a.id, a.startedAt, a.movingS, a.distanceM, a.climbM ?? null, a.avgHr ?? null, a.npW ?? null, a.avgW ?? null, a.sport, a.subSport ?? null]).sort(byId),
    bikeKg,
    cda,
    inputsKey(own),
  ])
}

/** The rides imported from FIT files in the three years past races are looked for, while the rides stay the same (whole rides are big to read every time). */
let imported: { key: string; rides: ImportedRide[] } = { key: '', rides: [] }

async function importedRides(now: number): Promise<ImportedRide[]> {
  const key = `${await ridesFingerprint()}|${dateKey(now)}`
  if (imported.key !== key) {
    const rows = await db().rides.where('startedAt').between(now - PAST_RACES_MS, now).toArray()
    const rides = rows
      .filter((r) => r.imported && !r.simulated && r.distanceM > 0)
      .map((r) => ({ id: r.id, name: r.name, startedAt: r.startedAt, movingS: r.movingS, elapsedS: r.elapsedS, distanceM: r.distanceM, elevationGainM: r.elevationGainM }))
    imported = { key, rides }
  }
  return imported.rides
}

/** The rider at each past race's time, while what that reads stays the same: the one costly part of tuning. */
let riders: { key: string; at: Map<number, RiderModel | null> } = { key: '', at: new Map() }

/** For tests: forget the riders worked out for past races, and what each race's line was last worked out from. */
export const forgetRidersAtRaces = () => {
  riders = { key: '', at: new Map() }
  imported = { key: '', rides: [] }
  workedOut.clear()
}

/**
 * How this rider's past races tune their line (factor 1 with none that count). The races and their fingerprint are
 * read fresh every time, so every device works them out from what it holds now; only the rider at each race's time is
 * kept, while their FTPs, weights, rides, bike and drag stay as they were.
 */
export async function myTuning(now = Date.now()): Promise<Tuning> {
  const races = await myPastRaces(now)
  const key = await ridersInputs()
  if (riders.key !== key) riders = { key, at: new Map() }
  for (const r of races) if (!riders.at.has(r.at)) riders.at.set(r.at, (await riderAt(r.at, true, r))?.rider ?? null)
  const inputs = predictionInputs()
  const at = (when: number) => riders.at.get(when) ?? null
  const ride = { pacing: inputs.pacing, draft: draftFor(inputs) }
  const tuning = tuneFromRaces(races, at, now, new Set(settingsStore.getState().community.pastRacesOff), ride)
  return withFits(tuning, at, (kind, others) => effortFor(kind, inputs, others), ride)
}

const routes = new Map<string, Route>()
/** The race's bike course as a Route (cached per race and change). */
export function bikeRoute(race: CrewRace): Route | null {
  if (!race.bikeCourse) return null
  const key = `${race.id}|${race.updatedAt}|bike`
  let r = routes.get(key)
  if (!r) {
    r = courseRoute(race.bikeCourse, `crew-race-${race.id}-bike`)
    routes.set(key, r)
  }
  return r
}

/** The race's swim course as a Route (cached per race and change): no heights, just where it goes. */
export function swimRoute(race: CrewRace): Route | null {
  if (!race.swimCourse) return null
  const key = `${race.id}|${race.updatedAt}|swim`
  let r = routes.get(key)
  if (!r) {
    r = courseRoute(race.swimCourse, `crew-race-${race.id}-swim`)
    routes.set(key, r)
  }
  return r
}

export function runRoute(race: CrewRace): Route | null {
  if (!race.runCourse) return null
  const key = `${race.id}|${race.updatedAt}|run`
  let r = routes.get(key)
  if (!r) {
    r = courseRoute(race.runCourse, `crew-race-${race.id}-run`)
    routes.set(key, r)
  }
  return r
}

/** This rider's prediction on a race, as the line and their pacing plan take it. */
export interface MyPrediction {
  /** At the effort the line is ridden at: the split, the power and the timeline. */
  prediction: Prediction
  /** The model's split at the usual effort, s. */
  modelS: number
  sigmaS: number
  tuning: Tuning
  /** The FTP set in CrankHog, what their power shows (and where from), what the model would ride with, and what it rode with (the rider's own when they gave one), W. */
  ftp: { setW: number; estimatedW: number | null; estimatedFrom: EstimateFrom | null; autoW: number; usedW: number }
  /** The effort the line is ridden at and the usual one for this race, as shares of FTP, and where it came from: the rider's own, their races', or the usual. */
  effort: {
    /** The share of FTP the line's ride takes (at race pace, the power that pace takes). */
    share: number
    /** The share the model rides it at (the same unless the line is at race pace). */
    modelShare: number
    usual: number
    /** The rider's own; their races of this kind (`races`, how many); the usual, moved by their races of other kinds; or the usual. */
    from: 'own' | 'races' | 'others' | 'usual'
    races: number
  }
  /** Everything else the model rode with, and what it would have without the rider's own numbers. */
  rider: { weightKg: number; autoWeightKg: number; bikeKg: number; autoBikeKg: number; cda: number; autoCda: number; crr: number; autoCrr: number }
  /** The line ridden at the rider's own past race pace by grade (pace.ts): whether they chose it, and what it says. */
  pace: MyPace
  /** The working, for showing the rider the equations with their numbers in. */
  math: {
    /** The kind of race's two numbers in the effort equation (predict.ts `RACE_EFFORT`). */
    k: number
    after: number
    /** How much of the air's drag drafting saves, and what it would be without the rider's own. */
    draft: number
    autoDraft: number
    /** Drafting can't change this race (a triathlon). */
    noDraft: boolean
    /** The split, h. */
    hours: number
    /** The usual effort for a race that long, as a share of FTP. */
    usual: number
    /** How the effort was set (predict.ts `Effort`). */
    effort: Effort
    prior: number
    /** Air density on the course, kg/m³, and the drivetrain's efficiency. */
    rho: number
    eta: number
    overhead: number
  }
}


/** The most a past race's stops can add to its pace's time: a split is taken from start to finish only up to a quarter over its moving time. */
const STOPS_MAX = 0.25

/** The past race pace by grade for a coming race, for Race predictions → Advanced. */
export interface MyPace {
  /** The rider chose to ride their line at it. */
  chosen: boolean
  /** The model's split, ridden at the effort as usual, s. */
  modelSeconds: number
  /** What the rider's past races with a ride summary say, or null with none. */
  result: {
    /** The split at their race pace, their races' stops on top, s. */
    seconds: number
    /** Of it, the moving time, s, and the stops as a share of it: what their races took over the time they were moving. */
    movingS: number
    stops: number
    /** The split the line rides on: `seconds` held within PACE_TRUST of the model's, s. */
    usedS: number
    /** The share of the course on grades the rider's races rode (the rest extrapolated). */
    coverage: number
    pieces: PacedPiece[]
    curve: PaceCurve
    /** Each race's own curve (for the chart's faint lines), by race id. */
    perRace: { id: string; curve: PaceCurve }[]
    /** The past races it came from. */
    from: string[]
    /** It's the one race the rider picked, rather than all of them. */
    picked: boolean
    /** Within PACE_TRUST of the model's split: one further off (a ride misread, say) is held at its edge (`usedS`). */
    trusted: boolean
    /** The power the model says they'd hold here over the power those races took (`targetW` ÷ `sourceW`): fitter, heavier or another kind of race since, the pace moves with it. */
    scale: number
    sourceW: number
    targetW: number
  } | null
  /** Each past race with a summary timed from the others' pace on its own grades, against its real moving time, s. */
  fits: { id: string; realS: number; fromOthersS: number | null }[]
}

/**
 * The coming race at the rider's own past race pace by grade: their counted races with a ride summary, those of this
 * race's kind if any (as they rode them), else all of them with the power scaled to what the model says they'd hold
 * here (`scale`); `faster` from the rider's knob. Each race is also timed from the others, so they see how close it
 * comes.
 */
async function myPace(race: CrewRace, profile: readonly ProfilePoint[], tuning: Tuning, bike: BikeParams, modelSeconds: number, targetW: number, inputs: PredictionInputs): Promise<MyPace> {
  const counted = tuning.races.filter((r) => r.notCounted === null && r.weight !== null)
  const kept = await savedPaces(counted.map((r) => r.id))
  const withRide = counted.filter((r) => kept.has(r.id))
  // one race the rider picked (while its ride is read and it counts), or all of them
  const picked = inputs.paceFrom ? withRide.filter((r) => r.id === inputs.paceFrom) : []
  const same = withRide.filter((r) => r.kind === race.kind)
  const use = picked.length ? picked : same.length ? same : withRide
  const sources: PaceSource[] = use.map((r) => ({ id: r.id, profile: kept.get(r.id)!, weight: r.weight! }))
  const sourceW = use.reduce((t, r) => t + r.weight! * (r.powerW ?? 0), 0) / Math.max(1e-9, use.reduce((t, r) => t + r.weight!, 0))
  // the power the model says they'd hold here over the power those races took: fitter or heavier since, or another
  // kind of race, the pace moves with it
  const scale = sourceW > 0 && targetW > 0 ? targetW / sourceW : 1
  const opts = { pacing: inputs.pacing, scale, faster: inputs.pacePct / 100 }
  const curve = sources.length ? buildPaceCurve(sources, bike, opts) : null
  const run = curve ? predictFromPace(profile, curve) : null
  // the stops their races made (aid stations, special needs, a flat), which a pace by grade leaves out: each race's
  // split over the time it was moving, on top
  const weight = use.reduce((t, r) => t + r.weight!, 0)
  const stops = weight > 0 ? use.reduce((t, r) => t + r.weight! * Math.min(STOPS_MAX, Math.max(0, r.splitS / kept.get(r.id)!.movingS - 1)), 0) / weight : 0
  const seconds = run ? run.seconds * (1 + stops) : 0
  const lo = modelSeconds * PACE_TRUST.min
  const hi = modelSeconds * PACE_TRUST.max
  const fits = withRide.map((r) => {
    const others = withRide.filter((o) => o.id !== r.id)
    const c = others.length ? buildPaceCurve(others.map((o) => ({ id: o.id, profile: kept.get(o.id)!, weight: o.weight! })), bike, { pacing: inputs.pacing, faster: inputs.pacePct / 100 }) : null
    const p = kept.get(r.id)!
    return { id: r.id, realS: p.movingS, fromOthersS: c ? movingTimeFromPace(p, c) : null }
  })
  return {
    chosen: inputs.basis === 'pace',
    modelSeconds,
    result:
      curve && run
        ? {
            seconds,
            movingS: run.seconds,
            stops,
            usedS: Math.min(hi, Math.max(lo, seconds)),
            coverage: run.coverage,
            pieces: run.pieces,
            curve,
            perRace: sources.flatMap((src) => {
              const c = buildPaceCurve([src], bike, opts)
              return c ? [{ id: src.id, curve: c }] : []
            }),
            from: sources.map((x) => x.id),
            picked: picked.length > 0,
            trusted: seconds >= lo && seconds <= hi,
            scale,
            sourceW,
            targetW,
          }
        : null,
    fits,
  }
}

/**
 * A split of `seconds` on the course, `movingS` of it moving, with the power and pacing plan that much moving takes
 * (nothing more for turnarounds and stops: the seconds over it are those), the model's timeline stretched to it.
 */
function atPace(profile: readonly ProfilePoint[], rider: RiderModel, setup: Parameters<typeof predictSplit>[2], byModel: Prediction, seconds: number, movingS: number): Prediction {
  const w = powerForSplit(profile, rider, setup, movingS, 0)
  const p = (w !== null ? predictSplit(profile, rider, setup, { share: w / rider.ftpW }) : null) ?? byModel
  const k = seconds / p.seconds
  return { ...p, seconds, speedMps: p.speedMps / k, timeline: p.timeline.map((x) => ({ distM: x.distM, s: Math.round(x.s * k * 10) / 10 })) }
}

/**
 * A short fingerprint of the ride summaries a pace-based line rides on (those of the races that count), by what's in
 * them (the same ride read on two Macs signs the same): a race's ride read sets the line again. And how many summaries
 * this device holds for any of the rider's past races, counting or not, so a race turned off never looks like one
 * that hasn't synced (`pacesHeld`).
 */
export async function paceSignature(tuning: Tuning): Promise<{ sig: string; count: number }> {
  const all = await savedPaces(tuning.races.map((r) => r.id))
  const counts = new Set(tuning.races.filter((r) => r.notCounted === null).map((r) => r.id))
  return {
    sig: [...all]
      .filter(([id]) => counts.has(id))
      .map(([id, p]) => `${id}@${paceHash(p)}`)
      .sort()
      .join(','),
    count: all.size,
  }
}

/**
 * This rider's prediction on the race's bike course, at the effort their past races show (worked out here unless
 * given) or the one they set, with the numbers they gave over the model's, and its spread; or, when they chose it and
 * their past races have ride summaries, at their own past race pace by grade (`myPace`). Null without a course.
 */
export async function myPrediction(race: CrewRace, now = Date.now(), tuned?: Tuning): Promise<MyPrediction | null> {
  const route = bikeRoute(race)
  if (!route) return null
  const me = await riderAt(now)
  if (!me) return null
  const inputs = predictionInputs()
  const rider = withRaceDay(me.rider, inputs)
  const setup = { kind: race.kind, bunch: race.bunch, tempC: race.info.weather?.highC ?? null, pacing: inputs.pacing, draft: draftFor(inputs) }
  const usual = predictSplit(route.profile, rider, setup)
  if (!usual) return null
  const tuning = tuned ?? (await myTuning(now))
  const effort = effortFor(race.kind, inputs, tuning)
  const byModel = predictSplit(route.profile, rider, setup, effort) ?? usual
  const pieces = coursePieces(route.profile)
  const length = pieces.reduce((t, x) => t + x.lengthM, 0)
  const bike = raceBike(rider, setup, length > 0 ? pieces.reduce((t, x) => t + x.eleM * x.lengthM, 0) / length : 0)
  const pace = await myPace(race, route.profile, tuning, bike, byModel.seconds, rider.ftpW * effortShare(race.kind, byModel.seconds, effort), inputs)
  // at their past race pace (held within a fifth faster or a quarter slower than the model's): its split, with the
  // power and pacing plan of that much moving, its timeline stretched to it
  const prediction = pace.chosen && pace.result ? atPace(route.profile, rider, setup, byModel, pace.result.usedS, pace.result.usedS / (1 + pace.result.stops)) : byModel
  const ftps = await ftpHistory()
  const lastFtp = [...ftps].reverse().find((f) => f.date <= now)
  const ftpAgeWeeks = lastFtp ? (now - lastFtp.date) / (7 * DAY) : 99
  const sigmaS = predictionSpread(prediction.seconds, { weeksOut: weeksOut(dateKey(now), race.raceOn), ftpAgeWeeks, kind: race.kind, bunch: race.bunch, tunedBy: tuning.count })
  const trainer = settingsStore.getState().trainer
  const auto: RiderModel = { ftpW: me.rider.ftpW, weightKg: me.rider.weightKg, bikeKg: trainer.bikeKg, cda: trainer.cda }
  return {
    pace,
    prediction,
    modelS: usual.seconds,
    sigmaS,
    tuning,
    ftp: { setW: me.setW, estimatedW: me.estimatedW, estimatedFrom: me.estimatedFrom, autoW: me.rider.ftpW, usedW: rider.ftpW },
    effort: {
      share: prediction.avgPowerW / rider.ftpW,
      modelShare: byModel.avgPowerW / rider.ftpW,
      usual: usual.avgPowerW / rider.ftpW,
      from: 'share' in effort ? 'own' : 'races' in effort ? 'races' : tuning.count > 0 ? 'others' : 'usual',
      races: tuning.races.filter((r) => r.kind === race.kind && r.notCounted === null).length,
    },
    rider: {
      weightKg: rider.weightKg,
      autoWeightKg: me.rider.weightKg,
      bikeKg: rider.bikeKg,
      autoBikeKg: trainer.bikeKg,
      cda: raceCda(rider, race.kind),
      autoCda: raceCda(auto, race.kind),
      crr: raceCrr(rider, race.kind),
      autoCrr: raceCrr(auto, race.kind),
    },
    math: {
      ...RACE_EFFORT[race.kind],
      draft: raceDraft(setup),
      autoDraft: raceDraft({ ...setup, draft: undefined }),
      noDraft: isTriathlon(race.kind),
      hours: prediction.seconds / 3600,
      usual: raceIntensity(race.kind, prediction.seconds),
      effort,
      prior: RACE_PRIOR,
      rho: bike.airDensity,
      eta: bike.drivetrainEff,
      overhead: COURSE_OVERHEAD,
    },
  }
}

/**
 * The line each of `weeks` would have had with what's known now: the rider as they were that Monday (FTP, weight and
 * best efforts then), at the effort the line is ridden at now, on the race's course. Null for a week they can't be
 * ridden for (no FTP then). `reachBack` takes their first FTP and weight back to a week before them (a retune: weeks
 * they had a line, so a CrankHog FTP); without it such a week stays null (the weeks before they joined: no training to
 * show).
 */
export async function rebuiltHistory(race: CrewRace, weeks: readonly { week: string }[], tuning: Tuning, reachBack = true, scale = 1): Promise<Record<string, number | null>> {
  const route = bikeRoute(race)
  const inputs = predictionInputs()
  const effort = effortFor(race.kind, inputs, tuning)
  const out: Record<string, number | null> = {}
  for (const { week } of weeks) {
    const me = route ? await riderAt(dateKeyToMs(week) + 12 * 3_600_000, reachBack) : null
    const p = me && route ? predictSplit(route.profile, me.rider, { kind: race.kind, bunch: race.bunch, tempC: race.info.weather?.highC ?? null, pacing: inputs.pacing, draft: draftFor(inputs) }, effort) : null
    out[week] = p ? Math.round(p.seconds * scale) : null
  }
  return out
}

/**
 * The card with the chart's weeks before its first line filled in, when they're due (`earlierWeeks`): a rider who
 * joined late, or a card from before this, still shows how their training moved the line.
 */
async function fillEarlierWeeks(race: CrewRace, card: RaceCard, tuning: Tuning, today: string, scale = 1): Promise<RaceCard> {
  const due = earlierWeeks(card, race.raceOn, today)
  if (!due) return card
  const history = await rebuiltHistory(race, due.weeks.map((week) => ({ week })), tuning, false, scale)
  return withEarlierWeeks(card, history, due.from)
}

/** Whether this device can give the coach's take: AI set up and the coach on. */
async function canTake(): Promise<boolean> {
  return settingsStore.getState().coach.enabled && (await aiReady())
}

/**
 * Whether a coach's note is fit for crew-mates who aren't friends: no figures at all (no watts, kilos, FTP, dates or
 * times), whatever the prompt said, and no listed word.
 */
export function noteFit(note: string | null): note is string {
  return !!note && !/\d/.test(note) && !hasBlockedWords(note)
}

/** When each race's take last failed: tried again a day later, not every sync. */
const takeFailedAt = new Map<string, number>()
/** This week's take for each race: one AI call a week, whatever happens to the card it went on. */
const takes = new Map<string, CoachTake>()

/** The coach's take on the line (AI), or null without AI or when it fails. The rider's name never goes. */
async function coachTake(race: CrewRace, model: { seconds: number; sigmaS: number; tunedBy: number }, now: number): Promise<CoachTake | null> {
  const prefs = settingsStore.getState()
  if (!(await canTake())) return null
  const had = takes.get(race.id)
  // (a new coach chosen since gets their own say)
  if (had && sameWeek(had.at, now) && (!had.note || had.coachId === prefs.coach.personaId)) return had
  if (now - (takeFailedAt.get(race.id) ?? -Infinity) < DAY) return null
  const failed = (): null => (takeFailedAt.set(race.id, now), null)
  const route = bikeRoute(race)
  const h = (s: number) => {
    const m = Math.round(s / 60)
    return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
  }
  const input = [
    coachVoiceForFriends(),
    `The race: ${RACE_KIND_LABEL[race.kind]}, on ${race.raceOn} (${daysOut(dateKey(now), race.raceOn)} days away)${race.bunch ? ', ridden in a bunch' : ''}.`,
    route ? `The bike course: ${(route.distanceM / 1000).toFixed(1)} km with ${Math.round(route.elevationGainM)} m of climbing.` : '',
    race.info.weather?.highC != null ? `Usual high: ${race.info.weather.highC} °C.` : '',
    `CrankHog's model predicts a bike split of ${h(model.seconds)}, give or take ${Math.round(model.sigmaS / 60)} minutes${model.tunedBy ? `, tuned by ${model.tunedBy} past race${model.tunedBy === 1 ? '' : 's'} of the rider's own` : ''}.`,
    '',
    'The rider’s training:',
    await coachContext(now, undefined, 6000, { gym: false }),
  ]
    .filter(Boolean)
    .join('\n')
  try {
    const r = await bridge().invoke('ai.structured', { purpose: 'race-odds', input: input.slice(0, 38_000) })
    const parsed = r.ok ? RaceOddsSchema.safeParse(r.value) : null
    if (!parsed?.success) return failed()
    const bounded = boundTake(parsed.data)
    const tidy = cleanShoutOut(parsed.data.note)
    const note = noteFit(tidy) ? clipNote(tidy, NOTE_MAX) : null
    const take: CoachTake = { ...bounded, note, coachName: note ? coachPack(prefs.coach.personaId).meta.name : null, coachId: note ? prefs.coach.personaId : null, at: now }
    takes.set(race.id, take)
    return take
  } catch {
    return failed()
  }
}

/** Whether a fresh card says anything the one up doesn't. */
const changed = (a: RaceCard | null, b: RaceCard) =>
  !a ||
  (a.fed ?? null) !== (b.fed ?? null) ||
  a.line?.centerS !== b.line?.centerS ||
  a.line?.sigmaS !== b.line?.sigmaS ||
  a.line?.note !== b.line?.note ||
  a.status !== b.status ||
  a.weeks.length !== b.weeks.length ||
  (a.tuned ?? null) !== (b.tuned ?? null) ||
  (a.filledFrom ?? null) !== (b.filledFrom ?? null) ||
  b.at - a.at > DAY

/** A short fingerprint of a whole course: any change to any point changes it. */
function courseHash(pts: readonly (number | null)[]): string {
  let h = 2166136261
  for (const p of pts) {
    const s = String(p)
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    h = Math.imul(h ^ 44, 16777619)
  }
  return (h >>> 0).toString(36)
}

/**
 * What a rider's line is set against: the parts of the race the prediction rides on, as the database counts them
 * (day, kind, bunch, the bike course's points), and when it last saw one change (`basisAt`, which makes older lines
 * stale). Changing any sets a fresh line at once; the heat moves the model but waits for Monday, as the database does.
 */
export const raceBasis = (race: CrewRace): string =>
  [race.kind, race.bunch ? 'bunch' : 'alone', race.raceOn, race.bikeCourse ? `${race.bikeCourse.pts.length}:${courseHash(race.bikeCourse.pts)}` : 'none', race.basisAt ?? ''].join('|')

/**
 * A fingerprint of what this device would work the rider's line for `race` out from now (card.ts `fed`), besides the race and the
 * past races and numbers that tune it: their real rides of the 90 days the FTP estimate reads, in CrankHog (never a
 * simulated one) and synced from intervals.icu, outdoors or on another app's trainer (how many, the newest, their power
 * and the latest eFTP); the whole FTP history; the weight and heart rates now, and the first weight; the bike and drag;
 * the race-day heat; and the UTC day, so what time changes (power leaving the 90 days, the race coming closer) is
 * worked out once a day. All of it syncs, so every device of the rider's makes the same one from the same data. Only
 * the hash goes up, with a move of the line.
 */
export async function lineFeed(race: CrewRace, now = Date.now()): Promise<string> {
  const d = db()
  const from = now - 91 * DAY
  const [rides, others, ftps, profile, first] = await Promise.all([
    d.rides.where('startedAt').between(from, now, true, true).filter((r) => !r.simulated).toArray(),
    d.activities.where('startedAt').between(from, now, true, true).filter((a) => activityGroup(a) === 'ride').toArray(),
    ftpHistory(),
    currentProfile(now),
    d.profile.orderBy('from').first(),
  ])
  const newest = (xs: readonly { startedAt: number }[]) => xs.reduce((m, x) => Math.max(m, x.startedAt), -Infinity)
  const eftp = others.filter((a) => a.eftpW).sort((x, y) => y.startedAt - x.startedAt)[0]?.eftpW ?? null
  // the profile's numbers in a fixed order (a copy synced from another device can hold its keys in another), never
  // its id or when it was set, which differ by device and by edit
  const weighed = profile ? Object.entries(profile).filter(([k]) => k !== 'id' && k !== 'from').sort(([a], [b]) => a.localeCompare(b)) : null
  const { bikeKg, cda } = settingsStore.getState().trainer
  return fnv1a32(
    JSON.stringify([
      new Date(now).toISOString().slice(0, 10),
      rides.length,
      newest(rides),
      others.length,
      newest(others),
      others.reduce((t, a) => t + Math.round(a.npW ?? a.avgW ?? 0), 0),
      eftp,
      ftps.map((f) => [f.date, f.ftpW]),
      weighed,
      first?.weightKg ?? null,
      bikeKg,
      cda,
      race.info.weather?.highC ?? null,
    ]),
  )
}

/**
 * What each race's line was last worked out from on this device without moving (a change of less than 10 s, or no
 * prediction): the card keeps its old `fed` then, so a crew-mate never sees something changed with no move, and this
 * keeps the next sync from working it out again for nothing.
 */
const workedOut = new Map<string, string>()

/**
 * Works out this rider's card for one race and puts it up when it changed. The line is set afresh on Mondays (with the
 * coach's take, when they have AI; a device without AI keeps the last take, and one with AI can still give this week's
 * later in the week) and when the race changes, and follows the model whenever what it's worked out from changes (a
 * ride, the FTP, the weight: `lineFeed`, `followDue`), with the week's take and no new one. Nothing goes up once the
 * race has started: the field is set and bets stand on it.
 */
export async function publishRaceCard(race: CrewRace, mine: RaceEntry, now = Date.now()): Promise<RaceCard | null> {
  if (now >= race.startsAt) return mine.card
  // a card a newer version of the app set (another of the rider's devices, updated first) is that version's to move
  if ((mine.card?.model ?? 1) > LINE_MODEL) return mine.card
  const today = dateKey(now)
  const pmc = await pmcSeries(60).catch(() => [])
  const status = trainingStatus(pmc, daysOut(today, race.raceOn))
  const basis = raceBasis(race)
  // the past races setting the line's effort and the rider's own numbers: when they change, the line is set again at
  // once, at any distance (retune_race_line)
  const tuning = await myTuning(now)
  const inputs = predictionInputs()
  // at their past race pace, the ride summaries it rides on are part of what sets it
  const paces = inputs.basis === 'pace' ? await paceSignature(tuning) : null
  const base = tuningKey(tuning, inputsKey(inputs))
  // a line on race pace set from more summaries than this device has yet, all else the same (they haven't synced
  // here), is that device's to move for now
  if (pacesHeld(mine.card, paces ? { base, paces: paces.count } : null, now)) return mine.card
  const tuned = tuningKey(tuning, `${inputsKey(inputs)}${paces?.sig ? `#${paces.sig}` : ''}`)
  const retune = retuneDue(mine.card, basis, tuned)
  const retake = mine.shares && takeDue(mine.card, now) && mine.card?.basis === basis && (await canTake())
  // the chart's weeks before the first line, ridden again once (a late joiner's training before they joined counts too);
  // at past race pace, the model's weeks scaled as its line is
  let scale = 1
  const filled = (c: RaceCard) => fillEarlierWeeks(race, c, tuning, today, scale)
  // anything the line is worked out from changed (a ride, the FTP, the weight): the line follows it
  const fed = await lineFeed(race, now)
  const due = !mine.card?.line || retake || retune || lineDue(mine.card, now, basis)
  // whatever `due` says: a retake whose coach doesn't answer (no AI after all, a take that failed and waits a day)
  // isn't one, and the change still moves the line
  const follow = followDue(mine.card, fed, now) && workedOut.get(race.id) !== fed
  let card: RaceCard
  if (!due && !follow) {
    card = await filled({ ...mine.card!, at: now, status })
  } else {
    workedOut.delete(race.id)
    const model = await myPrediction(race, now, tuning)
    if (model?.pace.chosen && model.pace.result) scale = model.prediction.seconds / model.pace.modelSeconds
    const seconds = model ? { seconds: model.prediction.seconds, sigmaS: model.sigmaS } : null
    // the coach looks when the line is set afresh, never for a ride's move: that keeps the week's take
    const coach = due && model && seconds && mine.shares ? await coachTake(race, { ...seconds, tunedBy: model.tuning.count }, now) : null
    const at: Parameters<typeof nextRaceCard>[4] = {
      today,
      now,
      basis,
      retake,
      last: mine.lastLine,
      tuned,
      noShift: !inputs.coachMoves,
      follow,
      fed,
      ...(paces?.count ? { paces: paces.count, tunedBase: base } : {}),
    }
    if (retune && seconds) {
      // the weeks before it recalculated as well, so the chart shows the training, not the correction
      const history = await rebuiltHistory(race, mine.card?.weeks ?? [], tuning, true, scale)
      const fresh = await filled(nextRaceCard(mine.card, seconds, status, coach, { ...at, retune: true, history }))
      try {
        await community.retuneRaceLine(race.id, fresh, mine.shares)
        return fresh
      } catch {
        // a database without retune_race_line yet: this week's band, keeping the old fingerprint so it's tried again
        at.tuned = mine.card?.tuned ?? undefined
      }
    }
    card = await filled(nextRaceCard(mine.card, seconds, status, coach, at))
    // worked out with no move: the card keeps what it was set from, and this device remembers it did the sum
    if (follow && card.fed !== fed) workedOut.set(race.id, fed)
    if (changed(mine.card, card)) {
      try {
        await community.saveRaceCard(race.id, card, mine.shares)
      } catch (e) {
        // a week's move the database says came too soon (this device's clock ahead of it): the in-week band instead
        if (!/tenth at most|spread moves/.test(e instanceof Error ? e.message : String(e))) throw e
        card = await filled(nextRaceCard(mine.card, seconds, status, coach, { ...at, tight: true }))
        if (changed(mine.card, card)) await community.saveRaceCard(race.id, card, mine.shares)
      }
    }
    return card
  }
  if (changed(mine.card, card)) await community.saveRaceCard(race.id, card, mine.shares)
  return card
}

/** Puts the race on this rider's calendar (an A race unless they've marked it otherwise), or moves it with the race. */
export async function keepRaceOnCalendar(race: CrewRace, priority?: DayMark['priority']): Promise<void> {
  const id = raceMarkId(race.id)
  const had = await db().dayMarks.get(id)
  const mark: DayMark = { id, date: race.raceOn, kind: 'event', name: race.name, priority: priority ?? had?.priority ?? 'A' }
  if (had && had.date === mark.date && had.name === mark.name && had.priority === mark.priority) return
  await restoreMark(mark)
}

/** How long before a race's ride that can't be had (intervals.icu refusing it, no heights, too big) is asked for again. */
const PACE_REFUSED_WAIT_MS = 7 * DAY
/** How long before a race's ride that failed some other way (the key refused, intervals.icu failing on it, too slow) is asked for again. */
const PACE_FAILED_WAIT_MS = 6 * 3_600_000
/** When a race's ride can be asked for again, ms (kv, a persisted key). */
const paceTriedKey = (raceId: string) => `crewRace.paceTried.${raceId}`

/**
 * Reads the rides of the rider's found past races that haven't been read (their line rides on their past race pace by
 * default), in the Mac app, which keeps the intervals.icu key. One that can't be had (intervals.icu refusing it, no
 * heights, a file too big or that doesn't match the race) is left a week before it's asked for again, one that failed
 * otherwise (the key refused, intervals.icu failing on that ride, a download too slow) six hours, and the round goes on
 * to the next; a hiccup (the network down, intervals.icu asking CrankHog to slow down) stops the round, and the rest
 * are asked for next sync. Returns how many were read.
 */
export async function readRacePaces(now = Date.now()): Promise<number> {
  const off = new Set(settingsStore.getState().community.pastRacesOff)
  const races = (await myPastRaces(now)).filter((r) => r.from === 'found' && !off.has(r.id))
  const kept = await savedPaces(races.map((r) => r.id))
  let read = 0
  for (const r of races) {
    if (kept.has(r.id)) continue
    // the web and iPhone apps can't fetch intervals.icu's files (that's the Mac's main process), but Garmin's are in the
    // rider's own account: those they read themselves
    if (__CRANKHOG_WEB__ && (await paceFrom(r)).kind !== 'garmin') continue
    const again = (await db().kv.get(paceTriedKey(r.id)))?.value
    if (typeof again === 'number' && now < again) continue
    try {
      await fetchRacePace(r, now)
      read++
    } catch (e) {
      if (e instanceof PaceHiccup) break
      await db().kv.put({ key: paceTriedKey(r.id), value: now + (e instanceof PaceRefused ? PACE_REFUSED_WAIT_MS : PACE_FAILED_WAIT_MS) })
    }
  }
  return read
}

/** After each sync: every crew race this rider is in gets their fresh card, and stays on their calendar. */
export async function publishCrewRaces(me: string, crewIds: readonly string[], now = Date.now()): Promise<void> {
  // a line on past race pace (the default) first reads any race ride not read yet. A pass that read one puts up no
  // line: its summaries reach the account first (the write sets off another pass, after this one), so no device sets
  // a line from summaries the others don't have yet
  const read = crewIds.length > 0 && predictionInputs().basis === 'pace' ? await readRacePaces(now).catch(() => 0) : 0
  const inRaces = new Set<string>()
  let heardAll = true
  for (const crewId of crewIds) {
    try {
      const race = await community.crewRace(crewId)
      if (!race) continue
      const entries = await community.raceEntries(race.id)
      const mine = entries.find((e) => e.userId === me)
      if (!mine) continue
      inRaces.add(raceMarkId(race.id))
      await keepRaceOnCalendar(race)
      // a week after the race the card has nothing more to say
      if (now > race.startsAt + 7 * DAY) continue
      // a card the database won't take this time (a line held while bets name the rider, say) tries again next sync,
      // and never keeps the calendar from being tidied
      if (read === 0) await publishRaceCard(race, mine, now).catch(() => undefined)
    } catch {
      // one crew's race failing (an older database, say) leaves the others, and every calendar mark as it is
      heardAll = false
    }
  }
  // a race cleared, left elsewhere or in a crew this rider left comes off the calendar, once every crew answered
  if (!heardAll) return
  const today = dateKey(now)
  const gone = (await db().dayMarks.toArray()).filter((m) => isCrewRaceMark(m) && !inRaces.has(m.id) && m.date >= today)
  if (gone.length > 0) await removeMarks(gone.map((m) => m.id))
}
