// Which settings follow the rider to every device, and which stay with the
// device they were made on. Both go to the cloud; only the rider's part is
// applied elsewhere. Every top-level key must be listed (the Record type and a
// test make sure), so a new setting can't slip through unclassified.

import { DEFAULT_SETTINGS, type AppSettings, type AppSettingsPatch } from './settings'

type Where = 'rider' | 'device' | 'meta'

export const SETTINGS_SYNC: Record<keyof AppSettings, Where> = {
  version: 'meta',
  // Bluetooth ids, folders and windows only mean something on this device.
  rememberedDevices: 'device',
  rememberedShifter: 'device',
  autoConnect: 'device',
  exportDir: 'device',
  appearance: 'device',
  hud: 'device',
  // the phone remote is served by this Mac
  remote: 'device',
  fan: 'device',
  // the CLIMB stands by the trainer this device rides
  climb: 'device',
  tabBar: 'device',
  updates: 'device',
  whatsNewSeen: 'device',
  upgrades: 'device',
  rideSnapshots: 'device',
  // Month or week suits the screen: a week on the iPhone needn't turn the Mac's calendar into one.
  calendar: 'device',
  // pixels or 3D suits the screen and the machine drawing it
  avatar: 'device',
  // the ride screen's Hogbucks counter suits the screen; the birthday question is asked once per device
  hogbucks: 'device',
  // The Claude add-on is installed per Mac; two Macs mirroring one Google calendar would race.
  claude: 'device',
  googleCalendar: 'device',
  cloud: 'device',
  // The rider's own choices.
  units: 'rider',
  speedUnit: 'rider',
  weightUnit: 'rider',
  autoUpload: 'rider',
  intervalsSync: 'rider',
  rideDescription: 'rider',
  trainer: 'rider',
  coach: 'rider',
  fueling: 'rider',
  beeps: 'rider',
  journeys: 'rider',
  groupRides: 'rider',
  community: 'rider',
  wardrobe: 'rider',
}

/** Fields inside a rider-level group that still belong to the device: the Mac voice, and whether this Mac has the natural voices. */
const DEVICE_FIELDS: Partial<Record<keyof AppSettings, readonly string[]>> = {
  coach: ['voiceName', 'voiceEngine'],
}

function without(o: object, fields: readonly string[] | undefined): Record<string, unknown> {
  const out = { ...(o as Record<string, unknown>) }
  for (const f of fields ?? []) delete out[f]
  return out
}

function only(o: object, fields: readonly string[]): Record<string, unknown> {
  const src = o as Record<string, unknown>
  return Object.fromEntries(fields.filter((f) => f in src).map((f) => [f, src[f]]))
}

/** The settings that follow the rider, as a patch another device merges in (nested groups merge field by field, so its voice stays). */
export function riderSettings(s: AppSettings): AppSettingsPatch {
  const out: Record<string, unknown> = {}
  for (const [k, where] of Object.entries(SETTINGS_SYNC) as [keyof AppSettings, Where][]) {
    if (where !== 'rider') continue
    const v = s[k]
    out[k] = v !== null && typeof v === 'object' && !Array.isArray(v) ? without(v, DEVICE_FIELDS[k]) : v
  }
  return out as AppSettingsPatch
}

/** The settings that stay with this device: uploaded with the rest, applied only back onto this device. */
export function deviceSettings(s: AppSettings): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, where] of Object.entries(SETTINGS_SYNC) as [keyof AppSettings, Where][]) {
    if (where === 'device') out[k] = s[k]
  }
  for (const [k, fields] of Object.entries(DEVICE_FIELDS) as [keyof AppSettings, readonly string[]][]) out[`${k}.device`] = only(s[k] as object, fields)
  return out
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** The same value, whatever order its keys are in (the cloud's JSON keeps its own order). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (!isObject(a) || !isObject(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]))
}

/** One setting on joining: a choice beats a default, and where both sides chose, the account's wins. `kept` when this device's choice went in. */
function join(remote: unknown, local: unknown, fallback: unknown): { value: unknown; kept: boolean } {
  if (remote === undefined) return { value: local, kept: local !== undefined && !same(local, fallback) }
  if (isObject(remote) && isObject(local)) {
    const value: Record<string, unknown> = {}
    let kept = false
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const j = join(remote[k], local[k], isObject(fallback) ? fallback[k] : undefined)
      if (j.value !== undefined) value[k] = j.value
      kept ||= j.kept
    }
    return { value, kept }
  }
  if (local !== undefined && !same(remote, local) && same(remote, fallback) && !same(local, fallback)) return { value: local, kept: true }
  return { value: remote, kept: false }
}

/**
 * The shape of the rider settings this version puts in the account's copy. Bump it whenever a rider setting is added,
 * removed or moved to the device. A device on a newer shape puts back what an older one left out of the account's copy
 * (its schema drops settings it doesn't know); an older one never pushes back over a newer copy, so two versions never
 * push back and forth. Copies from before the wardrobe say no shape, and count as older. 2: the wardrobe's shades and
 * body (eyewear, sex, skin, hair), and Community's waves switch (community.waves). 3: a crew race's ticked lists
 * (community.raceTicks) and the crew page's wire (community.wire). 4: the terms as newer versions record them
 * (community.termsAccepted, community.termsAskedLatest), so a 2.0 device never sees its own fields lowered. 5: the
 * wardrobe's minutes-ladder slots (wardrobe.hat, face, back, bits, wheels, trail, pet, aura). 6: the pets' names
 * (wardrobe.petNames). 7: past races that tune a crew race line (community.pastRaces, community.pastRacesOff). 8: rides
 * synced from intervals.icu shared as totals (community.shareSyncedRides). 9: "On CrankHog" for friends
 * (community.showActive). 10: the rider's own numbers for their crew race line (community.prediction). 11: being found
 * by name (community.findable). 12: friends watching a ride live, and what they see
 * (community.watch). 13: rides from Garmin counting for friends
 * (community.shareGarminRides). 14: friends who come to watch, Hogbucks' gifts and pranks and waving back
 * (community.watchers: Dares, hands-free wave, wave by coasting, auto-wave, the coach announcing arrivals). 15: the pet's
 * hat from the Hogbucks shop (wardrobe.petHat). 16: the dare budget and how long a shield lasts
 * (community.watchers.dareBudgetS, shieldMin). 17: Garmin activities' routes for friends (community.garminShare: Show my
 * routes to friends, Hide where I start and finish). 18: the journey's line in uploaded rides' descriptions
 * (rideDescription.journey). 19: which rides that went up as totals only a profile's Activities tab lists
 * (community.activityList). 20: friends riding at the same time, beside you (community.rideWithFriends). 21: the flat course a Flat ride
 * goes round on Strava's map (journeys.flatCourse). 22: the flashing eat and drink alarm (fueling.flash), and
 * how often and how much to eat and drink (fueling.eatEveryMin, eatG, drinkMl). 23: sessions the
 * rider logged themselves going to friends (community.shareSessions), and every sport in friends' feed and boards
 * (community.everySport). 24: the view a ride with made-up 3D
 * country starts in (journeys.madeView). Letting the
 * coach see Garmin data isn't a setting: it's consent the rider can take
 * back, so it's a record of its own (renderer plan/garmin-consent.ts), out of reach of a push-back.
 */
export const RIDER_SETTINGS_VERSION = 24

/** Where the account's copy says its shape. Not a setting: every version's settings schema drops it from a patch. */
const SHAPE_KEY = '#version'

/** The rider's settings as they go in the account's copy, with the shape of this version's (or `version`'s). */
export function riderRecord(s: AppSettings, version = RIDER_SETTINGS_VERSION): Record<string, unknown> {
  return { ...riderSettings(s), [SHAPE_KEY]: version }
}

/** The settings in an account's copy, without its shape. */
export function recordSettings(data: unknown): AppSettingsPatch {
  if (!isObject(data)) return {}
  const { [SHAPE_KEY]: _shape, ...settings } = data
  return settings as AppSettingsPatch
}

/** The shape an account's copy says it has: 0 for a copy from before shapes were recorded. */
export function recordVersion(data: unknown): number {
  const v = isObject(data) ? data[SHAPE_KEY] : undefined
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

/**
 * Whether `local` holds a setting that `remote` leaves out altogether: a whole group, or a field in one. Only as deep
 * as mergeSettings keeps what a patch leaves out; anything deeper is replaced whole and refilled with its defaults, so
 * a field missing there isn't one this device kept.
 */
export function lacksSettings(remote: unknown, local: unknown, depth = 2): boolean {
  if (depth === 0 || !isObject(local) || !isObject(remote)) return false
  return Object.entries(local).some(([k, v]) => v !== undefined && (remote[k] === undefined || lacksSettings(remote[k], v, depth - 1)))
}

/**
 * The rider's settings when this device first syncs them with an account that
 * already has a copy (signing in, or into another account). Neither side's
 * "changed at" means much then: this device's choices may be older than cloud
 * sync, and a device where the rider never changed anything still put its
 * defaults up. Taking the account's copy whole switched off what a Mac had on
 * (bringing in intervals.icu activities, uploading rides) because a fresh
 * device's copy got there first. So it goes setting by setting: a choice beats
 * a default, and where both sides chose differently, the account's copy wins.
 * `kept` says this device brought a choice the account didn't have, so it
 * should push the result.
 */
export function joinRiderSettings(local: AppSettings, remote: AppSettingsPatch): { settings: AppSettingsPatch; kept: boolean } {
  const j = join(remote, riderSettings(local), riderSettings(DEFAULT_SETTINGS))
  return { settings: j.value as AppSettingsPatch, kept: j.kept }
}

/**
 * The settings a new profile on this device starts with, from the profile it was made on (src/core/profiles): this
 * device's hardware and screen (the trainer and sensors it knows, the window, the fan, updates, What's new), never
 * anything of the rider's, their folders, their accounts or this install's cloud id. Everything else starts as a new
 * install's.
 */
export const NEW_PROFILE_KEEPS = ['rememberedDevices', 'rememberedShifter', 'autoConnect', 'appearance', 'hud', 'fan', 'updates', 'whatsNewSeen', 'calendar', 'avatar'] as const satisfies readonly (keyof AppSettings)[]

export function newProfileSettings(s: AppSettings): AppSettings {
  const out: AppSettings = structuredClone(DEFAULT_SETTINGS)
  for (const k of NEW_PROFILE_KEEPS) (out as Record<string, unknown>)[k] = structuredClone(s[k])
  return out
}
