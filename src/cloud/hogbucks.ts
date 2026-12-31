// Hogbucks in the cloud (supabase/migrations/*_hogbucks.sql): the rider's own
// piggy bank and lifetime meter, workouts paid once ever, and friends' meters.
// Everything goes through the database's functions; balances live only there,
// so nobody can edit their own.
import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanText } from '@core/community/filter'
import { readFlair, type Flair } from '@core/hogbucks/flair'
import { fedOf, readPetFed } from '@core/wardrobe/pet-growth'
import { readBoarTag, readHerd, type BoarTag } from '@core/hogbucks/boars'
import { readRates } from '@core/hogbucks/rates'
import type { Owned } from '@core/hogbucks/shop'
import type { DareMode } from '@core/hogbucks/tray'
import { readMyBoards, readShowcase, readSillyRoad, type MyBoard, type Showcase, type SillyRoad } from '@core/hogbucks/silly'
import { readMyBets, type BetMetric, type MyBets } from '@core/hogbucks/bets'
import { readBigHog, type BigHog } from '@core/hogbucks/big-hog'
import { readUnlocks, type BigHogUnlock } from '@core/hogbucks/big-hog-unlocks'
import { readCrewHogbucks, type CrewHogbucks } from '@core/hogbucks/crew-pot'
import { readMyHype, type MyHype } from '@core/hogbucks/hype'
import { readRaceFinish } from '@core/hogbucks/race-finish'
import type { RaceFinish } from '@core/hogbucks/race-finish'

export interface HogbucksMe {
  /** When the rider began earning (the later of Hogbucks' start and their account's), ms. */
  startedAt: number
  /** The piggy bank: what they can spend. */
  balance: number
  /** The lifetime meter: Hogbucks earned from minutes, which spending never touches. */
  earned: number
  /** Earned this calendar year (UTC). */
  earnedYear: number
  /** The UTC day of the last paid workout (or the start), YYYY-MM-DD. */
  lastWorkout: string | null
  /** The hungry hog: the day it woke (YYYY-MM-DD) and what the piggy bank held then, or null asleep. */
  hungryFrom: string | null
  hungryBase: number | null
  /** Thousandths of a Hogbuck carried to the next workout. */
  carryMilli: number
  /** What deleted workouts took back that the piggy bank didn't have: the next workouts pay it off first. */
  owed: number
  /** Hogbucks a minute in each of the five zones (`rates5`). */
  rates: readonly number[]
  ftpPerWatt: number
  /** Staked on dares not yet settled (core/hogbucks/dares.ts): it comes back, or goes to whoever wins. */
  held?: number
  /** The treats each pet has had (core/wardrobe/pet-growth.ts), by its kind; the ones with none left out. */
  petFed?: Readonly<Record<string, number>>
  /** Whether they have a CrankHog ride the database paid for: staked dares open with one (left out by a database before it). */
  rode?: boolean
}

/** What PostgREST says for a function a database doesn't have yet (pets growing, before *_hogbucks_pet_growth.sql runs). */
const NO_FUNCTION = /PGRST202|could not find the function/i
/** The pets' calls, said in words on a database from before them. */
async function petsSay<T>(call: Promise<T>): Promise<T> {
  try {
    return await call
  } catch (e) {
    if (NO_FUNCTION.test(e instanceof Error ? e.message : String(e))) throw new Error('Pets can’t eat treats here just yet. Try again after the next update.', { cause: e })
    throw e
  }
}

/** A pet's treats after a treat or a diet (*_hogbucks_pet_growth.sql). */
export interface PetFed {
  pet: string
  fed: number
  again?: boolean
}

/** What tossing a friend's pet a treat did: their pet, its treats now, what it cost and what's left. */
export interface TossResult {
  id: string
  pet: string
  fed: number
  amount: number
  balance: number
  again?: boolean
}

/** What a rider's invites have come to (hogbucks_invites). */
export interface HogbucksInvites {
  /** Friends who joined by the rider's link or code. */
  joined: number
  /** Of those, how many have done a first workout. */
  trained: number
  /** Hogbucks invites have brought this rider, ever. */
  earned: number
  /** What this very call paid. */
  paid: number
  /** What one pays the rider who sent it, and the new rider. */
  invitePays: number
  invitedPays: number
}

export type LedgerKind =
  | 'earn'
  | 'clawback'
  | 'floor'
  | 'repay'
  | 'ftp'
  | 'hungry'
  | 'fed'
  | 'adjust'
  | 'buy'
  | 'burn'
  | 'send'
  | 'tip'
  // bets, the crew pot and side earnings (*_hogbucks_bets.sql)
  | 'stake'
  | 'refund'
  | 'win'
  | 'bighog'
  | 'dues'
  | 'side'
  // dares (*_hogbucks_dares.sql)
  | 'stake_back'
  | 'dare_won'
  | 'dare_lost'
  | 'pool'

export interface LedgerRow {
  id: number
  at: number
  kind: LedgerKind
  amount: number
  /** Counts in the lifetime meter. */
  earned: boolean
  /** The workout's day (earn, clawback), ms. */
  dated: number | null
  ref: string
  detail: Record<string, unknown> | null
}

/** Why the database paid nothing for a workout (core/hogbucks/plan.ts says which are final). */
export type EarnReason = 'paid' | 'before' | 'early' | 'twin' | 'gone' | 'simulated' | 'empty' | 'short' | 'long'

/**
 * What paying a workout did: paid (and what of it reached the piggy bank, after anything owed), or why not; a twin
 * names the workout already paid for the same time.
 */
export type EarnResult = { paid: number; kept: number; ref: string; reason?: EarnReason; twin?: string }

/** A paid workout's base ref and whether it stands or was taken back. */
export interface PaidRef {
  ref: string
  status: 'paid' | 'back'
}

/** What a send from the watch tray did: the database's id for it (the room hears the same), and what's left. */
export interface SendResult {
  id: string
  item: string
  amount: number
  balance: number
  /** The same tap again: nothing more was sent. */
  again: boolean
}

/** A roast waiting for this rider's next ride (core/hogbucks/roasts.ts): who paid, their coach and which line. */
export interface WaitingRoast {
  id: string
  from: string
  /** The payer's name as the database has it ("Rider" when a report holds them back). */
  name: string
  coach: string | null
  line: number
  at: number
}

/** What a dare from the tray did (hogbucks_dare): the database's id (the room hears the same), the stake, a counter that met it. */
export interface DareResult {
  id: string
  item: string
  stake: number
  double: boolean
  /** The rider's lightning rod sent it back, or their umbrella blocked it: already settled. */
  counter: 'rod' | 'umbrella' | null
  /** The day's cap on dare winnings is reached on one side: it plays, but the stakes go back. */
  capped: boolean
  balance: number
  again: boolean
}

/** What a boar from the tray did (hogbucks_boar): the database's id, the stake, the boar it picked, and a decoy that met it. */
export interface BoarResult {
  id: string
  item: string
  stake: number
  double: boolean
  boar: BoarTag | null
  /** The rider's bacon decoy sent the boar off the road: already settled, both stakes back. */
  counter: 'decoy' | null
  capped: boolean
  balance: number
  again: boolean
}

/** A rider's boar trophies and bolt counts (hogbucks_boar_counts), worked out from settled chases and dares. */
export interface BoarCounts {
  escaped: number
  caught: number
  grounded: number
  rodded: number
  /** The titles they earn: Boar Whisperer (25 escaped), Lightning Rod (10 bolts grounded). */
  whisperer: boolean
  lightning: boolean
}

/** One of the rider's chases (hogbucks_boars_mine), as the rider, the sender or a stampede's watcher. */
export interface MyChase {
  id: string
  at: number
  role: 'rider' | 'sender'
  other: string | null
  item: string
  status: string
  won: number
  boar: BoarTag | null
  herd: BoarTag[]
}

/** One of the rider's dares (hogbucks_dares_mine), as the rider or the sender. */
export interface MyDare {
  id: string
  at: number
  role: 'rider' | 'sender'
  /** The other side (null: a storm's crowd). */
  other: string | null
  item: string
  stake: number
  double: boolean
  status: string
  /** What it won the caller (negative: lost). */
  won: number
  capped: boolean
}

/** A friend's meter, for their profile: the month they started earning, never the day. */
export interface HogbucksCard {
  /** YYYY-MM. */
  startedMonth: string
  earned: number
  earnedYear: number
}

const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}
const int = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0)
const day = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

/** Reads hogbucks_me's answer. */
export function readMe(v: unknown): HogbucksMe | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const startedAt = ms(o.started_at)
  if (startedAt === null) return null
  return {
    startedAt,
    balance: int(o.balance),
    earned: int(o.earned),
    earnedYear: int(o.earned_year),
    lastWorkout: day(o.last_workout),
    hungryFrom: day(o.hungry_from),
    hungryBase: o.hungry_base == null ? null : int(o.hungry_base),
    carryMilli: Math.max(0, Math.min(999, int(o.carry_milli))),
    owed: Math.max(0, int(o.owed)),
    // the five zones' (`rates` is the seven zones' of 2.3.0)
    rates: readRates(o.rates5),
    ftpPerWatt: int(o.ftp_per_watt),
    held: Math.max(0, int(o.held)),
    petFed: readPetFed(o.pet_fed),
    ...(typeof o.rode === 'boolean' ? { rode: o.rode } : {}),
  }
}

const KINDS: readonly LedgerKind[] = ['earn', 'clawback', 'floor', 'repay', 'ftp', 'hungry', 'fed', 'adjust', 'buy', 'burn', 'send', 'tip', 'stake', 'refund', 'win', 'bighog', 'dues', 'side', 'stake_back', 'dare_won', 'dare_lost', 'pool']

export class HogbucksApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  private rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    return this.check(this.client.rpc(fn, args)) as Promise<T>
  }

  /** The rider's piggy bank and meter; with `feed` (the default) the hungry hog has its meal first. */
  async me(feed = true): Promise<HogbucksMe | null> {
    return readMe(await this.rpc<unknown>('hogbucks_me', { p_feed: feed }))
  }

  /** The piggy bank's list, newest first; `before` a row id for the next page. */
  async ledger(before?: number, limit = 50): Promise<LedgerRow[]> {
    const rows = await this.rpc<unknown[]>('hogbucks_ledger_page', { p_before: before ?? null, p_limit: limit })
    return (rows ?? []).flatMap((r) => {
      const o = r as Record<string, unknown>
      const at = ms(o.at)
      if (at === null || !KINDS.includes(o.kind as LedgerKind) || typeof o.ref !== 'string') return []
      return [
        {
          id: int(o.id),
          at,
          kind: o.kind as LedgerKind,
          amount: int(o.amount),
          earned: o.earned === true,
          dated: ms(o.dated),
          ref: o.ref,
          detail: o.detail && typeof o.detail === 'object' ? (o.detail as Record<string, unknown>) : null,
        },
      ]
    })
  }

  /** The workouts paid (or taken back) that started on or after `since` (ms), by their base refs. */
  async paidRefs(since: number): Promise<PaidRef[]> {
    const rows = await this.rpc<{ ref: string; status: string }[]>('hogbucks_paid_refs', { p_since: new Date(since).toISOString() })
    return (rows ?? []).filter((r) => typeof r.ref === 'string').map((r) => ({ ref: r.ref, status: r.status === 'back' ? 'back' : 'paid' }))
  }

  /** Pays a workout (its cloud record's kind and key) for its seconds in each of the five zones, worked out against `max` heart rate. */
  async earn(kind: 'db:rides' | 'db:activities' | 'db:garminActivities', key: string, zoneS: readonly number[], basis: string, max: number): Promise<EarnResult> {
    const r =
      (await this.rpc<Record<string, unknown>>('hogbucks_earn', { p_kind: kind, p_key: key, p_zone_s: zoneS.map((s) => Math.max(0, Math.round(s))), p_basis: basis, p_max: Math.round(max) })) ?? {}
    return {
      paid: int(r.paid),
      kept: r.kept == null ? int(r.paid) : int(r.kept),
      ref: typeof r.ref === 'string' ? r.ref : `workout:${kind}:${key}`,
      ...(typeof r.reason === 'string' ? { reason: r.reason as EarnReason } : {}),
      ...(typeof r.twin === 'string' ? { twin: r.twin } : {}),
    }
  }

  /** The FTP jackpot for a test (its ftpHistory record's key). */
  async ftp(key: string): Promise<{ paid: number; from?: number; to?: number; reason?: string }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_ftp', { p_key: key })) ?? {}
    return { paid: int(r.paid), ...(r.from != null ? { from: int(r.from) } : {}), ...(r.to != null ? { to: int(r.to) } : {}), ...(typeof r.reason === 'string' ? { reason: r.reason } : {}) }
  }

  /** Friends who came by this rider's invite, and what's due for them paid (*_friend_invites.sql). */
  async invites(): Promise<HogbucksInvites> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_invites')) ?? {}
    return { joined: int(r.joined), trained: int(r.trained), earned: int(r.earned), paid: int(r.paid), invitePays: int(r.invite_pays), invitedPays: int(r.invited_pays) }
  }

  /** The shop's price list as the database has it: [{ item, price }]. */
  async prices(): Promise<{ item: string; price: number | null }[]> {
    const rows = await this.rpc<{ item: string; price: number | null }[]>('hogbucks_price_list')
    return (rows ?? []).filter((r) => typeof r.item === 'string').map((r) => ({ item: r.item, price: r.price === null ? null : int(r.price) }))
  }

  /** What the rider owns. */
  async owned(): Promise<Owned[]> {
    const rows = await this.rpc<{ item: string; uses: number; until: string | null }[]>('hogbucks_owned_list')
    return (rows ?? []).filter((r) => typeof r.item === 'string').map((r) => ({ item: r.item, uses: int(r.uses), until: ms(r.until) }))
  }

  /** Buys one of an item, once for this tap's `key`; the database refuses below zero or what's already owned, in words. */
  async buy(item: string, key: string): Promise<{ price: number; balance: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_buy', { p_item: item, p_key: key })) ?? {}
    return { price: int(r.price), balance: int(r.balance) }
  }

  /** Spends one use of an item, once for this tap's `key`; false when there's none left. */
  async use(item: string, key: string): Promise<boolean> {
    return (await this.rpc<boolean>('hogbucks_use', { p_item: item, p_key: key })) === true
  }

  /** Gives the pet a treat (one in hand, or bought first), once for this tap's `key`; refused at 50 before anything's spent. */
  async feedPet(pet: string, key: string): Promise<PetFed> {
    const r = (await petsSay(this.rpc<Record<string, unknown>>('hogbucks_feed_pet', { p_pet: pet, p_key: key }))) ?? {}
    return { pet: typeof r.pet === 'string' ? r.pet : pet, fed: fedOf(r.fed), ...(r.again === true ? { again: true } : {}) }
  }

  /** Puts the pet on a diet: one treat's size off, free, once for this tap's `key`. */
  async dietPet(pet: string, key: string): Promise<PetFed> {
    const r = (await petsSay(this.rpc<Record<string, unknown>>('hogbucks_diet_pet', { p_pet: pet, p_key: key }))) ?? {}
    return { pet: typeof r.pet === 'string' ? r.pet : pet, fed: fedOf(r.fed), ...(r.again === true ? { again: true } : {}) }
  }

  /** Tosses a friend riding now's pet a treat from the watch tray, once for this tap's `key`; the database refuses in words. */
  async tossTreat(rider: string, amount: number | null, key: string): Promise<TossResult> {
    const r = (await petsSay(this.rpc<Record<string, unknown>>('hogbucks_toss_treat', { p_rider: rider, p_amount: amount === null ? null : Math.round(amount), p_key: key }))) ?? {}
    return { id: typeof r.id === 'string' ? r.id : '', pet: typeof r.pet === 'string' ? r.pet : '', fed: fedOf(r.fed), amount: int(r.amount), balance: int(r.balance), ...(r.again === true ? { again: true } : {}) }
  }

  /** Says this rider's app plays treats tossed in the room it has open now (each time a room opens). */
  async watchTreats(): Promise<void> {
    await this.rpc('hogbucks_watch_treats')
  }

  /** Sets `amount` on fire, once for this tap's `key`. */
  async burn(amount: number, key: string): Promise<{ balance: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_burn', { p_amount: Math.round(amount), p_key: key })) ?? {}
    return { balance: int(r.balance) }
  }

  /**
   * Sends a friend riding now a gift or prank from the watch tray (hogbucks_send), once for this tap's `key`. `amount` is
   * a tip's amount, or the price the tray showed for anything else. The database refuses in words: not in their room,
   * their Dares off, how far to go, owed, too fast.
   */
  async send(rider: string, item: string, amount: number | null, key: string): Promise<SendResult> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_send', { p_rider: rider, p_item: item, p_amount: amount === null ? null : Math.round(amount), p_key: key })) ?? {}
    return { id: typeof r.id === 'string' ? r.id : '', item: typeof r.item === 'string' ? r.item : item, amount: int(r.amount), balance: int(r.balance), again: r.again === true }
  }

  /** Dares a friend riding now (or sends the tailwind), once for this tap; `stake` the stake the tray showed. */
  async dare(rider: string, item: string, double: boolean, stake: number, key: string): Promise<DareResult> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_dare', { p_rider: rider, p_item: item, p_double: double, p_stake: Math.round(stake), p_key: key })) ?? {}
    const counter = r.counter === 'rod' || r.counter === 'umbrella' ? r.counter : null
    return { id: typeof r.id === 'string' ? r.id : '', item: typeof r.item === 'string' ? r.item : item, stake: int(r.stake), double: r.double === true, counter, capped: r.capped === true, balance: int(r.balance), again: r.again === true }
  }

  /** Chips into a friend's thunderstorm, once for this tap. */
  async storm(rider: string, amount: number, key: string): Promise<{ id: string; pooled: number; full: boolean }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_storm', { p_rider: rider, p_amount: Math.round(amount), p_key: key })) ?? {}
    return { id: typeof r.id === 'string' ? r.id : '', pooled: int(r.pooled), full: r.full === true }
  }

  /** Sends a friend riding now a boar, once for this tap; `stake` the stake the tray showed. */
  async boar(rider: string, item: string, double: boolean, stake: number, key: string): Promise<BoarResult> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_boar', { p_rider: rider, p_item: item, p_double: double, p_stake: Math.round(stake), p_key: key })) ?? {}
    return { id: typeof r.id === 'string' ? r.id : '', item: typeof r.item === 'string' ? r.item : item, stake: int(r.stake), double: r.double === true, boar: readBoarTag(r.boar), counter: r.counter === 'decoy' ? 'decoy' : null, capped: r.capped === true, balance: int(r.balance), again: r.again === true }
  }

  /** Chips into a friend's stampede, once for this tap. */
  async stampede(rider: string, amount: number, key: string): Promise<{ id: string; pooled: number; full: boolean }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_boar_stampede', { p_rider: rider, p_amount: Math.round(amount), p_key: key })) ?? {}
    return { id: typeof r.id === 'string' ? r.id : '', pooled: int(r.pooled), full: r.full === true }
  }

  /** How a chase went, from the rider's app (the dares' result underneath): what it really paid them, a stampede's split too. */
  async boarResult(id: string, result: string): Promise<{ status: string; won: number; capped: boolean }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_boar_result', { p_id: id, p_result: result })) ?? {}
    return { status: typeof r.status === 'string' ? r.status : '', won: int(r.won), capped: r.capped === true }
  }

  /** A ride's chases, as it ends, as a highlight on the rider's crews' wires. */
  async boarWire(): Promise<boolean> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_boar_wire')) ?? {}
    return r.told === true
  }

  /** A rider's boar trophies and bolt counts: their own, or a friend's who shows their meter (null otherwise). */
  async boarCounts(userId: string): Promise<BoarCounts | null> {
    const r = await this.rpc<Record<string, unknown> | null>('hogbucks_boar_counts', { p_user: userId })
    if (!r || typeof r !== 'object') return null
    return { escaped: int(r.escaped), caught: int(r.caught), grounded: int(r.grounded), rodded: int(r.rodded), whisperer: r.whisperer === true, lightning: r.lightning === true }
  }

  /** The rider's own chases since `since` (ms), with each boar. */
  async boarsMine(since: number): Promise<MyChase[]> {
    const rows = await this.rpc<unknown[]>('hogbucks_boars_mine', { p_since: new Date(since).toISOString() })
    return (rows ?? []).flatMap((x) => {
      const o = x as Record<string, unknown>
      const at = ms(o.at)
      if (at === null || typeof o.id !== 'string' || typeof o.item !== 'string') return []
      return [{ id: o.id, at, role: o.role === 'sender' ? ('sender' as const) : ('rider' as const), other: typeof o.other === 'string' ? o.other : null, item: o.item, status: typeof o.status === 'string' ? o.status : '', won: int(o.won), boar: readBoarTag(o.boar), herd: readHerd(o.herd) }]
    })
  }

  /** Tells the database what this rider's app knows about dares now, for the room as it is. */
  async dareGate(open: boolean, shield: boolean, budgetS: number, offer: readonly string[]): Promise<void> {
    await this.rpc('hogbucks_dare_gate', { p_open: open, p_shield: shield, p_budget: Math.round(budgetS), p_offer: [...offer] })
  }

  /** A dare's warning begins on the rider's screen (a double dare: the wave that took it): when the database expects its end, ms. */
  async dareStart(id: string): Promise<number | 'busy' | null> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_dare_start', { p_id: id })) ?? {}
    // its row held elsewhere (its rider's account going, another call settling it): never waited on, asked again
    if (r.status === 'busy') return 'busy'
    return ms(r.ends_at)
  }

  /** How a dare went, from the rider's app: what it paid them (negative: lost), and how the database settled it. */
  async dareResult(id: string, result: string): Promise<{ status: string; won: number; capped: boolean }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_dare_result', { p_id: id, p_result: result })) ?? {}
    return { status: typeof r.status === 'string' ? r.status : '', won: int(r.won) - int(r.lost), capped: r.capped === true }
  }

  /** A ride's dares, as it ends, as a highlight on the rider's crews' wires when there's something to tell. */
  async dareWire(): Promise<boolean> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_dare_wire')) ?? {}
    return r.told === true
  }

  /** The rider's own dares since `since` (ms), as the rider or the sender. */
  async daresMine(since: number): Promise<MyDare[]> {
    const rows = await this.rpc<unknown[]>('hogbucks_dares_mine', { p_since: new Date(since).toISOString() })
    return (rows ?? []).flatMap((x) => {
      const o = x as Record<string, unknown>
      const at = ms(o.at)
      if (at === null || typeof o.id !== 'string' || typeof o.item !== 'string') return []
      return [{ id: o.id, at, role: o.role === 'sender' ? ('sender' as const) : ('rider' as const), other: typeof o.other === 'string' ? o.other : null, item: o.item, stake: int(o.stake), double: o.double === true, status: typeof o.status === 'string' ? o.status : '', won: int(o.won), capped: o.capped === true }]
    })
  }

  /** Takes the rider's mustache off free when whoever drew it has since been blocked (or banned); true when it came off. */
  async shaveBlocked(): Promise<boolean> {
    return (await this.rpc<boolean>('hogbucks_shave_blocked')) === true
  }

  /** Tells the database this rider's Dares (Settings → Community → Watching you ride), so it refuses sends while they're off. */
  async watchMode(mode: DareMode): Promise<void> {
    await this.rpc('hogbucks_watch_mode', { p_mode: mode })
  }

  /** The rider's own flair, as friends see it (what they wear and own now). */
  async myFlair(): Promise<Flair> {
    return readFlair(await this.rpc<unknown>('hogbucks_my_flair'))
  }

  /** Wears a title, a frame or a wave style the rider owns, or takes it off (null); says what friends see now. */
  async wear(slot: 'title' | 'frame' | 'wave', item: string | null): Promise<Flair> {
    return readFlair(await this.rpc<unknown>('hogbucks_wear', { p_slot: slot, p_item: item }))
  }

  /** The coach takes a bribe to skip today's workout (`what` kind of workout), once for this tap's `key`, and tells the crews. */
  async bribe(what: string, coach: string | null, key: string): Promise<{ paid: number; balance: number; crews: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_bribe', { p_what: what, p_coach: coach, p_key: key })) ?? {}
    return { paid: int(r.paid), balance: int(r.balance), crews: int(r.crews) }
  }

  /** The rider's coach roasts a friend on their next ride with canned line `line`, once for this tap's `key`. */
  async roast(friend: string, coach: string | null, line: number, key: string): Promise<{ paid: number; balance: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_roast', { p_friend: friend, p_coach: coach, p_line: line, p_key: key })) ?? {}
    return { paid: int(r.paid), balance: int(r.balance) }
  }

  /** Roasts waiting for this rider's next ride, oldest first. */
  async roastsWaiting(): Promise<WaitingRoast[]> {
    const rows = await this.rpc<{ id: string; from_user: string; display_name: string; coach: string | null; line: number; created_at: string }[]>('hogbucks_roasts_waiting')
    return (rows ?? []).flatMap((r) => {
      const at = ms(r.created_at)
      if (typeof r.id !== 'string' || typeof r.from_user !== 'string' || at === null) return []
      return [{ id: r.id, from: r.from_user, name: typeof r.display_name === 'string' ? cleanText(r.display_name) : 'Rider', coach: typeof r.coach === 'string' ? r.coach : null, line: int(r.line), at }]
    })
  }

  /** A roast has played on this rider's ride; true when it was still theirs to play. */
  async roastPlayed(id: string): Promise<boolean> {
    return (await this.rpc<boolean>('hogbucks_roast_played', { p_id: id })) === true
  }

  /** The rider's Dares, for the roasts friends may send them (Off or Pranks and gifts only takes none). */
  async roastMode(mode: DareMode): Promise<void> {
    await this.rpc('hogbucks_roast_mode', { p_mode: mode })
  }

  /** Gives back the rider's roasts that can't play any more (a week gone, unfriended, blocked); says how many came back. */
  async roastsBack(): Promise<number> {
    return int(await this.rpc<unknown>('hogbucks_roasts_back'))
  }

  /**
   * Everything the shop puts on the rider's road (hogbucks_silly_road): their own and friends' named stars, hill names
   * and statues, and the boards friends put up; only what's owned now, nobody kept apart, nothing a report holds back.
   */
  async sillyRoad(): Promise<SillyRoad> {
    return readSillyRoad(await this.rpc<unknown>('hogbucks_silly_road'))
  }

  /** What a profile shows from the shop (the toilet, the statue, the star, the hill), or null. */
  async showcase(userId: string): Promise<Showcase | null> {
    return readShowcase(await this.rpc<unknown>('hogbucks_showcase', { p_user: userId }))
  }

  /** Names the rider's star, or one of a journey's climbs for their hill; the database refuses in words. */
  async nameSet(kind: 'star' | 'hill', name: string, course: string | null, climb: string | null): Promise<void> {
    await this.rpc('hogbucks_name_set', { p_kind: kind, p_name: name, p_course: course, p_climb: climb })
  }

  /** Stands the rider's statue on a journey, `atM` along it. */
  async statueSet(course: string, atM: number): Promise<void> {
    await this.rpc('hogbucks_statue_set', { p_course: course, p_at_m: Math.round(atM) })
  }

  /** A week of the rider's board on a friend's road, once for this tap's `key`; refused in words (not a friend, how far to go). */
  async boardBuy(friend: string, words: string, key: string): Promise<{ id: string; until: number | null; balance: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_board_buy', { p_friend: friend, p_words: words, p_key: key })) ?? {}
    return { id: typeof r.id === 'string' ? r.id : '', until: ms(r.until), balance: int(r.balance) }
  }

  /** Takes a board down for good (the friend whose road it's on, or its owner); true when it came down. */
  async boardDown(id: string): Promise<boolean> {
    return (await this.rpc<boolean>('hogbucks_board_down', { p_board: id })) === true
  }

  /** The boards the rider put on friends' roads in the last month, and whether each is still up. */
  async boardsMine(): Promise<MyBoard[]> {
    return readMyBoards(await this.rpc<unknown[]>('hogbucks_boards_mine'))
  }

  // ---- bets, the crew pot, the Big Hog and side earnings (*_hogbucks_bets.sql) -----------------------

  /** The rider's bets: what they can stake, what's held, the house hog, every bet they're in, and what may settle now. */
  async myBets(): Promise<MyBets> {
    return readMyBets(await this.rpc<unknown>('hogbucks_my_bets'))
  }

  /** Challenges a friend to a head to head, once for this tap's `key`. */
  async challenge(other: string, metric: BetMetric, stake: number, key: string): Promise<string> {
    return this.rpc<string>('hogbucks_challenge', { p_other: other, p_metric: metric, p_stake: Math.round(stake), p_key: key })
  }

  /** Takes a friend's challenge (the stake held) or turns it down. */
  async answerChallenge(bet: string, accept: boolean): Promise<void> {
    await this.rpc('hogbucks_answer_challenge', { p_bet: bet, p_accept: accept })
  }

  /** Posts a bounty in a crew for next week, once for this tap's `key`. */
  async postBounty(crew: string, metric: BetMetric, stake: number, key: string): Promise<string> {
    return this.rpc<string>('hogbucks_post_bounty', { p_crew: crew, p_metric: metric, p_stake: Math.round(stake), p_key: key })
  }

  /** Enters a crew-mate's bounty with the same stake. */
  async enterBounty(bet: string): Promise<void> {
    await this.rpc('hogbucks_enter_bounty', { p_bet: bet })
  }

  /** Calls a shot before a workout, once for this tap's `key`; in a crew, a miss goes to its pot. */
  async callShot(metric: BetMetric, value: number, stake: number, crew: string | null, key: string): Promise<string> {
    return this.rpc<string>('hogbucks_call_shot', { p_metric: metric, p_value: value, p_stake: Math.round(stake), p_crew: crew, p_key: key })
  }

  /** Takes back a challenge nobody took, or a bounty nobody else entered. */
  async cancelBet(bet: string): Promise<void> {
    await this.rpc('hogbucks_cancel_bet', { p_bet: bet })
  }

  /** Asks the database to settle a bet it can (it decides; nothing said here counts). */
  async settle(bet: string): Promise<string> {
    return this.rpc<string>('hogbucks_settle', { p_bet: bet })
  }

  /** The house hog: 5 % of winnings to the Big Hog. */
  async setHouse(on: boolean): Promise<void> {
    await this.rpc('hogbucks_set_house', { p_on: on })
  }

  async bigHog(): Promise<BigHog> {
    return readBigHog(await this.rpc<unknown>('hogbucks_big_hog'))
  }

  /** The Big Hog's size unlocks and the community's total (the database marks any size reached as it's asked). */
  async bigHogUnlocks(): Promise<{ unlocks: BigHogUnlock[]; total: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_bighog_unlocks')) ?? {}
    return { unlocks: readUnlocks(r.unlocks), total: int(r.total) }
  }

  /** Feeds the Big Hog, once for this tap's `key`. */
  async feedBigHog(amount: number, key: string): Promise<{ balance: number; total: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_big_hog_feed', { p_amount: Math.round(amount), p_key: key })) ?? {}
    return { balance: int(r.balance), total: int(r.total) }
  }

  /** A crew's Hogbucks: the pot, what it bought, hog of the week (worked out when due) and the bounties. */
  async crew(crew: string): Promise<CrewHogbucks> {
    return readCrewHogbucks(await this.rpc<unknown>('hogbucks_crew', { p_crew: crew }))
  }

  /** Chips into a crew's pot, once for this tap's `key`. */
  async crewDues(crew: string, amount: number, key: string): Promise<{ pot: number; balance: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_crew_dues', { p_crew: crew, p_amount: Math.round(amount), p_key: key })) ?? {}
    return { pot: int(r.pot), balance: int(r.balance) }
  }

  /** The captain buys a crew thing from the pot, once for this tap's `key`. */
  async crewBuy(crew: string, item: string, key: string): Promise<{ pot: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_crew_buy', { p_crew: crew, p_item: item, p_key: key })) ?? {}
    return { pot: int(r.pot) }
  }

  /**
   * 500 for finishing the crew's race, once results are final and the database can back it with a paid workout; says
   * what it paid or why not, and the finish as the smack board has it (the bike split, nothing of the workout).
   */
  async raceFinish(race: string): Promise<{ paid: number; reason?: string; details?: RaceFinish }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_race_finish', { p_race: race })) ?? {}
    const details = readRaceFinish(r.details)
    return { paid: int(r.paid), ...(typeof r.reason === 'string' ? { reason: r.reason } : {}), ...(details ? { details } : {}) }
  }

  /** Chips into a friend's hype train from the watch tray, once for this tap's `key`. */
  async hypeChip(rider: string, amount: number, lengthS: number | null, key: string): Promise<{ pot: number; balance: number }> {
    const r = (await this.rpc<Record<string, unknown>>('hogbucks_hype_chip', { p_rider: rider, p_amount: Math.round(amount), p_length_s: lengthS, p_key: key })) ?? {}
    return { pot: int(r.pot), balance: int(r.balance) }
  }

  /** Asks the database to settle a hype train once its ride is over. */
  async hypeSettle(hype: string): Promise<string> {
    return this.rpc<string>('hogbucks_hype_settle', { p_hype: hype })
  }

  /** The rider's own hype train this ride, or null. */
  async myHype(): Promise<MyHype | null> {
    return readMyHype(await this.rpc<unknown>('hogbucks_my_hype'))
  }

  /** A friend's meter, or null when they don't show it (or aren't a friend, or have none). */
  async card(userId: string): Promise<HogbucksCard | null> {
    const r = await this.rpc<Record<string, unknown> | null>('hogbucks_card', { p_user: userId })
    if (!r || typeof r.started_month !== 'string' || !/^\d{4}-\d{2}$/.test(r.started_month)) return null
    return { startedMonth: r.started_month, earned: int(r.earned), earnedYear: int(r.earned_year) }
  }
}
