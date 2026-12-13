// A crew's race, its book and its smack board (supabase/migrations/*_crew_races.sql):
// everything goes through the database's functions, which check who's in the
// crew, what a report holds back and who's kept apart. What riders wrote is
// masked by the word filter on its way down too.
import type { SupabaseClient } from '@supabase/supabase-js'
import { readAvatar, type AvatarCard } from '@core/avatar/card'
import { readRaceCard, type HeldLine, type RaceCard } from '@core/crew-race/card'
import { readCourse, type SharedCourse } from '@core/crew-race/course'
import { cleanInfo, readInfo, type RaceInfo } from '@core/crew-race/info'
import type { CrewLine, ListName } from '@core/crew-race/lists'
import type { WeekHours } from '@core/crew-race/road'
import { RACE_KINDS, type Bet, type Leg, type RaceKind, type RaceResult } from '@core/crew-race/types'
import { cleanText, hasBlockedWords } from '@core/community/filter'
import { readFlair, type Flair } from '@core/hogbucks/flair'
import { legOddsOk } from '@core/crew-race/odds'
import type { ReactionKind } from '@core/community/social'

export interface CrewRace {
  id: string
  crewId: string
  name: string
  /** YYYY-MM-DD. */
  raceOn: string
  /** When it starts (betting closes), ms. */
  startsAt: number
  kind: RaceKind
  bunch: boolean
  info: RaceInfo
  bikeCourse: SharedCourse | null
  runCourse: SharedCourse | null
  swimCourse: SharedCourse | null
  bookie: string | null
  bookieStatus: 'asked' | 'accepted' | null
  bookieName: string | null
  setBy: string | null
  updatedAt: number
  /** When the parts lines ride on (day, kind, bunch, bike course) last changed: every line set before it is stale. */
  basisAt: number | null
  /** Whether anyone has taken a bet on it (it then stays a month after race day): what a device without the book needs. */
  betsTaken: boolean
}

/** What the owner sends to set or change the race: keys left out stay as they are. */
export interface CrewRacePatch {
  name?: string
  raceOn?: string
  startsAt?: number
  kind?: RaceKind
  bunch?: boolean
  info?: RaceInfo | null
  bikeCourse?: SharedCourse | null
  runCourse?: SharedCourse | null
  swimCourse?: SharedCourse | null
}

export interface RaceEntry {
  userId: string
  name: string
  photo: string | null
  avatar: AvatarCard | null
  shares: boolean
  /** In the book (its own choice from sharing the prediction; never set from a device without the book). */
  inBook: boolean
  card: RaceCard | null
  result: RaceResult | null
  joinedAt: number
  /** The rider's own anchor as the database keeps it, which their lines are held to (only on their own entry; null when the race changed since). */
  lastLine: HeldLine | null
}

export type PostKind =
  | 'post'
  | 'joined'
  | 'bet'
  | 'took'
  | 'result'
  | 'bookie'
  | 'square'
  // the coach took a bribe (*_hogbucks_shop_coach.sql)
  | 'bribe'
  // Hogbucks (*_hogbucks_bets.sql): a bet and a take in Hogbucks, a bounty, a called shot, hog of the week, a race
  // finish with its numbers, dues to the pot and what the captain bought from it
  | 'hogbet'
  | 'hogtook'
  | 'bounty'
  | 'called'
  | 'hogweek'
  | 'finish'
  | 'dues'
  | 'upgrade'
  // the dares' line (*_hogbucks_dares.sql)
  | 'dares'
  // a ride's boar chases (*_hogbucks_boars.sql)
  | 'boars'

export interface CrewPost {
  id: string
  author: string
  name: string
  photo: string | null
  kind: PostKind
  body: string | null
  sticker: string | null
  /** The picture's path in Storage ('<author>/crew/<id>.jpg'). */
  picture: string | null
  mentions: string[]
  /** What an app line is about, as it was then. */
  data: Record<string, unknown> | null
  reactions: { userId: string; kind: ReactionKind }[]
  at: number
}

export interface CrewMention {
  id: string
  crewId: string
  crewName: string
  author: string
  name: string
  body: string | null
  at: number
}

export interface BookieAsk {
  raceId: string
  crewId: string
  crewName: string
  raceName: string
  raceOn: string
}

/** A line a crew-mate asked to add to a race's lists, waiting for whoever runs the crew (them). */
export interface ListAsk {
  id: string
  raceId: string
  crewId: string
  crewName: string
  raceName: string
  list: ListName
  body: string
  author: string
  authorName: string
  at: number
}

/** Why a line with a listed word (core/community/filter.ts) isn't added. */
export const LINE_REFUSED = 'Community doesn’t allow one of the words in that line. Change it and try again.'

/** One rider in the field the book grades against: the same for everyone in the crew (crew_race_field). */
export interface FieldRider {
  userId: string
  centerS: number
  sigmaS: number
  result: RaceResult | null
}

/** The field, and whether it was written down at the start (from then on it never changes). */
export interface RaceField {
  closed: boolean
  riders: FieldRider[]
}

export interface Square {
  payer: string
  payee: string
  amount: number
  at: number
}

export interface NewPost {
  /** Made up by the app, so a picture can go up under it first. */
  id: string
  body: string | null
  sticker: string | null
  picture: boolean
  mentions: string[]
}

/** Why a post with a listed word (core/community/filter.ts) isn't posted. */
export const POST_REFUSED = 'Community doesn’t allow one of the words in that post. Change it and post again.'

const ms = (t: string | null | undefined) => (t ? Date.parse(t) : 0)
const PICTURE_PATH = /^[0-9a-f-]{36}\/crew\/[0-9a-f-]{36}\.jpg$/

/** A leg as the database keeps it, read back with anything out of shape dropped (odds whole, 100 to 5000 either way). */
function readLeg(x: unknown): Leg | null {
  if (!x || typeof x !== 'object') return null
  const l = x as Record<string, unknown>
  if (typeof l.rider !== 'string' || typeof l.odds !== 'number' || !legOddsOk(l.odds)) return null
  if (l.market === 'ou' && (l.side === 'under' || l.side === 'over') && typeof l.lineS === 'number' && Number.isInteger(l.lineS) && l.lineS >= 60 && l.lineS <= 172_800)
    return { market: 'ou', rider: l.rider, side: l.side, lineS: l.lineS, odds: l.odds }
  if (l.market === 'h2h' && typeof l.other === 'string') return { market: 'h2h', rider: l.rider, other: l.other, odds: l.odds }
  if (l.market === 'fastest') return { market: 'fastest', rider: l.rider, odds: l.odds }
  return null
}

/** A card with what riders wrote (the coach's notes and name) masked by the word filter, as it comes down. */
function cleanCard(card: RaceCard | null): RaceCard | null {
  if (!card) return null
  const c = (t: string | null) => (t === null ? null : cleanText(t))
  return {
    ...card,
    line: card.line && { ...card.line, note: c(card.line.note), coachName: c(card.line.coachName) },
    coach: card.coach && { ...card.coach, note: c(card.coach.note), coachName: c(card.coach.coachName) },
  }
}

/** A course with its name masked by the word filter, as it comes down. */
const cleanCourse = (c: SharedCourse | null): SharedCourse | null => (c ? { ...c, name: cleanText(c.name) } : null)

export const readLegs = (x: unknown): Leg[] => (Array.isArray(x) ? x.map(readLeg).filter((l): l is Leg => l !== null) : [])

export class CrewRaceApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  private rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    return this.check(this.client.rpc(fn, args)) as Promise<T>
  }

  // ---- the race ---------------------------------------------------------------------------

  async race(crew: string): Promise<CrewRace | null> {
    const rows = await this.rpc<
      {
        id: string
        name: string
        race_on: string
        starts_at: string
        kind: string
        bunch: boolean
        info: unknown
        bike_course: unknown
        run_course: unknown
        swim_course: unknown
        bookie: string | null
        bookie_status: CrewRace['bookieStatus']
        bookie_name: string | null
        set_by: string | null
        updated_at: string
        basis_at?: string | null
        bets_taken?: boolean | null
      }[]
    >('crew_race', { p_crew: crew })
    const r = rows?.[0]
    if (!r) return null
    return {
      id: r.id,
      crewId: crew,
      name: cleanText(r.name),
      raceOn: r.race_on,
      startsAt: ms(r.starts_at),
      kind: (RACE_KINDS as readonly string[]).includes(r.kind) ? (r.kind as RaceKind) : 'other',
      bunch: r.bunch,
      info: cleanInfo(readInfo(r.info)),
      bikeCourse: cleanCourse(readCourse(r.bike_course)),
      runCourse: cleanCourse(readCourse(r.run_course)),
      swimCourse: cleanCourse(readCourse(r.swim_course)),
      bookie: r.bookie,
      bookieStatus: r.bookie_status,
      bookieName: r.bookie_name ? cleanText(r.bookie_name) : null,
      setBy: r.set_by,
      updatedAt: ms(r.updated_at),
      basisAt: r.basis_at ? ms(r.basis_at) : null,
      betsTaken: r.bets_taken === true,
    }
  }

  async setRace(crew: string, p: CrewRacePatch): Promise<string> {
    if ((p.name && hasBlockedWords(p.name)) || (p.bikeCourse && hasBlockedWords(p.bikeCourse.name)) || (p.runCourse && hasBlockedWords(p.runCourse.name)) || (p.swimCourse && hasBlockedWords(p.swimCourse.name))) {
      throw new Error('Community doesn’t allow one of the words in that. Change it and try again.')
    }
    const body: Record<string, unknown> = {}
    if (p.name !== undefined) body.name = p.name.trim()
    if (p.raceOn !== undefined) body.race_on = p.raceOn
    if (p.startsAt !== undefined) body.starts_at = new Date(p.startsAt).toISOString()
    if (p.kind !== undefined) body.kind = p.kind
    if (p.bunch !== undefined) body.bunch = p.bunch
    if (p.info !== undefined) body.info = p.info
    if (p.bikeCourse !== undefined) body.bike_course = p.bikeCourse
    if (p.runCourse !== undefined) body.run_course = p.runCourse
    if (p.swimCourse !== undefined) body.swim_course = p.swimCourse
    return this.rpc<string>('set_crew_race', { p_crew: crew, p: body })
  }

  async clearRace(crew: string): Promise<void> {
    await this.rpc('clear_crew_race', { p_crew: crew })
  }

  /** Joins (or changes how): sharing the prediction, and in the book or not. */
  async join(race: string, shares: boolean, inBook: boolean): Promise<void> {
    await this.rpc('join_crew_race', { p_race: race, p_shares: shares, p_in_book: inBook })
  }

  /** The field the book grades against, the same for everyone: from the start, as it was at the gun. */
  async field(race: string): Promise<RaceField> {
    const rows = await this.rpc<{ user_id: string; center_s: number; sigma_s: number; result_status: RaceResult['status'] | null; result_s: number | null; closed: boolean }[]>('crew_race_field', { p_race: race })
    return {
      closed: (rows ?? []).some((r) => r.closed),
      riders: (rows ?? []).map((r) => ({ userId: r.user_id, centerS: r.center_s, sigmaS: r.sigma_s, result: r.result_status ? { userId: r.user_id, status: r.result_status, seconds: r.result_s } : null })),
    }
  }

  async leave(race: string): Promise<void> {
    await this.rpc('leave_crew_race', { p_race: race })
  }

  async saveCard(race: string, card: RaceCard, shares: boolean): Promise<void> {
    await this.rpc('save_race_card', { p_race: race, p_card: card, p_shares: shares })
  }

  /** Puts up a card whose line was set again because the races tuning it changed: any distance from the anchor, and the new anchor. */
  async retuneCard(race: string, card: RaceCard, shares: boolean): Promise<void> {
    await this.rpc('retune_race_line', { p_race: race, p_card: card, p_shares: shares })
  }

  async saveResult(race: string, status: RaceResult['status'], seconds: number | null): Promise<void> {
    await this.rpc('save_race_result', { p_race: race, p_status: status, p_seconds: status === 'finished' ? seconds : null })
  }

  async entries(race: string): Promise<RaceEntry[]> {
    const rows = await this.rpc<
      {
        user_id: string
        display_name: string
        photo: string | null
        avatar: unknown
        shares: boolean
        in_book?: boolean
        card: unknown
        result_status: RaceResult['status'] | null
        result_s: number | null
        joined_at: string
        anchor_center_s?: number | null
        anchor_sigma_s?: number | null
        anchor_at?: string | null
      }[]
    >('crew_race_entries', { p_race: race })
    return (rows ?? []).map((r) => {
      const card = readRaceCard(r.card)
      return {
        userId: r.user_id,
        name: cleanText(r.display_name),
        photo: r.photo,
        avatar: readAvatar(r.avatar),
        shares: r.shares,
        card: cleanCard(card),
        inBook: r.in_book ?? r.shares,
        result: r.result_status ? { userId: r.user_id, status: r.result_status, seconds: r.result_s } : null,
        joinedAt: ms(r.joined_at),
        lastLine:
          typeof r.anchor_center_s === 'number' && typeof r.anchor_sigma_s === 'number' && r.anchor_at
            ? { centerS: r.anchor_center_s, sigmaS: r.anchor_sigma_s, at: ms(r.anchor_at) }
            : null,
      }
    })
  }

  // ---- the bookie -------------------------------------------------------------------------

  async askBookie(race: string, user: string): Promise<void> {
    await this.rpc('ask_bookie', { p_race: race, p_user: user })
  }

  async answerBookie(race: string, accept: boolean): Promise<void> {
    await this.rpc('answer_bookie', { p_race: race, p_accept: accept })
  }

  async dropBookie(race: string): Promise<void> {
    await this.rpc('drop_bookie', { p_race: race })
  }

  async bookieAsks(): Promise<BookieAsk[]> {
    const rows = await this.rpc<{ race_id: string; crew_id: string; crew_name: string; race_name: string; race_on: string }[]>('my_bookie_asks', {})
    return (rows ?? []).map((r) => ({ raceId: r.race_id, crewId: r.crew_id, crewName: cleanText(r.crew_name), raceName: cleanText(r.race_name), raceOn: r.race_on }))
  }

  // ---- bets -------------------------------------------------------------------------------

  /**
   * Places a bet in dollars (play money, settled outside the app) or Hogbucks (held now, paid by the database when the
   * result is in; `key` makes the same tap place one bet).
   */
  async placeBet(race: string, via: Bet['via'], legs: readonly Leg[], odds: number, stake: number, currency: 'usd' | 'hog' = 'usd', key: string | null = null): Promise<string> {
    return this.rpc<string>('place_bet', { p_race: race, p_via: via, p_legs: legs, p_odds: Math.round(odds), p_stake: Math.round(stake), p_currency: currency, p_key: key })
  }

  /** The bookie says the book takes Hogbucks bets (or stops: bets taken stand). */
  async setBookHogbucks(race: string, on: boolean): Promise<void> {
    await this.rpc('set_book_hogbucks', { p_race: race, p_on: on })
  }

  /** Whether the book takes Hogbucks bets now. */
  async bookHogbucks(race: string): Promise<boolean> {
    return (await this.rpc<boolean | null>('crew_book_hogbucks', { p_race: race })) === true
  }

  /** Asks the database to grade and pay the race's Hogbucks bets it can (it decides from the field and results). */
  async settleRaceBets(race: string): Promise<number> {
    return (await this.rpc<number>('hogbucks_settle_race', { p_race: race })) ?? 0
  }

  async takeBet(id: string): Promise<void> {
    await this.rpc('take_bet', { p_bet: id })
  }

  async cancelBet(id: string): Promise<void> {
    await this.rpc('cancel_bet', { p_bet: id })
  }

  /** The race's bets, dollars and Hogbucks (crew_book_bets; crew_race_bets, for older apps, has dollars only). */
  async bets(race: string): Promise<Bet[]> {
    const rows = await this.rpc<
      {
        id: string
        bettor: string
        counter: string | null
        via: Bet['via']
        legs: unknown
        odds: number
        stake: number
        created_at: string
        taken_at?: string | null
        currency?: string | null
        held?: number | null
        hog_outcome?: string | null
        hog_paid?: number | null
        hog_wanted?: number | null
      }[]
    >('crew_book_bets', { p_race: race })
    return (rows ?? [])
      .map(
        (r): Bet => ({
          id: r.id,
          bettor: r.bettor,
          counter: r.counter,
          via: r.via,
          legs: readLegs(r.legs),
          odds: r.odds,
          stake: r.stake,
          currency: r.currency === 'hog' ? 'hog' : 'usd',
          held: typeof r.held === 'number' ? r.held : null,
          hogOutcome: r.hog_outcome === 'won' || r.hog_outcome === 'lost' || r.hog_outcome === 'push' || r.hog_outcome === 'void' ? r.hog_outcome : null,
          hogPaid: typeof r.hog_paid === 'number' ? r.hog_paid : null,
          hogWanted: typeof r.hog_wanted === 'number' ? r.hog_wanted : null,
          at: ms(r.created_at),
          takenAt: r.taken_at ? ms(r.taken_at) : null,
        }),
      )
      .filter((b) => b.legs.length > 0)
  }

  async markSquare(race: string, payer: string, amount: number, on: boolean): Promise<void> {
    await this.rpc('mark_square', { p_race: race, p_payer: payer, p_amount: amount, p_on: on })
  }

  async squares(race: string): Promise<Square[]> {
    const rows = await this.rpc<{ payer: string; payee: string; amount: number | string; at: string }[]>('crew_race_squares', { p_race: race })
    return (rows ?? []).map((r) => ({ payer: r.payer, payee: r.payee, amount: Number(r.amount), at: ms(r.at) }))
  }

  // ---- training hours and the lists ------------------------------------------------------------

  /** The hours everyone in the race rode each UTC week up to it (core/crew-race/road.ts). */
  async hours(race: string): Promise<WeekHours[]> {
    const rows = await this.rpc<{ user_id: string; week: string; moving_s: number }[]>('crew_race_hours', { p_race: race })
    return (rows ?? []).map((r) => ({ userId: r.user_id, week: r.week, movingS: Number(r.moving_s) || 0 }))
  }

  /** The lines the crew added to the race's lists, and asks waiting (to whoever asked and whoever runs the crew). */
  async list(race: string): Promise<CrewLine[]> {
    const rows = await this.rpc<{ id: string; list: ListName; slot: string | null; body: string; author: string; author_name: string; status: CrewLine['status'] }[]>('crew_race_list', { p_race: race })
    return (rows ?? []).map((r) => ({ id: r.id, list: r.list, slot: r.slot, body: cleanText(r.body), author: r.author, authorName: cleanText(r.author_name), status: r.status }))
  }

  /** Adds a line (whoever runs the crew) or asks to (anyone else). */
  async addListItem(race: string, list: ListName, slot: string | null, body: string): Promise<string> {
    if (hasBlockedWords(body)) throw new Error(LINE_REFUSED)
    return this.rpc<string>('add_race_list_item', { p_race: race, p_list: list, p_slot: slot, p_body: body.trim() })
  }

  async answerListItem(id: string, accept: boolean): Promise<void> {
    await this.rpc('answer_race_list_item', { p_item: id, p_accept: accept })
  }

  async dropListItem(id: string): Promise<void> {
    await this.rpc('drop_race_list_item', { p_item: id })
  }

  /** Lines crew-mates asked to add to the lists of races in crews this rider runs. */
  async listAsks(): Promise<ListAsk[]> {
    const rows = await this.rpc<{ id: string; race_id: string; crew_id: string; crew_name: string; race_name: string; list: ListName; body: string; author: string; author_name: string; created_at: string }[]>('my_race_list_asks', {})
    return (rows ?? []).map((r) => ({
      id: r.id,
      raceId: r.race_id,
      crewId: r.crew_id,
      crewName: cleanText(r.crew_name),
      raceName: cleanText(r.race_name),
      list: r.list,
      body: cleanText(r.body),
      author: r.author,
      authorName: cleanText(r.author_name),
      at: ms(r.created_at),
    }))
  }

  /** What each crew-mate wears, for the crew's banner and the smack board, and their flair (core/hogbucks/flair.ts). */
  async avatars(crew: string): Promise<{ userId: string; avatar: AvatarCard | null; flair: Flair }[]> {
    const rows = await this.rpc<{ user_id: string; avatar: unknown }[]>('crew_avatars', { p_crew: crew })
    return (rows ?? []).map((r) => ({
      userId: r.user_id,
      avatar: readAvatar(r.avatar),
      flair: readFlair(r.avatar && typeof r.avatar === 'object' ? (r.avatar as { flair?: unknown }).flair : null),
    }))
  }

  // ---- the smack board --------------------------------------------------------------------

  async post(crew: string, p: NewPost): Promise<string> {
    if (p.body && hasBlockedWords(p.body)) throw new Error(POST_REFUSED)
    return this.rpc<string>('post_to_crew', { p_crew: crew, p_id: p.id, p_body: p.body?.trim() || null, p_sticker: p.sticker, p_picture: p.picture, p_mentions: p.mentions })
  }

  /** Takes a post down; this rider's own picture goes from Storage with it (and any left over from posts gone). */
  async deletePost(id: string): Promise<void> {
    await this.rpc('delete_crew_post', { p_post: id })
    // a picture is named for its post: this rider's goes at once (someone else's post, taken down, goes on their sweep)
    const uid = (await this.client.auth.getUser()).data.user?.id
    if (uid) await this.client.storage.from('crankhog').remove([`${uid}/crew/${id}.jpg`]).catch(() => undefined)
    await this.sweepPictures().catch(() => undefined)
  }

  /**
   * Removes this rider's smack board pictures whose posts are gone (deleted, taken down by whoever runs the crew or
   * the moderator, or never posted). Returns how many went.
   */
  async sweepPictures(): Promise<number> {
    const uid = (await this.client.auth.getUser()).data.user?.id
    if (!uid) return 0
    const keep = new Set((await this.rpc<string[] | { my_crew_pictures: string }[]>('my_crew_pictures', {})).map((r) => (typeof r === 'string' ? r : r.my_crew_pictures)))
    const gone: string[] = []
    // a picture goes up a moment before its post (on this device or another): one younger than ten minutes is left
    // alone, by Storage's clock, so half an hour more for this device's clock being out
    const settled = Date.now() - 40 * 60_000
    for (let offset = 0; ; ) {
      const { data, error } = await this.client.storage.from('crankhog').list(`${uid}/crew`, { limit: 1000, offset })
      if (error || !data || data.length === 0) break
      for (const f of data) {
        const made = Date.parse(f.created_at ?? f.updated_at ?? '')
        if (f.id && !keep.has(`${uid}/crew/${f.name}`) && Number.isFinite(made) && made < settled) gone.push(`${uid}/crew/${f.name}`)
      }
      offset += data.length
    }
    if (gone.length) await this.client.storage.from('crankhog').remove(gone)
    return gone.length
  }

  async react(post: string, kind: ReactionKind, on: boolean): Promise<void> {
    await this.rpc('react_crew_post', { p_post: post, p_kind: kind, p_on: on })
  }

  async posts(crew: string, before: number | null, limit: number): Promise<CrewPost[]> {
    const rows = await this.rpc<
      {
        id: string
        author: string
        display_name: string
        photo: string | null
        kind: PostKind
        body: string | null
        sticker: string | null
        picture: string | null
        mentions: string[] | null
        data: Record<string, unknown> | null
        reactions: { u: string; k: ReactionKind }[] | null
        created_at: string
      }[]
    >('crew_posts_page', { p_crew: crew, p_before: before ? new Date(before).toISOString() : null, p_limit: limit })
    return (rows ?? []).map((r) => ({
      id: r.id,
      author: r.author,
      name: cleanText(r.display_name),
      photo: r.photo,
      kind: r.kind,
      body: r.body ? cleanText(r.body) : null,
      sticker: r.sticker,
      picture: r.picture,
      mentions: r.mentions ?? [],
      data: r.data,
      reactions: (r.reactions ?? []).map((x) => ({ userId: x.u, kind: x.k })),
      at: ms(r.created_at),
    }))
  }

  async mentions(since: number): Promise<CrewMention[]> {
    const rows = await this.rpc<{ id: string; crew_id: string; crew_name: string; author: string; display_name: string; body: string | null; created_at: string }[]>('my_crew_mentions', {
      p_since: new Date(since).toISOString(),
    })
    return (rows ?? []).map((r) => ({ id: r.id, crewId: r.crew_id, crewName: cleanText(r.crew_name), author: r.author, name: cleanText(r.display_name), body: r.body ? cleanText(r.body) : null, at: ms(r.created_at) }))
  }

  /** A smack board picture, when the crew may see it. */
  async picture(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!PICTURE_PATH.test(path)) return null
    const { data, error } = await this.client.storage.from('crankhog').download(path)
    if (error || !data) return null
    return new Uint8Array(await data.arrayBuffer())
  }
}
