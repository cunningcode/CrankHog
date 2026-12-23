// Athlete profile + FTP history. Both are effective-dated so any ride can be
// re-analysed with the values that applied on the day it was ridden.
import type { HrZones } from '@core/metrics/hr-zones5'
import type { AthleteSnapshot } from '@core/ride/types'
import { db, type FtpEntry, type ProfileEntry } from './db'
import { chooseZoneSource, hrZonesChoiceFor, hrZonesFor, ownMaxCleared, type HrZonesChoice, type ZoneSourcesAllowed } from './hr-zones'

export const DEFAULT_FTP_W = 200
export const DEFAULT_WEIGHT_KG = 75

export async function ftpHistory(): Promise<FtpEntry[]> {
  return db().ftpHistory.orderBy('date').toArray()
}

// These read the whole date index and filter in JS, rather than
// where(...).belowOrEqual(at): a live query only watches the range it read,
// and a bounded range ends at the moment it first ran, so an edit saved a
// moment later (dated now) was never seen and the Settings fields snapped back.
export async function currentFtp(at = Date.now()): Promise<FtpEntry | null> {
  return (await db().ftpHistory.orderBy('date').reverse().filter((r) => r.date <= at).first()) ?? null
}

export async function recordFtp(entry: Omit<FtpEntry, 'id'>): Promise<number> {
  return db().ftpHistory.add(entry) as Promise<number>
}

export async function deleteFtp(id: number): Promise<void> {
  await db().ftpHistory.delete(id)
}

export async function currentProfile(at = Date.now()): Promise<ProfileEntry | null> {
  return (await db().profile.orderBy('from').reverse().filter((r) => r.from <= at).first()) ?? null
}

/** Updates the profile from now on (older rides keep their snapshot). */
/** Profile saves, one after another (see updateProfile). */
let profileWrites: Promise<unknown> = Promise.resolve()

export function updateProfile(patch: Partial<Omit<ProfileEntry, 'id' | 'from'>>): Promise<ProfileEntry> {
  // one read-modify-write at a time: two quick edits (weight, then max HR) must not each start from the old row
  const run = profileWrites.then(async () => {
    const cur = await currentProfile()
    // two edits in one millisecond tie on `from`; the index then orders them by id, so the later one wins.
    // No weight is made up here: a rider who never set one has none (athleteSnapshot falls back to the default).
    const next: ProfileEntry = { ...cur, ...patch, from: Date.now() }
    delete next.id
    // a field patched to undefined is cleared, not stored as undefined
    for (const k of Object.keys(next) as (keyof ProfileEntry)[]) if (next[k] === undefined) delete next[k]
    const id = await db().profile.add(next)
    return { ...next, id: id as number }
  })
  profileWrites = run.catch(() => undefined)
  return run
}

/** Values to freeze into a ride at its start, its heart-rate zones among them (Garmin's five, db/hr-zones.ts). */
export async function athleteSnapshot(at = Date.now()): Promise<AthleteSnapshot> {
  const [ftp, profile] = await Promise.all([currentFtp(at), currentProfile(at)])
  return {
    ftpW: ftp?.ftpW ?? DEFAULT_FTP_W,
    ...(ftp ? {} : { ftpDefault: true }),
    weightKg: profile?.weightKg ?? DEFAULT_WEIGHT_KG,
    lthr: profile?.lthr,
    maxHr: profile?.maxHr,
    restHr: profile?.restHr,
    cpW: profile?.cpW,
    wPrimeJ: profile?.wPrimeJ,
    // the zones are a nicety at the start of a ride: a bad synced record leaves them off, never the ride
    hrZones: await hrZonesFor(profile, at).catch(() => undefined),
  }
}

/** The rider's heart-rate zones now (Garmin's five, from the best source there is): what Settings and History show. `opts` leaves a source out. */
export async function hrZonesNow(at = Date.now(), opts: ZoneSourcesAllowed = {}): Promise<HrZones> {
  return hrZonesFor(await currentProfile(at), at, opts)
}

/** The rider's zones now, and every source they could switch to: Settings' picker. */
export async function hrZonesChoiceNow(at = Date.now()): Promise<HrZonesChoice> {
  return hrZonesChoiceFor(await currentProfile(at), at)
}

/**
 * Saves the max HR typed in Settings → Athlete & FTP. Typing one over a source that comes first (their Garmin's, their
 * WHOOP's, intervals.icu's) chooses it (Ray: "garmin first, but you can overrule"); with none there's nothing to
 * overrule, so a Garmin connected later still comes first. Cleared, the best source is first again.
 */
export async function saveMaxHr(v: number | null): Promise<void> {
  await updateProfile({ maxHr: v ?? undefined })
  if (v === null) return ownMaxCleared()
  const { options } = await hrZonesChoiceNow()
  await chooseZoneSource(options[0]?.source === 'set' ? null : 'set')
}
