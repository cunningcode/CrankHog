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
})
export type WatchHello = z.infer<typeof WatchHelloSchema>

/** What the rider's app sends into the room, by Broadcast event name. */
export const RIDER_SIGNALS = ['tick', 'hello', 'high-five', 'boot', 'door', 'moved', 'end'] as const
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

/** A rider's signal as the page hands it to main (the IPC contract checks it with this). */
export const RiderSignalSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tick'), tick: WatchTickSchema }),
  z.object({ kind: z.literal('hello'), hello: WatchHelloSchema }),
  z.object({ kind: z.literal('high-five'), to: Uuid }),
  z.object({ kind: z.literal('boot'), to: Uuid }),
  z.object({ kind: z.literal('door'), open: z.boolean() }),
  z.object({ kind: z.literal('moved') }),
  z.object({ kind: z.literal('end') }),
])

/** What the database sends in for watchers, stamped with who. */
export type WatcherSignal =
  /** `first`: the first "here" since this watcher joined (the rider's app sends its hello again). */
  | { kind: 'here'; from: string; on: boolean; first: boolean }
  | { kind: 'cheer'; id: string; from: string; body: string | null; emote: Emote | null }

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
  here: z.object({ from: Uuid, on: z.boolean(), first: z.boolean().optional() }).transform(({ from, on, first }) => ({ kind: 'here' as const, from, on, first: first ?? false })),
  cheer: z
    .object({ id: Uuid, from: Uuid, body: z.string().max(CHEER_MAX).optional(), emote: z.string().max(24).optional() })
    .transform(({ id, from, body, emote }) => ({ kind: 'cheer' as const, id, from, body: body ?? null, emote: emote && isEmote(emote) ? emote : null })),
} as const

/** A message read off the room, checked, or null for anything malformed or unknown (a newer version's). */
export function readSignal(event: string, payload: unknown): RiderSignal | WatcherSignal | null {
  const schema = (SIGNAL as Record<string, z.ZodType<RiderSignal | WatcherSignal>>)[event]
  if (!schema) return null
  const r = schema.safeParse(payload ?? {})
  if (!r.success) return null
  // a cheer that carries neither words nor an emote this version knows says nothing
  if (r.data.kind === 'cheer' && r.data.body === null && r.data.emote === null) return null
  return r.data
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
