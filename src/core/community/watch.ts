// Watching a friend ride, live (December 2026). A rider who lets friends watch
// (Settings → Community, on by default) has a room for each ride: a private
// Realtime channel the database names and guards (migration *_watch_along.sql).
// The rider's app sends the ride into it, every TICK_MS and only while someone
// is watching; friends who join sit on clouds in the sky over the rider's
// Pixel Road, 3D view and map, and their cheers pop up over their cloud and
// their emotes fall out of it. Everything a watcher says goes through the
// database (watch_here, watch_cheer), which stamps who said it; the rider's
// app sends everything else (the ride, a high five, a boot, the door).
//
// This file is the pure part: what goes over the wire and how it's checked,
// what each setting leaves out, who's watching, and the cheer rules.
import { z } from 'zod'
import { BOAR_SIZES, type BoarTag } from '../hogbucks/boars'
import { SKY_ENTRANCE_ID, SKY_RIDE_ID } from '../hogbucks/sky'
import { PET_FULL, PET_KINDS } from '../wardrobe/pet-growth'
import { cleanText, hasBlockedWords } from './filter'

/** Settings → Community, "Watching you ride". Everything starts on (Ray's call: friends see it all unless the rider says not). */
export interface WatchPrefs {
  /** Friends can watch this rider's rides live. */
  on: boolean
  /** Power and cadence. Off: speed, distance and time only. */
  power: boolean
  heartRate: boolean
  /** The workout: its steps, the step they're on and its target. */
  workout: boolean
  /** Where they are on a journey (the 3D view and the map); never an imported route's, which can start at their door. */
  place: boolean
  /** Cheers and emotes pop up on their screen. Off: friends can watch but not cheer. */
  cheers: boolean
}

export const DEFAULT_WATCH: WatchPrefs = { on: true, power: true, heartRate: true, workout: true, place: true, cheers: true }

/**
 * What friends watching may have, from the watch switches and what the rider shares of their rides (Settings →
 * Community, core/community/share.ts): heart rate only when their rides share it too, and the FTP only with "FTP and
 * weight" on and power shared (a target in watts over its share of FTP would give it away).
 */
export interface WatchShare extends WatchPrefs {
  ftp: boolean
}

export function watchShare(watch: WatchPrefs, rides: { heartRate: boolean; ftpWeight: boolean }): WatchShare {
  return { ...watch, heartRate: watch.heartRate && rides.heartRate, ftp: rides.ftpWeight && watch.power }
}

/** How often the rider's app sends the ride while anyone watches; the watcher's screen fills in between. */
export const TICK_MS = 2_000
/** A watcher says they're still there this often (watch_here, which the database passes on no more than every 10 s)... */
export const HERE_MS = 30_000
/** ...and has gone after this long without a word, as when their app closed without saying so. */
export const GONE_MS = 75_000
/** A cheer's words, at most (the database holds to it too). */
export const CHEER_MAX = 120
/** The watcher's app waits this long between cheers (the database refuses two inside a second). */
export const CHEER_GAP_MS = 1_200
/** A cheer stays over its cloud this long. */
export const BUBBLE_MS = 6_000
/** No more clouds than this in the sky; the rest are counted, not drawn. */
export const MAX_CLOUDS = 8
/** How far the watcher's screen carries the rider on past the last reading before it holds, s. */
export const CARRY_S = 4

/** The emotes: the smack board's pixel stickers (core/crew-race/stickers.ts) that suit the side of the road. */
export const EMOTES = ['fire', 'strong-legs', 'rocket', 'chapeau', 'sir-loin', 'crown', 'sweat', 'snail'] as const
export type Emote = (typeof EMOTES)[number]
export const isEmote = (id: string): id is Emote => (EMOTES as readonly string[]).includes(id)

// The wire ------------------------------------------------------------------------------------------------------------

const Uuid = z.string().uuid()
const Num = (min: number, max: number) => z.number().finite().min(min).max(max)
const Int = (min: number, max: number) => z.number().int().min(min).max(max)

/** How far ahead of the rider (or behind) their coach can be said to ride, m: past the road's own reach (MAX_GAP_M). */
export const COACH_GAP_MAX_M = 200

/** A shipped coach's id (core/persona), as the coach picker has them. */
const CoachId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/)

/**
 * The coach riding with them on their road (coach/ride-along/race.ts): which (null for one not to name: a custom coach
 * of their own, or a secret one), how far ahead, m (negative: behind), and `off3d` when they keep the coach off the 3D
 * road (Settings → Coach → Where the coach rides: Not shown; the Pixel Road always has them). Left out by an app from
 * before, which draws no coach; anything odd about it leaves the coach out, never the tick.
 */
const CoachOnWire = z
  .object({ id: CoachId.nullable(), gap: Num(-COACH_GAP_MAX_M, COACH_GAP_MAX_M), off3d: z.boolean().optional() })
  .nullable()
  .optional()
  .catch(undefined)

/** The ride as it is, every TICK_MS. Short keys: it goes out every two seconds to everyone watching. */
export const WatchTickSchema = z.object({
  /** Distance, m. */
  m: Num(0, 1e7),
  /** Road speed, m/s. */
  v: Num(0, 40).nullable(),
  /** Moving and elapsed time, s. */
  s: Num(0, 1e6),
  e: Num(0, 1e6),
  state: z.enum(['riding', 'paused', 'waiting']),
  /** Power (3 s), W, and cadence, rpm: null when unknown or not shared. */
  p: Int(0, 3000).nullable(),
  c: Int(0, 250).nullable(),
  /** Heart rate, bpm. */
  h: Int(0, 250).nullable(),
  /** The grade the rider's screen shows, %. */
  g: Num(-40, 40).nullable(),
  /** The workout step they're on: its place, how many, its name, time left in it (s) and its target (W). */
  step: z.object({ i: Int(0, 999), n: Int(1, 999), label: z.string().max(60), left: Num(0, 1e6), w: Int(0, 3000).nullable() }).nullable(),
  /** Through the workout, 0 to 1. */
  prog: Num(0, 1).nullable(),
  /** Time left in the workout or route, s. */
  rest: Num(0, 1e6).nullable(),
  /** Where they are on the journey's course, m along it, and whether they're riding it back. */
  pos: z.object({ m: Num(0, 1e7), rev: z.boolean() }).nullable(),
  /** Their coach on the road beside them (CoachOnWire). */
  coach: CoachOnWire,
})
export type WatchTick = z.infer<typeof WatchTickSchema>

/** A journey's course id (core/journeys): shipped courses only, never a rider's own route (`route:<id>`). */
const CourseId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/)

/** A shipped journey's course, which friends may see the rider on; never a route of their own, which can start at their door. */
export const isShippedCourse = (id: string | null | undefined): id is string => typeof id === 'string' && CourseId.safeParse(id).success

/** What a new watcher needs once: the world, the workout, the course. Sent as someone joins. */
export const WatchHelloSchema = z.object({
  v: z.literal(1),
  /** The Pixel Road's seed (core/pixel-road seedFromId of the ride id, a uint32): the watcher draws the same world. */
  seed: z.number().int().min(0).max(0xffffffff),
  /** The ride's name, through the word filter. */
  name: z.string().max(80),
  /** When it started (the rider's clock), ms. */
  startedAt: z.number(),
  /** Cheers and emotes reach the rider. */
  cheers: z.boolean(),
  /** What the rider shares; `ftp` false: the plan's steps are only their shape (the hardest is 1), with no watts. */
  share: z.object({ power: z.boolean(), heartRate: z.boolean(), workout: z.boolean(), place: z.boolean(), ftp: z.boolean() }),
  /** The workout's power steps: [seconds, share of FTP, or with no FTP shared, share of the hardest step], for its chart; null with none or not shared. */
  plan: z.array(z.tuple([Num(0, 86400), Num(0, 5)])).max(400).nullable(),
  /** The journey being ridden (a shipped course), for the 3D view and the map; null otherwise or not shared. */
  course: z.object({ id: CourseId, lengthM: Num(1, 1e7) }).nullable(),
  /** The rider's FTP, W, for the workout's targets as watts and how hard they're going; null when not shared. */
  ftpW: Int(1, 2000).nullable(),
  /** Who's watching already, oldest first, so a new watcher sees their clouds before their next "here". */
  watchers: z.array(Uuid).max(50),
  /**
   * Gifts and pranks from the Hogbucks tray land on this ride (the rider's Dares aren't Off). Left out by an app from
   * before the tray, which never plays them: the tray says so rather than letting anyone pay for nothing.
   */
  gifts: z.boolean().optional(),
  /**
   * Treats tossed to the rider's pet play on this ride (hogbucks_toss_treat). Left out by an app from before the toss,
   * which never plays one: the tray doesn't offer it then.
   */
  treats: z.boolean().optional(),
  /**
   * What's on the rider's hype train so far this ride (the database's sum, as the rider's app last heard it), so a
   * watcher who joins after the first chip sees it. Left out with none, and by an app from before the hype train.
   */
  hype: z.number().int().min(0).max(1_000).optional(),
})
export type WatchHello = z.infer<typeof WatchHelloSchema>

/** A line item's id on the wire (core/hogbucks/dares.ts LineItem; one this version doesn't know is read and left alone). */
const ItemId = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/)

/** A boar as the database names it (core/hogbucks/boars.ts BoarTag): letters, spaces and apostrophes only. */
const BoarName = z.string().regex(/^[A-Za-z' -]{1,24}$/)
const BoarTagSchema = z.object({ size: z.enum(BOAR_SIZES as unknown as [BoarTag['size'], ...BoarTag['size'][]]), name: BoarName, of: BoarName.optional(), rel: z.enum(['brother', 'sister']).optional() })
/** A boar, or anything odd about it left out (drawn nameless then), never the whole message. */
const BoarOnWire = BoarTagSchema.nullable().optional().catch(undefined)
const HerdOnWire = z.array(BoarTagSchema).max(4).optional().catch(undefined)

/**
 * The rider's dares as watchers' trays need them (core/hogbucks/dares.ts), sent as they change and with each hello:
 * whether dares land now (from an app before the shield switch, After I wave and not waved yet: no), why shields are up, what fits how they ride, the dare
 * playing and the queue, and the storm's pool.
 */
export const DareRoomSchema = z.object({
  open: z.boolean(),
  shield: z.enum(['manual', 'test', 'start', 'hr', 'hard', 'safety']).nullable(),
  offer: z.array(ItemId).max(20),
  /** The dare playing, then those waiting (QUEUE_MAX), each with who sent it (null: the storm). */
  line: z.array(z.object({ id: Uuid, item: ItemId, from: Uuid.nullable(), double: z.boolean() })).max(8),
  /** Hogbucks in the storm's pool so far. */
  pool: Int(0, 1000),
  /** Hogbucks in the stampede's pool so far (core/hogbucks/boars.ts); left out by an app from before the boars. */
  herd: Int(0, 1000).optional(),
  /** False: the rider has no real FTP, so nothing paced by it (core/hogbucks/dares.ts ftpPaced) is offered. */
  ftp: z.boolean().optional(),
  /** False: from an app before 2.21.4 whose trainer takes ERG only, so no chase in ERG (which handed it to Slope then). */
  sim: z.boolean().optional(),
  /** The rider's Dares (core/hogbucks/tray.ts DareMode), so the tray can say why: gifts and pranks only takes no dares. */
  mode: z.enum(['off', 'pranks', 'wave', 'anytime']).optional(),
  /** The rider meets the bar for staked dares (a ride in CrankHog, `hogbucks_rode_here`; the database checks it too): false, gifts and pranks only. */
  staked: z.boolean().optional(),
})
export type DareRoom = z.infer<typeof DareRoomSchema>

/** A dare's moment on the rider's road, for watchers' screens to play: offered (a double), warned of, ended. */
export const DARE_PHASES = ['offer', 'start', 'pass', 'fail', 'void', 'declined'] as const
export type DarePhase = (typeof DARE_PHASES)[number]

/** What the rider's app sends into the room, by Broadcast event name. */
export const RIDER_SIGNALS = ['tick', 'hello', 'high-five', 'boot', 'door', 'moved', 'end', 'wave', 'dares', 'dare', 'react', 'chase'] as const
export type RiderSignal =
  | { kind: 'tick'; tick: WatchTick }
  | { kind: 'hello'; hello: WatchHello }
  /** The rider high-fived one watcher. */
  | { kind: 'high-five'; to: string }
  /** The rider booted one watcher off their cloud; they may come back. */
  | { kind: 'boot'; to: string }
  /** The door: open to friends, or closed to anyone new (whoever's in stays). */
  | { kind: 'door'; open: boolean }
  /** The room has a new key (someone was blocked): everyone else joins again. */
  | { kind: 'moved' }
  /** The ride ended. */
  | { kind: 'end' }
  /** The rider waved (core/hogbucks/wave.ts): `to` the watchers it greeted, everyone not greeted before (none: a friendly wave). */
  | { kind: 'wave'; to: string[] }
  /** The rider's dares as the tray needs them. */
  | { kind: 'dares'; dares: DareRoom }
  /** A dare's moment: `won` what the rider won (negative: lost) as it ended; the storm's `crowd`; a chase's boar, or a stampede's. */
  | { kind: 'dare'; id: string; item: string; from: string | null; double: boolean; phase: DarePhase; won?: number; crowd?: string[]; boar?: BoarTag | null; herd?: BoarTag[] }
  /** A hands-free reaction at the clouds. */
  | { kind: 'react'; what: 'flex' | 'thumbs' }
  /**
   * A chase going on, about once a second: how far behind the rider the boar is, m; or, when the rider doesn't share their
   * power (the gap against the boar's pace would give it away), only how it's going.
   */
  | { kind: 'chase'; id: string; gap?: number; trend?: 'closing' | 'holding' | 'away' }

/** At most this many watchers in one wave's list (the hello's own limit). */
export const WAVE_MAX = 50

/** A rider's signal as the page hands it to main (the IPC contract checks it with this). */
export const RiderSignalSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tick'), tick: WatchTickSchema }),
  z.object({ kind: z.literal('hello'), hello: WatchHelloSchema }),
  z.object({ kind: z.literal('high-five'), to: Uuid }),
  z.object({ kind: z.literal('boot'), to: Uuid }),
  z.object({ kind: z.literal('door'), open: z.boolean() }),
  z.object({ kind: z.literal('moved') }),
  z.object({ kind: z.literal('end') }),
  z.object({ kind: z.literal('wave'), to: z.array(Uuid).max(WAVE_MAX) }),
  z.object({ kind: z.literal('dares'), dares: DareRoomSchema }),
  z.object({
    kind: z.literal('dare'),
    id: Uuid,
    item: ItemId,
    from: Uuid.nullable(),
    double: z.boolean(),
    phase: z.enum(DARE_PHASES),
    won: Int(-1_000_000, 1_000_000).optional(),
    crowd: z.array(Uuid).max(50).optional(),
    boar: BoarTagSchema.nullable().optional(),
    herd: z.array(BoarTagSchema).max(4).optional(),
  }),
  z.object({ kind: z.literal('react'), what: z.enum(['flex', 'thumbs']) }),
  z.object({ kind: z.literal('chase'), id: Uuid, gap: Num(0, 1000).optional(), trend: z.enum(['closing', 'holding', 'away']).optional() }),
])

/** What the database sends in for watchers, stamped with who. */
export type WatcherSignal =
  /**
   * `first`: the first "here" since this watcher joined (the rider's app sends its hello again). `ride` and `entrance`:
   * what they watch from and arrive by (Hogbucks' Your cloud, core/hogbucks/sky.ts), only ever what the database found
   * they own; null for none (or an older database). `sky`, on a first "here": what everyone already in the room rides,
   * so the newcomer sees it before their next "here".
   */
  | { kind: 'here'; from: string; on: boolean; first: boolean; ride?: string | null; entrance?: string | null; sky?: { from: string; ride: string }[] }
  | { kind: 'cheer'; id: string; from: string; body: string | null; emote: Emote | null }
  /**
   * A gift or prank from the tray (core/hogbucks/tray.ts), paid for in Hogbucks: the database's id for the send, who
   * sent it, the item and what it cost (a tip's amount). An item this version doesn't know is still read, and left
   * unplayed.
   */
  | { kind: 'gift'; id: string; from: string; item: string; amount: number; pot?: number }
  /**
   * A treat a watcher tossed the rider's pet (hogbucks_toss_treat, *_hogbucks_pet_growth.sql), paid for in Hogbucks:
   * the database's id for it, who tossed it, the pet (its kind, as the rider's avatar card had it) and its treats now,
   * this one counted (core/wardrobe/pet-growth.ts). A pet this version doesn't know is left out.
   */
  | { kind: 'treat'; id: string; from: string; pet: string; fed: number }
  /**
   * A dare (core/hogbucks/dares.ts), held by the database as it landed: who sent it (null: the storm, whose watchers are
   * `crowd`), the item, each side's stake, whether it's double, the rider's counter that met it (a rod sent it back, an
   * umbrella blocked it: already settled), and whether the day's cap on winnings means it plays for nothing.
   */
  | { kind: 'dare'; id: string; from: string | null; item: string; stake: number; double: boolean; counter: 'rod' | 'umbrella' | 'decoy' | null; capped: boolean; crowd: string[]; boar: BoarTag | null; herd: BoarTag[] }
  /** A chip-in into the storm's pool: who, how much, and the pool now. */
  | { kind: 'storm'; id: string; from: string; amount: number; pooled: number }
  /** A chip-in into the stampede's pool (core/hogbucks/boars.ts): who, how much, and the pool now. */
  | { kind: 'stampede'; id: string; from: string; amount: number; pooled: number }

/** Who a room message is for on this device: the rider whose room it is, or a watcher in someone else's. */
export type WatchRole = 'rider' | 'watcher'

/** What a device hears from its rooms (src/cloud/watch.ts): a signal off a room, or how its link to the room is going. */
export type WatchHeard =
  | { role: WatchRole; signal: RiderSignal | WatcherSignal }
  /** Joined the room; dropped out of it (the network, or the room gone: try joining again); or refused at the door. */
  | { role: WatchRole; status: 'joined' | 'dropped' | 'closed' | 'off' }

const SIGNAL = {
  tick: WatchTickSchema.transform((tick) => ({ kind: 'tick' as const, tick })),
  hello: WatchHelloSchema.transform((hello) => ({ kind: 'hello' as const, hello })),
  'high-five': z.object({ to: Uuid }).transform(({ to }) => ({ kind: 'high-five' as const, to })),
  boot: z.object({ to: Uuid }).transform(({ to }) => ({ kind: 'boot' as const, to })),
  door: z.object({ open: z.boolean() }).transform(({ open }) => ({ kind: 'door' as const, open })),
  moved: z.object({}).transform(() => ({ kind: 'moved' as const })),
  end: z.object({}).transform(() => ({ kind: 'end' as const })),
  wave: z.object({ to: z.array(Uuid).max(WAVE_MAX) }).transform(({ to }) => ({ kind: 'wave' as const, to })),
  here: z
    .object({
      from: Uuid,
      on: z.boolean(),
      first: z.boolean().optional(),
      // anything odd in what they ride is left out, never the whole "here" (which would take them off the sky)
      ride: z.string().regex(SKY_RIDE_ID).optional().catch(undefined),
      entrance: z.string().regex(SKY_ENTRANCE_ID).optional().catch(undefined),
      sky: z
        .array(z.object({ from: Uuid, ride: z.string().regex(SKY_RIDE_ID) }))
        .max(50)
        .optional()
        .catch(undefined),
    })
    .transform(({ from, on, first, ride, entrance, sky }) => ({ kind: 'here' as const, from, on, first: first ?? false, ride: ride ?? null, entrance: entrance ?? null, sky: sky ?? [] })),
  dares: DareRoomSchema.transform((dares) => ({ kind: 'dares' as const, dares })),
  react: z.object({ what: z.enum(['flex', 'thumbs']) }).transform(({ what }) => ({ kind: 'react' as const, what })),
  storm: z
    .object({ id: Uuid, from: Uuid, amount: Int(0, 1_000_000), pooled: Int(0, 1_000_000) })
    .transform(({ id, from, amount, pooled }) => ({ kind: 'storm' as const, id, from, amount, pooled })),
  stampede: z
    .object({ id: Uuid, from: Uuid, amount: Int(0, 1_000_000), pooled: Int(0, 1_000_000) })
    .transform(({ id, from, amount, pooled }) => ({ kind: 'stampede' as const, id, from, amount, pooled })),
  chase: z
    .object({ id: Uuid, gap: Num(0, 1000).optional(), trend: z.enum(['closing', 'holding', 'away']).optional() })
    .refine((c) => c.gap !== undefined || c.trend !== undefined)
    .transform(({ id, gap, trend }) => ({ kind: 'chase' as const, id, ...(gap !== undefined ? { gap } : { trend }) })),
  cheer: z
    .object({ id: Uuid, from: Uuid, body: z.string().max(CHEER_MAX).optional(), emote: z.string().max(24).optional() })
    .transform(({ id, from, body, emote }) => ({ kind: 'cheer' as const, id, from, body: body ?? null, emote: emote && isEmote(emote) ? emote : null })),
  gift: z
    // `pot`: a hype train's pot with this chip in it (the database's own sum), left out for every other gift
    .object({ id: Uuid, from: Uuid, item: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), amount: z.number().int().min(0).max(1_000_000), pot: z.number().int().min(0).max(1_000_000).optional() })
    .transform(({ id, from, item, amount, pot }) => ({ kind: 'gift' as const, id, from, item, amount, ...(pot !== undefined ? { pot } : {}) })),
  treat: z
    .object({ id: Uuid, from: Uuid, pet: z.enum(PET_KINDS as unknown as [string, ...string[]]), fed: z.number().int().min(1).max(PET_FULL) })
    .transform(({ id, from, pet, fed }) => ({ kind: 'treat' as const, id, from, pet, fed })),
} as const

/** A message read off the room, checked, or null for anything malformed or unknown (a newer version's). */
export function readSignal(event: string, payload: unknown, part?: 'room' | 'stands'): RiderSignal | WatcherSignal | null {
  // the stands' dare (the database's, with a stake) and the room's (the rider's, with a phase) share a name: each is read
  // only off its own channel
  if (event === 'dare') return readDare(payload, part)
  const schema = (SIGNAL as Record<string, z.ZodType<RiderSignal | WatcherSignal>>)[event]
  if (!schema) return null
  const r = schema.safeParse(payload ?? {})
  if (!r.success) return null
  // a cheer that carries neither words nor an emote this version knows says nothing
  if (r.data.kind === 'cheer' && r.data.body === null && r.data.emote === null) return null
  return r.data
}

const StandsDare = z.object({
  id: Uuid,
  from: Uuid.nullable(),
  item: ItemId,
  stake: Int(0, 1_000_000),
  double: z.boolean().optional(),
  counter: z.enum(['rod', 'umbrella', 'decoy']).nullable().optional().catch(null),
  capped: z.boolean().optional(),
  crowd: z.array(Uuid).max(50).optional(),
  boar: BoarOnWire,
  herd: HerdOnWire,
})
const RoomDare = z.object({
  id: Uuid,
  item: ItemId,
  from: Uuid.nullable(),
  double: z.boolean(),
  phase: z.enum(DARE_PHASES),
  won: Int(-1_000_000, 1_000_000).optional(),
  crowd: z.array(Uuid).max(50).optional(),
  boar: BoarOnWire,
  herd: HerdOnWire,
})

/** A `dare` off the stands (the database's, with a stake) or the room (the rider's, with a phase). */
function readDare(payload: unknown, part?: 'room' | 'stands'): RiderSignal | WatcherSignal | null {
  const d = part === 'room' ? null : StandsDare.safeParse(payload ?? {})
  if (d?.success) {
    const v = d.data
    return { kind: 'dare', id: v.id, from: v.from, item: v.item, stake: v.stake, double: v.double ?? false, counter: v.counter ?? null, capped: v.capped ?? false, crowd: v.crowd ?? [], boar: v.boar ?? null, herd: v.herd ?? [] }
  }
  if (part === 'stands') return null
  const r = RoomDare.safeParse(payload ?? {})
  if (!r.success) return null
  const v = r.data
  return {
    kind: 'dare',
    id: v.id,
    item: v.item,
    from: v.from,
    double: v.double,
    phase: v.phase,
    ...(v.won !== undefined ? { won: v.won } : {}),
    ...(v.crowd ? { crowd: v.crowd } : {}),
    ...(v.boar ? { boar: v.boar } : {}),
    ...(v.herd && v.herd.length ? { herd: v.herd } : {}),
  }
}

/** The Broadcast event name and payload for a rider's signal. */
export function signalWire(s: RiderSignal): { event: string; payload: Record<string, unknown> } {
  switch (s.kind) {
    case 'tick':
      return { event: 'tick', payload: s.tick }
    case 'hello':
      return { event: 'hello', payload: s.hello }
    case 'high-five':
    case 'boot':
      return { event: s.kind, payload: { to: s.to } }
    case 'door':
      return { event: 'door', payload: { open: s.open } }
    case 'wave':
      return { event: 'wave', payload: { to: s.to.slice(0, WAVE_MAX) } }
    case 'dares':
      return { event: 'dares', payload: s.dares }
    case 'dare': {
      const { kind: _k, ...payload } = s
      return { event: 'dare', payload }
    }
    case 'react':
      return { event: 'react', payload: { what: s.what } }
    case 'chase':
      return { event: 'chase', payload: s.gap !== undefined ? { id: s.id, gap: Math.round(s.gap * 10) / 10 } : { id: s.id, trend: s.trend ?? 'holding' } }
    default:
      return { event: s.kind, payload: {} }
  }
}

// What each setting leaves out ----------------------------------------------------------------------------------------

/** The tick as friends may have it (step names through the word filter: an imported workout's can say anything). */
export function sharedTick(t: WatchTick, p: WatchShare): WatchTick {
  const step = t.step && { ...t.step, label: p.workout ? cleanText(t.step.label).slice(0, 60) : '', w: p.workout && p.ftp ? t.step.w : null }
  return {
    ...t,
    p: p.power ? t.p : null,
    c: p.power ? t.c : null,
    h: p.heartRate ? t.h : null,
    step,
    prog: p.workout ? t.prog : null,
    pos: p.place ? t.pos : null,
    // the coach rides beside them unless their FTP and targets go too (`ftp`: FTP and weight shared, power on): a coach
    // riding the target (a free ride's at a share of FTP) moves by its watts against theirs, so with their power and
    // speed the gap would give the FTP away, as a share of FTP beside a power in ERG would (sharedHello)
    coach: t.coach ? { ...t.coach, gap: p.ftp ? t.coach.gap : 0 } : t.coach,
  }
}

/** The hello as friends may have it. */
export function sharedHello(h: WatchHello, p: WatchShare): WatchHello {
  const hardest = Math.max(0, ...(h.plan ?? []).map(([, x]) => x))
  // with no FTP shared, only the workout's shape: a share of FTP beside a power in ERG would give the FTP away
  const plan = !p.workout || !h.plan ? null : p.ftp ? h.plan : h.plan.map(([d, x]): [number, number] => [d, hardest > 0 ? x / hardest : 0])
  return {
    ...h,
    name: cleanText(h.name).slice(0, 80),
    cheers: h.cheers && p.cheers,
    share: { power: p.power, heartRate: p.heartRate, workout: p.workout, place: p.place, ftp: p.ftp },
    plan,
    course: p.place && h.course && isShippedCourse(h.course.id) ? h.course : null,
    ftpW: p.workout && p.ftp ? h.ftpW : null,
  }
}

// Who's watching (the rider's side) ------------------------------------------------------------------------------------

/**
 * Who's watching, from the database's "here" and "gone": in the order they came, each gone after GONE_MS without a
 * word. A booted watcher stays off the sky until they've gone and come back (their app leaves when booted; one that
 * doesn't is never drawn again on this ride).
 */
export class WatchRoster {
  private readonly heard = new Map<string, number>()
  private readonly booted = new Set<string>()
  /** Everyone heard from since the room's key last changed, gone quiet, booted or left: the key may still let them read. */
  private readonly admitted = new Set<string>()

  /** A "here" or "gone" from the database. Returns 'joined' for someone new on the sky, 'left' for someone gone from it. */
  here(id: string, on: boolean, now: number): 'joined' | 'left' | null {
    const was = this.heard.has(id) && !this.booted.has(id)
    this.admitted.add(id)
    if (!on) {
      this.heard.delete(id)
      this.booted.delete(id)
      return was ? 'left' : null
    }
    this.heard.set(id, now)
    return !was && !this.booted.has(id) ? 'joined' : null
  }

  boot(id: string): void {
    this.booted.add(id)
  }

  /** Booted off their cloud this ride and not back since (gone and come back clears it). */
  isBooted(id: string): boolean {
    return this.booted.has(id)
  }

  /**
   * Whether the room's key as it is may still let them read it: heard from since it last changed, even if they've gone
   * quiet or said they'd gone (an app that stops saying so can keep listening). A block needs a new key for them.
   */
  admits(id: string): boolean {
    return this.admitted.has(id)
  }

  /** Everyone the key as it is may let in. */
  admittedIds(): string[] {
    return [...this.admitted]
  }

  /** The room has a new key: nobody's in it until they join again (and say so). */
  rekeyed(): void {
    this.admitted.clear()
  }

  /**
   * Blocked or no longer friends: off the sky at once. True when the room needs a new key to leave them behind, which
   * is when the key as it is let any of them in; the same block heard again finds them already left.
   */
  leaveBehind(ids: readonly string[], now: number): boolean {
    const inRoom = ids.filter((id) => this.admitted.has(id))
    if (inRoom.length === 0) return false
    for (const id of inRoom) this.here(id, false, now)
    this.rekeyed()
    return true
  }

  /** Who's on the sky now, oldest first; anyone silent too long is let go. */
  present(now: number): string[] {
    for (const [id, at] of this.heard) if (now - at > GONE_MS) this.heard.delete(id)
    return [...this.heard.keys()].filter((id) => !this.booted.has(id))
  }

  clear(): void {
    this.heard.clear()
    this.booted.clear()
    this.admitted.clear()
  }
}

// The watcher's side ---------------------------------------------------------------------------------------------------

/**
 * Where the rider is now, m, from their last tick (read `ageS` ago): carried on at its speed for up to CARRY_S, so the
 * road keeps rolling between ticks two seconds apart, and held there if the next one is late.
 */
export function carriedM(t: WatchTick, ageS: number): number {
  if (t.state !== 'riding' || t.v === null) return t.m
  return t.m + t.v * Math.min(CARRY_S, Math.max(0, ageS))
}

/** How long a watcher's screen takes to bring the coach to where the latest tick puts them, s (ticks come every two). */
export const COACH_EASE_S = 1

/** The coach's gap on a watcher's screen a frame `dtS` on, eased toward the tick's `targetM` so it never jumps. */
export function easeCoachGap(prevM: number, targetM: number, dtS: number): number {
  const dt = Math.min(Math.max(dtS, 0), 0.5)
  return prevM + (targetM - prevM) * (1 - Math.exp(-dt / COACH_EASE_S))
}

/** Why a cheer can't go, said plainly, or null when it can. */
export function cheerProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Say something first.'
  if (t.length > CHEER_MAX) return `Keep it to ${CHEER_MAX} characters.`
  if (hasBlockedWords(t)) return 'Community doesn’t allow one of the words in that.'
  return null
}

/** A cheer as it's shown: the word filter's masking on the way down too, for one from an older or odd app. */
export const shownCheer = (text: string): string => cleanText(text.trim()).slice(0, CHEER_MAX)

/**
 * Where the clouds go across the sky, as shares of its width and height, for `n` of them: the first in the middle,
 * then out either side, every other one a little higher, so bubbles over neighbours don't sit on each other.
 */
export function cloudSpots(n: number): { x: number; y: number }[] {
  const across = [0.5, 0.32, 0.68, 0.16, 0.84, 0.41, 0.59, 0.24]
  return Array.from({ length: Math.min(n, MAX_CLOUDS) }, (_, i) => ({ x: across[i]!, y: i % 2 === 0 ? 0.08 : 0.2 }))
}
