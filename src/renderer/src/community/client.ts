// The community calls, through the bridge: main relays them on the Mac, the
// page makes them itself on the web and iPhone (platform/web-cloud.ts).
import type { ActivityPush, FeedActivity, PublishHow, SharedActivity } from '@core/community/activity'
import type { SportShare, SportSharePush } from '@core/community/garmin-share'
import { ACTIVITIES_PAGE, type ActivitiesPage, type ActivityFilter, type TotalsKind } from '@core/community/rider-activities'
import type {
  AddFriendResult,
  BlockedRider,
  ChallengeRow,
  Cheer,
  Comment,
  Crew,
  CrewMember,
  Crewmate,
  CustomChallenge,
  Feed,
  FoundRider,
  FriendNow,
  FriendRow,
  GarminRowShape,
  Gift,
  InboxActivity,
  KudosCounts,
  MyProfile,
  ProfilePush,
  RiderProfile,
  Wave,
  SocialOn,
} from '@cloud/community'
import type { AvatarCard } from '@core/avatar/card'
import type { FriendOut, LiveFriend } from '@core/community/ride-with-friends'
import type { AlertsAvailable, RideTexts } from '@core/community/ride-texts'
import type { Flair } from '@core/hogbucks/flair'
import type { BookieAsk, CrewMention, CrewPost, CrewRace, CrewRacePatch, ListAsk, NewPost, RaceEntry, RaceField, Square } from '@cloud/crew-race'
import type { CrewLine, ListName } from '@core/crew-race/lists'
import type { WeekHours } from '@core/crew-race/road'
import type { RaceCard } from '@core/crew-race/card'
import type { Bet, Leg, RaceResult } from '@core/crew-race/types'
import type { ReportKind, ReportReason } from '@core/community/safety'
import type { Duel, DuelMetric, DuelScore, ReactionKind, SocialMetric } from '@core/community/social'
import type { CommunityOp } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'

async function call<T>(op: CommunityOp): Promise<T> {
  const r = await bridge().invoke('community', op)
  if (!r.ok) throw new Error(r.error ?? 'The cloud refused that.')
  return r.data as T
}

export const community = {
  profile: () => call<MyProfile | null>({ op: 'profile' }),
  // the card is checked for size by CommunityOpSchema and read back with readCard
  saveProfile: (profile: ProfilePush) =>
    call<MyProfile>({
      op: 'saveProfile',
      profile: { ...profile, card: profile.card as unknown as Record<string, unknown> | null | undefined, avatar: profile.avatar as unknown as Record<string, unknown> | null | undefined },
    }),
  setRiding: (on: boolean) => call<void>({ op: 'setRiding', on }),
  rideWithFriends: (on: boolean, watts: number | null, paused: boolean) => call<LiveFriend[]>({ op: 'rideWithFriends', on, watts, paused }),
  friendsRidingWithFriends: () => call<FriendOut[]>({ op: 'friendsRidingWithFriends' }),
  ridingBeside: (rider: string) => call<FriendOut[]>({ op: 'ridingBeside', rider }),
  rideTextsAvailable: () => call<AlertsAvailable>({ op: 'rideTextsAvailable' }),
  rideTexts: () => call<RideTexts>({ op: 'rideTexts' }),
  rideTextsSet: (on: boolean | null, tellFriends: boolean | null, zone: string | null) => call<RideTexts>({ op: 'rideTextsSet', on, tellFriends, zone }),
  rideTextsForget: () => call<RideTexts>({ op: 'rideTextsForget' }),
  rideTextsCode: (phone: string) => call<void>({ op: 'rideTextsCode', phone }),
  rideTextsVerify: (code: string, zone: string | null) => call<RideTexts>({ op: 'rideTextsVerify', code, zone }),
  pushRegister: (kind: 'web' | 'apns', endpoint: string, p256dh: string | null, auth: string | null, zone: string | null) =>
    call<void>({ op: 'pushRegister', kind, endpoint, p256dh, auth, zone }),
  pushUnregister: (endpoint: string) => call<void>({ op: 'pushUnregister', endpoint }),
  pushRegistered: (endpoint: string) => call<boolean>({ op: 'pushRegistered', endpoint }),
  alertClaim: (riders: string[], zone: string | null) => call<{ userId: string; name: string }[]>({ op: 'alertClaim', riders, zone }),
  markSeen: (on: boolean) => call<void>({ op: 'markSeen', on }),
  riderProfile: (userId: string) => call<RiderProfile | null>({ op: 'riderProfile', userId }),
  riderAvatar: (userId: string) => call<AvatarCard | null>({ op: 'riderAvatar', userId }),
  wave: (to: string, back = false) => call<void>({ op: 'wave', to, back }),
  waves: (since: number) => call<Wave[]>({ op: 'waves', since }),
  friendsNow: () => call<FriendNow[]>({ op: 'friendsNow' }),
  kudosCounts: (other?: string) => call<KudosCounts>({ op: 'kudosCounts', ...(other ? { other } : {}) }),
  inboxActivity: (since: number) => call<InboxActivity>({ op: 'inboxActivity', since }),
  feedRide: (activityId: string) => call<Feed>({ op: 'feedRide', activityId }),
  react: (activityId: string, kind: ReactionKind, on: boolean, of: SocialOn = 'ride') => call<void>({ op: 'react', activityId, kind, on, of }),
  duels: () => call<Duel[]>({ op: 'duels' }),
  startDuel: (opponent: string, metric: DuelMetric, startsAt: number, endsAt: number) => call<Duel>({ op: 'startDuel', opponent, metric, startsAt, endsAt }),
  answerDuel: (id: string, accept: boolean) => call<void>({ op: 'answerDuel', id, accept }),
  cancelDuel: (id: string) => call<void>({ op: 'cancelDuel', id }),
  duelScores: (ids: string[]) => call<DuelScore[]>({ op: 'duelScores', ids }),
  cheers: () => call<Cheer[]>({ op: 'cheers' }),
  sendCheer: (to: string, raceOn: string, raceName: string | null, body: string) => call<void>({ op: 'sendCheer', to, raceOn, raceName, body }),
  deleteCheer: (id: string) => call<void>({ op: 'deleteCheer', id }),
  gifts: () => call<Gift[]>({ op: 'gifts' }),
  sendGift: (to: string, workout: Record<string, unknown>, name: string, note: string | null) => call<void>({ op: 'sendGift', to, workout, name, note }),
  answerGift: (id: string, accept: boolean) => call<void>({ op: 'answerGift', id, accept }),
  deleteGift: (id: string) => call<void>({ op: 'deleteGift', id }),
  crews: () => call<Crew[]>({ op: 'crews' }),
  createCrew: (name: string) => call<string>({ op: 'createCrew', name }),
  inviteToCrew: (crew: string, user: string) => call<'invited' | 'already' | 'full' | 'not_friends'>({ op: 'inviteToCrew', crew, user }),
  answerCrew: (crew: string, accept: boolean) => call<void>({ op: 'answerCrew', crew, accept }),
  crewCode: (crew: string) => call<string | null>({ op: 'crewCode', crew }),
  resetCrewCode: (crew: string) => call<string>({ op: 'resetCrewCode', crew }),
  joinCrewByCode: (code: string) => call<string>({ op: 'joinCrewByCode', code }),
  removeFromCrew: (crew: string, user: string) => call<void>({ op: 'removeFromCrew', crew, user }),
  makeCrewCaptain: (crew: string, user: string) => call<void>({ op: 'makeCrewCaptain', crew, user }),
  leaveCrew: (crew: string) => call<void>({ op: 'leaveCrew', crew }),
  renameCrew: (crew: string, name: string) => call<void>({ op: 'renameCrew', crew, name }),
  setCrewJourney: (crew: string, courseId: string | null) => call<void>({ op: 'setCrewJourney', crew, courseId }),
  deleteCrew: (crew: string) => call<void>({ op: 'deleteCrew', crew }),
  crewBoard: (crew: string, from: number, to: number) => call<CrewMember[]>({ op: 'crewBoard', crew, from, to }),
  challenges: () => call<CustomChallenge[]>({ op: 'challenges' }),
  createChallenge: (challenge: { title: string; metric: SocialMetric; goal: number; startsAt: number; endsAt: number; invite: string[] }) => call<string>({ op: 'createChallenge', challenge }),
  answerChallenge: (id: string, join: boolean) => call<void>({ op: 'answerChallenge', id, join }),
  deleteChallenge: (id: string) => call<void>({ op: 'deleteChallenge', id }),
  challengeBoard: (id: string) => call<ChallengeRow[]>({ op: 'challengeBoard', id }),
  friends: () => call<FriendRow[]>({ op: 'friends' }),
  addFriend: (who: string) => call<AddFriendResult>({ op: 'addFriend', who }),
  askCrewmate: (other: string) => call<AddFriendResult>({ op: 'askCrewmate', other }),
  crewmates: () => call<Crewmate[]>({ op: 'crewmates' }),
  /** Riders by name: anyone who lets themselves be found, and anyone this rider already knows. */
  searchRiders: (query: string) => call<FoundRider[]>({ op: 'searchRiders', query }),
  askRider: (other: string) => call<AddFriendResult>({ op: 'askRider', other }),
  answerFriend: (from: string, accept: boolean) => call<void>({ op: 'answerFriend', from, accept }),
  removeFriend: (other: string) => call<void>({ op: 'removeFriend', other }),
  /** `keep`: only where nothing is up; `refresh`: only over the same kind of row (totals never take a full ride's place). */
  publish: (activities: ActivityPush[], how: PublishHow = 'upsert') => call<string[] | undefined>({ op: 'publish', activities, ...(how !== 'upsert' ? { how } : {}) }),
  /** When this rider made their account, ms. */
  joinedAt: () => call<number | null>({ op: 'joinedAt' }),
  unpublish: (rideIds: string[]) => call<void>({ op: 'unpublish', rideIds }),
  unpublishSynced: () => call<void>({ op: 'unpublishSynced' }),
  unpublishGarmin: () => call<void>({ op: 'unpublishGarmin' }),
  unpublishSessions: () => call<void>({ op: 'unpublishSessions' }),
  publishSports: (rows: SportSharePush[]) => call<string[] | undefined>({ op: 'publishSports', rows }),
  unpublishSports: (shareIds: string[]) => call<void>({ op: 'unpublishSports', shareIds }),
  garminRows: () => call<GarminRowShape[]>({ op: 'garminRows' }),
  dropGarminCopies: (shareIds: string[], shape: number, noHr: boolean) => call<string[] | undefined>({ op: 'dropGarminCopies', shareIds, shape, noHr }),
  sportShares: (from: number, to: number, userId?: string, feed = false) => call<SportShare[]>({ op: 'sportShares', from, to, ...(userId ? { userId } : {}), ...(feed ? { feed } : {}) }),
  garminShare: (id: string, from: 'ride' | 'sport') => call<{ ride: FeedActivity | null; sport: SportShare | null; bytes: Uint8Array | null } | null>({ op: 'garminShare', id, from }),
  activities: (from: number, to: number) => call<FeedActivity[]>({ op: 'activities', from, to }),
  feed: (limit = 30, before?: number) => call<Feed>({ op: 'feed', limit, ...(before !== undefined ? { before } : {}) }),
  riderActivities: (userId: string, filter: ActivityFilter, limit = ACTIVITIES_PAGE, before?: number | null, hide: readonly TotalsKind[] = []) =>
    call<ActivitiesPage>({ op: 'riderActivities', userId, filter, limit, ...(before != null ? { before } : {}), ...(hide.length > 0 ? { hide: [...hide] } : {}) }),
  ride: (activityId: string) => call<SharedActivity | null>({ op: 'ride', activityId }),
  rideStreams: (activityId: string) => call<Uint8Array | null>({ op: 'rideStreams', activityId }),
  kudos: (activityId: string, on: boolean, of: SocialOn = 'ride') => call<void>({ op: 'kudos', activityId, on, of }),
  comment: (activityId: string, body: string, of: SocialOn = 'ride') => call<Comment>({ op: 'comment', activityId, body, of }),
  deleteComment: (id: string) => call<void>({ op: 'deleteComment', id }),
  entries: (challengeIds: string[]) => call<{ challengeId: string; userId: string }[]>({ op: 'entries', challengeIds }),
  join: (challengeId: string, on: boolean) => call<void>({ op: 'join', challengeId, on }),
  report: (kind: ReportKind, targetId: string, reason: ReportReason, note: string | null) => call<void>({ op: 'report', kind, targetId, reason, note }),
  block: (other: string) => call<void>({ op: 'block', other }),
  unblock: (other: string) => call<void>({ op: 'unblock', other }),
  blocks: () => call<BlockedRider[]>({ op: 'blocks' }),
  agreeToTerms: (version: string) => call<void>({ op: 'agreeToTerms', version }),
  // a crew's race, its book and its smack board
  crewRace: (crew: string) => call<CrewRace | null>({ op: 'crewRace', crew }),
  crewAvatars: (crew: string) => call<{ userId: string; avatar: AvatarCard | null; flair?: Flair }[]>({ op: 'crewAvatars', crew }),
  // the facts and courses are checked for size by CommunityOpSchema and read again before they go up
  setCrewRace: (crew: string, patch: CrewRacePatch) => call<string>({ op: 'setCrewRace', crew, patch: patch as unknown as Extract<CommunityOp, { op: 'setCrewRace' }>['patch'] }),
  clearCrewRace: (crew: string) => call<void>({ op: 'clearCrewRace', crew }),
  joinCrewRace: (race: string, shares: boolean, inBook: boolean) => call<void>({ op: 'joinCrewRace', race, shares, inBook }),
  raceField: (race: string) => call<RaceField>({ op: 'raceField', race }),
  sweepCrewPictures: () => call<number>({ op: 'sweepCrewPictures' }),
  leaveCrewRace: (race: string) => call<void>({ op: 'leaveCrewRace', race }),
  saveRaceCard: (race: string, card: RaceCard, shares: boolean) => call<void>({ op: 'saveRaceCard', race, card: card as unknown as Record<string, unknown>, shares }),
  retuneRaceLine: (race: string, card: RaceCard, shares: boolean) => call<void>({ op: 'retuneRaceLine', race, card: card as unknown as Record<string, unknown>, shares }),
  saveRaceResult: (race: string, status: RaceResult['status'], seconds: number | null) => call<void>({ op: 'saveRaceResult', race, status, seconds }),
  raceEntries: (race: string) => call<RaceEntry[]>({ op: 'raceEntries', race }),
  askBookie: (race: string, user: string) => call<void>({ op: 'askBookie', race, user }),
  answerBookie: (race: string, accept: boolean) => call<void>({ op: 'answerBookie', race, accept }),
  dropBookie: (race: string) => call<void>({ op: 'dropBookie', race }),
  bookieAsks: () => call<BookieAsk[]>({ op: 'bookieAsks' }),
  placeBet: (race: string, via: Bet['via'], legs: Leg[], odds: number, stake: number, currency: 'usd' | 'hog' = 'usd', key?: string) =>
    call<string>({ op: 'placeBet', race, via, legs, odds, stake, currency, ...(key ? { key } : {}) }),
  setBookHogbucks: (race: string, on: boolean) => call<void>({ op: 'setBookHogbucks', race, on }),
  bookHogbucks: (race: string) => call<boolean>({ op: 'bookHogbucks', race }),
  settleRaceBets: (race: string) => call<number>({ op: 'settleRaceBets', race }),
  takeBet: (id: string) => call<void>({ op: 'takeBet', id }),
  cancelBet: (id: string) => call<void>({ op: 'cancelBet', id }),
  raceBets: (race: string) => call<Bet[]>({ op: 'raceBets', race }),
  markSquare: (race: string, payer: string, amount: number, on: boolean) => call<void>({ op: 'markSquare', race, payer, amount, on }),
  raceSquares: (race: string) => call<Square[]>({ op: 'raceSquares', race }),
  raceHours: (race: string) => call<WeekHours[]>({ op: 'raceHours', race }),
  raceList: (race: string) => call<CrewLine[]>({ op: 'raceList', race }),
  addRaceListItem: (race: string, list: ListName, slot: string | null, body: string) => call<string>({ op: 'addRaceListItem', race, list, slot, body }),
  answerRaceListItem: (id: string, accept: boolean) => call<void>({ op: 'answerRaceListItem', id, accept }),
  dropRaceListItem: (id: string) => call<void>({ op: 'dropRaceListItem', id }),
  raceListAsks: () => call<ListAsk[]>({ op: 'raceListAsks' }),
  crewPost: (crew: string, post: NewPost) => call<string>({ op: 'crewPost', crew, post }),
  deleteCrewPost: (id: string) => call<void>({ op: 'deleteCrewPost', id }),
  reactCrewPost: (id: string, kind: ReactionKind, on: boolean) => call<void>({ op: 'reactCrewPost', id, kind, on }),
  crewPosts: (crew: string, before: number | null = null, limit = 40) => call<CrewPost[]>({ op: 'crewPosts', crew, before, limit }),
  crewMentions: (since: number) => call<CrewMention[]>({ op: 'crewMentions', since }),
  crewPicture: (path: string) => call<Uint8Array | null>({ op: 'crewPicture', path }),
}

export type CommunityClient = typeof community
