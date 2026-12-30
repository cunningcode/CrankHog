// The single source of truth for renderer <-> main communication.
//
//  * invoke channels: request/response. Main validates every request with the
//    zod schema below and rejects senders that are not our own window.
//  * events: main -> renderer pushes (typed, fire-and-forget).
//  * streams: long-running cancellable responses (AI). See `StreamChunk`.
//
// The preload script only forwards channel names listed in ./channels.ts, and
// a unit test keeps that list identical to the keys of `invoke`.
import { BASE64, MAX_IMAGE_CHARS, MAX_IMAGES } from '@core/ai/images'
import { z } from 'zod'
import { hasBlockedWords } from '@core/community/filter'
import { CHEER_MAX, EMOTES, RiderSignalSchema, type WatchHeard } from '@core/community/watch'
import { DARE_MODES, type DareMode } from '@core/hogbucks/tray'
import { SKY_ENTRANCE_ID, SKY_RIDE_ID } from '@core/hogbucks/sky'
import { CARD_DB_BYTES, jsonbBytes } from '@core/community/profile-card'
import { RACE_CARD_DB_BYTES } from '@core/crew-race/card'
import { COURSE_DB_BYTES } from '@core/crew-race/course'
import { RACE_INFO_DB_BYTES } from '@core/crew-race/info'
import { REPORT_NOTE_MAX } from '@core/community/safety'
import { ACTIVITY_FILTERS, TOTALS_KINDS } from '@core/community/rider-activities'
import { MAX_PROFILE_NAME } from '@core/profiles/registry'
import { BATCH_MAX, USAGE_EVENTS, type UsageName } from '@core/usage/usage-events'
import { AppSettingsPatchSchema, AppSettingsSchema, DeviceRoleSchema, type AppSettings } from '../settings'
import { RideCommandSchema, type LiveBroadcast, type RideCommand } from '../live'

const Empty = z.object({}).strict()
const Ok = z.object({ ok: z.boolean() })
const RequestId = z.string().min(1).max(100)
const RideId = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/)
export const MusicStatusSchema = z.object({
  player: z.enum(['spotify', 'music']).nullable(),
  state: z.enum(['playing', 'paused', 'stopped']).nullable(),
  track: z.string().nullable(),
  artist: z.string().nullable(),
  volume: z.number().nullable(),
})

export const OutboxItemSchema = z.object({
  id: z.string(),
  rideId: z.string(),
  provider: z.enum(['strava', 'intervals']),
  fitPath: z.string(),
  fileName: z.string(),
  name: z.string(),
  description: z.string().optional(),
  status: z.enum(['queued', 'uploading', 'done', 'error']),
  attempts: z.number(),
  nextAttemptAt: z.number(),
  activityId: z.string().optional(),
  lastError: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
})
export type OutboxItemDto = z.infer<typeof OutboxItemSchema>
const RemoteStatusSchema = z.object({
  running: z.boolean(),
  url: z.string().nullable(),
  qrDataUrl: z.string().nullable(),
  allowControl: z.boolean(),
  clients: z.array(z.object({ id: z.string(), address: z.string(), connectedAt: z.number() })),
})
/**
 * Where the in-app updater is. `unsupported` covers dev, test, web and
 * ad-hoc signed builds, which can't update themselves; `reason` says which
 * (`app-store`: the iPhone app, which the App Store updates).
 * A signed Mac app updates wherever it is (src/main/updater/hand-over.ts).
 * An app in Applications this user can't replace still updates: "Restart to update" makes it theirs first.
 * `installFailed`: an install of this version was tried and didn't take
 * (the app came back older, or Squirrel said why), so a new ride and
 * Community don't wait for it (src/core/updates/required.ts).
 * `bytes`: the download's size, once the updater knows it.
 * `onQuit` false: quitting won't install it, only "Restart to update" (where installing needs a password).
 * `installing`: "Restart to update" was pressed and the app is about to quit (a password first, maybe).
 * `moves`: "Restart to update" moves the app into Applications first (it's on a disk image or a translocated download).
 */
export const UpdateStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unsupported'), reason: z.enum(['dev', 'web', 'app-store', 'unsigned', 'platform', 'failed']) }),
  z.object({ state: z.literal('idle'), checkedAt: z.number().nullable() }),
  z.object({ state: z.literal('checking') }),
  z.object({ state: z.literal('up-to-date'), checkedAt: z.number() }),
  z.object({ state: z.literal('available'), version: z.string(), bytes: z.number().optional(), installFailed: z.boolean().optional() }),
  z.object({ state: z.literal('downloading'), version: z.string(), percent: z.number().min(0).max(100), bytes: z.number().optional(), installFailed: z.boolean().optional() }),
  z.object({ state: z.literal('ready'), version: z.string(), installFailed: z.boolean().optional(), onQuit: z.boolean().optional(), installing: z.boolean().optional(), moves: z.boolean().optional() }),
  z.object({ state: z.literal('error'), message: z.string() }),
])
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>

/** The natural coach voices (Kokoro, src/main/voices): downloaded once per Mac, then spoken on it. */
/** Operation Hoarfrost's footage (core/missions/hoarfrost): downloaded once, then kept. */
export const MissionFootageStatusSchema = z.object({
  state: z.enum(['absent', 'downloading', 'ready', 'failed', 'unsupported']),
  receivedBytes: z.number(),
  totalBytes: z.number(),
  error: z.string().optional(),
})
export type MissionFootageStatus = z.infer<typeof MissionFootageStatusSchema>
const MissionClipId = z.enum(['climb', 'gust', 'slip', 'top-out', 'creep', 'close-call', 'mount-up', 'alarm', 'sled', 'sprint', 'jump', 'medal'])

export const NaturalVoicesStatusSchema = z.discriminatedUnion('state', [
  /** The web and iPhone builds: Mac voices only. */
  z.object({ state: z.literal('unsupported') }),
  /** `receivedBytes`: what a stopped download left, for the next one to pick up. */
  z.object({ state: z.literal('absent'), totalBytes: z.number(), receivedBytes: z.number().optional() }),
  z.object({ state: z.literal('downloading'), receivedBytes: z.number(), totalBytes: z.number() }),
  z.object({ state: z.literal('ready'), totalBytes: z.number() }),
  z.object({ state: z.literal('failed'), error: z.string(), receivedBytes: z.number(), totalBytes: z.number() }),
  /** Downloaded, but the engine failed to load: lines use a Mac voice until the next ride or Try again. */
  z.object({ state: z.literal('error'), error: z.string(), totalBytes: z.number() }),
])
export type NaturalVoicesStatus = z.infer<typeof NaturalVoicesStatusSchema>
const NaturalVoiceId = z.string().regex(/^[ab][fm]_[a-z]{2,20}$/)
/** Google sign-in and the CrankHog calendar mirrored there. Never carries a token. */
export const GoogleStatusSchema = z.object({
  /** A Google app is available: built into this build, or the rider's own. */
  configured: z.boolean(),
  /** This build carries CrankHog's own Google app, so riders needn't make one. */
  builtInApp: z.boolean(),
  connected: z.boolean(),
  email: z.string().optional(),
  /** The rider let CrankHog see when they're busy (Plan around my calendar). */
  busy: z.boolean().optional(),
  syncing: z.boolean(),
  lastSyncAt: z.number().optional(),
  lastError: z.string().optional(),
  /** Events CrankHog keeps in the calendar, as of the last sync. */
  eventCount: z.number().int().min(0).optional(),
  /** The signed-in account's CrankHog calendar, kept in backups so a new Mac carries on with it. */
  calendarId: z.string().max(300).optional(),
})
export type GoogleStatus = z.infer<typeof GoogleStatusSchema>

/** CrankHog's MCP server for Claude (src/main/mcp): whether it's serving, and how Claude finds it. */
export const McpStatusSchema = z.object({
  enabled: z.boolean(),
  running: z.boolean(),
  /** Claude connections open now. */
  clients: z.number(),
  error: z.string().nullable(),
  /** The command that adds CrankHog to Claude Code. */
  claudeCode: z.string(),
})
export type McpStatus = z.infer<typeof McpStatusSchema>
/** Ride with others (beta): what the OpenBikeNet connection in main is doing (core/openbikenet/session.ts ObnState). */
export const GroupRideStateSchema = z.object({
  status: z.enum(['off', 'idle', 'connecting', 'connected', 'waiting']),
  route: z.string().nullable(),
  riders: z.array(
    z.object({
      id: z.string(),
      app: z.string(),
      name: z.string(),
      lap: z.number(),
      distance: z.number(),
      speed: z.number(),
      power: z.number().nullable(),
      cadence: z.number().nullable(),
      heartRate: z.number().nullable(),
      at: z.number(),
    }),
  ),
  riding: z.boolean(),
  hold: z.enum(['simulated', 'name', 'refused']).nullable(),
  problem: z.string().nullable(),
  retryAt: z.number().nullable(),
})
export type GroupRideState = z.infer<typeof GroupRideStateSchema>
/** The rider on a shared track, from the ride (core/openbikenet/session.ts ObnRiderInput). */
const GroupRideRiderSchema = z.object({
  lap: z.number().int().min(0).max(1_000_000),
  distance: z.number().min(0).max(1_000_000),
  speed: z.number().min(0).max(200),
  power: z.number().min(0).max(5000).nullable(),
  cadence: z.number().min(0).max(500).nullable(),
  heartRate: z.number().min(0).max(500).nullable(),
})
const AiProviderSchema = z.enum(['anthropic', 'openai', 'grok', 'ollama', 'crankhog'])
const AiStatusSchema = z.object({
  provider: AiProviderSchema.nullable(),
  configured: z.boolean(),
  model: z.string().nullable(),
  keys: z.object({ anthropic: z.boolean(), openai: z.boolean(), grok: z.boolean() }),
  ollamaHost: z.string().optional(),
  breakerOpen: z.boolean(),
  /** The web and iPhone apps' calls through the account today (UTC), and the day's allowance (supabase/functions/ai). */
  daily: z.object({ used: z.number(), cap: z.number() }).optional(),
  /** AI set up for the rider on CrankHog's own key, where the server offers it: their plan and the month's use (supabase/functions/ai). */
  hosted: z
    .object({
      active: z.boolean(),
      status: z.string().nullable(),
      /** The plan (standard, plus, max) and whether it's paid by the month or the year. */
      plan: z.string().nullable(),
      cycle: z.string().nullable(),
      /** When this month of the plan ends: a yearly plan's AI runs a month at a time. */
      periodEnd: z.string().nullable(),
      /** When a cancellation or pause set in Paddle ends the plan. */
      endsAt: z.string().nullable(),
      used: z.number(),
      /** Extra months bought and not used yet, in months as bought. */
      extra: z.number(),
      small: z.boolean(),
      paused: z.boolean(),
    })
    .optional(),
})
/** A page of Paddle's to open, or why there isn't one (`code` "active": AI is set up already). */
const BillingLink = z.object({ url: z.string().url().max(2000).nullable(), error: z.string().optional(), code: z.string().optional() })
const HostedPlanSchema = z.enum(['standard', 'plus', 'max'])
const Cents = z.number().int().positive().max(1_000_000).nullable()
/** The plans on sale and their prices in cents (Paddle's, through supabase/functions/billing), or why they couldn't be read. */
const BillingPrices = z.object({ plans: z.array(z.object({ plan: HostedPlanSchema, month: Cents, year: Cents, extra: Cents })).max(3), error: z.string().optional() })
const AiResultSchema = z.object({ ok: z.boolean(), text: z.string().optional(), model: z.string().optional(), error: z.string().optional(), code: z.string().optional() })

/** A real calendar day, "2026-11-18": the shape alone would let "2026-13-45" through. */
const LocalDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number]
    const t = new Date(Date.UTC(y, m - 1, d))
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
  }, 'Not a real day')

/** Cloud sync (src/core/cloud, src/cloud). The page sends and fetches only 'data' records; keys, tokens and files stay with main. */
const CloudKind = z.string().min(1).max(100).regex(/^[a-zA-Z0-9:._-]+$/)
const CloudKey = z.string().min(1).max(1000)
const BlobPath = z.string().min(1).max(1100).regex(/^(?!files\/)(?!.*\.\.)[A-Za-z0-9:._/-]+$/)
export const CloudRecordSchema = z.object({
  scope: z.enum(['data', 'secrets', 'files']),
  kind: CloudKind,
  key: CloudKey,
  data: z.unknown(),
  blobPath: z.string().max(1100).nullable(),
  deleted: z.boolean(),
  hash: z.string().max(64).nullable(),
  changedAt: z.number(),
  deviceId: z.string().min(1).max(64),
  rev: z.number(),
})
const DataPushSchema = z.object({
  scope: z.literal('data'),
  kind: CloudKind.refine((k) => k === 'settings' || k === 'device' || k.startsWith('db:'), 'not a data kind'),
  key: CloudKey,
  data: z.unknown(),
  blobPath: BlobPath.nullable(),
  deleted: z.boolean(),
  hash: z.string().max(64).nullable(),
  changedAt: z.number(),
  deviceId: z.string().min(1).max(64),
  baseRev: z.number().int().min(0).optional(),
})
export const CloudStatusSchema = z.object({
  /** This build carries a cloud project (its URL and publishable key). */
  available: z.boolean(),
  signedIn: z.boolean(),
  email: z.string().nullable(),
  /** Main's own pass on the Mac: keys and tokens, files, the upload outbox. */
  syncing: z.boolean(),
  lastSyncAt: z.number().nullable(),
  lastError: z.string().nullable(),
  /** Deletes main held back: too many at once (a moved folder, say). The rider lets them through or brings the files back. */
  held: z.array(z.object({ kind: z.string(), count: z.number(), of: z.number() })),
})
export type CloudStatus = z.infer<typeof CloudStatusSchema>
const CloudResult = z.object({ ok: z.boolean(), error: z.string().optional(), code: z.string().optional() })

/**
 * Garmin Connect through the rider's CrankHog account (src/cloud/garmin.ts): whether they're connected, Garmin's
 * consent page to open, disconnecting, and the activities Garmin pushed since a server counter. No token ever comes.
 */
/** The most a workout or course sent to Garmin may be, as JSON text. */
export const GARMIN_PAYLOAD_MAX = 256_000

export const GarminOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('status') }),
  // `port`: the Mac's loopback listener for the sign-in's claim (main sets it, never the page)
  z.object({ op: z.literal('start'), port: z.number().int().min(1024).max(65535).optional() }),
  // the one-time claim Garmin's landing page gave the rider's browser: links the account for this session only
  z.object({ op: z.literal('finish'), claim: z.string().min(1).max(40) }),
  z.object({ op: z.literal('disconnect') }),
  // asks Garmin itself what the rider allows now
  z.object({ op: z.literal('check') }),
  z.object({ op: z.literal('activities'), since: z.number().int().min(0) }),
  // a workout core/workout/garmin-workout.ts built, onto a day in the rider's Garmin Connect (with no day: into their
  // Garmin workouts, a library workout's send), in place of `replace`
  z.object({
    op: z.literal('sendWorkout'),
    // a Garmin workout is a few kB; a multisport day's at most a few tens
    workout: z.record(z.string(), z.unknown()).refine((w) => JSON.stringify(w).length <= GARMIN_PAYLOAD_MAX, 'Too big for Garmin.'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    replace: z.number().int().positive().optional(),
    /** What it's sent for (the calendar entry's id, or a multisport day's ids): the server keeps one Garmin workout per key, so two devices sending it never make two. */
    key: z.string().min(1).max(400).optional(),
  }),
  z.object({ op: z.literal('removeWorkout'), workoutId: z.number().int().positive(), key: z.string().min(1).max(400).optional() }),
  // a route core/routes/garmin-course.ts built, to the rider's Garmin Connect courses, in place of `replace`
  z.object({ op: z.literal('sendCourse'), course: z.record(z.string(), z.unknown()).refine((c) => JSON.stringify(c).length <= GARMIN_PAYLOAD_MAX, 'Too big for Garmin.'), replace: z.number().int().positive().optional() }),
  z.object({ op: z.literal('removeCourse'), courseId: z.number().int().positive() }),
  // the rider's sleep and recovery days from `from` on (Health API; core/health/readiness.ts)
  z.object({ op: z.literal('health'), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
])
export type GarminOp = z.infer<typeof GarminOpSchema>

/** Claude on the web and phone, through the rider's CrankHog account (src/cloud/claude.ts): one channel, one op per call. */
export const ClaudeOpSchema = z.discriminatedUnion('op', [
  // the address to add in Claude, and each Claude signed in
  z.object({ op: z.literal('status') }),
  // the rider's yes to a sign-in Claude asked for (`asked`: what the web app's address carried)
  z.object({ op: z.literal('approve'), asked: z.string().regex(/^[A-Za-z0-9_-]{1,4000}$/), changes: z.boolean(), zone: z.string().max(64) }),
  z.object({ op: z.literal('changes'), on: z.boolean() }),
  z.object({ op: z.literal('zone'), zone: z.string().min(1).max(64) }),
  z.object({ op: z.literal('unlink'), id: z.string().uuid() }),
])
export type ClaudeOp = z.infer<typeof ClaudeOpSchema>

/** WHOOP through the rider's CrankHog account (src/cloud/whoop.ts): one channel, one op per call. */
export const WhoopOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('status') }),
  // `port`: the Mac's loopback listener for the sign-in's claim (main sets it, never the page)
  z.object({ op: z.literal('start'), port: z.number().int().min(1024).max(65535).optional() }),
  // the one-time claim WHOOP's landing page gave the rider's browser: links the account for this session only
  z.object({ op: z.literal('finish'), claim: z.string().min(1).max(40) }),
  z.object({ op: z.literal('disconnect') }),
  // asks the server to read WHOOP again (it does so at most every 15 minutes)
  z.object({ op: z.literal('sync') }),
  // the morning check-in: as it is, and turned on or off (null leaves one as it is)
  z.object({ op: z.literal('morning') }),
  z.object({ op: z.literal('setMorning'), notify: z.boolean().nullable(), text: z.boolean().nullable(), zone: z.string().max(64).nullable() }),
  // the rider's days from `from` on (core/health/readiness.ts)
  z.object({ op: z.literal('health'), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
])
export type WhoopOp = z.infer<typeof WhoopOpSchema>

/** Links other workout apps send through (src/cloud/workout-links.ts): one channel, one op per call. */
export const WorkoutLinkOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list') }),
  z.object({ op: z.literal('create'), name: z.string().trim().min(1).max(40) }),
  z.object({ op: z.literal('remove'), id: z.string().uuid() }),
])
export type WorkoutLinkOp = z.infer<typeof WorkoutLinkOpSchema>

/** Friends, the feed, kudos, comments and challenges (src/cloud/community.ts): one channel, one op per call. */
const ActivityPushSchema = z.object({
  rideId: z.string().min(1).max(80),
  startedAt: z.number(),
  name: z.string().min(1).max(120),
  kind: z.string().min(1).max(20),
  movingS: z.number().int().min(0),
  distanceM: z.number().min(0),
  climbM: z.number().min(0).nullable(),
  kj: z.number().min(0),
  tss: z.number().nullable(),
  avgPower: z.number().nullable(),
  np: z.number().nullable(),
  avgHr: z.number().nullable(),
  ftpW: z.number().nullable(),
  weightKg: z.number().nullable(),
  powerTrace: z.array(z.number().int().min(0).max(32_767)).max(120).nullable(),
  // the ride page (core/community/share.ts sharedRide): checked for size here, and by the database
  detail: z.record(z.string(), z.unknown()).nullable().refine((d) => d === null || JSON.stringify(d).length <= 250_000, 'ride page too big'),
  streamsPath: z.string().regex(/^community\/[A-Za-z0-9_.:-]{1,80}\.json\.gz$/).nullable(),
  // Sir Loin's race, bridges, climbs, the coach's shout-out (core/community/extras.ts)
  extras: z.record(z.string(), z.unknown()).nullable().optional().refine((x) => !x || JSON.stringify(x).length <= 16_000, 'ride extras too big'),
  // a Garmin ride's: what its copy and card were made under (core/community/garmin-share.ts garminShapeOf)
  garminShape: z.number().int().min(0).max(32767).nullable().optional(),
})
const Uuid = z.string().uuid()
/** A sport_shares row's id: a Garmin activity's, or one the rider logged themselves (as the database checks it). */
const SportShareId = z.string().regex(/^(garmin-[0-9]{1,16}|own-[0-9A-Za-z_-]{1,64})$/)
/** What kudos, a reaction or a comment is on: a ride, or a run, swim or other session (its sport_shares row). */
const SocialOnSchema = z.enum(['ride', 'sport']).optional()
/** Something a rider writes for friends (a status, a cheer, a crew's name): no listed words. */
const Said = (max: number) => z.string().trim().min(1).max(max).refine((b) => !hasBlockedWords(b), 'Community doesn’t allow one of the words in that.')
const SocialMetricSchema = z.enum(['distance', 'time', 'climb', 'kj', 'tss', 'rides'])
const DuelMetricSchema = z.enum(['distance', 'time', 'climb', 'kj', 'tss'])
const Json = (max: number) => z.record(z.string(), z.unknown()).refine((x) => JSON.stringify(x).length <= max, 'too big')
const ChallengeId = z.string().regex(/^\d{4}-\d{2}:[a-z0-9-]{1,40}$/)
// a crew race's book (core/crew-race/types.ts Leg): checked again by the database
const RiderId = z.string().uuid()
/** A Hogbucks stake: 1 to 1,000 a bet (the database's cap). */
const Stake = z.number().int().min(1).max(1_000)
/** A tap's key: the same key twice does one thing (the database's `p_key`). */
const TapKey = z.string().regex(/^[A-Za-z0-9-]{8,64}$/)
const OddsSchema = z.number().int().min(-100_000).max(100_000).refine((o) => Math.abs(o) >= 100, 'odds')
const LegSchema = z.discriminatedUnion('market', [
  z.object({ market: z.literal('ou'), rider: RiderId, side: z.enum(['under', 'over']), lineS: z.number().int().min(60).max(172_800), odds: OddsSchema }),
  z.object({ market: z.literal('h2h'), rider: RiderId, other: RiderId, odds: OddsSchema }),
  z.object({ market: z.literal('fastest'), rider: RiderId, odds: OddsSchema }),
])
const RaceKindSchema = z.enum(['road', 'gran-fondo', 'gravel', 'time-trial', 'tri-sprint', 'tri-olympic', 'tri-70.3', 'tri-full', 'other'])
const DbJson = (max: number) => z.record(z.string(), z.unknown()).refine((x) => jsonbBytes(x) <= max, 'too big')
const CrewRacePatchSchema = z.object({
  name: Said(80).optional(),
  raceOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startsAt: z.number().min(0).max(8.64e15).optional(),
  kind: RaceKindSchema.optional(),
  bunch: z.boolean().optional(),
  // the race's facts (core/crew-race/info.ts) and courses (core/crew-race/course.ts), read again by the database's readers
  info: DbJson(RACE_INFO_DB_BYTES).nullable().optional(),
  bikeCourse: DbJson(COURSE_DB_BYTES).nullable().optional(),
  runCourse: DbJson(COURSE_DB_BYTES).nullable().optional(),
  swimCourse: DbJson(COURSE_DB_BYTES).nullable().optional(),
})
export const CommunityOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('profile') }),
  z.object({
    op: z.literal('saveProfile'),
    profile: z.object({
      displayName: z.string().min(1).max(40),
      photo: z.string().max(60_000).nullable(),
      ftpW: z.number().int().min(30).max(800).nullable(),
      weightKg: z.number().min(25).max(250).nullable(),
      shareRides: z.boolean(),
      status: Said(80).nullable().optional(),
      // whether other riders can find them by name; left out, the cloud's stays as it is
      findable: z.boolean().optional(),
      // the profile card (core/community/profile-card.ts): checked for size here as the database counts it, and by the database.
      // Left out, the card in the cloud stays as it is.
      card: z
        .record(z.string(), z.unknown())
        .refine((x) => jsonbBytes(x) <= CARD_DB_BYTES, 'profile card too big')
        .nullable()
        .optional(),
      // the avatar (core/avatar/card.ts): item and colour ids. Left out, the avatar in the cloud stays as it is.
      avatar: z
        .record(z.string(), z.unknown())
        .refine((x) => jsonbBytes(x) <= 2048, 'avatar too big')
        .nullable()
        .optional(),
    }),
  }),
  z.object({ op: z.literal('setRiding'), on: z.boolean() }),
  z.object({ op: z.literal('rideWithFriends'), on: z.boolean(), watts: z.number().int().min(0).max(3000).nullable(), paused: z.boolean() }),
  z.object({ op: z.literal('friendsRidingWithFriends') }),
  z.object({ op: z.literal('ridingBeside'), rider: Uuid }),
  // texts when friends ride (core/community/ride-texts.ts); the number only ever goes up, written in full
  z.object({ op: z.literal('rideTextsAvailable') }),
  z.object({ op: z.literal('rideTexts') }),
  z.object({ op: z.literal('rideTextsSet'), on: z.boolean().nullable(), tellFriends: z.boolean().nullable(), zone: z.string().max(64).nullable() }),
  z.object({ op: z.literal('rideTextsForget') }),
  z.object({ op: z.literal('rideTextsCode'), phone: z.string().regex(/^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/) }),
  z.object({ op: z.literal('rideTextsVerify'), code: z.string().regex(/^[0-9]{6}$/), zone: z.string().max(64).nullable() }),
  // push notifications when friends ride: this device's Web Push subscription or APNs token
  z.object({
    op: z.literal('pushRegister'),
    kind: z.enum(['web', 'apns']),
    endpoint: z.string().min(16).max(1024),
    p256dh: z.string().max(128).nullable(),
    auth: z.string().max(64).nullable(),
    zone: z.string().max(64).nullable(),
  }),
  z.object({ op: z.literal('pushUnregister'), endpoint: z.string().max(1024) }),
  z.object({ op: z.literal('pushRegistered'), endpoint: z.string().max(1024) }),
  z.object({ op: z.literal('alertClaim'), riders: z.array(Uuid).max(20), zone: z.string().max(64).nullable() }),
  z.object({ op: z.literal('markSeen'), on: z.boolean() }),
  z.object({ op: z.literal('riderProfile'), userId: Uuid }),
  z.object({ op: z.literal('riderAvatar'), userId: Uuid }),
  z.object({ op: z.literal('wave'), to: Uuid, back: z.boolean() }),
  // ms since 1970: within what a date can hold, so it always makes a timestamp
  z.object({ op: z.literal('waves'), since: z.number().min(0).max(8.64e15) }),
  z.object({ op: z.literal('friendsNow') }),
  z.object({ op: z.literal('kudosCounts'), other: Uuid.optional() }),
  z.object({ op: z.literal('inboxActivity'), since: z.number().min(0).max(8.64e15) }),
  z.object({ op: z.literal('feedRide'), activityId: Uuid }),
  z.object({ op: z.literal('react'), activityId: Uuid, kind: z.enum(['fire', 'strong', 'chapeau', 'hog']), on: z.boolean(), of: SocialOnSchema }),
  // duels, cheers and gifts between friends
  z.object({ op: z.literal('duels') }),
  z.object({ op: z.literal('startDuel'), opponent: Uuid, metric: DuelMetricSchema, startsAt: z.number(), endsAt: z.number() }),
  z.object({ op: z.literal('answerDuel'), id: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('cancelDuel'), id: Uuid }),
  z.object({ op: z.literal('duelScores'), ids: z.array(Uuid).max(300) }),
  z.object({ op: z.literal('cheers') }),
  z.object({ op: z.literal('sendCheer'), to: Uuid, raceOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), raceName: z.string().max(80).nullable(), body: Said(280) }),
  z.object({ op: z.literal('deleteCheer'), id: Uuid }),
  z.object({ op: z.literal('gifts') }),
  z.object({ op: z.literal('sendGift'), to: Uuid, workout: Json(128_000), name: z.string().trim().min(1).max(120), note: Said(280).nullable() }),
  z.object({ op: z.literal('answerGift'), id: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('deleteGift'), id: Uuid }),
  // crews and custom challenges
  z.object({ op: z.literal('crews') }),
  z.object({ op: z.literal('createCrew'), name: Said(40) }),
  z.object({ op: z.literal('inviteToCrew'), crew: Uuid, user: Uuid }),
  z.object({ op: z.literal('answerCrew'), crew: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('crewCode'), crew: Uuid }),
  z.object({ op: z.literal('resetCrewCode'), crew: Uuid }),
  z.object({ op: z.literal('joinCrewByCode'), code: z.string().regex(/^[A-HJKMNP-Z2-9]{8}$/) }),
  z.object({ op: z.literal('removeFromCrew'), crew: Uuid, user: Uuid }),
  z.object({ op: z.literal('makeCrewCaptain'), crew: Uuid, user: Uuid }),
  z.object({ op: z.literal('leaveCrew'), crew: Uuid }),
  z.object({ op: z.literal('renameCrew'), crew: Uuid, name: Said(40) }),
  z.object({ op: z.literal('setCrewJourney'), crew: Uuid, courseId: z.string().regex(/^[a-z0-9-]{1,60}$/).nullable() }),
  z.object({ op: z.literal('deleteCrew'), crew: Uuid }),
  z.object({ op: z.literal('crewBoard'), crew: Uuid, from: z.number(), to: z.number() }),
  z.object({ op: z.literal('challenges') }),
  z.object({
    op: z.literal('createChallenge'),
    challenge: z.object({ title: Said(60), metric: SocialMetricSchema, goal: z.number().positive().max(1e8), startsAt: z.number(), endsAt: z.number(), invite: z.array(Uuid).max(30) }),
  }),
  z.object({ op: z.literal('answerChallenge'), id: Uuid, join: z.boolean() }),
  z.object({ op: z.literal('deleteChallenge'), id: Uuid }),
  z.object({ op: z.literal('challengeBoard'), id: Uuid }),
  // a crew's race, its book and its smack board (cloud/crew-race.ts)
  z.object({ op: z.literal('crewRace'), crew: Uuid }),
  z.object({ op: z.literal('crewAvatars'), crew: Uuid }),
  z.object({ op: z.literal('setCrewRace'), crew: Uuid, patch: CrewRacePatchSchema }),
  z.object({ op: z.literal('clearCrewRace'), crew: Uuid }),
  z.object({ op: z.literal('joinCrewRace'), race: Uuid, shares: z.boolean(), inBook: z.boolean() }),
  z.object({ op: z.literal('raceField'), race: Uuid }),
  z.object({ op: z.literal('sweepCrewPictures') }),
  z.object({ op: z.literal('leaveCrewRace'), race: Uuid }),
  z.object({ op: z.literal('saveRaceCard'), race: Uuid, card: DbJson(RACE_CARD_DB_BYTES), shares: z.boolean() }),
  z.object({ op: z.literal('retuneRaceLine'), race: Uuid, card: DbJson(RACE_CARD_DB_BYTES), shares: z.boolean() }),
  z.object({ op: z.literal('saveRaceResult'), race: Uuid, status: z.enum(['finished', 'dnf', 'dns']), seconds: z.number().int().min(60).max(172_800).nullable() }),
  z.object({ op: z.literal('raceEntries'), race: Uuid }),
  z.object({ op: z.literal('askBookie'), race: Uuid, user: Uuid }),
  z.object({ op: z.literal('answerBookie'), race: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('dropBookie'), race: Uuid }),
  z.object({ op: z.literal('bookieAsks') }),
  z.object({
    op: z.literal('placeBet'),
    race: Uuid,
    via: z.enum(['book', 'offer']),
    legs: z.array(LegSchema).min(1).max(6),
    odds: OddsSchema,
    stake: z.number().int().min(1).max(1_000),
    // dollars (play money, $1 to $100, settled outside the app) or Hogbucks (1 to 1,000, held and paid by the database)
    currency: z.enum(['usd', 'hog']).optional(),
    key: TapKey.optional(),
  }),
  z.object({ op: z.literal('setBookHogbucks'), race: Uuid, on: z.boolean() }),
  z.object({ op: z.literal('bookHogbucks'), race: Uuid }),
  z.object({ op: z.literal('settleRaceBets'), race: Uuid }),
  z.object({ op: z.literal('takeBet'), id: Uuid }),
  z.object({ op: z.literal('cancelBet'), id: Uuid }),
  z.object({ op: z.literal('raceBets'), race: Uuid }),
  z.object({ op: z.literal('markSquare'), race: Uuid, payer: Uuid, amount: z.number().positive().max(9_999_999), on: z.boolean() }),
  z.object({ op: z.literal('raceSquares'), race: Uuid }),
  z.object({ op: z.literal('raceHours'), race: Uuid }),
  z.object({ op: z.literal('raceList'), race: Uuid }),
  z.object({
    op: z.literal('addRaceListItem'),
    race: Uuid,
    list: z.enum(['week', 'pack']),
    slot: z.string().regex(/^(\d{4}-\d{2}-\d{2}|swim|bike|run|morning)$/).nullable(),
    body: Said(120),
  }),
  z.object({ op: z.literal('answerRaceListItem'), id: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('dropRaceListItem'), id: Uuid }),
  z.object({ op: z.literal('raceListAsks') }),
  z.object({
    op: z.literal('crewPost'),
    crew: Uuid,
    post: z
      .object({
        id: Uuid,
        body: Said(280).nullable(),
        sticker: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable(),
        picture: z.boolean(),
        mentions: z.array(Uuid).max(10),
      })
      .refine((p) => p.body !== null || p.sticker !== null || p.picture, 'empty post'),
  }),
  z.object({ op: z.literal('deleteCrewPost'), id: Uuid }),
  z.object({ op: z.literal('reactCrewPost'), id: Uuid, kind: z.enum(['fire', 'strong', 'chapeau', 'hog']), on: z.boolean() }),
  z.object({ op: z.literal('crewPosts'), crew: Uuid, before: z.number().min(0).max(8.64e15).nullable(), limit: z.number().int().min(1).max(100) }),
  z.object({ op: z.literal('crewMentions'), since: z.number().min(0).max(8.64e15) }),
  z.object({ op: z.literal('crewPicture'), path: z.string().regex(/^[0-9a-f-]{36}\/crew\/[0-9a-f-]{36}\.jpg$/) }),
  z.object({ op: z.literal('friends') }),
  z.object({ op: z.literal('addFriend'), who: z.string().min(1).max(320) }),
  z.object({ op: z.literal('askCrewmate'), other: Uuid }),
  z.object({ op: z.literal('crewmates') }),
  z.object({ op: z.literal('searchRiders'), query: z.string().min(1).max(60) }),
  z.object({ op: z.literal('askRider'), other: Uuid }),
  z.object({ op: z.literal('answerFriend'), from: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('removeFriend'), other: Uuid }),
  z.object({ op: z.literal('publish'), activities: z.array(ActivityPushSchema).max(200), how: z.enum(['keep', 'refresh']).optional() }),
  z.object({ op: z.literal('joinedAt') }),
  z.object({ op: z.literal('unpublish'), rideIds: z.array(z.string().min(1).max(80)).max(500) }),
  z.object({ op: z.literal('unpublishSynced') }),
  z.object({ op: z.literal('unpublishGarmin') }),
  // the sessions the rider logged themselves (core/community/session-share.ts)
  z.object({ op: z.literal('unpublishSessions') }),
  // a rider's Garmin runs, swims and the rest (core/community/garmin-share.ts SportSharePush)
  z.object({
    op: z.literal('publishSports'),
    rows: z
      .array(
        z.object({
          shareId: SportShareId,
          startedAt: z.number(),
          name: z.string().min(1).max(120),
          sport: z.enum(['run', 'swim', 'other']),
          movingS: z.number().int().min(0),
          distanceM: z.number().min(0),
          climbM: z.number().min(0).nullable(),
          path: z.string().regex(/^community\/garmin-[0-9]{1,16}\.json\.gz$/).nullable(),
          shape: z.number().int().min(0).max(32767).nullable().optional(),
        }),
      )
      .max(200),
  }),
  z.object({ op: z.literal('unpublishSports'), shareIds: z.array(SportShareId).max(500) }),
  z.object({ op: z.literal('garminRows') }),
  z.object({ op: z.literal('dropGarminCopies'), shareIds: z.array(z.string().regex(/^garmin-[0-9]{1,16}$/)).max(5000), shape: z.number().int().min(0).max(32767), noHr: z.boolean() }),
  z.object({ op: z.literal('sportShares'), from: z.number(), to: z.number(), userId: Uuid.optional(), feed: z.boolean().optional() }),
  z.object({ op: z.literal('garminShare'), id: Uuid, from: z.enum(['ride', 'sport']) }),
  z.object({ op: z.literal('activities'), from: z.number(), to: z.number() }),
  z.object({ op: z.literal('feed'), limit: z.number().int().min(1).max(100), before: z.number().optional() }),
  // a rider's profile's Activities tab (core/community/rider-activities.ts)
  z.object({ op: z.literal('riderActivities'), userId: Uuid, filter: z.enum(ACTIVITY_FILTERS), limit: z.number().int().min(1).max(50), before: z.number().optional(), hide: z.array(z.enum(TOTALS_KINDS)).max(2).optional() }),
  z.object({ op: z.literal('ride'), activityId: Uuid }),
  z.object({ op: z.literal('rideStreams'), activityId: Uuid }),
  z.object({ op: z.literal('kudos'), activityId: Uuid, on: z.boolean(), of: SocialOnSchema }),
  z.object({
    op: z.literal('comment'),
    activityId: Uuid,
    of: SocialOnSchema,
    body: z.string().trim().min(1).max(500).refine((b) => !hasBlockedWords(b), 'Community doesn’t allow one of the words in that comment.'),
  }),
  z.object({ op: z.literal('deleteComment'), id: Uuid }),
  z.object({ op: z.literal('entries'), challengeIds: z.array(ChallengeId).max(20) }),
  z.object({ op: z.literal('join'), challengeId: ChallengeId, on: z.boolean() }),
  // reporting and blocking (core/community/safety.ts)
  z.object({
    op: z.literal('report'),
    kind: z.enum(['ride', 'comment', 'rider', 'cheer', 'gift', 'crew', 'challenge', 'crew_post', 'crew_race', 'crew_list_item', 'watch_cheer', 'hog_name', 'hog_board']),
    targetId: Uuid,
    reason: z.enum(['offensive', 'harassment', 'sexual', 'spam', 'other']),
    note: z.string().trim().max(REPORT_NOTE_MAX).nullable(),
  }),
  z.object({ op: z.literal('block'), other: Uuid }),
  z.object({ op: z.literal('unblock'), other: Uuid }),
  z.object({ op: z.literal('blocks') }),
  z.object({ op: z.literal('agreeToTerms'), version: z.string().min(1).max(20) }),
  // Hogbucks (src/cloud/hogbucks.ts): the piggy bank, the meter, paying workouts once ever
  z.object({ op: z.literal('hogbucksMe'), feed: z.boolean().optional() }),
  z.object({ op: z.literal('hogbucksLedger'), before: z.number().int().positive().optional(), limit: z.number().int().min(1).max(200).optional() }),
  z.object({ op: z.literal('hogbucksPaidRefs'), since: z.number() }),
  z.object({
    op: z.literal('hogbucksEarn'),
    kind: z.enum(['db:rides', 'db:activities', 'db:garminActivities']),
    key: z.string().min(1).max(200),
    // Garmin's five zones, and the max heart rate they were worked out from (*_hogbucks_garmin_zones.sql)
    zoneS: z.array(z.number().int().min(0).max(7 * 86_400)).length(5),
    basis: z.string().regex(/^[a-z][a-z0-9-]{0,23}$/),
    max: z.number().int().min(120).max(230),
  }),
  z.object({ op: z.literal('hogbucksFtp'), key: z.string().min(1).max(200) }),
  z.object({ op: z.literal('hogbucksCard'), userId: Uuid }),
  z.object({ op: z.literal('hogbucksPrices') }),
  z.object({ op: z.literal('hogbucksOwned') }),
  z.object({ op: z.literal('hogbucksBuy'), item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksUse'), item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksBurn'), amount: z.number().int().min(1).max(10_000_000), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  // the watch tray (core/hogbucks/tray.ts): a gift or prank for a friend riding now; the database checks the rest
  z.object({
    op: z.literal('hogbucksSend'),
    rider: Uuid,
    item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
    amount: z.number().int().min(0).max(1_000_000).nullable(),
    key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  }),
  z.object({ op: z.literal('hogbucksWatchMode'), mode: z.enum(DARE_MODES as unknown as [DareMode, ...DareMode[]]) }),
  // pets that grow with treats (*_hogbucks_pet_growth.sql): a treat, a diet, a watcher's toss, and the rider's app
  // saying its room plays tossed treats
  z.object({ op: z.literal('hogbucksFeedPet'), pet: z.string().regex(/^[a-z]{2,20}$/), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksDietPet'), pet: z.string().regex(/^[a-z]{2,20}$/), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksTossTreat'), rider: Uuid, amount: z.number().int().min(0).max(1_000_000).nullable(), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksWatchTreats') }),
  z.object({ op: z.literal('hogbucksShaveBlocked') }),
  // Hogbucks with friends (src/cloud/hogbucks-social.ts): the boards, the year in review, a profile's boars
  z.object({ op: z.literal('hogbucksBoards'), period: z.enum(['all', 'year']) }),
  z.object({ op: z.literal('hogbucksWeek'), from: z.number().int().nonnegative() }),
  z.object({ op: z.literal('hogbucksYear'), userId: Uuid, year: z.number().int().min(2026).max(2100) }),
  z.object({ op: z.literal('hogbucksSocialCard'), userId: Uuid }),
  // the shop's coach and profile shelves (*_hogbucks_shop_coach.sql): flair, the bribe, the roast
  z.object({ op: z.literal('hogbucksMyFlair') }),
  z.object({ op: z.literal('hogbucksWear'), slot: z.enum(['title', 'frame', 'wave']), item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/).nullable() }),
  z.object({ op: z.literal('hogbucksBribe'), what: z.string().regex(/^[a-z-]{1,20}$/), coach: z.string().regex(/^[a-z0-9-]{1,60}$/).nullable(), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksRoast'), friend: Uuid, coach: z.string().regex(/^[a-z0-9-]{1,60}$/).nullable(), line: z.number().int().min(0).max(999), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksRoastsWaiting') }),
  z.object({ op: z.literal('hogbucksRoastPlayed'), id: Uuid }),
  z.object({ op: z.literal('hogbucksRoastMode'), mode: z.enum(['off', 'pranks', 'wave', 'anytime']) }),
  z.object({ op: z.literal('hogbucksRoastsBack') }),
  // the shop's silly shelf (core/hogbucks/silly.ts): names, the statue, billboards on friends' roads, what friends see
  z.object({ op: z.literal('hogbucksSillyRoad') }),
  z.object({ op: z.literal('hogbucksShowcase'), userId: Uuid }),
  z.object({
    op: z.literal('hogbucksNameSet'),
    kind: z.enum(['star', 'hill']),
    name: z.string().min(1).max(60),
    course: z.string().regex(/^[a-z0-9-]{1,60}$/).nullable(),
    climb: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable(),
  }),
  z.object({ op: z.literal('hogbucksStatueSet'), course: z.string().regex(/^[a-z0-9-]{1,60}$/), atM: z.number().int().min(0).max(10_000_000) }),
  z.object({ op: z.literal('hogbucksBoardBuy'), friend: Uuid, words: z.string().min(1).max(80), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksBoardDown'), id: Uuid }),
  z.object({ op: z.literal('hogbucksBoardsMine') }),
  // dares (core/hogbucks/dares.ts): the watcher's dare and storm chip-in, the rider's gate, start and result
  z.object({ op: z.literal('hogbucksDare'), rider: Uuid, item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), double: z.boolean(), stake: z.number().int().min(0).max(1_000_000), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksStorm'), rider: Uuid, amount: z.number().int().min(1).max(1_000), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksDareGate'), open: z.boolean(), shield: z.boolean(), budget: z.number().int().min(0).max(180), offer: z.array(z.string().regex(/^[a-z][a-z0-9-]{1,39}$/)).max(20) }),
  z.object({ op: z.literal('hogbucksDareStart'), id: Uuid }),
  z.object({ op: z.literal('hogbucksDareResult'), id: Uuid, result: z.string().regex(/^(pass|fail|void|declined|[pf]{3})$/) }),
  z.object({ op: z.literal('hogbucksDaresMine'), since: z.number().finite() }),
  z.object({ op: z.literal('hogbucksDareWire') }),
  // usage stats (src/cloud/usage.ts, core/usage/usage-events.ts): the rider's own events in batches, and their switch
  z.object({
    op: z.literal('usageTrack'),
    platform: z.enum(['mac', 'web', 'iphone']),
    version: z.string().max(40),
    session: z.string().regex(/^[A-Za-z0-9-]{8,40}$/),
    events: z
      .array(
        z.object({
          name: z.enum(Object.keys(USAGE_EVENTS) as [UsageName, ...UsageName[]]),
          at: z.number().finite(),
          props: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,23}$/), z.union([z.string().min(1).max(60), z.number().finite(), z.boolean()])).refine((p) => Object.keys(p).length <= 8),
        }),
      )
      .min(1)
      .max(BATCH_MAX),
  }),
  z.object({ op: z.literal('usageOn') }),
  z.object({ op: z.literal('usageSet'), on: z.boolean() }),
  // the admin page (*_usage_admin.sql): only accounts in usage_admins get anything
  z.object({ op: z.literal('usageIsAdmin') }),
  z.object({ op: z.literal('usageReport') }),
  // bets, the crew pot, the Big Hog and side earnings (core/hogbucks/bets.ts, crew-pot.ts, big-hog.ts, hype.ts)
  z.object({ op: z.literal('hogbucksMyBets') }),
  z.object({ op: z.literal('hogbucksChallenge'), other: Uuid, metric: z.enum(['zone', 'days', 'longest', 'ftp20']), stake: Stake, key: TapKey }),
  z.object({ op: z.literal('hogbucksAnswerChallenge'), bet: Uuid, accept: z.boolean() }),
  z.object({ op: z.literal('hogbucksPostBounty'), crew: Uuid, metric: z.enum(['zone', 'kj']), stake: Stake, key: TapKey }),
  z.object({ op: z.literal('hogbucksEnterBounty'), bet: Uuid }),
  z.object({ op: z.literal('hogbucksCallShot'), metric: z.enum(['zone', 'power']), value: z.number().min(0).max(100_000), stake: Stake, crew: Uuid.nullable(), key: TapKey }),
  z.object({ op: z.literal('hogbucksCancelBet'), bet: Uuid }),
  z.object({ op: z.literal('hogbucksSettle'), bet: Uuid }),
  z.object({ op: z.literal('hogbucksSetHouse'), on: z.boolean() }),
  z.object({ op: z.literal('hogbucksBigHog') }),
  z.object({ op: z.literal('hogbucksBigHogUnlocks') }),
  z.object({ op: z.literal('hogbucksFeedBigHog'), amount: z.number().int().min(1).max(10_000_000), key: TapKey }),
  z.object({ op: z.literal('hogbucksCrew'), crew: Uuid }),
  z.object({ op: z.literal('hogbucksCrewDues'), crew: Uuid, amount: z.number().int().min(1).max(1_000), key: TapKey }),
  z.object({ op: z.literal('hogbucksCrewBuy'), crew: Uuid, item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), key: TapKey }),
  z.object({ op: z.literal('hogbucksRaceFinish'), race: Uuid }),
  z.object({ op: z.literal('hogbucksHypeChip'), rider: Uuid, amount: z.number().int().min(1).max(1_000), lengthS: z.number().int().min(0).max(86_400).nullable(), key: TapKey }),
  z.object({ op: z.literal('hogbucksHypeSettle'), hype: Uuid }),
  z.object({ op: z.literal('hogbucksMyHype') }),
  // boar chases (core/hogbucks/boars.ts)
  z.object({ op: z.literal('hogbucksBoar'), rider: Uuid, item: z.string().regex(/^boar-[a-z]{1,20}$/), double: z.boolean(), stake: z.number().int().min(0).max(1_000_000), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksStampede'), rider: Uuid, amount: z.number().int().min(1).max(1_000), key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/) }),
  z.object({ op: z.literal('hogbucksBoarResult'), id: Uuid, result: z.enum(['pass', 'fail', 'void', 'declined']) }),
  z.object({ op: z.literal('hogbucksBoarWire') }),
  z.object({ op: z.literal('hogbucksBoarCounts'), userId: Uuid }),
  z.object({ op: z.literal('hogbucksBoarsMine'), since: z.number().finite() }),
  // Hoggeymon's own calls, which it checks itself (`@game/cloud`); a build without the game refuses them
  z.object({ op: z.literal('game'), call: z.looseObject({ op: z.string().max(40) }) }),
])
export type CommunityOp = z.infer<typeof CommunityOpSchema>

/** Watching a friend ride, live (src/cloud/watch.ts): the rider's room, and a seat in a friend's. */
export const WatchOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('room'), open: z.boolean().nullable(), fresh: z.boolean() }),
  z.object({ op: z.literal('signal'), signal: RiderSignalSchema }),
  z.object({ op: z.literal('leaveRoom') }),
  z.object({ op: z.literal('reset'), off: z.boolean() }),
  z.object({ op: z.literal('join'), rider: Uuid }),
  // what the watcher rides and arrives by (Hogbucks' Your cloud): the database passes on only what they own
  z.object({ op: z.literal('here'), on: z.boolean(), ride: z.string().regex(SKY_RIDE_ID).nullable().optional(), entrance: z.string().regex(SKY_ENTRANCE_ID).nullable().optional() }),
  z.object({
    op: z.literal('cheer'),
    body: z.string().trim().min(1).max(CHEER_MAX).refine((b) => !hasBlockedWords(b), 'Community doesn’t allow one of the words in that.').nullable(),
    emote: z.enum(EMOTES).nullable(),
  }),
  z.object({ op: z.literal('leave') }),
])
export type WatchOpReq = z.infer<typeof WatchOpSchema>

const ProfileId = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/)
const ProfileName = z.string().trim().min(1).max(MAX_PROFILE_NAME)
export const ProfilesStateSchema = z.object({
  current: ProfileId,
  profiles: z.array(z.object({ id: ProfileId, name: z.string().nullable(), createdAt: z.number() })),
  /** More than one profile, and this launch wasn't a switch: ask who's riding, once. */
  ask: z.boolean(),
})
export type ProfilesState = z.infer<typeof ProfilesStateSchema>
/** A refusal says why in words the rider reads (`problem`). */
const ProfileResult = z.object({ ok: z.boolean(), problem: z.string().optional() })

export const invoke = {
  'app.ping': {
    req: z.object({ msg: z.string().max(200) }),
    res: z.object({ pong: z.string(), version: z.string(), platform: z.string() }),
  },
  'app.info': {
    req: Empty,
    res: z.object({
      version: z.string(),
      electron: z.string(),
      chrome: z.string(),
      node: z.string(),
      userData: z.string(),
      documents: z.string(),
      isPackaged: z.boolean(),
      isTest: z.boolean(),
      /** Start with simulated devices (CRANKHOG_SIM=1). */
      sim: z.boolean(),
      /** Allow time warp > 1x (only ever honoured while all devices are simulated). */
      warp: z.number(),
      /** macOS version and CPU, for bug reports. */
      os: z.string(),
      arch: z.string(),
    }),
  },
  /** Opens a pre-filled GitHub issue in the browser. Main builds the URL: the renderer can't point it anywhere else. */
  'support.reportBug': {
    req: z.object({ title: z.string().min(1).max(200), body: z.string().min(1).max(30_000) }),
    res: z.object({ ok: z.boolean(), trimmed: z.boolean() }),
  },

  // ---- in-app updates (signed Mac builds only) ----
  'update.status': { req: Empty, res: UpdateStatusSchema },
  /** Checks GitHub now; with auto updates on, an update found starts downloading. */
  'update.check': { req: Empty, res: UpdateStatusSchema },
  /** Downloads an update found while automatic updates were off. */
  'update.download': { req: Empty, res: UpdateStatusSchema },
  /** Quits and installs a downloaded update. Refused (ok: false) unless one is ready. */
  'update.install': { req: Empty, res: Ok },

  // ---- natural coach voices (Mac app only) ----
  'voices.status': { req: Empty, res: NaturalVoicesStatusSchema },
  /** Starts (or resumes) the download; progress comes as voices.status events. */
  'voices.download': { req: Empty, res: NaturalVoicesStatusSchema },
  /** Stops a download, keeping what it got so far for the next one to pick up. */
  'voices.stop': { req: Empty, res: NaturalVoicesStatusSchema },
  /** Stops a download and deletes the voices, part-downloaded files and all. */
  'voices.remove': { req: Empty, res: NaturalVoicesStatusSchema },
  /** Says one chunk of a line (see speechChunks): mono audio at `sampleRate`. Chunks are made in the order asked. */
  'voices.say': {
    req: z.object({ text: z.string().trim().min(1).max(400), voice: NaturalVoiceId, speed: z.number().min(0.5).max(2) }),
    res: z.object({ ok: z.boolean(), pcm: z.custom<Float32Array>((v) => v instanceof Float32Array).optional(), sampleRate: z.number().optional(), error: z.string().optional() }),
  },
  /** Forgets every chunk still waiting to be made (the coach was cut off or muted). */
  'voices.hush': { req: Empty, res: Ok },
  /** Starts the voice process and loads its engine, so the first line of a ride isn't slow. `retry`: also after the engine failed to load (a ride is starting, or Try again). */
  'voices.warm': { req: z.object({ retry: z.boolean().optional() }).strict(), res: Ok },
  /** Whether the voice engine loads in this build (the packaged-app self-test). */
  'voices.check': { req: Empty, res: z.object({ ok: z.boolean(), runtime: z.string().nullable(), error: z.string().nullable() }) },

  // ---- Operation Hoarfrost (src/main/missions) ----
  /** The footage's state, or (`download`) start fetching it; progress is read by asking again. */
  'mission.footage': { req: z.object({ op: z.enum(['status', 'download']) }).strict(), res: MissionFootageStatusSchema },
  /** One clip's bytes, checked against its SHA-256, for the page to play from a blob. */
  'mission.clip': { req: z.object({ clip: MissionClipId }).strict(), res: z.object({ bytes: z.instanceof(Uint8Array) }) },

  // ---- settings (main-owned JSON) ----
  'settings.get': { req: Empty, res: AppSettingsSchema },
  'settings.patch': { req: AppSettingsPatchSchema, res: AppSettingsSchema },

  // ---- Bluetooth chooser bridge (see src/main/ble/chooser.ts) ----
  'ble.prepare': {
    req: z.object({ requestId: RequestId, role: DeviceRoleSchema, preferredChooserId: z.string().max(200).optional() }),
    res: Ok,
  },
  'ble.choose': {
    req: z.object({ requestId: RequestId, deviceId: z.string().max(200).nullable() }),
    res: Ok,
  },
  /** Asks main to run the renderer's auto-connect hook with a user gesture (requestDevice needs one). */
  'ble.requestAutoConnect': { req: Empty, res: Ok },

  // ---- crash-safe ride journal (see src/main/ride/journal-store.ts) ----
  'journal.begin': { req: z.object({ rideId: RideId, meta: z.string().max(200_000) }), res: Ok },
  'journal.append': {
    req: z.object({ rideId: RideId, seq: z.number().int().nonnegative(), lines: z.array(z.string().max(20_000)).max(600) }),
    res: z.object({ durableSeq: z.number() }),
  },
  'journal.close': { req: z.object({ rideId: RideId }), res: Ok },
  'journal.remove': { req: z.object({ rideId: RideId }), res: Ok },
  'journal.pending': {
    req: Empty,
    res: z.object({
      journals: z.array(z.object({ rideId: z.string(), name: z.string().nullable(), startedAt: z.number().nullable(), records: z.number(), lastTs: z.number().nullable(), simulated: z.boolean() })),
    }),
  },
  'journal.read': { req: z.object({ rideId: RideId }), res: z.object({ text: z.string() }) },

  // ---- files ----
  'files.saveFit': {
    req: z.object({ fileName: z.string().min(1).max(200), bytes: z.instanceof(Uint8Array) }),
    res: z.object({ path: z.string(), fileName: z.string() }),
  },
  /** A ride-moment image (JPEG) into the export folder, next to the ride's FIT file. */
  'files.saveImage': {
    req: z.object({ fileName: z.string().min(5).max(200).regex(/\.jpe?g$/i), bytes: z.instanceof(Uint8Array) }),
    res: z.object({ path: z.string(), fileName: z.string() }),
  },
  /** Puts an image from the export folder on the clipboard, ready to paste into a Strava post. */
  'files.copyImage': { req: z.object({ path: z.string().max(2000) }), res: Ok },
  /** The window as it looks now (JPEG), for ride moments; null when it's hidden or minimized. */
  'ride.capture': { req: Empty, res: z.object({ image: z.instanceof(Uint8Array).nullable(), width: z.number(), height: z.number() }) },
  'files.exportDir': { req: Empty, res: z.object({ dir: z.string() }) },
  'files.chooseExportDir': { req: Empty, res: z.object({ dir: z.string().nullable() }) },
  'files.reveal': { req: z.object({ path: z.string().max(2000) }), res: Ok },
  /** Native save dialog for user-initiated exports (backups, workout files). */
  'files.saveAs': {
    req: z.object({ defaultName: z.string().min(1).max(200), bytes: z.instanceof(Uint8Array), filters: z.array(z.object({ name: z.string().max(60), extensions: z.array(z.string().max(10)).max(5) })).max(4).optional() }),
    res: z.object({ path: z.string().nullable() }),
  },
  'files.openUrl': { req: z.object({ url: z.string().url().max(2000) }), res: Ok },
  /** Spotify / Apple Music via AppleScript (macOS asks for Automation permission once). */
  'music.status': { req: Empty, res: MusicStatusSchema },
  'music.command': { req: z.object({ action: z.enum(['playpause', 'next', 'previous', 'duck', 'unduck']) }), res: MusicStatusSchema },
  /** FIT files in the export folder (for "rebuild history from folder"). */
  'files.listFits': { req: Empty, res: z.object({ dir: z.string(), files: z.array(z.object({ name: z.string(), size: z.number(), mtime: z.number() })) }) },
  /** Reads one FIT file from the export folder, by plain file name (no paths). */
  'files.readFit': { req: z.object({ name: z.string().min(5).max(255).regex(/^[^/\\]+\.fit$/i) }), res: z.object({ bytes: z.instanceof(Uint8Array) }) },
  /** Writes a .zwo into every Zwift account folder under ~/Documents/Zwift/Workouts. */
  'files.exportZwift': {
    req: z.object({ fileName: z.string().min(1).max(120), text: z.string().max(2_000_000) }),
    res: z.object({ paths: z.array(z.string()), error: z.string().nullable() }),
  },

  // ---- integrations (secrets never leave main) ----
  'strava.status': {
    req: Empty,
    res: z.object({
      configured: z.boolean(),
      connected: z.boolean(),
      athleteName: z.string().optional(),
      clientId: z.string().optional(),
      /** Whose app the connection is through: CrankHog's own, the rider's own API app, or CrankHog's own through the rider's CrankHog account (the web and iPhone apps). */
      via: z.enum(['crankhog', 'own', 'account']).optional(),
      /** This build can connect riders to CrankHog's own Strava app. */
      shared: z.boolean().optional(),
      /** Strava connects through the rider's CrankHog account here (the web and iPhone apps): `strava.start` and `strava.finish`, signed in. */
      account: z.boolean().optional(),
      /** With `account`: signed in to CrankHog, so Connect can go ahead. */
      signedIn: z.boolean().optional(),
    }),
  },
  'strava.setApp': {
    req: z.object({ clientId: z.string().regex(/^\d{1,12}$/), clientSecret: z.string().regex(/^[A-Za-z0-9]{20,80}$/) }),
    res: Ok,
  },
  'strava.connect': { req: z.object({ via: z.enum(['crankhog', 'own']).optional() }).strict(), res: z.object({ ok: z.boolean(), athleteName: z.string().optional(), error: z.string().optional() }) },
  'strava.disconnect': { req: Empty, res: z.object({ ok: z.boolean(), strava: z.enum(['removed', 'not-reached', 'none']).optional() }) },
  /** The web and iPhone apps: Strava's consent page for a sign-in through the rider's CrankHog account (src/cloud/strava.ts). */
  'strava.start': { req: z.object({ client: z.enum(['web', 'ios']) }).strict(), res: z.object({ url: z.string() }) },
  /** The web and iPhone apps: finishes that sign-in with the one-time claim Strava's landing page gave (in the web app's address, or typed). */
  'strava.finish': { req: z.object({ claim: z.string().min(1).max(40) }).strict(), res: z.object({ ok: z.boolean(), athleteName: z.string().optional(), error: z.string().optional() }) },
  'intervals.status': { req: Empty, res: z.object({ configured: z.boolean(), athleteId: z.string().optional(), refused: z.boolean().optional() }) },
  'intervals.configure': { req: z.object({ apiKey: z.string().min(8).max(200), athleteId: z.string().max(40).default('0') }), res: Ok },
  /** Forgets the key, or (the web and iPhone apps) disconnects: `intervals` says what happened at intervals.icu's end. */
  'intervals.clear': { req: Empty, res: z.object({ ok: z.boolean(), intervals: z.enum(['removed', 'not-reached', 'none']).optional() }) },
  /** The web and iPhone apps: intervals.icu's consent page for a sign-in through the rider's CrankHog account (src/cloud/intervals.ts). */
  'intervals.start': { req: Empty, res: z.object({ url: z.string() }) },
  /** The web and iPhone apps: finishes that sign-in with the one-time claim the landing page gave (in the web app's address, or typed). */
  'intervals.finish': { req: z.object({ claim: z.string().min(1).max(40) }).strict(), res: z.object({ ok: z.boolean(), error: z.string().optional() }) },
  /** Planned rides on the athlete's intervals.icu calendar, local dates both included (at most 92 days). */
  'intervals.planned': {
    req: z.object({ oldest: LocalDay, newest: LocalDay }),
    res: z.object({
      events: z
        .array(
          z.object({
            id: z.string().max(40),
            start_date_local: z.string().max(40),
            name: z.string().max(300),
            type: z.string().max(40).nullable(),
            description: z.string().max(20_000).nullable(),
            zwo: z.string().max(200_000).nullable(),
            external_id: z.string().max(200).nullable().optional(),
            moving_time: z.number().min(0).max(86_400).nullable().optional(),
            icu_training_load: z.number().min(0).max(2000).nullable().optional(),
          }),
        )
        .max(400),
    }),
  },
  /** One activity on intervals.icu as its FIT file (a past race's bike leg, for the rider's pace by grade). */
  'intervals.activityFit': { req: z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/) }), res: z.object({ bytes: z.instanceof(Uint8Array) }) },
  /** Completed activities on intervals.icu, local dates both included (at most 92 days). Ones it got from Strava are only counted. */
  'intervals.activities': {
    req: z.object({ oldest: LocalDay, newest: LocalDay }),
    res: z.object({
      activities: z
        .array(
          z.object({
            id: z.string().max(40),
            start_date_local: z.string().max(40),
            start_date: z.string().max(40).nullable(),
            type: z.string().max(40).nullable(),
            name: z.string().max(300),
            moving_time: z.number().min(0).max(7 * 86_400),
            distance: z.number().min(0).max(2_000_000).nullable(),
            average_heartrate: z.number().min(0).max(260).nullable(),
            max_heartrate: z.number().min(0).max(260).nullable(),
            icu_training_load: z.number().min(0).max(2000).nullable(),
            source: z.string().max(40).nullable(),
            external_id: z.string().max(200).nullable(),
            total_elevation_gain: z.number().min(0).max(50_000).nullable().optional(),
            elapsed_time: z.number().min(0).max(7 * 86_400).nullable().optional(),
            icu_average_watts: z.number().min(0).max(3000).nullable().optional(),
            icu_weighted_avg_watts: z.number().min(0).max(3000).nullable().optional(),
            icu_rolling_ftp: z.number().min(0).max(1000).nullable().optional(),
            trainer: z.boolean().optional(),
            icu_hr_zone_times: z.array(z.number().min(0).max(7 * 86_400)).max(12).nullable().optional(),
            icu_hr_zones: z.array(z.number().min(0).max(260)).max(12).nullable().optional(),
            lthr: z.number().min(0).max(260).nullable().optional(),
            athlete_max_hr: z.number().min(0).max(260).nullable().optional(),
          }),
        )
        .max(1000),
      fromStrava: z.number().int().min(0),
    }),
  },
  /** Puts a planned run, swim or other session on intervals.icu (updating the one sent before), for it to send on to a Garmin. */
  'intervals.putWorkout': {
    req: z.object({
      eventId: z.string().max(40).optional(),
      workout: z.object({
        date: LocalDay,
        type: z.enum(['Ride', 'Run', 'Swim', 'Workout']),
        name: z.string().min(1).max(200),
        description: z.string().max(20_000),
        externalId: z.string().regex(/^freegaz-plan-[A-Za-z0-9_-]{1,80}$/),
        movingTimeS: z.number().min(0).max(86_400).nullable().optional(),
        load: z.number().min(0).max(2000).nullable().optional(),
      }),
    }),
    res: z.object({ eventId: z.string().max(40) }),
  },
  /** Takes a session CrankHog sent off the intervals.icu calendar. */
  'intervals.deleteWorkout': { req: z.object({ eventId: z.string().min(1).max(40) }), res: Ok },
  'google.status': { req: Empty, res: GoogleStatusSchema },
  'mcp.status': { req: Empty, res: McpStatusSchema },
  /** Builds the CrankHog add-on (.mcpb) and opens it, which installs it in Claude Desktop. */
  'mcp.installDesktop': { req: Empty, res: z.object({ ok: z.boolean(), error: z.string().optional() }) },
  /** The page can take Claude's tool calls (mcp.call). */
  'mcp.ready': { req: Empty, res: Empty },
  /** A tool call's answer, for Claude. */
  'mcp.result': { req: z.object({ callId: z.string().max(64), text: z.string().max(4_000_000), isError: z.boolean() }), res: Empty },
  /** The rider's own Google app (a Desktop OAuth client), for builds without CrankHog's. */
  'google.setApp': {
    req: z.object({ clientId: z.string().regex(/^[0-9]{1,30}-[a-z0-9]{8,64}\.apps\.googleusercontent\.com$/), clientSecret: z.string().regex(/^[A-Za-z0-9_-]{20,80}$/) }),
    res: Ok,
  },
  /** `busy`: asks to see when the rider is busy too (Google's sign-in again, with one more box). */
  'google.connect': { req: z.object({ busy: z.boolean().optional() }), res: z.object({ ok: z.boolean(), email: z.string().optional(), error: z.string().optional() }) },
  'google.disconnect': { req: Empty, res: Ok },
  /** When the rider's own calendar has them busy between two moments: times only, never what an event is. */
  'google.busy': {
    req: z.object({ from: z.number().int().min(0), to: z.number().int().min(0) }).refine((r) => r.to > r.from && r.to - r.from <= 40 * 86_400_000, 'range'),
    res: z.object({ ok: z.boolean(), busy: z.array(z.object({ start: z.number(), end: z.number() })).optional(), error: z.string().optional() }),
  },
  /** Every planned entry from `windowStart` on: main makes the CrankHog calendar in Google match. */
  'google.calendar.sync': {
    req: z.object({
      windowStart: LocalDay,
      events: z
        .array(z.object({ key: z.string().min(1).max(200), date: LocalDay, title: z.string().min(1).max(300), description: z.string().max(8000) }))
        .max(3000),
      /** The calendar a restored backup knew for this account. */
      calendarHint: z.string().min(1).max(300).optional(),
    }),
    res: Ok,
  },
  'uploads.enqueue': {
    req: z.object({
      rideId: RideId,
      provider: z.enum(['strava', 'intervals']),
      fitPath: z.string().max(2000),
      fileName: z.string().max(200),
      name: z.string().max(200),
      description: z.string().max(5000).optional(),
    }),
    res: z.object({ id: z.string(), status: z.string() }),
  },
  'uploads.list': { req: Empty, res: z.object({ items: z.array(OutboxItemSchema) }) },
  'uploads.retry': { req: z.object({ id: z.string().max(200) }), res: Ok },

  // ---- AI (keys and prompts stay in main) ----
  // `fresh`: ask the account again now rather than take what it said a minute ago (back from Paddle's checkout)
  'ai.status': { req: z.object({ fresh: z.boolean().optional() }).strict(), res: AiStatusSchema },
  'ai.configure': {
    req: z.object({
      provider: AiProviderSchema.nullable().optional(),
      model: z.string().max(120).optional(),
      apiKey: z.string().max(300).nullable().optional(),
      ollamaHost: z.string().url().max(300).optional(),
    }),
    res: AiStatusSchema,
  },
  'ai.models': { req: z.object({ provider: AiProviderSchema }), res: z.object({ models: z.array(z.string()), error: z.string().optional() }) },
  // `ask`: the rider started this call, so the web and iPhone apps may put their one-time AI consent question
  // (platform/web-ai.ts; each purpose has its own default there). The Mac never asks and ignores it.
  'ai.complete': {
    req: z.object({ purpose: z.enum(['live-line', 'ride-title', 'shout-out']), input: z.string().max(20_000), ask: z.boolean().optional() }),
    res: AiResultSchema,
  },
  'ai.structured': {
    req: z.object({ purpose: z.enum(['workout', 'session-workout', 'quip-pack', 'ride-title', 'training-plan', 'plan-import', 'plan-outline', 'plan-weeks', 'race-info', 'race-odds', 'gym-entry']), input: z.string().max(40_000), ask: z.boolean().optional() }),
    res: z.object({ ok: z.boolean(), value: z.unknown().optional(), model: z.string().optional(), error: z.string().optional(), code: z.string().optional() }),
  },
  'ai.stream.start': {
    req: z.object({
      streamId: z.string().min(6).max(64),
      purpose: z.enum(['debrief', 'chat', 'fitness-summary']),
      messages: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            content: z.string().max(60_000),
            images: z.array(z.object({ type: z.literal('image/jpeg'), data: z.string().max(MAX_IMAGE_CHARS).regex(BASE64) })).max(MAX_IMAGES).optional(),
          }),
        )
        .min(1)
        .max(60),
      /** What the model should know that changes only with the rider's data (the coach chat's training data), cached apart from the messages. */
      context: z.string().max(60_000).optional(),
      ask: z.boolean().optional(),
    }),
    res: Ok,
  },
  'ai.stream.cancel': { req: z.object({ streamId: z.string().max(64) }), res: Ok },
  /** The page is back for a stream it lost sight of (a reload, a new window): its `ai.stream.end` fires again, with the code `lost` when there's nothing to have. */
  'ai.stream.resume': { req: z.object({ streamId: z.string().min(6).max(64) }), res: Ok },
  // AI set up for you (on CrankHog's own key): its plans' prices, Paddle's checkout for a plan or an extra month, and
  // its page for managing the subscription, through the account (supabase/functions/billing). Never asked from the
  // iPhone app, which sells nothing.
  'billing.prices': { req: Empty, res: BillingPrices },
  'billing.checkout': { req: z.object({ plan: HostedPlanSchema, cycle: z.enum(['month', 'year']) }), res: BillingLink },
  'billing.extra': { req: Empty, res: BillingLink },
  'billing.portal': { req: Empty, res: BillingLink },

  // ---- mini-HUD + phone remote ----
  'minihud.toggle': { req: z.object({ open: z.boolean() }), res: z.object({ open: z.boolean() }) },
  'minihud.setClickThrough': { req: z.object({ on: z.boolean() }), res: Ok },
  /** Commands from the mini-HUD window (relayed to the main window). */
  'ride.command': { req: RideCommandSchema, res: Ok },
  'remote.start': { req: z.object({ allowControl: z.boolean() }), res: RemoteStatusSchema },
  'remote.stop': { req: Empty, res: RemoteStatusSchema },
  'remote.status': { req: Empty, res: RemoteStatusSchema },
  'remote.kick': { req: z.object({ clientId: z.string().max(64) }), res: Ok },

  // ---- power management ----
  /** Keep the Mac awake (display on) while a ride is in progress. */
  'power.keepAwake': { req: z.object({ on: z.boolean() }), res: Ok },

  // ---- ride with others (beta): the OpenBikeNet connection lives in main ----
  /** What the page wants: a shared track to watch (OpenBikeNet route ID) and, while riding it, the rider. Sent about once a second during a ride. */
  'groupRide.set': {
    req: z.object({ watch: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/).nullable(), rider: GroupRideRiderSchema.nullable(), simulated: z.boolean() }),
    res: GroupRideStateSchema,
  },
  'groupRide.status': { req: Empty, res: GroupRideStateSchema },
  'cloud.status': { req: Empty, res: CloudStatusSchema },
  /** Emails a 6-digit code; signs a new rider up with no approval. */
  'cloud.sendCode': { req: z.object({ email: z.string().email().max(320) }), res: CloudResult },
  'cloud.verifyCode': { req: z.object({ email: z.string().email().max(320), code: z.string().regex(/^\d{6,10}$/) }), res: CloudResult },
  /** Signs in with a password: only accounts CrankHog gave one (App Review's) have one; riders sign in by code. */
  'cloud.signInWithPassword': { req: z.object({ email: z.string().email().max(320), password: z.string().min(1).max(256) }), res: CloudResult },
  /** Signs this device out. Nothing is deleted here or in the cloud. */
  'cloud.signOut': { req: Empty, res: CloudResult },
  /** Deletes the rider's cloud copy and account. This device keeps everything. */
  'cloud.deleteMe': { req: Empty, res: CloudResult },
  'cloud.push': { req: z.object({ records: z.array(DataPushSchema).max(500) }), res: CloudResult.extend({ revs: z.array(z.tuple([z.string(), z.number()])).optional() }) },
  'cloud.pull': { req: z.object({ since: z.number().int().min(0), limit: z.number().int().min(1).max(1000) }), res: CloudResult.extend({ records: z.array(CloudRecordSchema).optional() }) },
  'cloud.fetch': { req: z.object({ kind: CloudKind, keys: z.array(CloudKey).max(500) }), res: CloudResult.extend({ records: z.array(CloudRecordSchema).optional() }) },
  'cloud.putBlob': { req: z.object({ path: BlobPath, bytes: z.instanceof(Uint8Array) }), res: CloudResult },
  'cloud.getBlob': { req: z.object({ path: BlobPath }), res: CloudResult.extend({ bytes: z.instanceof(Uint8Array).optional() }) },
  'cloud.removeBlobs': { req: z.object({ paths: z.array(BlobPath).max(1000) }), res: CloudResult },
  /** Main's own pass on the Mac (keys and tokens, files, the upload outbox); the page runs it next to its own. */
  /** A community call (see CommunityOpSchema); `data` is what src/cloud/community.ts returns for the op. */
  'claude': { req: ClaudeOpSchema, res: CloudResult.extend({ data: z.unknown().optional() }) },
  'community': { req: CommunityOpSchema, res: CloudResult.extend({ data: z.unknown().optional() }) },
  'garmin': { req: GarminOpSchema, res: CloudResult.extend({ data: z.unknown().optional() }) },
  'whoop': { req: WhoopOpSchema, res: CloudResult.extend({ data: z.unknown().optional() }) },
  'workoutLinks': { req: WorkoutLinkOpSchema, res: CloudResult.extend({ data: z.unknown().optional() }) },
  'cloud.syncMain': { req: z.object({ allowDeletes: z.array(CloudKind).max(10).optional() }), res: CloudResult },
  /** Watching a friend ride, live (see WatchOpSchema): what the rooms say comes back as watch.heard. */
  'watch': {
    req: WatchOpSchema,
    res: CloudResult.extend({ topic: z.string().nullable().optional(), refused: z.enum(['closed', 'off']).nullable().optional(), id: z.string().optional() }),
  },

  // ---- profiles on this device (src/core/profiles): each its own rides, settings, keys and account ----
  /** The profiles here, the one open, and whether this launch should ask who's riding. */
  'profiles.list': { req: Empty, res: ProfilesStateSchema },
  /** Makes a profile (empty but for this device's trainer, screen and update settings); it doesn't open it. */
  'profiles.create': { req: z.object({ name: ProfileName }), res: ProfileResult.extend({ id: ProfileId.optional() }) },
  'profiles.rename': { req: z.object({ id: ProfileId, name: ProfileName }), res: ProfileResult },
  /**
   * Opens a profile: the Mac app starts again in it, the web app reloads. Refused while a ride records. The profile
   * already open only answers who's riding (`restarting` false).
   */
  'profiles.switch': { req: z.object({ id: ProfileId }), res: ProfileResult.extend({ restarting: z.boolean().optional() }) },
  /** Removes a profile that isn't open: its folders go to the Trash on the Mac; the web app deletes its data. */
  'profiles.remove': { req: z.object({ id: ProfileId }), res: ProfileResult },
} as const satisfies Record<string, { req: z.ZodType; res: z.ZodType }>

export type InvokeContract = typeof invoke
export type InvokeChannel = keyof InvokeContract
export type InvokeReq<C extends InvokeChannel> = z.input<InvokeContract[C]['req']>
export type InvokeRes<C extends InvokeChannel> = z.output<InvokeContract[C]['res']>

/** Main -> renderer pushes. */
export interface EventMap {
  'app.log': { level: 'info' | 'warn' | 'error'; msg: string }
  'settings.changed': AppSettings
  /** Chooser list updates while Chromium scans; `open: false` means the request resolved. */
  'ble.chooser': { requestId: string; role: string; open: boolean; devices: { id: string; name: string }[] }
  /** The platform chooser resolved to this device id (remember it for auto-pick). */
  'ble.chosen': { requestId: string; chooserId: string; name: string }
  /** The system is about to sleep / just woke: pause the ride. */
  'power.suspend': { suspended: boolean }
  /**
   * The main window was minimized or hidden (false), or is back (true). The page can't tell for itself: with background
   * throttling off (so a ride keeps ticking) it always counts as visible. The 3D view stops drawing meanwhile.
   */
  'window.shown': { shown: boolean }
  'uploads.changed': OutboxItemDto
  /** The Google sign-in or calendar sync changed. */
  'google.calendar.changed': GoogleStatus
  /** A tool call from Claude, its input checked by main against the tool's schema; answered with mcp.result. */
  'mcp.call': { callId: string; name: string; args: unknown }
  'mcp.status': McpStatus
  'update.status': UpdateStatus
  'voices.status': NaturalVoicesStatus
  'ai.stream.delta': { streamId: string; text: string }
  /** `toolCalls`: what the coach chat proposed, unchecked (the renderer validates each before showing it). */
  'ai.stream.end': { streamId: string; text: string | null; error: string | null; code: string | null; model: string | null; toolCalls?: { name: string; input: unknown }[]; cutOff?: boolean }
  /** Live data relayed from the main window to the mini-HUD. */
  'live.broadcast': LiveBroadcast
  'groupRide.state': GroupRideState
  /** Sign-in, sign-out, or main's pass started or finished. */
  'cloud.status': CloudStatus
  /** A message off a watch room (the rider's own, or a friend's this device watches), or how the link to it is going. */
  'watch.heard': WatchHeard
  /** A command from the mini-HUD or phone remote, delivered to the main window. */
  'ride.command': RideCommand
}

/** Fire-and-forget renderer → main messages (high-frequency, no response). */
export interface SendMap {
  'live.publish': LiveBroadcast
}
export type SendChannel = keyof SendMap
export type EventChannel = keyof EventMap

/** Shape of `window.crankhog`, implemented by the preload (Electron) or the web shim (browser). */
export interface CrankHogBridge {
  readonly platform: 'electron' | 'web'
  invoke<C extends InvokeChannel>(channel: C, req: InvokeReq<C>): Promise<InvokeRes<C>>
  on<E extends EventChannel>(event: E, listener: (payload: EventMap[E]) => void): () => void
  send<S extends SendChannel>(channel: S, payload: SendMap[S]): void
}
