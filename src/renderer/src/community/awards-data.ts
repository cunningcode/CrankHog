// Gathers what the trophy case and the profile card are worked out from: the
// rider's whole History on this device (rides, other sports, FTP, journeys,
// the calendar), plus the counts only the cloud knows (kudos, recruits, duels
// won, climbs held). The work itself is pure (core/awards, core/community/profile-card).
import { earnedAwards, evaluateAwards, newlySeen, type AwardInput, type AwardJourney, type AwardRide, type AwardSocial, type AwardStatus } from '@core/awards/evaluate'
import type { JourneyCourse } from '@core/journeys/course'
import type { Journey } from '@core/journeys/progress'
import { countdown } from '@core/home/countdown'
import { buildProfileCard, YEAR_DAYS, type PassportEntry, type ProfileCard } from '@core/community/profile-card'
import { difficulty } from '@core/progression/difficulty'
import { levelsOn } from '@core/progression/progression'
import { workoutLevels } from '@core/progression/workout-levels'
import type { RideSummary } from '@core/ride/types'
import { activityGroup } from '@core/sport/group'
import type { Workout } from '@core/workout/model'
import { completions, dateKey } from '@core/workout/schedule'
import { coachPackOrNull } from '../coach/custom'
import { currentProfile, ftpHistory } from '../db/athlete-repo'
import { db } from '../db/db'
import { pmcSeries } from '../db/fitness'
import { progressionData } from '../db/progression'
import { CATALOGUE, loadCourse } from '../journeys/catalogue'
import { upcomingEvents } from '../plan/day-marks-repo'
import { patchSettings, settingsStore } from '../stores/settings'
import { loadWrapped, wrappedYear } from './wrapped-data'
import { sharesSynced } from '@core/community/activity'
import { garminDataLine } from '@core/sport/garmin-activity'
import { community } from './client'

const DAY = 86_400_000
/** Minutes east of UTC on this device at t: DST as it was then, not as it is today. */
const offsetAt = (t: number) => -new Date(t).getTimezoneOffset()

const courses = new Map<string, Promise<JourneyCourse | null>>()
/** A built-in journey's course (cached); null for an imported route or one this version doesn't have. */
function course(id: string): Promise<JourneyCourse | null> {
  if (id.startsWith('route:') || !CATALOGUE.some((c) => c.id === id)) return Promise.resolve(null)
  let c = courses.get(id)
  if (!c) {
    c = loadCourse(id).catch(() => null)
    courses.set(id, c)
  }
  return c
}

/** The milestones a journey has passed, each dated by the ride that reached it. */
async function journeyStamps(j: Journey): Promise<AwardJourney['stamps']> {
  const c = await course(j.courseId)
  if (!c) return []
  const rides = [...j.rides].sort((a, b) => a.at - b.at)
  return c.milestones
    .filter((m) => (m.kind === 'place' || m.kind === 'summit' || m.kind === 'border') && m.atM <= j.progressM)
    .map((m) => ({ key: `${m.kind}:${m.name}`, summit: m.kind === 'summit', at: rides.find((r) => r.toM >= m.atM)?.at ?? j.updatedAt }))
}

/** Workout rides the rider's levels rated too hard for now (at the time), finished anyway. */
async function tooHardRides(rides: readonly RideSummary[]): Promise<Set<string>> {
  const workouts = rides.filter((r) => r.workoutJson && r.athlete?.ftpW)
  if (workouts.length === 0) return new Set()
  const { state } = await progressionData()
  const out = new Set<string>()
  for (const r of workouts) {
    try {
      const w = JSON.parse(r.workoutJson!) as Workout
      const wl = workoutLevels(w, r.athlete.ftpW)
      if (!wl.primary) continue
      const before = levelsOn(state, dateKey(r.startedAt - DAY))
      if (difficulty(wl.primary, wl.levels[wl.primary], before) === 'notRecommended') out.add(r.id)
    } catch {
      // an old or odd workout copy: it just doesn't count
    }
  }
  return out
}

function awardRide(r: RideSummary, tooHard: Set<string>): AwardRide {
  return {
    id: r.id,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    movingS: r.movingS,
    distanceM: r.distanceM,
    climbM: r.elevationGainM,
    kj: r.kj,
    tss: r.tss,
    kind: r.kind,
    mmp: r.mmp ?? [],
    vi: r.vi,
    decouplingPct: r.decouplingPct,
    avgCadence: r.avgCadence,
    utcOffsetMin: offsetAt(r.startedAt),
    ...(r.extras ? { extras: r.extras } : {}),
    ...(tooHard.has(r.id) ? { tooHard: true } : {}),
  }
}

/**
 * The trophy case's inputs, from this device and (when given) the cloud's counts. `garmin: false` leaves Garmin
 * Connect's activities out (the card friends see, with Activities from Garmin off).
 */
export async function awardInput(social: AwardSocial | null, now = Date.now(), opts: { garmin?: boolean } = {}): Promise<AwardInput> {
  const d = db()
  const [all, ftp, profile, others, journeys, schedule] = await Promise.all([
    d.rides.toArray(),
    ftpHistory(),
    currentProfile(),
    d.activities.toArray(),
    d.journeys.toArray(),
    d.schedule.where('date').below(dateKey(now)).toArray(),
  ])
  const rides = all.filter((r) => !r.simulated)
  const tooHard = await tooHardRides(rides)
  const acts = others.filter((a) => opts.garmin !== false || a.source !== 'garmin').map((a) => ({ id: a.id, startedAt: a.startedAt, group: activityGroup(a), distanceM: a.distanceM ?? 0, movingS: a.movingS }))
  const done = completions(schedule, rides, acts)
  return {
    now,
    offsetMin: offsetAt(now),
    rides: rides.map((r) => awardRide(r, tooHard)),
    ftp: ftp.map((f) => ({ date: f.date, ftpW: f.ftpW })),
    weightKg: profile?.weightKg ?? 75,
    activities: acts
      .filter((a) => a.group !== 'ride')
      .map((a) => ({ startedAt: a.startedAt, group: a.group as 'run' | 'swim' | 'other', distanceM: a.distanceM, movingS: a.movingS, utcOffsetMin: offsetAt(a.startedAt) })),
    journeys: await Promise.all(journeys.map(async (j) => ({ courseId: j.courseId, name: j.name, kind: j.kind, finishedAt: j.finishedAt, stamps: await journeyStamps(j) }))),
    planned: schedule.map((e) => ({ at: new Date(`${e.date}T12:00:00`).getTime(), done: done.has(e.id), ...(e.planId ? { planId: e.planId } : {}) })),
    social,
    seen: settingsStore.getState().community.awardDates,
  }
}

/** The rider's trophy case now. Saves first-seen dates for any new friends award steps. */
export async function myAwards(social: AwardSocial | null, now = Date.now()): Promise<AwardStatus[]> {
  const statuses = evaluateAwards(await awardInput(social, now))
  const community = settingsStore.getState().community
  const add = newlySeen(statuses, community.awardDates, now)
  if (Object.keys(add).length > 0) await patchSettings({ community: { ...community, awardDates: { ...community.awardDates, ...add } } })
  return statuses
}

/** The journeys a rider has ridden, for the passport. */
async function passport(): Promise<PassportEntry[]> {
  const journeys = await db().journeys.toArray()
  const out: PassportEntry[] = []
  for (const j of journeys) {
    if (j.kind === 'route') continue
    out.push({ courseId: j.courseId, name: j.name, kind: j.kind, lengthM: j.lengthM, progressM: Math.round(j.progressM), finishedAt: j.finishedAt, stamps: (await journeyStamps(j)).length })
  }
  return out.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0) || b.progressM / b.lengthM - a.progressM / a.lengthM)
}

/** The next race, for the profile's countdown: the next A race, else the nearest. */
async function nextRace(now: number): Promise<ProfileCard['race']> {
  const c = countdown(await upcomingEvents(now), dateKey(now), 3)
  const e = c.events.find((x) => x.priority === 'A') ?? c.events[0]
  return e ? { name: e.name?.trim() || 'Race day', date: e.date, priority: e.priority } : null
}

/**
 * The rider's profile card, or null when they hide it (Settings → Community,
 * "Show my awards and totals"). `statuses` saves working the trophy case out twice.
 */
export async function myCard(social: AwardSocial | null, now = Date.now(), statuses?: AwardStatus[]): Promise<ProfileCard | null> {
  const prefs = settingsStore.getState().community
  if (!prefs.awards) return null
  // Settings → Community → Activities from Garmin: everything friends see from Garmin Connect, runs and swims in the totals,
  // year, form and awards too, and credited to Garmin and the device while it's on
  const garminOn = prefs.shareGarminRides !== false
  const s = garminOn ? (statuses ?? (await myAwards(social, now))) : evaluateAwards(await awardInput(social, now, { garmin: false }))
  const earned = earnedAwards(s)
  const d = db()
  const [rides, recent, pmc, progression, journeys, garminRows] = await Promise.all([
    d.rides.toArray(),
    d.activities.where('startedAt').above(now - 366 * DAY).toArray(),
    pmcSeries(YEAR_DAYS, garminOn ? {} : { garmin: false }),
    progressionData(now).catch(() => null),
    passport(),
    garminOn ? d.activities.where('source').equals('garmin').toArray() : Promise.resolve([]),
  ])
  const others = recent.filter((a) => garminOn || a.source !== 'garmin')
  const coachId = settingsStore.getState().coach.personaId
  const pack = coachPackOrNull(coachId)
  const year = wrappedYear(now)
  const awardsInYear = year === null ? 0 : earned.filter((a) => new Date(a.at).getFullYear() === year).length
  const wrapped = year === null ? null : await loadWrapped(year, awardsInYear, { forFriends: true }).catch(() => null)
  const wrappedOwn = year === null ? null : await loadWrapped(year, awardsInYear, { forFriends: true, rides: 'crankhog' }).catch(() => null)
  // rides synced from intervals.icu or Garmin Connect count in the totals and the year of squares while the rider shares
  // them, with no energy: the card's kJ rising by one ride, over its time, would give its average power away
  const synced = others
    .filter((a) => sharesSynced(a, prefs))
    .map((a) => ({ startedAt: a.startedAt, movingS: a.movingS, distanceM: a.distanceM ?? 0, elevationGainM: a.climbM ?? null, kj: 0, mmp: [] }))
  const joinedAt = await community.joinedAt().catch(() => null)
  const card = buildProfileCard({
    now,
    joinedAt,
    rides: [...rides.filter((r) => !r.simulated), ...synced],
    activities: others.map((a) => ({ startedAt: a.startedAt, group: activityGroup(a), movingS: a.movingS })).filter((a): a is { startedAt: number; group: 'run' | 'swim' | 'other'; movingS: number } => a.group !== 'ride'),
    pmc,
    levels: progression ? { ...progression.state.levels } : null,
    coach: pack ? { id: coachId, name: pack.meta.name } : null,
    passport: journeys,
    awards: earned,
    pinned: prefs.pinned,
    race: prefs.shareRace ? await nextRace(now) : null,
    wrapped: wrapped && wrapped.rides > 0 ? wrapped : null,
    // only when it says something else: some of the year's rides came from files or intervals.icu
    wrappedOwn: wrapped && wrappedOwn && wrappedOwn.rides !== wrapped.rides ? wrappedOwn : null,
    shareCurve: prefs.share.details,
    shareHeartRate: prefs.share.heartRate,
    ...(garminRows.length > 0 ? { garmin: garminDataLine(garminRows.sort((a, b) => b.startedAt - a.startedAt).map((a) => a.device ?? '')) } : {}),
  })
  // which totals-only rides the profile's Activities tab lists (Settings → Community → Your profile)
  return { ...card, list: { synced: prefs.activityList.synced, older: prefs.activityList.older } }
}
