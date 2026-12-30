// App-level settings owned by the main process (atomic JSON in userData).
// Rides, workouts, the athlete profile and FTP history live in the renderer's
// IndexedDB; this file holds what main needs at startup or across windows.
import { z } from 'zod'
import { HARDNESS, INPUT_LIMITS, inputOk, NO_INPUTS, type Hardness } from '@core/crew-race/inputs'
import { RACE_KINDS, type RaceKind } from '@core/crew-race/types'
import { DEFAULT_BODY_CHOICE, DEFAULT_OUTFIT, PET_NAME_MAX } from '@core/wardrobe'
import { isKickrClimb } from '@core/devices/kickr-climb'
import { DARE_MODES, DEFAULT_DARE_MODE, type DareMode } from '@core/hogbucks/tray'
import { HIDE_ROUTE_ENDS_DEFAULT } from '@core/community/garmin-share'
import { DEFAULT_REMOTE_LAYOUT } from '@core/remote/layout'

export const DeviceRoleSchema = z.enum(['trainer', 'hr', 'power', 'cadence', 'coreTemp', 'smo2', 'fan', 'shifter'])

/**
 * The roles `rememberedDevices` may hold: the ones every build knows. A build from before a role would fail the whole
 * settings file on a role it doesn't know (and start from defaults), so a newer role is remembered in a field of its own
 * (the shifter: `rememberedShifter`), which an older build just leaves out.
 */
export const ListedDeviceRoleSchema = z.enum(['trainer', 'hr', 'power', 'cadence', 'coreTemp', 'smo2', 'fan'])

export const RememberedDeviceSchema = z.object({
  role: ListedDeviceRoleSchema,
  chooserId: z.string().min(1).max(200),
  name: z.string().max(200),
  lastConnectedAt: z.number(),
})

export const TrainerPrefsSchema = z.object({
  /** SIM "feel" (FulGaz-style slope scaling). Speed always uses the true grade. */
  uphillPct: z.number().min(0).max(150).default(100),
  downhillPct: z.number().min(0).max(150).default(50),
  gradeLimitPct: z.number().min(2).max(25).default(20),
  ergSoftStartS: z.number().min(0).max(30).default(10),
  spiralGuard: z.boolean().default(true),
  /** Physics for virtual speed. */
  bikeKg: z.number().min(4).max(30).default(8.5),
  cda: z.number().min(0.15).max(0.7).default(0.35),
  crr: z.number().min(0.001).max(0.02).default(0.0033),
  autoPause: z.boolean().default(true),
  /** With power pedals connected, correct ERG so the pedals read the target. */
  powerMatch: z.boolean().default(true),
})

/** The KICKR CLIMB paired with this trainer (it pairs with the KICKR, so CrankHog can't see it). */
export const ClimbPrefsSchema = z.object({
  /** The rider has one: rides offer the choice below. */
  have: z.boolean().default(false),
  /** The choice for the next ride, the last one kept: it tilts with the road, or stays level. */
  follow: z.boolean().default(true),
})

export const CoachPrefsSchema = z.object({
  enabled: z.boolean().default(true),
  personaId: z.string().max(60).default('drill-sergeant'),
  spice: z.number().int().min(1).max(5).default(3),
  /** Clean, Mild or Unhinged. Settings from before the three levels stored a boolean: on meant no limits. */
  profanity: z.preprocess((v) => (v === true ? 'unhinged' : v === false ? 'clean' : v), z.enum(['clean', 'mild', 'unhinged'])).default('clean'),
  voice: z.boolean().default(true),
  voiceName: z.string().max(120).nullable().default(null),
  /** The Mac's own voices (Web Speech), or the natural voices downloaded in Settings → Coach (Kokoro; Mac app only). */
  voiceEngine: z.enum(['mac', 'natural']).default('mac'),
  /** The rider's natural voice (a Kokoro voice id); null lets each coach use its own. */
  naturalVoice: z.string().max(40).nullable().default(null),
  rate: z.number().min(0.6).max(1.6).default(1.05),
  volume: z.number().min(0).max(1).default(0.9),
  /** Use AI-generated lines (quip packs / live lines) when an AI provider is set. */
  useAi: z.boolean().default(false),
  /** The ride-along panel where the coach bikes next to you: open, folded to a strip, or off. */
  rideAlong: z.enum(['open', 'minimized', 'off']).default('open'),
  /**
   * Where the coach rides, on the 3D road and the ride-along: beside the rider, at the rider's own average power for
   * the ride (so they pull ahead of the coach when above it), at the workout's target (an easy pace on a free ride),
   * or (on the 3D road) not at all.
   */
  onRoad: z.enum(['alongside', 'average', 'target', 'off']).default('alongside'),
  /** What every coach should know, in the rider's words: sent with each chat, debrief and fitness overview, whoever the coach is. */
  notes: z.string().max(4000).default(''),
})

export const FuelingPrefsSchema = z.object({
  enabled: z.boolean().default(true),
  /** Target carbohydrate intake. Sizes each snack until the rider picks `eatG`, and kept in step with it for older versions. */
  carbsPerHourG: z.number().min(0).max(150).default(60),
  eatEveryMin: z.number().min(5).max(60).default(20),
  /** Carbs each time: 0 turns food reminders off, null takes them from carbsPerHourG. */
  eatG: z.number().min(0).max(100).nullable().default(null),
  drinkEveryMin: z.number().min(5).max(60).default(15),
  /** How much to drink each time: 0 names no amount. */
  drinkMl: z.number().min(0).max(1000).default(0),
  /** Flash the whole window for a few seconds for each reminder, in place of the note in the corner. */
  flash: z.boolean().default(false),
})

/** Interval countdown beeps (src/core/ride/countdown.ts): ticks before a step ends, a go as the next starts. Not muted with the coach. */
export const BeepPrefsSchema = z.object({
  enabled: z.boolean().default(true),
  volume: z.number().min(0).max(1).default(0.6),
})

/** KICKR Headwind (or any smart fan driver): what drives its speed. */
export const FanPrefsSchema = z.object({
  mode: z.enum(['off', 'fixed', 'hr', 'speed', 'power']).default('hr'),
  fixedPct: z.number().min(0).max(100).default(60),
  hrStart: z.number().min(60).max(200).default(110),
  hrFull: z.number().min(80).max(220).default(170),
  speedFullKmh: z.number().min(10).max(80).default(40),
  powerFull: z.number().min(0.5).max(2).default(1.2),
})

/**
 * The full-window ride view's cockpit (the bar along the bottom): the big number in the middle, up to three metrics
 * either side of it (HUD widget ids; null = the built-in choice), and what floats over the road.
 */
export const CockpitPrefsSchema = z.object({
  centre: z.string().max(40).default('power3s'),
  left: z.array(z.string().max(40)).max(3).nullable().default(null),
  right: z.array(z.string().max(40)).max(3).nullable().default(null),
  /** On a journey: the next 2 km of road, top right. */
  roadAhead: z.boolean().default(true),
  /** On a workout: the interval now, top centre. */
  interval: z.boolean().default(true),
  /** What a ride starts in: the view the last one ended in (the whole window, if it was), or the ride screen. */
  startIn: z.enum(['last', 'screen']).default('last'),
  /** Whether the last ride was in the whole window when it ended (or the rider last left or opened it). */
  lastExpanded: z.boolean().default(false),
})

/** HUD tile layouts per ride view; null = the built-in preset. */
export const HudPrefsSchema = z.object({
  free: z.array(z.string().max(40)).max(24).nullable().default(null),
  workout: z.array(z.string().max(40)).max(24).nullable().default(null),
  route: z.array(z.string().max(40)).max(24).nullable().default(null),
  cockpit: CockpitPrefsSchema.default(CockpitPrefsSchema.parse({})),
})

/**
 * The phone remote's layout on this Mac (core/remote/layout.ts): the numbers and buttons, in order. Plain ids, read by
 * `readRemoteLayout`, so an id from a newer build is skipped rather than failing the file.
 */
export const RemotePrefsSchema = z.object({
  tiles: z.array(z.string().max(40)).max(24).default([...DEFAULT_REMOTE_LAYOUT.tiles]),
  controls: z.array(z.string().max(40)).max(24).default([...DEFAULT_REMOTE_LAYOUT.controls]),
  coachLine: z.boolean().default(DEFAULT_REMOTE_LAYOUT.coachLine),
})

/** Journeys: free rides and workouts go somewhere real (see src/core/journeys). */
export const JourneyPrefsSchema = z.object({
  /**
   * On by default since December 2026 (Ray's decision): a rider who never chooses is dropped somewhere famous at
   * random (`mode` 'drop'), for the whole ride, and the ride lands on Strava with a map. Off is scenery only.
   */
  enabled: z.boolean().default(true),
  /** What a free ride or workout does when the rider doesn't choose: carry on the active journey, drop somewhere, or nothing. */
  mode: z.enum(['continue', 'drop', 'none']).default('drop'),
  /**
   * Real terrain slows you on climbs; flat is watts to distance only. The trainer gets the journey's grade only in Road
   * (a free ride's default on a journey, and a workout's ERG-off blocks), flat on flat terrain; never on scenery.
   */
  terrain: z.enum(['real', 'flat']).default('real'),
  /** Write the track into the FIT file, so Strava draws the map: a journey's road, or a Flat ride's flat course. */
  gps: z.boolean().default(true),
  /** The flat course a Flat ride goes round on Strava's map, with `gps` on (core/journeys/flat-courses.ts), or 'none'. An id this build doesn't know rides the default. */
  flatCourse: z.string().max(40).default('big-fat-hog'),
  /** The journey "continue" carries on. */
  activeId: z.string().max(80).nullable().default(null),
  /** What the ride screen's panel shows on a journey: the 2D view ('road', the Pixel Road since it replaced the old flat ride-along), the map, or the map in 3D. */
  view: z.enum(['road', 'map', '3d']).default('3d'),
  /**
   * The same choice on a ride whose 3D is made up on the device (no real map: a Flat ride, a demo route, a shared track,
   * a route of the rider's own, Real map off). It starts on the Pixel Road, the view these rides always had, until the
   * rider picks 3D on one; a rider with the Pixel Road hidden gets no 3D panel there until they do.
   */
  madeView: z.enum(['road', '3d']).default('road'),
  /**
   * A real map under the journey (OpenFreeMap tiles and AWS terrain, src/shared/map-tiles.ts): for the famous
   * journeys CrankHog ships, for imported routes too, or never (the road drawn offline). Imported routes are
   * the rider's own and can start at their door, so they stay offline unless the rider says otherwise.
   */
  realMap: z.enum(['famous', 'all', 'off']).default('famous'),
})

/** How the Calendar page looks. */
export const CalendarPrefsSchema = z.object({
  /** A month at a time, or a week with room for every card's details. */
  view: z.enum(['month', 'week']).default('month'),
})

/** The avatar on profiles and the Wardrobe (features/avatar): drawn in pixels or in 3D, as this device last showed it. */
export const AvatarPrefsSchema = z.object({
  view: z.enum(['2d', '3d']).default('2d').catch('2d'),
  /** On the Wardrobe, the picture closes in on the part being changed; off, it always shows the whole fit. */
  closeUp: z.boolean().default(true).catch(true),
})

/** Hogbucks on this device (core/hogbucks): the ride screen's counter, and whether the birthday question was asked. */
export const HogbucksPrefsSchema = z.object({
  /** The ride screen's Hogbucks counter: shown with the controls when the pointer moves (Ray's call), always, or never. */
  liveChip: z.enum(['peek', 'always', 'off']).default('peek').catch('peek'),
  /** The one-time birthday question (only when nothing better than a guess sets the zones) has been asked here. */
  birthdayAsked: z.boolean().default(false).catch(false),
})

/** In-app updates of the signed Mac app (electron-updater, from GitHub releases). */
export const UpdatePrefsSchema = z.object({
  /** Check at launch and every few hours, and download in the background. Installing waits for a restart or quit. */
  auto: z.boolean().default(true),
  /** Take pre-releases too: test builds like 1.1.0-beta.1. On by default from before 1.0, when every release was one. */
  prereleases: z.boolean().default(true),
})

/** The public OpenBikeNet server (OBN_DEFAULT_SERVER in core/openbikenet/protocol.ts; a test keeps them equal). */
export const DEFAULT_GROUP_RIDE_SERVER = 'wss://openbikenet.cloud/v0'

/**
 * Ride with others (beta): shared tracks on an OpenBikeNet server, where
 * riders of other apps see you and you see them (src/core/openbikenet). Off
 * until the rider turns it on; nothing is sent before that.
 */
export const GroupRidePrefsSchema = z.object({
  enabled: z.boolean().default(false),
  /** The name other riders see: the rider's own choice, never filled in from the athlete profile. 32 characters (core checks code points). */
  name: z.string().max(64).default(''),
  /** Send power and cadence with the position. */
  sharePower: z.boolean().default(true),
  shareHeartRate: z.boolean().default(false),
  /** wss:// anywhere, or ws:// to this Mac for a server you run yourself. */
  server: z.string().max(300).default(DEFAULT_GROUP_RIDE_SERVER),
})

/** The numbers an uploaded ride's description can carry (core/ride/upload-text.ts has their text). */
export const DESCRIPTION_STAT_IDS = ['avgPower', 'np', 'maxPower', 'avgHr', 'maxHr', 'avgCadence', 'kj', 'tss', 'if'] as const
export const DescriptionStatSchema = z.enum(DESCRIPTION_STAT_IDS)
export const DEFAULT_RIDE_DESCRIPTION = 'Cranked hog with CrankHog\n{stats}\nCrankHog.app'
export const DEFAULT_DESCRIPTION_STATS = ['avgPower', 'avgHr', 'kj'] as const

/** Cloud sync (src/core/cloud). The device id is made on first launch and names this install's records. */
export const CloudPrefsSchema = z.object({
  deviceId: z.string().max(64).default(''),
})

/** What friends get when they open one of your rides (src/core/community/share.ts). Everything starts on. */
export const SharePrefsSchema = z.object({
  details: z.boolean().default(true),
  charts: z.boolean().default(true),
  heartRate: z.boolean().default(true),
  ftpWeight: z.boolean().default(true),
  notes: z.boolean().default(true),
})

/** Watching this rider ride, live (core/community/watch.ts WatchPrefs): everything on, as Ray chose. */
export const WatchPrefsSchema = z.object({
  on: z.boolean().default(true),
  power: z.boolean().default(true),
  heartRate: z.boolean().default(true),
  workout: z.boolean().default(true),
  place: z.boolean().default(true),
  cheers: z.boolean().default(true),
})

/**
 * Ride with friends (core/community/ride-with-friends.ts): friends riding at the same time show up beside you in their
 * own looks, and you beside them, with your watts over your head unless `watts` is off (or Power and cadence is off
 * under Watching you ride). On, as Ray chose: an opt-out.
 */
export const RideWithFriendsPrefsSchema = z.object({
  on: z.boolean().default(true),
  watts: z.boolean().default(true),
})

/**
 * Garmin activities' routes for friends (core/community/garmin-share.ts): Show my routes to friends (on), and Hide where
 * I start and finish (off, Ray's call: the first and last 500 m of the track, and what's near where it started and
 * ended, cut off before it goes up), whose default is one constant.
 */
export const GarminSharePrefsSchema = z.object({
  routes: z.boolean().default(true),
  hideEnds: z.boolean().default(HIDE_ROUTE_ENDS_DEFAULT),
})

/**
 * What a rider's profile's Activities tab lists for friends of the rides that go up as their totals only
 * (core/community/rider-activities.ts; December 2026, Ray: "put them in, let users opt out"): rides synced from
 * elsewhere (`synced`) and rides from before the account (`older`). Either way they still count on friends' boards and
 * in crew hours. They go to friends on the profile card (`ProfileCard.list`), so they're listed only while the card is.
 */
export const ActivityListPrefsSchema = z.object({
  synced: z.boolean().default(true),
  older: z.boolean().default(true),
})

/**
 * Friends who come to watch a ride (core/hogbucks: arrivals, waving, the tray): what they may send, how the rider waves
 * back, and whether the coach says who came. Ray's defaults: anything may be sent (his shield switch, hogbucks/shield.ts, is per ride), hands-free waving on, waving by
 * coasting off (ERG sags and Road mode coasts by itself), auto-wave off, the coach announcing arrivals.
 */
export const WatchersPrefsSchema = z.object({
  /** Off · Pranks and gifts only · Anytime; 'wave' (After I wave, the default from before the shield switch) reads as Anytime (core/hogbucks/tray.ts DareMode). The database is told too. */
  dares: z.enum(DARE_MODES as unknown as [DareMode, ...DareMode[]]).default(DEFAULT_DARE_MODE).catch(DEFAULT_DARE_MODE),
  /** Spin up 15 rpm over the last ten seconds, held for two, to wave (core/hogbucks/wave.ts). */
  handsFreeWave: z.boolean().default(true),
  /** Stop pedalling for a second and a half to wave. */
  coastWave: z.boolean().default(false),
  /** Arrivals are greeted for the rider, with no wave needed. */
  autoWave: z.boolean().default(false),
  /** The coach says who came ("Dana's watching"). */
  announce: z.boolean().default(true),
  /** Forced effort from dares in any ten minutes, s: 0 to 3 minutes (core/hogbucks/dares.ts). The database is told too. */
  dareBudgetS: z.number().int().min(0).max(180).catch(60).default(60),
  /** Not used since the shield became a switch (hogbucks/shield.ts); kept, so older versions read what they wrote. */
  shieldMin: z.number().int().min(1).max(30).catch(5).default(5),
})

/** A past race the rider typed in for their crew race line: its day, kind, bike course length and climbing, and split. */
export const PastRaceSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(80),
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(RACE_KINDS as unknown as [RaceKind, ...RaceKind[]]),
  distanceM: z.number().min(1000).max(400_000),
  climbM: z.number().min(0).max(10_000),
  splitS: z.number().int().min(300).max(86_400),
})
export type PastRaceEntry = z.infer<typeof PastRaceSchema>

/** A number of the rider's own for their race line (core/crew-race/inputs.ts), or null for the model's. */
const ownNumber = (lo: number, hi: number) => z.number().min(lo).max(hi).nullable().catch(null).default(null)

/**
 * The rider's own numbers for their crew race line, over the model's (core/crew-race/inputs.ts): never shared, only the
 * line is. A number this version can't hold falls back to the model's on its own.
 */
export const PredictionInputsSchema = z.object({
  ftpW: ownNumber(...INPUT_LIMITS.ftpW),
  weightKg: ownNumber(...INPUT_LIMITS.weightKg),
  bikeKg: ownNumber(...INPUT_LIMITS.bikeKg),
  cda: ownNumber(...INPUT_LIMITS.cda),
  crr: ownNumber(...INPUT_LIMITS.crr),
  draftPct: ownNumber(...INPUT_LIMITS.draftPct),
  effortPct: z
    .preprocess(
      (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => (RACE_KINDS as readonly string[]).includes(k) && typeof x === 'number' && inputOk('effortPct', x))) : v),
      z.partialRecord(z.enum(RACE_KINDS as unknown as [RaceKind, ...RaceKind[]]), z.number().min(INPUT_LIMITS.effortPct[0]).max(INPUT_LIMITS.effortPct[1])),
    )
    .catch({})
    .default({}),
  coachMoves: z.boolean().catch(true).default(true),
  pacing: z.enum(['usual', 'even', 'climbs']).catch('usual').default('usual'),
  basis: z.enum(['model', 'pace']).catch('pace').default('pace'),
  pacePct: z.number().min(INPUT_LIMITS.pacePct[0]).max(INPUT_LIMITS.pacePct[1]).catch(0).default(0),
  paceFrom: z.string().max(80).nullable().catch(null).default(null),
  /** What the rider said about their outdoor rides, by activity id: how hard each was, and the ones that don't count. */
  rides: z
    .preprocess(
      (v) =>
        v !== null && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).filter(([k, x]) => k.length <= 60 && x !== null && typeof x === 'object' && !Array.isArray(x)).slice(-300))
          : v,
      z.record(z.string().max(60), z.object({ hardness: z.enum(HARDNESS as unknown as [Hardness, ...Hardness[]]).optional().catch(undefined), off: z.boolean().optional().catch(undefined) })),
    )
    .catch({})
    .default({}),
})

/** Community (src/core/community): whether friends see this rider's rides, and how much of each (Settings → Community). */
export const CommunityPrefsSchema = z.object({
  shareRides: z.boolean().default(true),
  share: SharePrefsSchema.default(SharePrefsSchema.parse({})),
  /**
   * Rides synced from intervals.icu count in the boards and crew hours: time, distance and climbing only. Here, not in
   * `share`: two levels deep, an older version that drops it gets it put back (RIDER_SETTINGS_VERSION), so turning it
   * off never turns itself back on.
   */
  shareSyncedRides: z.boolean().default(true),
  /**
   * Garmin Connect's activities go to friends (Settings → Community → Activities from Garmin; the key stays as it was):
   * rides as feed cards, everything else on the profile, each with its page, credited to Garmin and the device, under the
   * share options above (core/community/garmin-share.ts).
   */
  shareGarminRides: z.boolean().default(true),
  /**
   * Their routes (GarminSharePrefsSchema). A group of its own, two levels deep, rather than fields beside the rest: an
   * older version that drops it gets it put back (RIDER_SETTINGS_VERSION 17), so neither switch turned off ever turns
   * itself back on.
   */
  garminShare: GarminSharePrefsSchema.default(GarminSharePrefsSchema.parse({})),
  /**
   * Sessions the rider logged themselves (the Gym page, typed in, a FIT file) go to friends: sport, time and distance
   * under a plain name (core/community/session-share.ts). Off until they turn it on: nothing of these went up before.
   */
  shareSessions: z.boolean().default(false),
  /**
   * The rider's runs, swims and other sessions go in friends' feed and on their leaderboards, with kudos and comments
   * (profiles.every_sport). Off until they turn it on (Ray, 30 Dec 2026): off, Community shows them as before, on the
   * profile alone, and sessions they logged themselves don't go up at all.
   */
  everySport: z.boolean().default(false),
  /**
   * Which rides that went up as totals only the profile's Activities tab lists (ActivityListPrefsSchema). A group of its
   * own, two levels deep: an older version that drops it gets it put back (RIDER_SETTINGS_VERSION 19), so neither switch
   * turned off ever turns itself back on.
   */
  activityList: ActivityListPrefsSchema.default(ActivityListPrefsSchema.parse({})),
  /** The version of the Community terms this rider agreed to (core/community/safety.ts); null until they do. */
  termsAgreed: z.string().max(20).nullable().default(null),
  /** The terms version the question at launch asked about, answered either way: it asks once per version. */
  termsAsked: z.string().max(20).nullable().default(null),
  /** The newest terms version agreed to by 2.1 or later (core/community/safety.ts): 2.0 reads only termsAgreed. */
  termsAccepted: z.string().max(20).nullable().default(null),
  /** The newest terms version asked about by 2.1 or later. */
  termsAskedLatest: z.string().max(20).nullable().default(null),
  /** "Not now" to the terms turned sharing off; agreeing later turns it back on. */
  sharingPaused: z.boolean().default(false),
  /** The profile card friends see: lifetime totals, awards, the year of training, form, journeys (core/community/profile-card.ts). */
  awards: z.boolean().default(true),
  /** The next race on the profile, with a countdown friends can cheer (off until the rider turns it on). */
  shareRace: z.boolean().default(false),
  /** The rider's status line on their profile. */
  status: z.string().max(80).nullable().default(null),
  /** Up to three awards at the front of the trophy case. */
  pinned: z.array(z.string().max(80)).max(3).default([]),
  /** The coach writes a line for each best and friends see it on the ride (needs AI set up; off until turned on). */
  shoutouts: z.boolean().default(false),
  /** When each friends award step ('kudos-cannon#2') was first seen here, so it keeps its date. */
  awardDates: z.record(z.string().max(80), z.number()).default({}),
  /** The week whose Monday recap the rider put away ('2026-W50'). */
  recapSeen: z.string().max(10).nullable().default(null),
  /** Friends can wave at this rider (core/community/waves.ts): a note pops up, with a wave back. */
  waves: z.boolean().default(true),
  /** Friends see "On CrankHog" while this rider uses the app, and "Active 2 h ago" after (core/community/presence.ts). */
  showActive: z.boolean().default(true),
  /**
   * Other riders can find this one by name in Community → Friends (core/community/rider-search.ts), seeing their name
   * and photo, and ask to be friends. It goes up with the profile (`profiles.findable`), only once the terms are agreed.
   */
  findable: z.boolean().default(true),
  /**
   * Friends watching this rider ride, live (core/community/watch.ts), and what they see. Two levels deep, so an older
   * version that drops it gets it put back (RIDER_SETTINGS_VERSION 12) rather than turning anything back on.
   */
  watch: WatchPrefsSchema.default(WatchPrefsSchema.parse({})),
  /**
   * Friends who come to watch: Dares, waving back and the coach's announcements (core/hogbucks). A group of its own,
   * two levels deep, rather than more fields in `watch`: an older version merging `watch` would refill fields it doesn't
   * know with their defaults (Dares Off back to After I wave), but a whole group it leaves out gets put back
   * (RIDER_SETTINGS_VERSION 14).
   */
  watchers: WatchersPrefsSchema.default(WatchersPrefsSchema.parse({})),
  /**
   * Ride with friends: friends riding at the same time, beside you (RideWithFriendsPrefsSchema). A group of its
   * own, two levels deep, so an older version that drops it gets it put back (RIDER_SETTINGS_VERSION 20) rather than
   * turning it back on.
   */
  rideWithFriends: RideWithFriendsPrefsSchema.default(RideWithFriendsPrefsSchema.parse({})),
  /** What this rider ticked off on a crew race's race week and packing lists, by race (core/crew-race/lists.ts keys). */
  raceTicks: z.record(z.string().max(40), z.array(z.string().max(80)).max(300)).default({}),
  /** The wire across the top of a crew's page: the latest from the crew, on a loop. */
  wire: z.boolean().default(true),
  /**
   * Past races the rider added to tune their crew race line (core/crew-race/calibrate.ts): never shared, only the line
   * is. An entry this version can't hold is dropped on its own.
   */
  pastRaces: z
    .preprocess((v) => (Array.isArray(v) ? v.filter((x) => PastRaceSchema.safeParse(x).success).slice(-30) : v), z.array(PastRaceSchema).max(30))
    .catch([]),
  /** Past races found in the rider's synced rides (their activity ids) that they said don't count. */
  pastRacesOff: z
    .preprocess((v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.length <= 80).slice(-200) : v), z.array(z.string().max(80)).max(200))
    .catch([]),
  /** The rider's own numbers for their crew race line (Race predictions, in Settings → Community). */
  prediction: PredictionInputsSchema.catch({ ...NO_INPUTS }).default({ ...NO_INPUTS }),
})

/** An outfit slot: an id this version can't hold (a later version's, or a bad value) is worn as the slot's default. */
const outfitSlot = (fallback: string) => z.string().max(40).catch(fallback)

/** A list of ids: an entry this version can't hold is dropped on its own, and only the last `max` are kept (newest last). */
const idList = (maxChars: number, max: number) =>
  z
    .preprocess((v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.length <= maxChars).slice(-max) : v), z.array(z.string().max(maxChars)).max(max))
    .catch([])

/**
 * The rider's wardrobe (core/wardrobe): what they've chosen to wear, the secrets they've found, and the unlocks they've
 * already seen on the Wardrobe page (the nav badge counts the rest). What's open is worked out from their rides, never
 * stored; a choice that isn't open is worn as the default. On load, each field falls back on its own (`.catch`), so
 * one value this version can't hold never resets the rider's other settings. A patch holds each field to the plain
 * rules instead, and leaves out one that breaks them (a slot it can't hold leaves the whole outfit out, a list too
 * long is left out whole), so a bad value never rejects the rest of the patch or replaces what's there.
 */
export const WardrobePrefsSchema = z.object({
  outfit: z
    .object({
      helmet: outfitSlot(DEFAULT_OUTFIT.helmet),
      jersey: outfitSlot(DEFAULT_OUTFIT.jersey),
      pants: outfitSlot(DEFAULT_OUTFIT.pants),
      bike: outfitSlot(DEFAULT_OUTFIT.bike),
    })
    .catch({ helmet: DEFAULT_OUTFIT.helmet, jersey: DEFAULT_OUTFIT.jersey, pants: DEFAULT_OUTFIT.pants, bike: DEFAULT_OUTFIT.bike }),
  secrets: idList(32, 8),
  seen: idList(40, 200),
  // Slots and the body came after the outfit, each a field of its own so a patch from a version without them (which
  // holds the outfit's four slots strictly) never drops them: shades, and the body (sex, skin, hair; core/wardrobe/body.ts).
  eyewear: outfitSlot(DEFAULT_OUTFIT.eyewear).default(DEFAULT_OUTFIT.eyewear),
  // the minutes ladder's slots (December 2026), each on its own for the same reason
  hat: outfitSlot(DEFAULT_OUTFIT.hat).default(DEFAULT_OUTFIT.hat),
  face: outfitSlot(DEFAULT_OUTFIT.face).default(DEFAULT_OUTFIT.face),
  back: outfitSlot(DEFAULT_OUTFIT.back).default(DEFAULT_OUTFIT.back),
  bits: outfitSlot(DEFAULT_OUTFIT.bits).default(DEFAULT_OUTFIT.bits),
  wheels: outfitSlot(DEFAULT_OUTFIT.wheels).default(DEFAULT_OUTFIT.wheels),
  trail: outfitSlot(DEFAULT_OUTFIT.trail).default(DEFAULT_OUTFIT.trail),
  pet: outfitSlot(DEFAULT_OUTFIT.pet).default(DEFAULT_OUTFIT.pet),
  aura: outfitSlot(DEFAULT_OUTFIT.aura).default(DEFAULT_OUTFIT.aura),
  /** The rider's names for their pets, by item id (any pet; held to the word filter as they're given, core/wardrobe/pet-name.ts). */
  petNames: z.record(z.string().max(40), z.string().max(PET_NAME_MAX * 2)).default({}).catch({}),
  /**
   * The hat the rider's pet wears (core/wardrobe/pet-hats.ts), worn while they own the shop's pet hats: a layer on the
   * pet, its own field so an older device's outfit patches never drop it. 'none' for none; an id this version doesn't
   * know is worn as none.
   */
  petHat: z.string().max(24).default('none').catch('none'),
  /** Null follows the athlete profile's sex. */
  sex: z.enum(['male', 'female']).nullable().default(null).catch(null),
  skin: z.string().max(24).default(DEFAULT_BODY_CHOICE.skin).catch(DEFAULT_BODY_CHOICE.skin),
  hair: z.string().max(24).default(DEFAULT_BODY_CHOICE.hair).catch(DEFAULT_BODY_CHOICE.hair),
})

export const AppSettingsSchema = z.object({
  version: z.literal(1).default(1),
  /** One remembered device per role, auto-selected on launch. */
  rememberedDevices: z.array(RememberedDeviceSchema).default([]),
  /** The remembered shifter (Zwift Click), kept apart from `rememberedDevices` for older builds' sake (see there). */
  rememberedShifter: RememberedDeviceSchema.omit({ role: true }).nullable().default(null).catch(null),
  /** Reconnect remembered devices automatically when the app starts. */
  autoConnect: z.boolean().default(true),
  /** Folder for automatic FIT export; null = ~/Documents/CrankHog/Rides. */
  exportDir: z.string().nullable().default(null),
  /**
   * Distance, elevation and temperature. Also the preset for speed and weight.
   * New installs start imperial; anyone upgrading keeps what they had, which
   * `migrateStoredSettings` is careful about.
   */
  units: z.enum(['metric', 'imperial']).default('imperial'),
  /** Speed and weight can each differ from `units` (a UK rider: miles, kg). */
  speedUnit: z.enum(['kmh', 'mph']).default('mph'),
  weightUnit: z.enum(['kg', 'lb']).default('lb'),
  /** Light, dark, or follow macOS. The mini-HUD stays dark so it reads over video. */
  appearance: z.enum(['system', 'light', 'dark']).default('system'),
  /**
   * Upload finished (non-simulated) rides automatically. Both are on from the start (Ray's decisions, December 2026):
   * nothing goes until the rider connects Strava or saves an intervals.icu key, and a rider who switched one off keeps
   * their choice.
   */
  autoUpload: z.object({ strava: z.boolean().default(true), intervals: z.boolean().default(true) }).default({ strava: true, intervals: true }),
  /** Bring completed activities (runs, swims, squash, outdoor rides) in from intervals.icu. On once the rider saves a key (1.6.4); off before. */
  intervalsSync: z.object({ activities: z.boolean().default(false) }).default({ activities: false }),
  /** Mirror planned training into a CrankHog calendar in Google (src/core/calendar-mirror). Turns on when the rider signs in with Google. */
  googleCalendar: z.object({ enabled: z.boolean().default(false) }).default({ enabled: false }),
  /** Claude Desktop and Claude Code can use CrankHog through its add-on (src/main/mcp): off until the rider turns it on; changes on with it. */
  claude: z.object({ enabled: z.boolean().default(false), changes: z.boolean().default(true) }).default({ enabled: false, changes: true }),
  /** Capture the hardest effort and a coach line from each ride as images, saved next to its FIT file. */
  rideSnapshots: z.boolean().default(true),
  /**
   * The description on uploaded rides (core/ride/upload-text.ts): the rider's text, with {stats} for the numbers they tick,
   * and a ride's journey line ("Paris → Rome, day 9: 38.4 km today…") only when they tick `journey` (off by default, Ray's call).
   */
  rideDescription: z
    .object({
      text: z.string().max(1000).default(DEFAULT_RIDE_DESCRIPTION),
      stats: z.array(DescriptionStatSchema).max(DESCRIPTION_STAT_IDS.length).default([...DEFAULT_DESCRIPTION_STATS]),
      journey: z.boolean().default(false),
    })
    .default({ text: DEFAULT_RIDE_DESCRIPTION, stats: [...DEFAULT_DESCRIPTION_STATS], journey: false }),
  /** The version whose What's new the rider last saw: null on a new install, and in versions before What's new existed. */
  whatsNewSeen: z.string().max(40).nullable().default(null),
  /** One-time changes an update has already made to this device's settings, by id (src/renderer/src/stores/settings-upgrades.ts). */
  upgrades: z.array(z.string().max(80)).max(100).default([]),
  trainer: TrainerPrefsSchema.default(TrainerPrefsSchema.parse({})),
  climb: ClimbPrefsSchema.default(ClimbPrefsSchema.parse({})),
  /** The phone's bottom row, left to right without Ride and More (renderer app/nav.ts shownTabs); empty is the usual one. */
  tabBar: z.array(z.string().max(40)).max(3).default([]),
  coach: CoachPrefsSchema.default(CoachPrefsSchema.parse({})),
  fueling: FuelingPrefsSchema.default(FuelingPrefsSchema.parse({})),
  beeps: BeepPrefsSchema.default(BeepPrefsSchema.parse({})),
  hud: HudPrefsSchema.default(HudPrefsSchema.parse({})),
  remote: RemotePrefsSchema.default(RemotePrefsSchema.parse({})).catch(() => RemotePrefsSchema.parse({})),
  fan: FanPrefsSchema.default(FanPrefsSchema.parse({})),
  journeys: JourneyPrefsSchema.default(JourneyPrefsSchema.parse({})),
  calendar: CalendarPrefsSchema.default(CalendarPrefsSchema.parse({})),
  avatar: AvatarPrefsSchema.default(AvatarPrefsSchema.parse({})).catch(() => AvatarPrefsSchema.parse({})),
  hogbucks: HogbucksPrefsSchema.default(HogbucksPrefsSchema.parse({})).catch(() => HogbucksPrefsSchema.parse({})),
  updates: UpdatePrefsSchema.default(UpdatePrefsSchema.parse({})),
  groupRides: GroupRidePrefsSchema.default(GroupRidePrefsSchema.parse({})),
  cloud: CloudPrefsSchema.default(CloudPrefsSchema.parse({})),
  community: CommunityPrefsSchema.default(CommunityPrefsSchema.parse({})),
  wardrobe: WardrobePrefsSchema.default(WardrobePrefsSchema.parse({})).catch(() => WardrobePrefsSchema.parse({})),
})

export type AppSettings = z.infer<typeof AppSettingsSchema>
export type TrainerPrefs = z.infer<typeof TrainerPrefsSchema>
export type CoachPrefs = z.infer<typeof CoachPrefsSchema>
export type FuelingPrefs = z.infer<typeof FuelingPrefsSchema>
export type BeepPrefs = z.infer<typeof BeepPrefsSchema>
export type HudPrefs = z.infer<typeof HudPrefsSchema>
export type RemotePrefs = z.infer<typeof RemotePrefsSchema>
export type CockpitPrefs = z.infer<typeof CockpitPrefsSchema>
export type FanPrefs = z.infer<typeof FanPrefsSchema>
export type JourneyPrefs = z.infer<typeof JourneyPrefsSchema>
export type UpdatePrefs = z.infer<typeof UpdatePrefsSchema>
export type GroupRidePrefs = z.infer<typeof GroupRidePrefsSchema>
export type RememberedDeviceSetting = z.infer<typeof RememberedDeviceSchema>

/** A remembered device of any role, the shifter included. */
export type RememberedAny = Omit<RememberedDeviceSetting, 'role'> & { role: z.infer<typeof DeviceRoleSchema> }

/** Every remembered device, the shifter last. */
export function rememberedAll(s: Pick<AppSettings, 'rememberedDevices' | 'rememberedShifter'>): RememberedAny[] {
  return s.rememberedShifter ? [...s.rememberedDevices, { ...s.rememberedShifter, role: 'shifter' }] : s.rememberedDevices
}

/** The patch that remembers `device` for its role (or, with null, forgets `role`). */
export function rememberPatch(
  s: Pick<AppSettings, 'rememberedDevices'>,
  role: RememberedAny['role'],
  device: Omit<RememberedDeviceSetting, 'role'> | null,
): Pick<AppSettings, 'rememberedDevices'> | Pick<AppSettings, 'rememberedShifter'> {
  if (role === 'shifter') return { rememberedShifter: device }
  const others = s.rememberedDevices.filter((d) => d.role !== role)
  return { rememberedDevices: device ? [...others, { ...device, role }] : others }
}

export const DEFAULT_SETTINGS: AppSettings = AppSettingsSchema.parse({})

/**
 * Fills in units for settings saved by an older version. Run on stored JSON
 * before AppSettingsSchema parses it (the schema itself stays a plain object,
 * since AppSettingsPatchSchema is built from its shape).
 *
 * Four jobs:
 *  - settings saved before speed and weight had their own units get them from
 *    `units`, so an imperial rider keeps mph and lb;
 *  - settings saved before `units` existed at all are pinned to metric, which
 *    is what they were shown at the time. Without this they would inherit the
 *    schema's new imperial default, and a rider who never touched the setting
 *    would come back to a different app;
 *  - a coach saved before `coach.onRoad` existed keeps riding the ride-along at
 *    the target pace, as it did then (a race to win); new installs get the
 *    coach alongside;
 *  - a KICKR CLIMB remembered as the trainer is forgotten: it pairs with the
 *    KICKR, never with an app, and would be picked again at every launch.
 */
export function migrateStoredSettings(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const r = raw as Record<string, unknown>
  const units = r.units === 'metric' || r.units === 'imperial' ? r.units : 'metric'
  const imperial = units === 'imperial'
  const coach = r.coach !== null && typeof r.coach === 'object' && !Array.isArray(r.coach) ? (r.coach as Record<string, unknown>) : null
  return {
    ...r,
    units,
    // anything unrecognised falls back to the preset, rather than failing the whole file
    speedUnit: r.speedUnit === 'kmh' || r.speedUnit === 'mph' ? r.speedUnit : imperial ? 'mph' : 'kmh',
    weightUnit: r.weightUnit === 'kg' || r.weightUnit === 'lb' ? r.weightUnit : imperial ? 'lb' : 'kg',
    ...(coach && coach.onRoad === undefined ? { coach: { ...coach, onRoad: 'target' } } : {}),
    // a device this build can't read (a role from a newer build) is forgotten alone, never the whole file
    ...(Array.isArray(r.rememberedDevices) ? { rememberedDevices: r.rememberedDevices.filter((d) => { const p = RememberedDeviceSchema.safeParse(d); return p.success && !(p.data.role === 'trainer' && isKickrClimb(p.data.name)) }) } : {}),
  }
}

/** A field without its default and its fallback, and whether it had a fallback (`.catch`). */
function bare(schema: z.ZodType): { inner: z.ZodType; fallback: boolean } {
  let inner = schema
  let fallback = false
  for (;;) {
    if (inner instanceof z.ZodDefault) inner = inner.unwrap() as z.ZodType
    else if (inner instanceof z.ZodCatch) {
      inner = inner.unwrap() as z.ZodType
      fallback = true
    } else return { inner, fallback }
  }
}

/**
 * A field with a fallback as a patch holds it: without the clean-up it gets on load (a list's entries dropped one by
 * one), and an object without its fields' own fallbacks, so a value that breaks a rule is left out whole.
 */
function strict(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodPipe && schema.in instanceof z.ZodTransform) return strict(schema.out as z.ZodType)
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape as Record<string, z.ZodType>
    return z.object(Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, strict(bare(v).inner)])))
  }
  return schema
}

/** Optional in a patch; a field with a fallback leaves a bad value out of the patch instead of resetting what's there. */
const optional = (inner: z.ZodType, fallback: boolean): z.ZodType => (fallback ? strict(inner).optional().catch(undefined) : inner.optional())

/**
 * A field of the patch: optional, with no default, and for a nested object
 * (coach, trainer…) every inner field optional and default-free too, so a
 * patch carries exactly what the caller sent.
 */
function patchField(schema: z.ZodType): z.ZodType {
  const { inner, fallback } = bare(schema)
  if (inner instanceof z.ZodObject) {
    const shape = inner.shape as Record<string, z.ZodType>
    const fields = Object.entries(shape).map(([k, v]) => {
      const b = bare(v)
      return [k, optional(b.inner, b.fallback)]
    })
    // a group's fields are left out one by one; a group that isn't an object at all is left out whole
    const group = z.object(Object.fromEntries(fields)).optional()
    return fallback ? group.catch(undefined) : group
  }
  return optional(inner, fallback)
}

const { version: _version, ...settingsShape } = AppSettingsSchema.shape
type SettingsShape = typeof settingsShape
type PatchValue<T> = T extends readonly unknown[] ? T : T extends object ? Partial<T> : T

/** Partial update accepted over IPC. Arrays replace wholesale; nested objects merge field by field (see mergeSettings). */
export type AppSettingsPatch = { [K in keyof SettingsShape]?: PatchValue<z.output<SettingsShape[K]>> }

/**
 * The patch schema, built without defaults: zod 4 applies a default even
 * inside .partial(), which turned every patch into a reset of every other
 * setting (a spice change flipped Light back to System).
 */
export const AppSettingsPatchSchema = z.object(Object.fromEntries(Object.entries(settingsShape).map(([k, v]) => [k, patchField(v)]))) as unknown as z.ZodType<AppSettingsPatch, AppSettingsPatch>

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

/**
 * Applies a patch: keys sent as undefined are ignored (never reset to the
 * default), nested objects merge into the current ones, arrays replace.
 */
export function mergeSettings(current: AppSettings, patch: AppSettingsPatch): AppSettings {
  const next: Record<string, unknown> = { ...current }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    const cur = (current as Record<string, unknown>)[k]
    next[k] = isPlainObject(v) && isPlainObject(cur) ? { ...cur, ...defined(v) } : v
  }
  return AppSettingsSchema.parse(next)
}
