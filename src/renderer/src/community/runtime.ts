// Community for the life of the page: after each cloud sync, the profile and
// recent rides go up (publish.ts) and the friends list is refreshed, so the
// nav can show a request waiting. Nothing runs signed out.
import { createStore, useStore } from 'zustand'
import type { Crew, CustomChallenge, FriendNow, FriendRow, Gift, KudosCounts, MyProfile, ProfilePush } from '@cloud/community'
import type { BookieAsk, CrewMention, ListAsk } from '@cloud/crew-race'
import type { AwardSocial } from '@core/awards/evaluate'
import { INBOX_WINDOW_MS, unseenCount, type InboxEvent } from '@core/community/inbox'
import { avatarCard } from '@core/avatar/card'
import { mustacheUntilOf } from '@core/hogbucks/tray'
import { cleanText } from '@core/community/filter'
import { ridingBeat, type RidingTold } from '@core/community/riding'
import { agreedToTerms, answerTerms, COMMUNITY_TERMS_VERSION, termsRepair } from '@core/community/safety'
import { duelsWon, hillBoard, hillsHeld, type Duel, type DuelScore } from '@core/community/social'
import { currentFtp, currentProfile, hrZonesNow } from '../db/athlete-repo'
import { db } from '../db/db'
import { readRider, type RiderIdentity } from '../db/rider'
import { afterEachSync, bridgeCloud, cloudStore } from '../cloud/runtime'
import { rideStore } from '../stores/ride'
import { patchSettings, settingsStore } from '../stores/settings'
import { community } from './client'
import { myCard } from './awards-data'
import { bookShown, publishCrewRaces } from './crew-race'
import { waitingOnMe, type HogBet } from '@core/hogbucks/bets'
import { betsStore, useBets } from '../hogbucks/bets'
import { gameWaiting, useGameWaiting } from '@game/state'
import { inboxEvents, inboxSeenAt, loadRecent, writeInboxSeen } from './inbox'
import { publishCommunity } from './publish'
import { startShoutOuts } from './shoutout'
import { wardrobeStore } from '../wardrobe/store'
import { hogbucksStore } from '../hogbucks/store'
import { startWaves } from './waves'
import { startPresence } from './presence'

export interface CommunityState {
  profile: MyProfile | null
  friends: FriendRow[]
  /** Friends' status lines, riding-now and climb times. */
  now: FriendNow[]
  /** Duels this rider can see (theirs, and accepted ones between friends), with scores. */
  duels: Duel[]
  scores: Map<string, DuelScore>
  kudos: KudosCounts | null
  /** Workouts friends sent, waiting for an answer, and sent ones. */
  gifts: Gift[]
  crews: Crew[]
  challenges: CustomChallenge[]
  /** Crew races whose owner asked this rider to run the book. */
  bookieAsks: BookieAsk[]
  /** Smack board posts that mention this rider, from the last week. */
  mentions: CrewMention[]
  /** Lines crew-mates asked to add to the race lists of crews this rider runs. */
  listAsks: ListAsk[]
  /** What the Inbox's Recent last read from the cloud (refreshRecent), before grouping; mentions and answered workouts come from the rest of the store (inbox.ts inboxEvents). */
  recent: InboxEvent[]
  loaded: boolean
  /** The cloud's counts (kudos, duels, friends' climbs) have come in at least once since sign-in: `loaded` comes first. */
  counted: boolean
  error: string | null
}

const EMPTY: CommunityState = { profile: null, friends: [], now: [], duels: [], scores: new Map(), kudos: null, gifts: [], crews: [], challenges: [], bookieAsks: [], mentions: [], listAsks: [], recent: [], loaded: false, counted: false, error: null }

const NO_BETS: readonly HogBet[] = []

/**
 * Things waiting on this rider's answer: friend requests, duels, gifts, crew and challenge invitations, the book's and
 * the race lists' asks, and (where bets are) a friend's Hogbucks challenge.
 */
export function waitingCount(s: CommunityState, bets: readonly HogBet[] = betsStore.getState().mine?.bets ?? NO_BETS, game: number = gameWaiting(s.profile?.userId)): number {
  const me = s.profile?.userId
  return (
    (bookShown() && me ? waitingOnMe(bets, me).length : 0) +
    game +
    s.friends.filter((f) => f.direction === 'incoming').length +
    s.duels.filter((d) => d.status === 'pending' && d.opponent === me && d.endsAt > Date.now()).length +
    s.gifts.filter((g) => g.status === 'pending' && g.to === me).length +
    s.crews.filter((c) => c.myStatus === 'invited').length +
    s.challenges.filter((c) => c.myStatus === 'invited' && c.endsAt > Date.now()).length +
    s.bookieAsks.length +
    s.listAsks.length
  )
}

/** The Inbox's count, on its tab and Community in the sidebar: what's waiting, and what's new in Recent since the rider last looked. */
export function inboxCount(s: CommunityState, bets?: readonly HogBet[], game?: number): number {
  const now = Date.now()
  return waitingCount(s, bets, game) + unseenCount(inboxEvents(s, now), inboxSeenAt(), now)
}


/** The counts for a badge: they follow the bets and Hoggeymon as well as Community, so a friend's challenge coming in moves them. */
export function useWaitingCount(): number {
  const bets = useBets((b) => b.mine?.bets ?? NO_BETS)
  const game = useGameWaiting(useCommunity((s) => s.profile?.userId))
  return useCommunity((s) => waitingCount(s, bets, game))
}
export function useInboxCount(): number {
  const bets = useBets((b) => b.mine?.bets ?? NO_BETS)
  const game = useGameWaiting(useCommunity((s) => s.profile?.userId))
  return useCommunity((s) => inboxCount(s, bets, game))
}

/** How often the leftover smack board pictures are cleared from this rider's folder. */
const SWEEP_EVERY_MS = 6 * 3_600_000
let lastSweep = 0

export const communityStore = createStore<CommunityState>(() => ({ ...EMPTY }))

/** The rider has seen Recent up to `at` (the Inbox is open): the badges count from there. */
export function markInboxSeen(at = Date.now()): void {
  // the count is worked out from the store: a new copy makes the badges look again
  if (writeInboxSeen(at)) communityStore.setState((s) => ({ ...s }))
}
export const useCommunity = <T>(selector: (s: CommunityState) => T): T => useStore(communityStore, selector)

const MAX_PHOTO = 60_000

export { ridingNow } from '@core/community/riding'

/** What the cloud counts towards the friends awards, from the last refresh; null before one. */
export function socialCounts(s: CommunityState, myHills: Parameters<typeof hillBoard>[0][number]['hills'], now = Date.now()): AwardSocial | null {
  if (!s.profile || !s.kudos) return null
  const me = s.profile.userId
  const board = hillBoard([{ userId: me, hills: myHills }, ...s.now.map((f) => ({ userId: f.userId, hills: f.hills }))])
  return { kudosGiven: s.kudos.given, kudosReceived: s.kudos.received, recruits: s.kudos.recruits, duelsWon: duelsWon(s.duels, s.scores, me, now), hillsHeld: hillsHeld(board, me) }
}

/** This rider's best time up each journey climb, from their rides here. */
export async function myHillTimes(): Promise<Parameters<typeof hillBoard>[0][number]['hills']> {
  const best = new Map<string, { courseId: string; climbId: string; seconds: number; at: number }>()
  for (const r of await db().rides.toArray()) {
    if (r.simulated) continue
    for (const c of r.extras?.climbs ?? []) {
      const k = `${c.courseId}|${c.climbId}`
      const had = best.get(k)
      if (!had || c.seconds < had.seconds) best.set(k, { ...c, at: r.startedAt })
    }
  }
  return [...best.values()]
}

/** The rider's name and photo as friends get them. */
export function publicIdentity(rider: RiderIdentity): { displayName: string; photo: string | null } {
  return {
    displayName: cleanText(rider.name?.trim().slice(0, 40) ?? '') || 'Rider',
    photo: rider.photo && rider.photo.length <= MAX_PHOTO ? rider.photo : null,
  }
}

/** What friends see of this rider: the profile, and the profile card worked out from History here. */
export async function myProfile(): Promise<ProfilePush> {
  const [rider, ftp, profile] = await Promise.all([readRider(), currentFtp(), currentProfile()])
  const prefs = settingsStore.getState().community
  const show = prefs.share.ftpWeight
  // until the cloud's counts are in, the card would go up without the friends awards: leave the one up there as it is
  // (a card turned off goes at once)
  const counted = communityStore.getState().counted
  const card = !prefs.awards ? null : counted ? await myCard(socialCounts(communityStore.getState(), await myHillTimes())).catch(() => null) : undefined
  const ftpW = ftp && show ? Math.round(ftp.ftpW) : null
  const weightKg = show ? (profile?.weightKg ?? null) : null
  // the avatar once the wardrobe has read the rides (before that it would put up the default rider over theirs)
  const wardrobe = wardrobeStore.getState()
  const w = settingsStore.getState().wardrobe
  // a mustache a friend drew on (a Hogbucks prank) goes up with it, so friends see it until it runs out
  const avatar = wardrobe.data ? avatarCard(wardrobe.worn, { sex: wardrobe.look.body.sex, skin: w.skin, hair: w.hair }, mustacheUntilOf(hogbucksStore.getState().owned, Date.now()), wardrobe.look.pet.hat ?? null, wardrobe.look.pet.fed ?? 0) : undefined
  return {
    ...publicIdentity(rider),
    ftpW: ftpW !== null && ftpW >= 30 && ftpW <= 800 ? ftpW : null,
    weightKg: weightKg !== null && weightKg >= 25 && weightKg <= 250 ? Math.round(weightKg * 10) / 10 : null,
    shareRides: prefs.shareRides,
    status: cleanText(prefs.status?.trim() ?? '').slice(0, 80) || null,
    card,
    avatar,
    // found by name only with the terms agreed and sharing not paused, as "On CrankHog"
    findable: prefs.findable && agreedToTerms(prefs) && !prefs.sharingPaused,
    // their runs, swims and the rest in friends' feed and boards: off until they turn it on (Ray, 30 Dec 2026)
    everySport: prefs.everySport && agreedToTerms(prefs) && !prefs.sharingPaused,
  }
}

/** Friends and requests, and this rider's own profile (friend code included). */
export async function refreshCommunity(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  try {
    const [profile, friends] = await Promise.all([community.profile(), community.friends()])
    communityStore.setState({ profile, friends, loaded: true, error: null })
    // the newer parts each come on their own, so one failing (an older database, say) leaves the rest
    const was = communityStore.getState()
    const [now, duels, kudos, gifts, crews, challenges, bookieAsks, mentions, listAsks] = await Promise.all([
      community.friendsNow().catch(() => was.now),
      community.duels().catch(() => was.duels),
      community.kudosCounts().catch(() => was.kudos),
      community.gifts().catch(() => was.gifts),
      community.crews().catch(() => was.crews),
      community.challenges().catch(() => was.challenges),
      bookShown() ? community.bookieAsks().catch(() => was.bookieAsks) : Promise.resolve([]),
      community.crewMentions(Date.now() - INBOX_WINDOW_MS).catch(() => was.mentions),
      community.raceListAsks().catch(() => was.listAsks),
    ])
    const scores = await community
      .duelScores(duels.filter((d) => d.status === 'accepted').map((d) => d.id))
      .then((ss) => new Map(ss.map((x) => [x.id, x])))
      .catch(() => communityStore.getState().scores)
    communityStore.setState({ now, duels, kudos, scores, gifts, crews, challenges, bookieAsks, mentions, listAsks, counted: true })
  } catch (e) {
    communityStore.setState({ loaded: true, error: e instanceof Error ? e.message : String(e) })
  }
}

let readingRecent: Promise<void> | null = null

/**
 * The Inbox's Recent, read again: after each sync pass and on opening the Inbox, not on every Community refresh (it's
 * several calls, and a few more for each crew). One read at a time; asked again meanwhile, it joins that one.
 */
export function refreshRecent(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return Promise.resolve()
  const reading =
    readingRecent ??
    loadRecent(communityStore.getState())
      .then((recent) => {
        // signed out meanwhile, the store was emptied: leave it so
        if (cloudStore.getState().status.signedIn) communityStore.setState({ recent })
      })
      .catch(() => undefined)
      .finally(() => {
        readingRecent = null
      })
  readingRecent = reading
  return reading
}

/** Friends' riding and presence stamps alone, which a page showing them reads every minute (fresh-presence.ts). */
export async function refreshFriendsNow(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  const now = await community.friendsNow().catch(() => null)
  if (now) communityStore.setState({ now })
}

const publish = () =>
  publishCommunity({
    db: db(),
    client: community,
    blobs: { put: bridgeCloud.putBlob, remove: bridgeCloud.removeBlobs },
    profile: myProfile,
    prefs: () => settingsStore.getState().community.share,
    syncedRides: () => settingsStore.getState().community.shareSyncedRides,
    garminRides: () => settingsStore.getState().community.shareGarminRides,
    sessions: () => settingsStore.getState().community.everySport && settingsStore.getState().community.shareSessions,
    garminRoutes: () => settingsStore.getState().community.garminShare,
    // the rider's zones now, the app's one model, as their own page shows them (db/hr-zones.ts: their Garmin's first,
    // a max of their own over it); none from their WHOOP's max, which friends never see
    zones: async () => {
      const z = await hrZonesNow()
      return z.source === 'whoop' ? null : z.bottoms
    },
    shoutouts: () => settingsStore.getState().community.shoutouts,
    joinedAt: community.joinedAt,
  })

/** Publishes now, then refreshes: after a change in Settings → Community, say. */
export async function publishNow(): Promise<void> {
  if (!cloudStore.getState().status.signedIn) return
  await publish()
  await refreshCommunity()
}

/**
 * The rider's answer to the Community terms, from the question at launch or the
 * Community page (signing up agrees in Settings → Account). Agreeing is
 * recorded in the cloud too, and friends get any change to sharing at once.
 */
export async function answerCommunityTerms(agree: boolean): Promise<void> {
  await patchSettings({ community: answerTerms(settingsStore.getState().community, agree) })
  // the cloud keeps when each rider agreed; Community works on if it can't be reached just now
  if (agree) await community.agreeToTerms(COMMUNITY_TERMS_VERSION).catch(() => undefined)
  await publishNow().catch(() => undefined)
}

let riding: Promise<void> = Promise.resolve()

/**
 * Tells friends this rider is riding now (a dot on their Friends list), or not. Only when sharing. One at a time, in
 * order: a short ride's "riding" must never land after its "stopped".
 */
function markRiding(on: boolean): void {
  if (!cloudStore.getState().status.signedIn) return
  if (on && !settingsStore.getState().community.shareRides) return
  riding = riding.then(() => community.setRiding(on)).catch(() => undefined)
}

/** Keeps friends' "Riding now" true to the ride: a stamp while pedalling, renewed each beat, cleared when it stops. */
function trackRiding(): void {
  let told: RidingTold | null = null
  let idleSince: number | null = null
  const check = () => {
    const s = rideStore.getState()
    const now = Date.now()
    const pedalling = s.active && s.snapshot?.state === 'riding'
    idleSince = pedalling ? null : (idleSince ?? now)
    const next = ridingBeat(told, { recording: s.active, pedalling, idleSince }, now)
    if (next === null) return
    told = { on: next, at: now }
    markRiding(next)
  }
  rideStore.subscribe((s, prev) => {
    if (s.active !== prev.active || s.snapshot?.state !== prev.snapshot?.state) check()
  })
  // beats, and a ride left paused, happen with nothing changing in the store
  setInterval(check, 30_000)
}

export function startCommunity(opts: { simulated?: boolean } = {}): void {
  // an old copy from a 2.0 device can lower 2.0's terms fields for a rider who agreed here: put them back (and so push
  // them), or the 2.0 device asks again and its "Not now" turns sharing off everywhere
  const mendTerms = () => {
    const fix = termsRepair(settingsStore.getState().community)
    if (fix) void patchSettings({ community: fix })
  }
  mendTerms()
  settingsStore.subscribe(mendTerms)
  startShoutOuts()
  startWaves()
  startPresence()
  // simulated rides never say a rider is riding
  if (!opts.simulated) trackRiding()
  let launched = false
  afterEachSync(async () => {
    // a ride the app never got to end (quit, crash, the Mac asleep on the trainer) left a stamp: clear it on the
    // first sync after launch, unless a ride has started since
    if (!launched && !opts.simulated) {
      launched = true
      if (!rideStore.getState().active) markRiding(false)
    }
    // the card counts kudos, recruits, duels won and climbs held, which only the cloud knows: after a launch (or a
    // sign-in), read them once before the first publish, or the card would go up without those awards. Only once: a
    // database without those counts would otherwise mean two refreshes every sync.
    if (!communityStore.getState().loaded) await refreshCommunity()
    await publish()
    await refreshCommunity()
    // the crew races this rider is in: their card, and the race on their calendar
    const s = communityStore.getState()
    if (s.profile) await publishCrewRaces(s.profile.userId, s.crews.filter((c) => c.myStatus === 'member').map((c) => c.id)).catch(() => undefined)
    // the Inbox's Recent, for its badge
    await refreshRecent()
    // now and then, this rider's smack board pictures whose posts are gone (taken down, say) come out of their folder
    if (s.profile && Date.now() - lastSweep > SWEEP_EVERY_MS) {
      lastSweep = Date.now()
      await community.sweepCrewPictures().catch(() => undefined)
    }
  })
  cloudStore.subscribe((s, prev) => {
    if (prev.status.signedIn && !s.status.signedIn) communityStore.setState({ ...EMPTY, scores: new Map() })
  })
}
