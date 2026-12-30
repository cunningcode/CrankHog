// Friends, the feed, kudos, comments and challenge entries
// (supabase/migrations/*_community.sql), and reports and blocks
// (*_community_safety.sql). Row-level security decides what a rider can see:
// their own things, and their friends', less anything reported or blocked.
// Whatever riders wrote goes through the word filter on its way down too, so
// text from an older app or straight from the API is masked the same.
import type { SupabaseClient } from '@supabase/supabase-js'
import { SYNCED_RIDE_KIND, TOTALS_ONLY_KINDS, type ActivityPush, type PublishHow, type FeedActivity, type SharedActivity, GARMIN_RIDE_PREFIX } from '@core/community/activity'
import { GARMIN_KIND, type SportShare, type SportSharePush } from '@core/community/garmin-share'
import { OWN_PREFIX } from '@core/community/session-share'
import { pageAsk, pageOf, readsRides, readsSports, rideLine, sportLine, sportTitle, type ActivitiesPage, type ActivityFilter, type TotalsKind } from '@core/community/rider-activities'
import type { AddFriendResult } from '@core/community/crewmates'
import { readRelation, type RiderRelation } from '@core/community/rider-search'
import type { RideExtras } from '@core/community/extras'
import { cleanText, hasBlockedWords } from '@core/community/filter'
import { readFriends, readFriendsOut, type FriendOut, type LiveFriend } from '@core/community/ride-with-friends'
import { readFlair, type Flair } from '@core/hogbucks/flair'
import { giftTexts } from '@core/community/gift'
import { readAvatar, type AvatarCard } from '@core/avatar/card'
import { readCard, type HillTime, type ProfileCard } from '@core/community/profile-card'
import type { ReportKind, ReportReason } from '@core/community/safety'
import type { SharedRide } from '@core/community/share'
import type { Duel, DuelMetric, DuelScore, ReactionKind, SocialMetric } from '@core/community/social'
import { HogbucksApi } from './hogbucks'
import { HogbucksSocialApi } from './hogbucks-social'
import { gameCloud, type GameCloud } from '@game/cloud'
import { UsageApi } from './usage'
import { RideTextsApi } from './ride-texts'
import { CrewRaceApi } from './crew-race'

export interface MyProfile {
  userId: string
  displayName: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
  friendCode: string
  shareRides: boolean
  /** The rider's status line ("Building for Leadville"). */
  status: string | null
}

export type ProfilePush = Omit<MyProfile, 'friendCode' | 'userId'> & {
  /**
   * What friends see on the profile page (core/community/profile-card.ts); null when the rider hides it.
   * Undefined leaves the card in the cloud as it is (publish.ts, when the cloud refused a new one).
   */
  card: ProfileCard | null | undefined
  /** What the rider wears, for their avatar (core/avatar/card.ts). Undefined leaves the one in the cloud as it is. */
  avatar?: AvatarCard | null
  /** Whether other riders can find them by name (*_rider_search.sql). Undefined leaves the cloud's as it is. */
  findable?: boolean
  /**
   * Whether this rider's runs, swims and other sessions go in friends' feed and on their leaderboards (Settings →
   * Community → Every sport in Community, *_every_sport_social.sql `profiles.every_sport`). Undefined leaves the cloud's as it is.
   */
  everySport?: boolean
}

/** A friend waving at this rider (or waving back), with their name and avatar (waves_since()). */
export interface Wave {
  id: string
  from: string
  name: string
  avatar: AvatarCard | null
  /** Waving back at a wave of this rider's. */
  back: boolean
  /** When it was sent, by the database's clock, ms. */
  at: number
  /** The sender's flair (core/hogbucks/flair.ts), as the database worked it out: their wave style, a gold name. */
  flair?: Flair
}

/** A friend's profile page (rider_profile()). */
export interface RiderProfile {
  userId: string
  name: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
  status: string | null
  card: ProfileCard | null
  /** When they started the ride they're on now, or null. */
  ridingAt: number | null
  shareRides: boolean
  friendsSince: number | null
}

/** A friend's status line, whether they're riding now, and their climb times (friends_now()). */
export interface FriendNow {
  userId: string
  status: string | null
  ridingAt: number | null
  hills: HillTime[]
  /** When they were last using CrankHog (core/community/presence.ts); null when they hide it, or a database from before it. */
  seenAt: number | null
  /** Their ride can be watched now (core/community/watch.ts): they let friends watch and the door is open. */
  watchOpen: boolean
  /** Their flair (core/hogbucks/flair.ts): a title, a frame, a wave style, a gold name; none from a database from before it. */
  flair?: Flair
}

export interface KudosCounts {
  given: number
  received: number
  /** Riders who joined with this rider's friend code. */
  recruits: number
}

export interface Reaction {
  activityId: string
  userId: string
  kind: ReactionKind
}

export interface Cheer {
  id: string
  from: string
  to: string
  /** The race's day, YYYY-MM-DD. */
  raceOn: string
  raceName: string | null
  body: string
  at: number
}

export interface Gift {
  id: string
  from: string
  to: string
  /** The workout as the sender's library keeps it; checked again before it's saved. */
  workout: unknown
  name: string
  note: string | null
  status: 'pending' | 'accepted' | 'declined'
  at: number
}

export interface Crew {
  id: string
  name: string
  owner: string
  journeyCourse: string | null
  journeyStartedAt: number | null
  myStatus: 'invited' | 'member'
  members: number
  /** Who asked this rider in (when it wasn't themselves). */
  invitedBy: string | null
}

export interface CrewMember {
  userId: string
  name: string
  photo: string | null
  status: 'invited' | 'member'
  rides: number
  distanceM: number
  movingS: number
  kj: number
  tss: number
  climbM: number
}

export interface CustomChallenge {
  id: string
  title: string
  metric: SocialMetric
  goal: number
  startsAt: number
  endsAt: number
  owner: string
  ownerName: string
  myStatus: 'invited' | 'joined'
  members: number
}

export interface ChallengeRow {
  userId: string
  name: string
  photo: string | null
  status: 'invited' | 'joined'
  value: number
}

/** Why a status, cheer, note or name with a listed word (core/community/filter.ts) isn't saved. */
export const WORDS_REFUSED = 'Community doesn’t allow one of the words in that. Change it and try again.'
/** Why a workout with a listed word in its name, description, tags, step names or cues isn't sent (core/community/gift.ts workoutTexts). */
export const GIFT_WORDS_REFUSED = 'Community doesn’t allow one of the words in that workout’s name, description, tags, step names or cues. Change them in the workout and send it again.'
const refuseWords = (...texts: (string | null | undefined)[]) => {
  if (texts.some((t) => t && hasBlockedWords(t))) throw new Error(WORDS_REFUSED)
}

/** Someone in one of this rider's crews they aren't friends with and haven't asked (or been asked by) yet. */
export interface Crewmate {
  userId: string
  name: string
  photo: string | null
  /** The crews they share, by id. */
  crewIds: string[]
}

/** A rider found by name (search_riders()): their name and photo only, and where they stand with this rider. */
export interface FoundRider {
  userId: string
  name: string
  photo: string | null
  relation: RiderRelation
  /** Friends this rider and they both have. */
  friendsInCommon: number
  /** In a crew with this rider. */
  sharesCrew: boolean
}

export interface FriendRow {
  userId: string
  name: string
  photo: string | null
  ftpW: number | null
  weightKg: number | null
  direction: 'friend' | 'incoming' | 'outgoing'
  since: number
}

/**
 * Why a duel didn't start, when the database's rules turned it down without saying why (a database before
 * *_community_profiles_fixes.sql, or friends no longer). Newer databases say which rule it was.
 */
export const DUEL_REFUSED = 'That duel can’t start. There may be one between you already, on or waiting for an answer, or you’re no longer friends. Refresh Community and look.'

/** Why a wave didn't go, when the database's rules turned it down without saying why. */
export const WAVE_REFUSED = 'That wave didn’t go. You may no longer be friends. Refresh Community and try again.'
/** Why a cheer or a sent workout didn't go, when the database's rules turned it down without saying why. */
export const CHEER_REFUSED = 'That cheer didn’t go. You may no longer be friends, or you’ve sent a lot today. Refresh Community and try again later.'
export const GIFT_REFUSED = 'That workout didn’t go. You may no longer be friends, or you’ve sent a lot today. Refresh Community and try again later.'

/** A row the database's row-level security turned down: the app would otherwise read its code (42501) as being signed out. */
const refusedByPolicy = (e: unknown) => {
  const o = (e ?? {}) as { code?: string; message?: string }
  return o.code === '42501' && /row-level security/i.test(String(o.message ?? ''))
}
/** A duel already there for that week (duels_one_a_week): what a database before the fixes migration says instead of why. */
const duplicateDuel = (e: unknown) => ((e ?? {}) as { code?: string }).code === '23505'

/** Why a comment with a listed word (core/community/filter.ts) isn't posted. */
export const COMMENT_REFUSED = 'Community doesn’t allow one of the words in that comment. Change it and post again.'

/** What add_friend and ask_crewmate answer (core, so the words for it are tested there). */
export type { AddFriendResult }

/** A rider this rider blocked (Settings → Community). */
export interface BlockedRider {
  userId: string
  name: string
  photo: string | null
  since: number
}

export interface Kudos {
  activityId: string
  userId: string
}

export interface Comment {
  id: string
  activityId: string
  userId: string
  body: string
  at: number
}

export interface Feed {
  activities: FeedActivity[]
  /** Runs, swims and other sessions friends share from Garmin Connect or logged themselves. Kudos, comments and reactions carry their id as `activityId`, as a ride's do. */
  sports: SportShare[]
  /** Ask for the next page with this; null when that was everything. */
  before: number | null
  kudos: Kudos[]
  comments: Comment[]
  reactions: Reaction[]
}

/** What kudos, a reaction or a comment is on: a ride (activities) or a run, swim or other session (sport_shares). */
export type SocialOn = 'ride' | 'sport'

/** Something a friend did on one of this rider's own rides or sessions, for the Inbox. */
export interface OnMyRide {
  kind: 'kudos' | 'comment' | 'reaction'
  /** The comment's id; kudos and reactions have none of their own. */
  id: string | null
  activityId: string
  rideName: string
  /** Set when it's on a session of another sport, whose id and title those are. */
  sport?: 'run' | 'swim' | 'other'
  userId: string
  at: number
  body?: string
  reaction?: ReactionKind
}

/** What concerns this rider in Community since a time: on their rides, and friend requests of theirs accepted. */
export interface InboxActivity {
  onMyRides: OnMyRide[]
  accepted: { userId: string; at: number }[]
}

/**
 * A sport_shares call on a database from before the table: none there. Any other failure (a blip, a refusal) is thrown,
 * so whatever was taking copies down isn't marked done and the next pass tries again.
 */
async function sportSharesOr<T>(check: <U>(p: PromiseLike<{ data: U; error: unknown }>) => Promise<U>, p: PromiseLike<{ data: T; error: unknown }>, none: T): Promise<T> {
  const res = await p
  const code = String((res.error as { code?: unknown } | null)?.code ?? '')
  if (res.error && (code === '42P01' || code === 'PGRST205')) return none
  // anything else as every call reports it (thrown as a CloudError)
  return check(Promise.resolve(res))
}

/** A rider's own Garmin row as the copies' scan reads it (garminRows). */
export interface GarminRowShape {
  id: string
  /** What it was put up under (core/community/garmin-share.ts garminShapeOf); null when nothing says. */
  shape: number | null
  /** It names a copy. */
  copy: boolean
  /** Its card shows an average heart rate. */
  hr: boolean
}

const SPORT_COLUMNS = 'id,user_id,share_id,started_at,name,sport,moving_s,distance_m,climb_m,path'

interface SportRow {
  id: string
  user_id: string
  share_id: string
  started_at: string
  name: string
  sport: SportShare['sport']
  moving_s: number
  distance_m: number
  climb_m: number | null
  path: string | null
}

const fromSport = (r: SportRow): SportShare => ({
  id: r.id,
  userId: r.user_id,
  shareId: r.share_id,
  startedAt: Date.parse(r.started_at),
  name: cleanText(r.name),
  sport: r.sport,
  movingS: r.moving_s,
  distanceM: r.distance_m,
  climbM: r.climb_m,
  hasPage: r.path !== null,
})

const ACTIVITY_COLUMNS = 'id,user_id,ride_id,started_at,name,kind,moving_s,distance_m,climb_m,kj,tss,avg_power,np,avg_hr,ftp_w,weight_kg,power_trace,has_detail,streams_path,extras'

interface ActivityRow {
  id: string
  user_id: string
  ride_id: string
  started_at: string
  name: string
  kind: string
  moving_s: number
  distance_m: number
  climb_m: number | null
  kj: number
  tss: number | null
  avg_power: number | null
  np: number | null
  avg_hr: number | null
  ftp_w: number | null
  weight_kg: number | null
  power_trace: number[] | null
  has_detail: boolean
  streams_path: string | null
  extras: RideExtras | null
}

/** A ride's extras with the coach's shout-out masked. */
function cleanExtras(x: RideExtras | null | undefined): RideExtras | null {
  if (!x || typeof x !== 'object') return null
  if (!x.shoutout || typeof x.shoutout.text !== 'string') return x
  return { ...x, shoutout: { ...x.shoutout, text: cleanText(x.shoutout.text), coachName: cleanText(String(x.shoutout.coachName ?? '')) } }
}

const fromActivity = (r: ActivityRow): FeedActivity => ({
  id: r.id,
  userId: r.user_id,
  rideId: r.ride_id,
  startedAt: Date.parse(r.started_at),
  name: cleanText(r.name),
  kind: r.kind,
  movingS: r.moving_s,
  distanceM: r.distance_m,
  climbM: r.climb_m,
  kj: r.kj,
  tss: r.tss,
  avgPower: r.avg_power,
  np: r.np,
  avgHr: r.avg_hr,
  ftpW: r.ftp_w,
  weightKg: r.weight_kg,
  powerTrace: r.power_trace,
  hasDetail: r.has_detail,
  hasStreams: r.streams_path !== null,
  extras: cleanExtras(r.extras),
})

/** A shared ride page with what its rider wrote masked. */
function cleanDetail(d: SharedRide | null): SharedRide | null {
  if (!d) return d
  const out: SharedRide = { ...d }
  if (typeof out.name === 'string') out.name = cleanText(out.name)
  if (typeof out.workoutName === 'string') out.workoutName = cleanText(out.workoutName)
  if (typeof out.notes === 'string') out.notes = cleanText(out.notes)
  if (typeof out.debrief === 'string') out.debrief = cleanText(out.debrief)
  return out
}

const toActivity = (a: ActivityPush, userId: string) => ({
  user_id: userId,
  ride_id: a.rideId,
  started_at: new Date(a.startedAt).toISOString(),
  name: a.name,
  kind: a.kind,
  moving_s: a.movingS,
  distance_m: a.distanceM,
  climb_m: a.climbM,
  kj: a.kj,
  tss: a.tss,
  avg_power: a.avgPower,
  np: a.np,
  avg_hr: a.avgHr,
  ftp_w: a.ftpW,
  weight_kg: a.weightKg,
  power_trace: a.powerTrace,
  detail: a.detail,
  // in the rider's own folder: the community migration lets friends read only this exact path
  streams_path: a.streamsPath ? `${userId}/${a.streamsPath}` : null,
  extras: a.extras ?? null,
  // a Garmin ride's: what its copy and card were made under (the database keeps it null on anything else)
  ...(a.kind === GARMIN_KIND ? { garmin_shape: a.garminShape ?? null } : {}),
  updated_at: new Date().toISOString(),
})

const ms = (t: string | null | undefined) => (t ? Date.parse(t) : null)
const iso = (t: number) => new Date(t).toISOString()

interface DuelRow {
  id: string
  challenger: string
  opponent: string
  metric: DuelMetric
  starts_at: string
  ends_at: string
  status: Duel['status']
  created_at: string
}
const fromDuel = (r: DuelRow): Duel => ({ id: r.id, challenger: r.challenger, opponent: r.opponent, metric: r.metric, startsAt: Date.parse(r.starts_at), endsAt: Date.parse(r.ends_at), status: r.status, createdAt: Date.parse(r.created_at) })

export class CommunityApi {
  /** A crew's race, its book and its smack board (crew-race.ts). */
  readonly race: CrewRaceApi
  /** Hogbucks: the piggy bank, the lifetime meter and paying workouts (hogbucks.ts). */
  readonly hogbucks: HogbucksApi
  /** Hogbucks with friends: the boards, the year in review, a profile's boars (hogbucks-social.ts). */
  readonly hogbucksSocial: HogbucksSocialApi
  /** Hoggeymon's own calls, or a refusal in a build without it. */
  readonly game: GameCloud
  /** Usage stats: the rider's own events and their switch (usage.ts). */
  readonly usage: UsageApi
  /** Texts when friends ride: the rider's number and switches (ride-texts.ts). */
  readonly texts: RideTextsApi

  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: () => Promise<string>,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {
    this.race = new CrewRaceApi(client, check)
    this.hogbucks = new HogbucksApi(client, check)
    this.hogbucksSocial = new HogbucksSocialApi(client, check)
    this.game = gameCloud(client, check)
    this.usage = new UsageApi(client, check)
    this.texts = new RideTextsApi(client, check)
  }

  /** This rider's own profile, or null before the app first made one. */
  async profile(): Promise<MyProfile | null> {
    const uid = await this.userId()
    const rows = await this.check(this.client.from('profiles').select('display_name,photo,ftp_w,weight_kg,friend_code,share_rides,status').eq('user_id', uid).limit(1))
    const r = (rows as { display_name: string; photo: string | null; ftp_w: number | null; weight_kg: number | null; friend_code: string; share_rides: boolean; status: string | null }[])[0]
    return r ? { userId: uid, displayName: r.display_name, photo: r.photo, ftpW: r.ftp_w, weightKg: r.weight_kg, friendCode: r.friend_code, shareRides: r.share_rides, status: r.status } : null
  }

  /** Makes or updates this rider's profile: what friends see. */
  async saveProfile(p: ProfilePush): Promise<MyProfile> {
    refuseWords(p.status)
    const uid = await this.userId()
    const rows = await this.check(
      this.client
        .from('profiles')
        .upsert(
          {
            user_id: uid,
            display_name: p.displayName,
            photo: p.photo,
            ftp_w: p.ftpW,
            weight_kg: p.weightKg,
            share_rides: p.shareRides,
            status: p.status?.trim() || null,
            // left out of the row when undefined: the card (or avatar) already up stays
            ...(p.card !== undefined ? { card: p.card } : {}),
            ...(p.avatar !== undefined ? { avatar: p.avatar } : {}),
            ...(p.findable !== undefined ? { findable: p.findable } : {}),
            ...(p.everySport !== undefined ? { every_sport: p.everySport } : {}),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' },
        )
        .select('friend_code'),
    )
    return {
      userId: uid,
      displayName: p.displayName,
      photo: p.photo,
      ftpW: p.ftpW,
      weightKg: p.weightKg,
      shareRides: p.shareRides,
      status: p.status?.trim() || null,
      friendCode: (rows as { friend_code: string }[])[0]?.friend_code ?? '',
    }
  }

  /** Marks this rider as riding now (friends see a dot), or not. */
  async setRiding(on: boolean): Promise<void> {
    const uid = await this.userId()
    await this.check(this.client.from('profiles').update({ riding_at: on ? new Date().toISOString() : null }).eq('user_id', uid))
  }

  /**
   * Ride with friends (*_ride_with_friends.sql): says this rider is out riding at `watts` (null: not shared, or no
   * reading), paused or not, and hears back the friends out now; `on` false says they aren't any more, and hears nobody.
   */
  async rideWithFriends(on: boolean, watts: number | null, paused: boolean): Promise<LiveFriend[]> {
    const rows = (await this.check(this.client.rpc('ride_with_friends', { p_on: on, p_watts: watts, p_paused: paused }))) as unknown[] | null
    return readFriends(rows, Date.now()).map((g) => ({ ...g, name: cleanText(g.name) }))
  }

  /** Who of this rider's friends is out riding with friends now, by name only (*_ride_with_friends.sql). */
  async friendsRidingWithFriends(): Promise<FriendOut[]> {
    const rows = (await this.check(this.client.rpc('friends_riding_with_friends'))) as unknown[] | null
    return readFriendsOut(rows).map((f) => ({ ...f, name: cleanText(f.name) }))
  }

  /** Who is out riding beside a friend being watched, friends of both, by name only (*_riding_beside.sql). */
  async ridingBeside(rider: string): Promise<FriendOut[]> {
    const rows = (await this.check(this.client.rpc('riding_beside', { p_rider: rider }))) as unknown[] | null
    return readFriendsOut(rows).map((f) => ({ ...f, name: cleanText(f.name) }))
  }

  /** Stamps this rider as on CrankHog now, by the database's clock, or clears it (*_on_crankhog.sql). */
  async markSeen(on: boolean): Promise<void> {
    await this.check(this.client.rpc('mark_seen', { p_on: on }))
  }

  /** A friend's profile page, or null when they aren't a friend (any more). */
  async riderProfile(userId: string): Promise<RiderProfile | null> {
    const rows = (await this.check(this.client.rpc('rider_profile', { p_user: userId }))) as {
      user_id: string
      display_name: string
      photo: string | null
      ftp_w: number | null
      weight_kg: number | null
      status: string | null
      card: unknown
      riding_at: string | null
      share_rides: boolean
      friends_since: string | null
    }[]
    const r = rows?.[0]
    if (!r) return null
    return {
      userId: r.user_id,
      name: cleanText(r.display_name),
      photo: r.photo,
      ftpW: r.ftp_w,
      weightKg: r.weight_kg,
      status: r.status ? cleanText(r.status) : null,
      card: readCard(r.card),
      ridingAt: ms(r.riding_at),
      shareRides: r.share_rides,
      friendsSince: ms(r.friends_since),
    }
  }

  /** A friend's avatar (or this rider's own), or null when they have none up or aren't a friend. */
  async riderAvatar(userId: string): Promise<AvatarCard | null> {
    return readAvatar(await this.check(this.client.rpc('rider_avatar', { p_user: userId })))
  }

  /** Waves at a friend (or back at one). The database says plainly when it's too soon or too many. */
  async wave(to: string, back: boolean): Promise<void> {
    const uid = await this.userId()
    const res = await this.client.from('waves').insert({ from_user: uid, to_user: to, back })
    if (res.error && refusedByPolicy(res.error)) throw new Error(WAVE_REFUSED)
    await this.check(Promise.resolve(res))
  }

  /** Waves to this rider after `since` (ms, the database's clock) and in the last half hour, oldest first. */
  async waves(since: number): Promise<Wave[]> {
    const rows = (await this.check(this.client.rpc('waves_since', { p_since: new Date(since).toISOString() }))) as {
      id: string
      from_user: string
      display_name: string
      avatar: unknown
      back: boolean
      created_at: string
    }[]
    return (rows ?? []).map((r) => ({
      id: r.id,
      from: r.from_user,
      name: cleanText(r.display_name),
      avatar: readAvatar(r.avatar),
      back: r.back,
      at: Date.parse(r.created_at),
      flair: readFlair(r.avatar && typeof r.avatar === 'object' ? (r.avatar as { flair?: unknown }).flair : null),
    }))
  }

  async friendsNow(): Promise<FriendNow[]> {
    const rows = (await this.check(this.client.rpc('friends_now'))) as {
      user_id: string
      status: string | null
      riding_at: string | null
      hills: unknown
      seen_at?: string | null
      watch_open?: boolean | null
      flair?: unknown
    }[]
    return (rows ?? []).map((r) => ({
      userId: r.user_id,
      status: r.status ? cleanText(r.status) : null,
      ridingAt: ms(r.riding_at),
      hills: Array.isArray(r.hills) ? (r.hills as HillTime[]) : [],
      seenAt: ms(r.seen_at),
      watchOpen: r.watch_open === true,
      flair: readFlair(r.flair),
    }))
  }

  /** Kudos given and received (everyone's, or between this rider and one friend), and riders recruited. */
  async kudosCounts(other?: string): Promise<KudosCounts> {
    const rows = (await this.check(this.client.rpc('kudos_counts', { p_other: other ?? null }))) as { given: number; received: number; recruits: number }[]
    const r = rows?.[0]
    return { given: r?.given ?? 0, received: r?.received ?? 0, recruits: r?.recruits ?? 0 }
  }

  async friends(): Promise<FriendRow[]> {
    const rows = (await this.check(this.client.rpc('my_friends'))) as {
      user_id: string
      display_name: string
      photo: string | null
      ftp_w: number | null
      weight_kg: number | null
      direction: FriendRow['direction']
      since: string
    }[]
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: cleanText(r.display_name), photo: r.photo, ftpW: r.ftp_w, weightKg: r.weight_kg, direction: r.direction, since: Date.parse(r.since) }))
  }

  /** By email address or friend code. */
  async addFriend(who: string): Promise<AddFriendResult> {
    return (await this.check(this.client.rpc('add_friend', { p_who: who }))) as AddFriendResult
  }

  /** A crew-mate, by who they are: no email or friend code needed (*_crew_friends.sql). */
  async askCrewmate(other: string): Promise<AddFriendResult> {
    return (await this.check(this.client.rpc('ask_crewmate', { p_other: other }))) as AddFriendResult
  }

  /** Riders whose name has a word starting with each word of `query` (*_rider_search.sql): twenty at most. */
  async searchRiders(query: string): Promise<FoundRider[]> {
    const rows = (await this.check(this.client.rpc('search_riders', { p_query: query }))) as {
      user_id: string
      display_name: string
      photo: string | null
      relation: string
      friends_in_common: number | null
      shares_crew: boolean | null
    }[]
    return (rows ?? []).map((r) => ({
      userId: r.user_id,
      name: cleanText(r.display_name),
      photo: r.photo,
      relation: readRelation(r.relation),
      friendsInCommon: r.friends_in_common ?? 0,
      sharesCrew: !!r.shares_crew,
    }))
  }

  /** A rider found by name, by who they are: no email or friend code needed. */
  async askRider(other: string): Promise<AddFriendResult> {
    return (await this.check(this.client.rpc('ask_rider', { p_other: other }))) as AddFriendResult
  }

  /** Crew-mates with no friendship or request either way yet. */
  async crewmates(): Promise<Crewmate[]> {
    const rows = (await this.check(this.client.rpc('my_crewmates'))) as { user_id: string; display_name: string; photo: string | null; crew_ids: string[] | null }[]
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: cleanText(r.display_name), photo: r.photo, crewIds: r.crew_ids ?? [] }))
  }

  async answerFriend(from: string, accept: boolean): Promise<void> {
    await this.check(this.client.rpc('answer_friend', { p_from: from, p_accept: accept }))
  }

  async removeFriend(other: string): Promise<void> {
    await this.check(this.client.rpc('remove_friend', { p_other: other }))
  }

  /**
   * Puts rides up. `keep`: only those not up already; `refresh`: only over a row that's still the same kind (an older
   * ride's totals edited), so totals never take the place of a ride up in full from another device.
   */
  async publish(activities: readonly ActivityPush[], how: PublishHow = 'upsert'): Promise<string[]> {
    if (activities.length === 0) return []
    const uid = await this.userId()
    // the ride ids written: a row the database refused (a Garmin one it no longer stands behind) or left (`keep` over one
    // already there) isn't among them
    const written: string[] = []
    if (how === 'refresh') {
      for (const a of activities) {
        const rows = (await this.check(this.client.from('activities').update(toActivity(a, uid)).eq('user_id', uid).eq('ride_id', a.rideId).eq('kind', a.kind).select('ride_id'))) as { ride_id: string }[] | null
        written.push(...(rows ?? []).map((r) => r.ride_id))
      }
      return written
    }
    for (let i = 0; i < activities.length; i += 100) {
      const rows = (await this.check(
        this.client
          .from('activities')
          .upsert(
            activities.slice(i, i + 100).map((a) => toActivity(a, uid)),
            { onConflict: 'user_id,ride_id', ignoreDuplicates: how === 'keep' },
          )
          .select('ride_id'),
      )) as { ride_id: string }[] | null
      written.push(...(rows ?? []).map((r) => r.ride_id))
    }
    return written
  }

  /** When this rider made their account, ms (null signed out): nothing they did with friends is older. */
  async joinedAt(): Promise<number | null> {
    const { data } = await this.client.auth.getSession()
    const at = Date.parse(data.session?.user?.created_at ?? '')
    return Number.isFinite(at) ? at : null
  }

  async unpublish(rideIds: readonly string[]): Promise<void> {
    if (rideIds.length === 0) return
    const uid = await this.userId()
    await this.check(this.client.from('activities').delete().eq('user_id', uid).in('ride_id', [...rideIds]))
  }

  /**
   * Takes down every ride synced from intervals.icu this rider has up, whichever device put it there: never a Garmin
   * ride's totals, which Activities from Garmin answers for (`GARMIN_RIDE_PREFIX`).
   */
  async unpublishSynced(): Promise<void> {
    const uid = await this.userId()
    await this.check(this.client.from('activities').delete().eq('user_id', uid).eq('kind', SYNCED_RIDE_KIND).not('ride_id', 'like', `${GARMIN_RIDE_PREFIX}%`))
  }

  /**
   * Takes down every total from Garmin Connect this rider has up, whichever device put it there: synced totals whose ride
   * id says Garmin (core/community/activity.ts `GARMIN_RIDE_PREFIX`).
   */
  async unpublishGarmin(): Promise<void> {
    const uid = await this.userId()
    // the copies first, found by the rows that name them (any device's), then the rows: rides in full or as totals, and
    // every other sport (an older database without sport_shares still takes the rides down)
    const rides = (await this.check(this.client.from('activities').select('streams_path').eq('user_id', uid).like('ride_id', `${GARMIN_RIDE_PREFIX}%`).not('streams_path', 'is', null))) as { streams_path: string }[]
    const sports = (await sportSharesOr(this.check, this.client.from('sport_shares').select('path').eq('user_id', uid).not('path', 'is', null), [])) as { path: string }[]
    const paths = [...rides.map((r) => r.streams_path), ...sports.map((r) => r.path)].filter((p) => p.startsWith(`${uid}/community/${GARMIN_RIDE_PREFIX}`))
    for (let i = 0; i < paths.length; i += 1000) await this.check(this.client.storage.from('crankhog').remove(paths.slice(i, i + 1000)))
    await this.check(this.client.from('activities').delete().eq('user_id', uid).in('kind', [SYNCED_RIDE_KIND, GARMIN_KIND]).like('ride_id', `${GARMIN_RIDE_PREFIX}%`))
    await sportSharesOr(this.check, this.client.from('sport_shares').delete().eq('user_id', uid).like('share_id', `${GARMIN_RIDE_PREFIX}%`), null)
  }

  /**
   * Puts a rider's Garmin runs, swims and other activities up (core/community/garmin-share.ts): listed on their profile,
   * each page in its copy. The database takes them only while the rider is connected with the activities permission.
   */
  async publishSports(rows: readonly SportSharePush[]): Promise<string[]> {
    if (rows.length === 0) return []
    const uid = await this.userId()
    // the share ids written: one the database refused (an activity it no longer holds) isn't among them
    const written: string[] = []
    for (let i = 0; i < rows.length; i += 100) {
      const done = await this.check(
        this.client.from('sport_shares').upsert(
          rows.slice(i, i + 100).map((r) => ({
            user_id: uid,
            share_id: r.shareId,
            started_at: new Date(r.startedAt).toISOString(),
            name: r.name,
            sport: r.sport,
            moving_s: r.movingS,
            distance_m: r.distanceM,
            climb_m: r.climbM,
            // in the rider's own folder: the migration lets friends read only this exact path
            path: r.path ? `${uid}/${r.path}` : null,
            garmin_shape: r.shape ?? null,
            updated_at: new Date().toISOString(),
          })),
          { onConflict: 'user_id,share_id' },
        )
        .select('share_id'),
      )
      written.push(...((done as { share_id: string }[] | null) ?? []).map((r) => r.share_id))
    }
    return written
  }

  /** Takes down every session the rider logged themselves, whichever device put it up (core/community/session-share.ts). */
  async unpublishSessions(): Promise<void> {
    const uid = await this.userId()
    await sportSharesOr(this.check, this.client.from('sport_shares').delete().eq('user_id', uid).like('share_id', `${OWN_PREFIX}%`), null)
  }

  async unpublishSports(shareIds: readonly string[]): Promise<void> {
    if (shareIds.length === 0) return
    const uid = await this.userId()
    await this.check(this.client.from('sport_shares').delete().eq('user_id', uid).in('share_id', [...shareIds]))
  }

  /**
   * This rider's Garmin rows that still show friends something a switch can take back, whichever device put them up:
   * rides naming a copy or showing an average heart rate, anything else naming a copy, each with what it was put up
   * under (core/community/garmin-share.ts). A failure is thrown, so nothing is taken for done.
   */
  async garminRows(): Promise<GarminRowShape[]> {
    const uid = await this.userId()
    const out: GarminRowShape[] = []
    for (let from = 0; ; from += 1000) {
      const rows = (await this.check(
        this.client.from('activities').select('ride_id,garmin_shape,streams_path,avg_hr').eq('user_id', uid).eq('kind', GARMIN_KIND).or('streams_path.not.is.null,avg_hr.not.is.null').order('ride_id').range(from, from + 999),
      )) as { ride_id: string; garmin_shape: number | null; streams_path: string | null; avg_hr: number | null }[]
      out.push(...rows.map((r) => ({ id: r.ride_id, shape: r.garmin_shape, copy: r.streams_path !== null, hr: r.avg_hr !== null })))
      if (rows.length < 1000) break
    }
    for (let from = 0; ; from += 1000) {
      const rows = (await sportSharesOr(this.check, this.client.from('sport_shares').select('share_id,garmin_shape').eq('user_id', uid).not('path', 'is', null).order('share_id').range(from, from + 999), [])) as { share_id: string; garmin_shape: number | null }[]
      out.push(...rows.map((r) => ({ id: r.share_id, shape: r.garmin_shape, copy: true, hr: false })))
      if (rows.length < 1000) break
    }
    return out
  }

  /**
   * Leaves these Garmin activities as their cards alone, now under `shape`: their rows stop naming a copy (and a ride's
   * card its average heart rate, with `noHr`), then the copies go. Rows that aren't up stay that way (nothing is put up
   * here), and a ride's totals are never touched. A row the database won't change any more (an activity it no longer
   * holds: its start edited in Garmin Connect, say) is an orphan, and goes altogether, so it never keeps what a switch
   * took back nor comes round again. Returns the orphans.
   */
  async dropGarminCopies(shareIds: readonly string[], shape: number, noHr: boolean): Promise<string[]> {
    if (shareIds.length === 0) return []
    const uid = await this.userId()
    const at = new Date().toISOString()
    const orphans: string[] = []
    for (let i = 0; i < shareIds.length; i += 200) {
      const some = shareIds.slice(i, i + 200)
      const rides = (await this.check(this.client.from('activities').select('ride_id').eq('user_id', uid).eq('kind', GARMIN_KIND).in('ride_id', some))) as { ride_id: string }[]
      const left = (await this.check(
        this.client
          .from('activities')
          .update({ streams_path: null, garmin_shape: shape, updated_at: at, ...(noHr ? { avg_hr: null } : {}) })
          .eq('user_id', uid)
          .eq('kind', GARMIN_KIND)
          .in('ride_id', some)
          .select('ride_id'),
      )) as { ride_id: string }[] | null
      const rideOrphans = rides.map((r) => r.ride_id).filter((id) => !(left ?? []).some((r) => r.ride_id === id))
      const sports = (await sportSharesOr(this.check, this.client.from('sport_shares').select('share_id').eq('user_id', uid).in('share_id', some), [])) as { share_id: string }[]
      const sportLeft = (await sportSharesOr(this.check, this.client.from('sport_shares').update({ path: null, garmin_shape: shape, updated_at: at }).eq('user_id', uid).in('share_id', some).select('share_id'), [])) as { share_id: string }[] | null
      const sportOrphans = sports.map((r) => r.share_id).filter((id) => !(sportLeft ?? []).some((r) => r.share_id === id))
      if (rideOrphans.length > 0) await this.check(this.client.from('activities').delete().eq('user_id', uid).in('ride_id', rideOrphans))
      if (sportOrphans.length > 0) await sportSharesOr(this.check, this.client.from('sport_shares').delete().eq('user_id', uid).in('share_id', sportOrphans), null)
      await this.check(this.client.storage.from('crankhog').remove(some.map((id) => `${uid}/community/${id}.json.gz`)))
      orphans.push(...rideOrphans, ...sportOrphans)
    }
    return orphans
  }

  /**
   * This rider's and their friends' runs, swims and the rest started in [from, to), newest first (one rider's with
   * `userId`). `feed` keeps only riders who put every sport in Community (the boards), as the feed does.
   */
  async sportShares(from: number, to: number, userId?: string, feed = false): Promise<SportShare[]> {
    let q = this.client.from('sport_shares').select(SPORT_COLUMNS).gte('started_at', iso(from)).lt('started_at', iso(to)).order('started_at', { ascending: false }).limit(1000)
    if (userId) q = q.eq('user_id', userId)
    if (feed) q = q.eq('in_feed', true)
    // a database from before sport_shares has none
    return ((await sportSharesOr(this.check, q, [])) as SportRow[]).map(fromSport)
  }

  /**
   * A Garmin activity a friend shared, with its copy (gzipped JSON, core/community/garmin-share.ts): a ride by its feed
   * card's id, anything else by its sport_shares id. Null when it isn't there or isn't the reader's to see; no bytes
   * when it went as the card alone.
   */
  async garminShare(id: string, from: 'ride' | 'sport'): Promise<{ ride: FeedActivity | null; sport: SportShare | null; bytes: Uint8Array<ArrayBuffer> | null } | null> {
    let path: string | null
    let ride: FeedActivity | null = null
    let sport: SportShare | null = null
    if (from === 'ride') {
      const rows = (await this.check(this.client.from('activities').select(ACTIVITY_COLUMNS).eq('id', id).eq('kind', GARMIN_KIND).limit(1))) as ActivityRow[]
      if (!rows[0]) return null
      ride = fromActivity(rows[0])
      path = rows[0].streams_path
    } else {
      const rows = (await this.check(this.client.from('sport_shares').select(SPORT_COLUMNS).eq('id', id).limit(1))) as SportRow[]
      if (!rows[0]) return null
      sport = fromSport(rows[0])
      path = rows[0].path
    }
    if (!path) return { ride, sport, bytes: null }
    const blob = await this.check(this.client.storage.from('crankhog').download(path))
    return { ride, sport, bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null }
  }

  /** Rides started in [from, to), this rider's and their friends', newest first. */
  async activities(from: number, to: number, limit = 1000): Promise<FeedActivity[]> {
    const rows = await this.check(
      this.client.from('activities').select(ACTIVITY_COLUMNS).gte('started_at', new Date(from).toISOString()).lt('started_at', new Date(to).toISOString()).order('started_at', { ascending: false }).limit(limit),
    )
    return (rows as ActivityRow[]).map(fromActivity)
  }

  /**
   * One rider's activities, as their profile's Activities tab lists them (core/community/rider-activities.ts): every ride
   * they've shared, but for the totals-only kinds in `hide` (the rider's choice, `hiddenKinds`), and every Garmin run,
   * swim and the rest, newest first, `limit` at a time from `before`. Row-level security decides what comes back, as for
   * the feed: a friend's rides while they share them, never one a report holds back; nothing of a stranger's.
   */
  async riderActivities(userId: string, filter: ActivityFilter, limit: number, before?: number, hide: readonly TotalsKind[] = []): Promise<ActivitiesPage> {
    const uid = await this.userId()
    const ask = pageAsk(limit)
    let rides: FeedActivity[] = []
    if (readsRides(filter)) {
      let q = this.client.from('activities').select(ACTIVITY_COLUMNS).eq('user_id', userId)
      if (hide.length > 0) q = q.not('kind', 'in', `(${hide.join(',')})`)
      if (before !== undefined) q = q.lt('started_at', iso(before))
      rides = ((await this.check(q.order('started_at', { ascending: false }).limit(ask))) as ActivityRow[]).map(fromActivity)
    }
    let sports: SportShare[] = []
    if (readsSports(filter)) {
      let q = this.client.from('sport_shares').select(SPORT_COLUMNS).eq('user_id', userId)
      if (filter !== 'all') q = q.eq('sport', filter)
      if (before !== undefined) q = q.lt('started_at', iso(before))
      // a database from before sport_shares has none
      sports = ((await sportSharesOr(this.check, q.order('started_at', { ascending: false }).limit(ask), [])) as SportRow[]).map(fromSport)
    }
    // kudos and comments on what can have them (totals have no card to give them on)
    const social = new Map<string, { kudos: number; comments: number }>()
    const add = (id: string, k: 'kudos' | 'comments') => {
      const c = social.get(id) ?? { kudos: 0, comments: 0 }
      c[k] += 1
      social.set(id, c)
    }
    if (sports.length > 0) {
      const ids = sports.map((x) => x.id)
      // a database from before other sports could have any has none
      const [kudos, comments] = await Promise.all([
        this.check(this.client.from('sport_kudos').select('sport_id').eq('kind', 'kudos').in('sport_id', ids)).catch(() => []),
        this.check(this.client.from('comments').select('sport_id').in('sport_id', ids)).catch(() => []),
      ])
      for (const k of kudos as { sport_id: string }[]) add(k.sport_id, 'kudos')
      for (const c of comments as { sport_id: string }[]) add(c.sport_id, 'comments')
    }
    const carded = rides.filter((r) => !TOTALS_ONLY_KINDS.includes(r.kind)).map((r) => r.id)
    if (carded.length > 0) {
      const [kudos, comments] = await Promise.all([
        this.check(this.client.from('kudos').select('activity_id').in('activity_id', carded)),
        this.check(this.client.from('comments').select('activity_id').in('activity_id', carded)),
      ])
      for (const k of kudos as { activity_id: string }[]) add(k.activity_id, 'kudos')
      for (const c of comments as { activity_id: string }[]) add(c.activity_id, 'comments')
    }
    const mine = userId === uid
    return pageOf([...rides.map((r) => rideLine(r, mine, social.get(r.id))), ...sports.map((x) => sportLine(x, social.get(x.id)))], limit)
  }

  /** One ride with its page, the rider's own or a friend's; null when it isn't there or isn't yours to see. */
  async ride(activityId: string): Promise<SharedActivity | null> {
    // a ride that's only its totals (synced, or older than the feed) is never a ride to open, whoever asks for it
    const rows = await this.check(this.client.from('activities').select(`${ACTIVITY_COLUMNS},detail`).eq('id', activityId).not('kind', 'in', `(${TOTALS_ONLY_KINDS.join(',')})`).limit(1))
    const r = (rows as (ActivityRow & { detail: SharedRide | null })[])[0]
    return r ? { ...fromActivity(r), detail: cleanDetail(r.detail) } : null
  }

  /** A ride's charts (gzipped JSON, share.ts sharedStreams), or null when its rider doesn't share them. */
  async rideStreams(activityId: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const rows = await this.check(this.client.from('activities').select('streams_path').eq('id', activityId).limit(1))
    const path = (rows as { streams_path: string | null }[])[0]?.streams_path
    if (!path) return null
    const blob = await this.check(this.client.storage.from('crankhog').download(path))
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null
  }

  /** The newest rides (before `before`, for more), with their kudos and comments. Rides synced from intervals.icu only count, so they aren't in it. */
  async feed(limit = 30, before?: number): Promise<Feed> {
    const ask = pageAsk(limit)
    let r = this.client.from('activities').select(ACTIVITY_COLUMNS).not('kind', 'in', `(${TOTALS_ONLY_KINDS.join(',')})`)
    // only riders who put every sport in Community (off until they turn it on); the rest stay on their profiles
    let s = this.client.from('sport_shares').select(SPORT_COLUMNS).eq('in_feed', true)
    if (before !== undefined) {
      r = r.lt('started_at', iso(before))
      s = s.lt('started_at', iso(before))
    }
    const [rides, sports] = await Promise.all([
      this.check(r.order('started_at', { ascending: false }).limit(ask)) as Promise<ActivityRow[]>,
      // a database from before sport_shares has none
      sportSharesOr(this.check, s.order('started_at', { ascending: false }).limit(ask), []) as Promise<SportRow[]>,
    ])
    // one page of both, newest first, stopping where both are sure to be whole
    const page = pageOf(
      [
        ...rides.map(fromActivity).map((ride) => ({ key: `ride:${ride.id}`, startedAt: ride.startedAt, ride, sport: null })),
        ...sports.map(fromSport).map((sport) => ({ key: `sport:${sport.id}`, startedAt: sport.startedAt, ride: null, sport })),
      ],
      limit,
    )
    return { ...(await this.withSocial(page.items.flatMap((x) => x.ride ?? []), page.items.flatMap((x) => x.sport ?? []))), before: page.before }
  }

  /** One ride or session as the feed has it, with its kudos and comments (the Inbox opens one older than the feed's first page). */
  async feedRide(id: string): Promise<Feed> {
    const [rides, sports] = await Promise.all([
      this.check(this.client.from('activities').select(ACTIVITY_COLUMNS).eq('id', id).not('kind', 'in', `(${TOTALS_ONLY_KINDS.join(',')})`)) as Promise<ActivityRow[]>,
      sportSharesOr(this.check, this.client.from('sport_shares').select(SPORT_COLUMNS).eq('id', id), []) as Promise<SportRow[]>,
    ])
    return this.withSocial(rides.map(fromActivity), sports.map(fromSport))
  }

  private async withSocial(activities: FeedActivity[], sports: SportShare[]): Promise<Feed> {
    const ids = activities.map((a) => a.id)
    const sportIds = sports.map((s) => s.id)
    const none = Promise.resolve([])
    const [kudos, comments, reactions, sportKudos, sportComments] = await Promise.all([
      ids.length === 0 ? none : this.check(this.client.from('kudos').select('activity_id,user_id').in('activity_id', ids)),
      ids.length === 0 ? none : this.check(this.client.from('comments').select('id,activity_id,user_id,body,created_at').in('activity_id', ids).order('created_at', { ascending: true })),
      // an older database without reactions still gives a feed
      ids.length === 0 ? none : this.check(this.client.from('reactions').select('activity_id,user_id,kind').in('activity_id', ids)).catch(() => []),
      // and one from before other sports could have any (*_every_sport_social.sql) gives their cards without
      sportIds.length === 0 ? none : this.check(this.client.from('sport_kudos').select('sport_id,user_id,kind').in('sport_id', sportIds)).catch(() => []),
      sportIds.length === 0 ? none : this.check(this.client.from('comments').select('id,sport_id,user_id,body,created_at').in('sport_id', sportIds).order('created_at', { ascending: true })).catch(() => []),
    ])
    type Said = { id: string; user_id: string; body: string; created_at: string }
    const said = (c: Said, on: string): Comment => ({ id: c.id, activityId: on, userId: c.user_id, body: cleanText(c.body), at: Date.parse(c.created_at) })
    const given = sportKudos as { sport_id: string; user_id: string; kind: 'kudos' | ReactionKind }[]
    return {
      activities,
      sports,
      before: null,
      kudos: [
        ...(kudos as { activity_id: string; user_id: string }[]).map((k) => ({ activityId: k.activity_id, userId: k.user_id })),
        ...given.filter((k) => k.kind === 'kudos').map((k) => ({ activityId: k.sport_id, userId: k.user_id })),
      ],
      comments: [...(comments as (Said & { activity_id: string })[]).map((c) => said(c, c.activity_id)), ...(sportComments as (Said & { sport_id: string })[]).map((c) => said(c, c.sport_id))],
      reactions: [
        ...(reactions as { activity_id: string; user_id: string; kind: ReactionKind }[]).map((r) => ({ activityId: r.activity_id, userId: r.user_id, kind: r.kind })),
        ...given.flatMap((k) => (k.kind === 'kudos' ? [] : [{ activityId: k.sport_id, userId: k.user_id, kind: k.kind }])),
      ],
    }
  }

  /** Kudos or a reaction on a run, swim or other session: one table, a row for each kind. */
  private async sportKudos(sportId: string, kind: 'kudos' | ReactionKind, on: boolean): Promise<void> {
    const uid = await this.userId()
    if (on) await this.check(this.client.from('sport_kudos').upsert({ sport_id: sportId, user_id: uid, kind }, { onConflict: 'sport_id,user_id,kind', ignoreDuplicates: true }))
    else await this.check(this.client.from('sport_kudos').delete().eq('sport_id', sportId).eq('user_id', uid).eq('kind', kind))
  }

  async kudos(activityId: string, on: boolean, of: SocialOn = 'ride'): Promise<void> {
    if (of === 'sport') return this.sportKudos(activityId, 'kudos', on)
    const uid = await this.userId()
    if (on) await this.check(this.client.from('kudos').upsert({ activity_id: activityId, user_id: uid }, { onConflict: 'activity_id,user_id', ignoreDuplicates: true }))
    else await this.check(this.client.from('kudos').delete().eq('activity_id', activityId).eq('user_id', uid))
  }

  async comment(activityId: string, body: string, of: SocialOn = 'ride'): Promise<Comment> {
    if (hasBlockedWords(body)) throw new Error(COMMENT_REFUSED)
    const uid = await this.userId()
    const rows = await this.check(this.client.from('comments').insert({ ...(of === 'sport' ? { sport_id: activityId } : { activity_id: activityId }), user_id: uid, body }).select('id,created_at'))
    const r = (rows as { id: string; created_at: string }[])[0]!
    return { id: r.id, activityId, userId: uid, body, at: Date.parse(r.created_at) }
  }

  async deleteComment(id: string): Promise<void> {
    await this.check(this.client.from('comments').delete().eq('id', id))
  }

  /**
   * Kudos, comments and reactions friends gave this rider's own rides and sessions since `since`, newest first, and friend requests
   * of theirs accepted since then. Row-level security already keeps out anyone kept apart and anything held back.
   */
  async inboxActivity(since: number): Promise<InboxActivity> {
    const uid = await this.userId()
    const from = iso(since)
    // the ride (or session) it's on, for its owner and name: !inner keeps only rows on this rider's own
    const on = <T>(table: string, columns: string, what: 'activities' | 'sport_shares' = 'activities') =>
      this.check(
        this.client
          .from(table)
          .select(`${columns},${what}!inner(user_id,name${what === 'sport_shares' ? ',sport' : ''})`)
          .eq(`${what}.user_id`, uid)
          .neq('user_id', uid)
          .gte('created_at', from)
          .order('created_at', { ascending: false })
          .limit(100),
      ) as Promise<T[]>
    type RideOf = { activities: { name: string } | { name: string }[] | null }
    const rideName = (r: RideOf) => cleanText((Array.isArray(r.activities) ? r.activities[0]?.name : r.activities?.name) ?? '')
    type SportOf = { sport_id: string; user_id: string; created_at: string; sport_shares: { name: string; sport: 'run' | 'swim' | 'other' } | { name: string; sport: 'run' | 'swim' | 'other' }[] | null }
    const onSport = (r: SportOf) => {
      const s = Array.isArray(r.sport_shares) ? r.sport_shares[0] : r.sport_shares
      return { activityId: r.sport_id, rideName: s ? sportTitle(s.name).title : '', sport: s?.sport ?? ('other' as const), userId: r.user_id, at: Date.parse(r.created_at) }
    }
    const [kudos, comments, reactions, sportKudos, sportComments, accepted] = await Promise.all([
      on<RideOf & { activity_id: string; user_id: string; created_at: string }>('kudos', 'activity_id,user_id,created_at'),
      on<RideOf & { id: string; activity_id: string; user_id: string; body: string; created_at: string }>('comments', 'id,activity_id,user_id,body,created_at'),
      // an older database without reactions still gives the rest
      on<RideOf & { activity_id: string; user_id: string; kind: ReactionKind; created_at: string }>('reactions', 'activity_id,user_id,kind,created_at').catch(() => []),
      // nor one from before other sports could have any
      on<SportOf & { kind: 'kudos' | ReactionKind }>('sport_kudos', 'sport_id,user_id,kind,created_at', 'sport_shares').catch(() => []),
      on<SportOf & { id: string; body: string }>('comments', 'id,sport_id,user_id,body,created_at', 'sport_shares').catch(() => []),
      this.check(this.client.from('friendships').select('addressee,accepted_at').eq('requester', uid).eq('status', 'accepted').gte('accepted_at', from)) as Promise<{ addressee: string; accepted_at: string }[]>,
    ])
    return {
      onMyRides: [
        ...kudos.map((k): OnMyRide => ({ kind: 'kudos', id: null, activityId: k.activity_id, rideName: rideName(k), userId: k.user_id, at: Date.parse(k.created_at) })),
        ...comments.map((c): OnMyRide => ({ kind: 'comment', id: c.id, activityId: c.activity_id, rideName: rideName(c), userId: c.user_id, at: Date.parse(c.created_at), body: cleanText(c.body) })),
        ...reactions.map((r): OnMyRide => ({ kind: 'reaction', id: null, activityId: r.activity_id, rideName: rideName(r), userId: r.user_id, at: Date.parse(r.created_at), reaction: r.kind })),
        ...sportKudos.map((k): OnMyRide => (k.kind === 'kudos' ? { kind: 'kudos', id: null, ...onSport(k) } : { kind: 'reaction', id: null, ...onSport(k), reaction: k.kind })),
        ...sportComments.map((c): OnMyRide => ({ kind: 'comment', id: c.id, ...onSport(c), body: cleanText(c.body) })),
      ].sort((a, b) => b.at - a.at),
      accepted: (accepted ?? []).map((f) => ({ userId: f.addressee, at: Date.parse(f.accepted_at) })),
    }
  }

  async react(activityId: string, kind: ReactionKind, on: boolean, of: SocialOn = 'ride'): Promise<void> {
    if (of === 'sport') return this.sportKudos(activityId, kind, on)
    const uid = await this.userId()
    if (on) await this.check(this.client.from('reactions').upsert({ activity_id: activityId, user_id: uid, kind }, { onConflict: 'activity_id,user_id,kind', ignoreDuplicates: true }))
    else await this.check(this.client.from('reactions').delete().eq('activity_id', activityId).eq('user_id', uid).eq('kind', kind))
  }

  // ---- duels ------------------------------------------------------------------------------

  /** This rider's duels, and the accepted ones between their friends (for coffees owed), newest first. */
  async duels(): Promise<Duel[]> {
    const rows = await this.check(this.client.from('duels').select('id,challenger,opponent,metric,starts_at,ends_at,status,created_at').order('starts_at', { ascending: false }).limit(300))
    return (rows as DuelRow[]).map(fromDuel)
  }

  async startDuel(opponent: string, metric: DuelMetric, startsAt: number, endsAt: number): Promise<Duel> {
    const uid = await this.userId()
    const res = await this.client.from('duels').insert({ challenger: uid, opponent, metric, starts_at: iso(startsAt), ends_at: iso(endsAt) }).select('id,challenger,opponent,metric,starts_at,ends_at,status,created_at')
    if (res.error && (refusedByPolicy(res.error) || duplicateDuel(res.error))) throw new Error(DUEL_REFUSED)
    const rows = await this.check(Promise.resolve(res))
    return fromDuel((rows as DuelRow[])[0]!)
  }

  async answerDuel(id: string, accept: boolean): Promise<void> {
    await this.check(this.client.rpc('answer_duel', { p_id: id, p_accept: accept }))
  }

  async cancelDuel(id: string): Promise<void> {
    await this.check(this.client.from('duels').delete().eq('id', id))
  }

  async duelScores(ids: readonly string[]): Promise<DuelScore[]> {
    if (ids.length === 0) return []
    const rows = (await this.check(this.client.rpc('duel_scores', { p_ids: [...ids] }))) as { id: string; challenger_total: number; opponent_total: number }[]
    return (rows ?? []).map((r) => ({ id: r.id, challengerTotal: Number(r.challenger_total), opponentTotal: Number(r.opponent_total) }))
  }

  // ---- cheers -----------------------------------------------------------------------------

  /** Cheers this rider sent and was sent, newest first. */
  async cheers(): Promise<Cheer[]> {
    const rows = await this.check(this.client.from('cheers').select('id,from_user,to_user,race_on,race_name,body,created_at').order('created_at', { ascending: false }).limit(200))
    return (rows as { id: string; from_user: string; to_user: string; race_on: string; race_name: string | null; body: string; created_at: string }[]).map((r) => ({
      id: r.id,
      from: r.from_user,
      to: r.to_user,
      raceOn: r.race_on,
      raceName: r.race_name ? cleanText(r.race_name) : null,
      body: cleanText(r.body),
      at: Date.parse(r.created_at),
    }))
  }

  async sendCheer(to: string, raceOn: string, raceName: string | null, body: string): Promise<void> {
    refuseWords(body)
    const uid = await this.userId()
    const res = await this.client.from('cheers').insert({ from_user: uid, to_user: to, race_on: raceOn, race_name: raceName ? cleanText(raceName).slice(0, 80) : null, body: body.trim() })
    if (res.error && refusedByPolicy(res.error)) throw new Error(CHEER_REFUSED)
    await this.check(Promise.resolve(res))
  }

  async deleteCheer(id: string): Promise<void> {
    await this.check(this.client.from('cheers').delete().eq('id', id))
  }

  // ---- gifts ------------------------------------------------------------------------------

  async gifts(): Promise<Gift[]> {
    const rows = await this.check(this.client.from('gifts').select('id,from_user,to_user,workout,name,note,status,created_at').order('created_at', { ascending: false }).limit(100))
    return (rows as { id: string; from_user: string; to_user: string; workout: unknown; name: string; note: string | null; status: Gift['status']; created_at: string }[]).map((r) => ({
      id: r.id,
      from: r.from_user,
      to: r.to_user,
      workout: r.workout,
      name: cleanText(r.name),
      note: r.note ? cleanText(r.note) : null,
      status: r.status,
      at: Date.parse(r.created_at),
    }))
  }

  async sendGift(to: string, workout: Record<string, unknown>, name: string, note: string | null): Promise<void> {
    refuseWords(note)
    // the name, description, tags, step names and cues show (and the cues speak) on the friend's ride
    if ([name, ...giftTexts(workout)].some(hasBlockedWords)) throw new Error(GIFT_WORDS_REFUSED)
    const uid = await this.userId()
    const res = await this.client.from('gifts').insert({ from_user: uid, to_user: to, workout, name: cleanText(name).slice(0, 120) || 'Workout', note: note?.trim() || null })
    if (res.error && refusedByPolicy(res.error)) throw new Error(GIFT_REFUSED)
    await this.check(Promise.resolve(res))
  }

  async answerGift(id: string, accept: boolean): Promise<void> {
    await this.check(this.client.rpc('answer_gift', { p_id: id, p_accept: accept }))
  }

  async deleteGift(id: string): Promise<void> {
    await this.check(this.client.from('gifts').delete().eq('id', id))
  }

  // ---- crews ------------------------------------------------------------------------------

  async crews(): Promise<Crew[]> {
    const rows = (await this.check(this.client.rpc('my_crews'))) as {
      id: string
      name: string
      owner: string
      journey_course: string | null
      journey_started_at: string | null
      my_status: Crew['myStatus']
      members: number
      invited_by_name: string | null
    }[]
    return (rows ?? []).map((r) => ({
      id: r.id,
      name: cleanText(r.name),
      owner: r.owner,
      journeyCourse: r.journey_course,
      journeyStartedAt: ms(r.journey_started_at),
      myStatus: r.my_status,
      members: r.members,
      invitedBy: r.invited_by_name ? cleanText(r.invited_by_name) : null,
    }))
  }

  async createCrew(name: string): Promise<string> {
    refuseWords(name)
    return (await this.check(this.client.rpc('create_crew', { p_name: name.trim() }))) as string
  }

  async inviteToCrew(crew: string, user: string): Promise<'invited' | 'already' | 'full' | 'not_friends'> {
    return (await this.check(this.client.rpc('invite_to_crew', { p_crew: crew, p_user: user }))) as 'invited' | 'already' | 'full' | 'not_friends'
  }

  /** The crew's invite code, for anyone in it. */
  async crewCode(crew: string): Promise<string | null> {
    return ((await this.check(this.client.rpc('crew_code', { p_crew: crew }))) as string | null) ?? null
  }

  /** A new invite code, from the captain: the old link stops working. */
  async resetCrewCode(crew: string): Promise<string> {
    return (await this.check(this.client.rpc('reset_crew_code', { p_crew: crew }))) as string
  }

  /** Joins the crew whose code this is; its id. A refusal comes back from the database as words, not an error (so its count stays), and is thrown here. */
  async joinCrewByCode(code: string): Promise<string> {
    const r = (await this.check(this.client.rpc('join_crew_by_code', { p_code: code }))) as { crew: string | null; problem: string | null } | { crew: string | null; problem: string | null }[]
    const row = Array.isArray(r) ? r[0] : r
    if (!row?.crew) throw new Error(row?.problem ?? 'That code isn’t a crew’s. Check it with whoever sent it.')
    return row.crew
  }

  /** Takes someone out of the crew (or takes back an ask), from the captain. */
  async removeFromCrew(crew: string, user: string): Promise<void> {
    await this.check(this.client.rpc('remove_from_crew', { p_crew: crew, p_user: user }))
  }

  /** Hands the captaincy to a crew-mate, from the captain. */
  async makeCrewCaptain(crew: string, user: string): Promise<void> {
    await this.check(this.client.rpc('make_crew_captain', { p_crew: crew, p_user: user }))
  }

  async answerCrew(crew: string, accept: boolean): Promise<void> {
    await this.check(this.client.rpc('answer_crew', { p_crew: crew, p_accept: accept }))
  }

  async leaveCrew(crew: string): Promise<void> {
    await this.check(this.client.rpc('leave_crew', { p_crew: crew }))
  }

  async renameCrew(crew: string, name: string): Promise<void> {
    refuseWords(name)
    await this.check(this.client.from('crews').update({ name: name.trim() }).eq('id', crew))
  }

  /** Sets the journey the crew rides together (from now), or clears it. */
  async setCrewJourney(crew: string, courseId: string | null): Promise<void> {
    await this.check(this.client.from('crews').update({ journey_course: courseId, journey_started_at: courseId ? new Date().toISOString() : null }).eq('id', crew))
  }

  async deleteCrew(crew: string): Promise<void> {
    await this.check(this.client.from('crews').delete().eq('id', crew))
  }

  async crewBoard(crew: string, from: number, to: number): Promise<CrewMember[]> {
    const rows = (await this.check(this.client.rpc('crew_board', { p_crew: crew, p_from: iso(from), p_to: iso(to) }))) as {
      user_id: string
      display_name: string
      photo: string | null
      status: CrewMember['status']
      rides: number
      distance_m: number
      moving_s: number
      kj: number
      tss: number
      climb_m: number
    }[]
    return (rows ?? []).map((r) => ({
      userId: r.user_id,
      name: cleanText(r.display_name),
      photo: r.photo,
      status: r.status,
      rides: r.rides,
      distanceM: Number(r.distance_m),
      movingS: Number(r.moving_s),
      kj: Number(r.kj),
      tss: Number(r.tss),
      climbM: Number(r.climb_m),
    }))
  }

  // ---- custom challenges ---------------------------------------------------------------------

  async challenges(): Promise<CustomChallenge[]> {
    const rows = (await this.check(this.client.rpc('my_challenges'))) as {
      id: string
      title: string
      metric: SocialMetric
      goal: number
      starts_at: string
      ends_at: string
      owner: string
      owner_name: string
      my_status: CustomChallenge['myStatus']
      members: number
    }[]
    return (rows ?? []).map((r) => ({
      id: r.id,
      title: cleanText(r.title),
      metric: r.metric,
      goal: Number(r.goal),
      startsAt: Date.parse(r.starts_at),
      endsAt: Date.parse(r.ends_at),
      owner: r.owner,
      ownerName: cleanText(r.owner_name),
      myStatus: r.my_status,
      members: r.members,
    }))
  }

  async createChallenge(c: { title: string; metric: SocialMetric; goal: number; startsAt: number; endsAt: number; invite: readonly string[] }): Promise<string> {
    refuseWords(c.title)
    return (await this.check(
      this.client.rpc('create_challenge', { p_title: c.title.trim(), p_metric: c.metric, p_goal: c.goal, p_starts: iso(c.startsAt), p_ends: iso(c.endsAt), p_invite: [...c.invite] }),
    )) as string
  }

  async answerChallenge(id: string, join: boolean): Promise<void> {
    await this.check(this.client.rpc('answer_challenge', { p_challenge: id, p_join: join }))
  }

  async deleteChallenge(id: string): Promise<void> {
    await this.check(this.client.from('custom_challenges').delete().eq('id', id))
  }

  async challengeBoard(id: string): Promise<ChallengeRow[]> {
    const rows = (await this.check(this.client.rpc('challenge_board', { p_challenge: id }))) as { user_id: string; display_name: string; photo: string | null; status: ChallengeRow['status']; value: number }[]
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: cleanText(r.display_name), photo: r.photo, status: r.status, value: Number(r.value) }))
  }

  /** Who joined these challenges: this rider and their friends. */
  async entries(challengeIds: readonly string[]): Promise<{ challengeId: string; userId: string }[]> {
    if (challengeIds.length === 0) return []
    const rows = await this.check(this.client.from('challenge_entries').select('challenge_id,user_id').in('challenge_id', [...challengeIds]))
    return (rows as { challenge_id: string; user_id: string }[]).map((r) => ({ challengeId: r.challenge_id, userId: r.user_id }))
  }

  async join(challengeId: string, on: boolean): Promise<void> {
    const uid = await this.userId()
    if (on) await this.check(this.client.from('challenge_entries').upsert({ challenge_id: challengeId, user_id: uid }, { onConflict: 'challenge_id,user_id', ignoreDuplicates: true }))
    else await this.check(this.client.from('challenge_entries').delete().eq('challenge_id', challengeId).eq('user_id', uid))
  }

  /**
   * Reports a ride (activity id), comment (comment id) or rider (user id). It's
   * held back from the reporter at once, and from everyone but its owner until
   * the moderator decides; the database fills in whose it is and emails the
   * moderator. Reporting the same thing again does nothing more.
   */
  async report(kind: ReportKind, targetId: string, reason: ReportReason, note: string | null): Promise<void> {
    await this.check(this.client.from('reports').insert({ kind, target_id: targetId, reason, note: note?.trim() || null }))
  }

  /** Blocks a rider: the friendship ends and neither sees the other's things again. */
  async block(other: string): Promise<void> {
    await this.check(this.client.rpc('block_rider', { p_other: other }))
  }

  async unblock(other: string): Promise<void> {
    await this.check(this.client.rpc('unblock_rider', { p_other: other }))
  }

  async blocks(): Promise<BlockedRider[]> {
    const rows = (await this.check(this.client.rpc('my_blocks'))) as { user_id: string; display_name: string; photo: string | null; since: string }[]
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: cleanText(r.display_name), photo: r.photo, since: Date.parse(r.since) }))
  }

  /** Records that this rider agreed to this version of the Community terms. */
  async agreeToTerms(version: string): Promise<void> {
    await this.check(this.client.rpc('agree_to_community_terms', { p_version: version }))
  }
}
