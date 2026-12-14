// Watching a friend ride, live (core/community/watch.ts; migration
// *_watch_along.sql): the rider's room and a watcher's seat in someone else's,
// over Supabase Realtime. Shared by main on the Mac (the page may only talk to
// the app itself, and holds no token) and the page in the web and iPhone apps;
// both drive it through WatchSessions.run with the same ops, and hear back
// through `heard`.
//
// A room is two private channels: the room itself (watch:<rider>:<key>),
// which only its rider sends into (the ride, a high five, a boot, the door),
// and its stands (…:stands), which nobody's app sends into: the database alone
// speaks there, for watchers (here, gone, a cheer), stamping who said it.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { EMOTES, readSignal, RIDER_SIGNALS, signalWire, type Emote, type RiderSignal, type WatcherSignal, type WatchHeard } from '@core/community/watch'

export type { WatchHeard }

export type WatchOp =
  /** The rider's room: `open` null shuts it (watching off); `fresh` gives it a new key (a new ride, or someone blocked). */
  | { op: 'room'; open: boolean | null; fresh: boolean }
  /** The rider sends into their room. */
  | { op: 'signal'; signal: RiderSignal }
  /** The rider stops listening to their room (the ride ended). */
  | { op: 'leaveRoom' }
  /**
   * At launch with no ride on: a room left open by an app that never got to close it (a crash, a Mac asleep) shuts;
   * `off` takes it away. The database leaves it alone while the account is riding on another device.
   */
  | { op: 'reset'; off: boolean }
  /** Joins a friend's room. */
  | { op: 'join'; rider: string }
  /** Still here (about every 30 s), or gone; with what they watch from and arrive by (Hogbucks' Your cloud), if anything. */
  | { op: 'here'; on: boolean; ride?: string | null; entrance?: string | null }
  | { op: 'cheer'; body: string | null; emote: Emote | null }
  /** Leaves the friend's room. */
  | { op: 'leave' }

export interface WatchOpResult {
  topic?: string | null
  refused?: 'closed' | 'off' | null
  id?: string
}

/** What PostgREST says for watch_here's newer arguments on a database from before Your cloud. */
const NO_SKY = /PGRST202|could not find the function|p_ride|p_entrance/i

/** What a watcher says (and sends, from the Hogbucks tray, a treat for the pet too), which the database passes on in a room's stands. */
export const STANDS_EVENTS = ['here', 'cheer', 'gift', 'dare', 'storm', 'treat'] as const
const standsOf = (topic: string) => `${topic}:stands`

/** One room and its stands, listened to (and, for its rider, the room sent into). */
class RoomLink {
  private readonly room: RealtimeChannel
  private readonly stands: RealtimeChannel
  private joined = { room: false, stands: false }
  private live = false
  constructor(
    private readonly client: SupabaseClient,
    readonly topic: string,
    onSignal: (s: RiderSignal | WatcherSignal) => void,
    private readonly onStatus: (s: 'joined' | 'dropped') => void,
  ) {
    const open = (name: string, events: readonly string[], part: 'room' | 'stands') => {
      const ch = client.channel(name, { config: { private: true, broadcast: { self: false, ack: false } } })
      // only the events each channel may carry: a "cheer" in the room itself is nobody's
      for (const event of events)
        ch.on('broadcast', { event }, (m: { event?: string; payload?: unknown }) => {
          const s = readSignal(m.event ?? event, m.payload, part)
          if (s) onSignal(s)
        })
      ch.subscribe((status) => this.status(part, status))
      return ch
    }
    this.room = open(topic, RIDER_SIGNALS, 'room')
    this.stands = open(standsOf(topic), STANDS_EVENTS, 'stands')
  }

  private status(part: 'room' | 'stands', status: string): void {
    if (status === 'SUBSCRIBED') {
      this.joined[part] = true
      if (!this.live && this.joined.room && this.joined.stands) {
        this.live = true
        this.onStatus('joined')
      }
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      // realtime-js tries again by itself after an error or a time-out; a room it was refused stays refused
      const was = this.live
      this.joined[part] = false
      this.live = false
      if (was || status !== 'CLOSED') this.onStatus('dropped')
    }
  }

  /** Sends into the room (the rider's only); resolves once it's gone, or at once while the room isn't joined. */
  async send(s: RiderSignal): Promise<void> {
    if (!this.live) return
    const { event, payload } = signalWire(s)
    await this.room.send({ type: 'broadcast', event, payload }).catch(() => undefined)
  }

  async close(): Promise<void> {
    this.live = false
    await Promise.all([this.client.removeChannel(this.room), this.client.removeChannel(this.stands)])
  }
}

/** The database's side: rooms, joining, and what watchers say (all through security-definer functions). */
export class WatchApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  /** The rider's room (watch_set): its name, or null when shut. */
  async setRoom(open: boolean | null, fresh: boolean): Promise<string | null> {
    return ((await this.check(this.client.rpc('watch_set', { p_open: open, p_new: fresh }))) as string | null) ?? null
  }

  /** At launch with no ride on (watch_reset): shuts a room left open, unless the account is riding elsewhere. */
  async reset(off: boolean): Promise<void> {
    await this.check(this.client.rpc('watch_reset', { p_off: off }))
  }

  /** Joins a friend's room (watch_join): its name, or why not. */
  async join(rider: string): Promise<{ topic: string | null; refused: 'closed' | 'off' | null }> {
    const rows = (await this.check(this.client.rpc('watch_join', { p_rider: rider }))) as { topic: string | null; refused: string | null } | { topic: string | null; refused: string | null }[]
    const r = Array.isArray(rows) ? rows[0] : rows
    const refused = r?.refused === 'closed' ? 'closed' : r?.refused ? 'off' : null
    return { topic: refused ? null : (r?.topic ?? null), refused }
  }

  /**
   * Still here, or gone (watch_here); with what they watch from and arrive by (Hogbucks' Your cloud), which the database
   * passes on only if they own it. A database from before Your cloud doesn't know those: asked again without them.
   */
  async here(rider: string, on: boolean, sky: { ride?: string | null; entrance?: string | null } = {}): Promise<void> {
    const ride = sky.ride ?? null
    const entrance = sky.entrance ?? null
    if (on && (ride || entrance)) {
      try {
        await this.check(this.client.rpc('watch_here', { p_rider: rider, p_on: on, p_ride: ride, p_entrance: entrance }))
        return
      } catch (e) {
        if (!NO_SKY.test(e instanceof Error ? e.message : String(e))) throw e
      }
    }
    await this.check(this.client.rpc('watch_here', { p_rider: rider, p_on: on }))
  }

  async cheer(rider: string, body: string | null, emote: Emote | null): Promise<string> {
    return (await this.check(this.client.rpc('watch_cheer', { p_rider: rider, p_body: body, p_emote: emote }))) as string
  }

  /**
   * Listens to a room and its stands; the private channels' token comes from the signed-in session. A channel still
   * open under the same name (realtime-js hands back the one it has, whose second subscribe never answers) is closed
   * first.
   */
  async listen(topic: string, onSignal: (s: RiderSignal | WatcherSignal) => void, onStatus: (s: 'joined' | 'dropped') => void): Promise<RoomLink> {
    await this.client.realtime.setAuth()
    const names = new Set([`realtime:${topic}`, `realtime:${standsOf(topic)}`])
    await Promise.all(
      this.client
        .getChannels()
        .filter((c) => names.has(c.topic))
        .map((c) => this.client.removeChannel(c)),
    )
    return new RoomLink(this.client, topic, onSignal, onStatus)
  }
}

/**
 * This device's room (while its rider rides with watching on) and its seat in a friend's room (while watching one):
 * one of each at most. Main and the web shim each keep one and pass its ops through, one at a time and in order, so a
 * Leave that comes while a Join waits on the database closes what the Join opened, and two Joins never race.
 */
export class WatchSessions {
  private room: RoomLink | null = null
  private seat: { rider: string; link: RoomLink | null } | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly api: () => WatchApi,
    private readonly heard: (h: WatchHeard) => void,
  ) {}

  run(op: WatchOp): Promise<WatchOpResult> {
    // the ride's ticks never wait behind anything: they go on the room as it is (or not at all while there's none)
    if (op.op === 'signal') {
      void this.room?.send(op.signal)
      return Promise.resolve({})
    }
    const next = this.queue.then(() => this.exec(op))
    this.queue = next.catch(() => undefined)
    return next
  }

  private async exec(op: Exclude<WatchOp, { op: 'signal' }>): Promise<WatchOpResult> {
    switch (op.op) {
      case 'room': {
        const topic = await this.api().setRoom(op.open, op.fresh)
        if (this.room?.topic !== topic) {
          const old = this.room
          this.room = null
          // the old room's watchers are told to join again (someone was blocked, and they can't follow)
          if (old && topic) await old.send({ kind: 'moved' })
          await old?.close()
          if (topic) {
            this.room = await this.api().listen(
              topic,
              (signal) => this.heard({ role: 'rider', signal }),
              (status) => this.heard({ role: 'rider', status }),
            )
          }
        }
        return { topic }
      }
      case 'leaveRoom': {
        const old = this.room
        this.room = null
        if (old) {
          await old.send({ kind: 'end' })
          await old.close()
          // the ride is over: nobody new finds the room, and friends no longer see a ride to watch
          await this.api()
            .setRoom(false, false)
            .catch(() => undefined)
        }
        return {}
      }
      case 'reset':
        if (!this.room) await this.api().reset(op.off)
        return {}
      case 'join': {
        if (this.seat?.rider !== op.rider) await this.leaveSeat()
        const { topic, refused } = await this.api().join(op.rider)
        if (refused) {
          this.heard({ role: 'watcher', status: refused })
          return { topic: null, refused }
        }
        await this.seat?.link?.close()
        const seat = { rider: op.rider, link: null as RoomLink | null }
        this.seat = seat
        const link = await this.api().listen(
          topic!,
          (signal) => this.seat === seat && this.heard({ role: 'watcher', signal }),
          (status) => this.seat === seat && this.heard({ role: 'watcher', status }),
        )
        // the seat was given up while the link opened: nobody owns it, so it closes
        if (this.seat !== seat) await link.close()
        else seat.link = link
        return { topic, refused: null }
      }
      case 'here':
        if (this.seat) await this.api().here(this.seat.rider, op.on, { ride: op.ride ?? null, entrance: op.entrance ?? null })
        return {}
      case 'cheer': {
        if (!this.seat) throw new Error('You’re not watching anyone.')
        if (op.emote !== null && !(EMOTES as readonly string[]).includes(op.emote)) throw new Error('Not an emote.')
        return { id: await this.api().cheer(this.seat.rider, op.body, op.emote) }
      }
      case 'leave':
        await this.leaveSeat()
        return {}
    }
  }

  private async leaveSeat(): Promise<void> {
    const seat = this.seat
    this.seat = null
    if (!seat) return
    await this.api()
      .here(seat.rider, false)
      .catch(() => undefined)
    await seat.link?.close()
  }

  /** Signed out, or the app closing: out of both rooms. */
  async closeAll(): Promise<void> {
    await this.run({ op: 'leaveRoom' }).catch(() => undefined)
    await this.run({ op: 'leave' }).catch(() => undefined)
  }
}
