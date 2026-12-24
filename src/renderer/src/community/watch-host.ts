// Friends watching this rider ride, live (core/community/watch.ts): for the
// life of the page. As a ride starts (with watching on, the terms agreed and
// rides shared) it opens the ride's room with a new key; while anyone is in
// it, it sends the ride every TICK_MS, and a hello as each new watcher comes;
// cheers and emotes go up on the sky (watch-sky.ts) for the ride views to
// draw. The rider can high five or boot a watcher, close the door to anyone
// new, and block one (which gives the room a new key, leaving them behind).
// Simulated rides never open a room, but in a dev build.
//
// Hogbucks (December 2026): each newcomer's cloud floats in with a soft chime,
// the coach says who came, and a banner beside the road says so (arrivals
// within ten seconds share one; past three watchers only the door's count
// goes up, core/hogbucks/arrivals.ts). One wave greets everyone not greeted
// yet: spun up hands-free (core/hogbucks/wave.ts), by coasting if the rider
// turned it on, W, the banner's Wave button or the cloud's menu, or for them
// with Auto-wave; the rider's figure waves and the room hears who was
// greeted. Gifts and pranks from the tray come in from the database's stands
// (hogbucks_send) and play as moments (core/hogbucks/moments.ts) that the
// Pixel Road, the 3D view and the sky draw; the database is told the rider's
// Dares each time a room opens, so it refuses sends while they're Off.
// A treat a watcher tosses the rider's pet (hogbucks_toss_treat) comes in
// the same way, as `treat`: the pet's count is the database's at once, and
// the biscuit falls from their cloud to the pet, which leaps for it, swells
// and burps a treat bigger (core/hogbucks/moments.ts `treat`); the room is told
// each time it opens that this app plays them (hogbucks_watch_treats).
// A watcher who bought a ride or an entrance (Your cloud, core/hogbucks/
// sky.ts) sits in it and arrives by it: the database stamps each "here" with
// what they own and have on, so nobody shows off one they haven't bought.
//
// Dares (core/hogbucks/dares.ts) run in hogbucks/dare-host.ts, fed from here:
// the database's `dare` and `storm` in the stands, the rider's waves (a
// wave takes a double dare), the coach's safety calls,
// and the ride's end; holding W raises the shield. The hands-free reactions (a
// flex for a sprint over 150 % FTP, a thumbs up for two quick spin-ups) play
// for the clouds and the room hears them.
import { createStore, useStore } from 'zustand'
import type { AvatarCard } from '@core/avatar/card'
import { shownGrade } from '@core/journeys/shown-grade'
import { seedFromId } from '@core/pixel-road'
import { agreedToTerms } from '@core/community/safety'
import { COACH_GAP_MAX_M, isShippedCourse, sharedHello, sharedTick, TICK_MS, WatchRoster, watchShare, type RiderSignal, type WatchHeard, type WatchHello, type WatchShare, type WatchTick } from '@core/community/watch'
import { ArrivalBoard, announceWords } from '@core/hogbucks/arrivals'
import { complimentName, complimentLine } from '@core/hogbucks/compliments'
import { endMoment, MOMENT_OF, playing, type Moment } from '@core/hogbucks/moments'
import { entranceOf, rideOf } from '@core/hogbucks/sky'
import { ARRIVE_MS, ENTRANCE_MS } from '@core/pixel-road/sky-entrances'
import { skyName } from '@core/community/watch-rides'
import { hasBlockedWords } from '@core/community/filter'
import { MUSTACHE_MS, SWAP_MS, takesGifts, TOSS_ITEM, TOSS_PRICE, trayItem } from '@core/hogbucks/tray'
import { PET_FULL, petKindOf, petNoun } from '@core/wardrobe'
import { PET_ACT_S } from '@core/pixel-road/extras'
import { WaveWatch } from '@core/hogbucks/wave'
import { ReactWatch } from '@core/hogbucks/dares'
import { isChaseItem } from '@core/hogbucks/boars'
import type { PersonaPack } from '@core/persona'
import type { Timeline } from '@core/workout/compile'
import { dialogOpen, isShortcut } from '../app/hotkeys'
import { playWatchSound, type WatchSound } from '../audio/watch-sounds'
import { availablePacks, SECRET_COACHES } from '../coach/available'
import { rideAlongGapM } from '../coach/ride-along/race'
import { HYPE_ITEM } from '@core/hogbucks/hype'
import { hogbucksCloud } from '../hogbucks/client'
import { dareModeHere } from '../hogbucks/dares-shown'
import { fullUp, setPetFed } from '../hogbucks/pets'
import { refreshShop } from '../hogbucks/shop'
import { hogbucksStore } from '../hogbucks/store'
import { setShield } from '../hogbucks/shield'
import { recapDare, recapSend, recapStore, recapWatcher, saveRecap, startRecap } from '../hogbucks/watch-recap'
import { DareHost, NO_DARES, type DareView } from '../hogbucks/dare-host'
import { getRuntime } from '../runtime/composition'
import { cloudStore } from '../cloud/runtime'
import { liveStore } from '../stores/live'
import { CUE_SHOW_MS, rideStore, riderSpeedKmh } from '../stores/ride'
import { coachTalkStore } from '../coach/talk'
import { packById, PRIORITY } from '@core/persona'
import { settingsStore } from '../stores/settings'
import { isNative } from '../platform/native'
import { community } from './client'
import { communityStore } from './runtime'
import { EMPTY_SKY, sameWatchers, tidySky, withCheer, withMoment, withoutWatcher, type SkyState } from './watch-sky'
import { onWatchHeard, watchOp } from './watch-link'

export interface WatchHostState extends SkyState {
  /** The ride's room is up: friends can find it. */
  live: boolean
  /** Open to friends, or closed to anyone new for the rest of this ride (the corner button). */
  open: boolean
  /** A watcher swapped the coach (a Hogbucks prank): this coach rides and talks in theirs until `until`, ms; `by` who sent it. */
  swap: { personaId: string; until: number; by: string } | null
  /** The arrival banner beside the road: who's just come to watch and hasn't been greeted (core/hogbucks/arrivals.ts). */
  banner: { ids: string[]; names: string[] } | null
  /**
   * A line from what friends sent (a compliment, a coach swap), in the arrival banner's place for NOTE_MS: never the
   * coach's line or a workout cue, which it would push aside (WatchBanner yields to both).
   */
  note: { text: string; at: number; shownAt?: number | null } | null
  /** The rider's dares: the one playing, those waiting, shields, the storm's pool (hogbucks/dare-host.ts). */
  dares: DareView
}

const FRESH: Omit<WatchHostState, keyof SkyState> = { live: false, open: true, swap: null, banner: null, note: null, dares: NO_DARES }

/** A note from what friends sent stays this long, ms. */
export const NOTE_MS = 8_000

export const watchHostStore = createStore<WatchHostState>(() => ({ ...EMPTY_SKY, ...FRESH }))
export const useWatchHost = <T>(selector: (s: WatchHostState) => T): T => useStore(watchHostStore, selector)
/** Whether there's an arrival banner to show now (features/watch/WatchBanner.tsx, in the cue banner's place). */
export const useWatchBannerShown = (): boolean => useStore(watchHostStore, (s) => s.banner !== null || s.note !== null || s.dares.live !== null)

/**
 * The banner has put the note on screen: its NOTE_MS start now, not when it came, so a workout cue that held the banner
 * doesn't use up a paid compliment's time unseen.
 */
export function noteShown(now = Date.now()): void {
  const n = watchHostStore.getState().note
  if (n && !n.shownAt) watchHostStore.setState({ note: { ...n, shownAt: now } })
}

/** A note never shown (a cue held the banner the whole time) goes after this long, ms. */
const NOTE_UNSEEN_MS = 60_000

/** What friends watching may have: the watch switches, and what the rider's rides share (heart rate, FTP). */
const prefs = (): WatchShare => {
  const c = settingsStore.getState().community
  return watchShare(c.watch, { heartRate: c.share.heartRate, ftpWeight: c.share.ftpWeight })
}

/** Whether this ride may have a room: signed in, watching on, rides shared, the terms agreed. */
function allowed(simulated: boolean): boolean {
  const c = settingsStore.getState().community
  if (simulated && !import.meta.env.DEV) return false
  return cloudStore.getState().status.signedIn && c.watch.on && c.shareRides && !c.sharingPaused && agreedToTerms(c)
}

/** The workout's power steps for a watcher's chart: [seconds, share of FTP]; ERG-off steps as 0. */
export function compactPlan(tl: Timeline, ftpW: number): [number, number][] {
  const share = (t: NonNullable<Timeline['steps'][number]['to']>) => (t.unit === 'ftp' ? t.value : ftpW > 0 ? t.value / ftpW : 0)
  return tl.steps.slice(0, 400).map((s) => [Math.round(s.durationS), s.ergOff || !s.from || !s.to ? 0 : Math.min(5, (share(s.from) + share(s.to)) / 2)])
}

/**
 * The coach riding beside them now (a swapped one while the prank lasts, as hogbucks/coach-swap.ts rideCoachId says),
 * named only when it's a coach every build ships and no secret: a custom coach of theirs, or one behind a secret, goes
 * unnamed (null), so a friend's app draws a coach without giving either away.
 */
function coachOnRoad(): { id: string | null; gap: number; off3d?: boolean } {
  const swap = watchHostStore.getState().swap
  const id = swap && swap.until > Date.now() ? swap.personaId : settingsStore.getState().coach.personaId
  const named = !!packById(id) && !Object.hasOwn(SECRET_COACHES, id)
  const gap = Math.max(-COACH_GAP_MAX_M, Math.min(COACH_GAP_MAX_M, rideAlongGapM()))
  const off3d = settingsStore.getState().coach.onRoad === 'off'
  return { id: named ? id : null, gap: Number.isFinite(gap) ? Math.round(gap * 10) / 10 : 0, ...(off3d ? { off3d } : {}) }
}

/** The ride as it is now, before the rider's settings leave anything out; null between rides. */
function tickNow(): WatchTick | null {
  const r = rideStore.getState()
  const live = liveStore.getState()
  if (!r.active || !r.snapshot) return null
  const plan = r.plan
  const journey = plan?.journey ?? null
  const kmh = riderSpeedKmh(plan, live.speedKmh)
  const tl = r.workout?.plan.timeline ?? null
  const grade = journey ? shownGrade(journey, live.trainer.rawGradePct).gradePct : (plan?.grade ?? live.trainer.rawGradePct)
  const state = r.snapshot.state === 'riding' ? 'riding' : r.snapshot.state === 'paused' ? 'paused' : 'waiting'
  const round = (v: number | null | undefined, max: number) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.max(0, Math.min(max, Math.round(v))))
  return {
    m: Math.max(0, r.snapshot.distanceM),
    v: kmh === null ? null : Math.max(0, Math.min(40, kmh / 3.6)),
    s: r.snapshot.movingS,
    e: r.snapshot.elapsedS,
    state,
    p: round(live.power3s ?? live.power, 3000),
    c: round(live.cadence, 250),
    h: round(live.hr, 250),
    g: grade === null || grade === undefined ? null : Math.max(-40, Math.min(40, grade)),
    step:
      tl && plan?.segmentIndex !== null && plan?.segmentIndex !== undefined
        ? { i: Math.min(999, plan.segmentIndex), n: Math.max(1, Math.min(999, tl.steps.length)), label: (plan.segmentLabel ?? '').slice(0, 60), left: Math.max(0, plan.segmentRemainingS ?? 0), w: round(plan.targetW, 3000) }
        : null,
    prog: tl && plan?.positionS !== null && plan?.positionS !== undefined && tl.durationS > 0 ? Math.max(0, Math.min(1, plan.positionS / tl.durationS)) : null,
    rest: plan?.remainingS === null || plan?.remainingS === undefined ? null : Math.max(0, plan.remainingS),
    // a shipped journey's place, never a route's (the rider's own, ridden as a journey, can start at their door)
    pos: journey && isShippedCourse(journey.courseId) ? { m: Math.max(0, journey.positionM), rev: journey.reversed } : null,
    // their coach on the road beside them, where their own Pixel Road and 3D view put them
    coach: coachOnRoad(),
  }
}

/** What a new watcher needs, as the rider's settings allow. */
function helloNow(watchers: string[]): WatchHello | null {
  const r = rideStore.getState()
  if (!r.active || !r.rideId || !r.snapshot) return null
  const tl = r.workout?.plan.timeline ?? null
  const ftpW = r.workout?.plan.ftpW ?? null
  const journey = r.plan?.journey ?? null
  const hello: WatchHello = {
    v: 1,
    seed: seedFromId(r.rideId),
    name: r.snapshot.name ?? r.workout?.plan.name ?? r.journeyCourse?.name ?? 'Ride',
    startedAt: Date.now() - r.snapshot.elapsedS * 1000,
    cheers: true,
    share: { power: true, heartRate: true, workout: true, place: true, ftp: true },
    plan: tl && ftpW ? compactPlan(tl, ftpW) : null,
    course: journey && isShippedCourse(journey.courseId) ? { id: journey.courseId, lengthM: journey.lengthM } : null,
    ftpW: ftpW ? Math.round(ftpW) : null,
    watchers: watchers.slice(0, 50),
    gifts: takesGifts(settingsStore.getState().community.watchers.dares),
    // this app plays a treat tossed to the pet (the room's told so too, hogbucks_watch_treats)
    treats: true,
    ...(hypePot.ride === r.rideId && hypePot.pot > 0 ? { hype: Math.min(1_000, hypePot.pot) } : {}),
  }
  return sharedHello(hello, prefs())
}

/** What's on this ride's hype train as the room last said (the database's sum), for each newcomer's hello. */
const hypePot: { ride: string | null; pot: number } = { ride: null, pot: 0 }

const roster = new WatchRoster()
const avatars = new Map<string, AvatarCard | null>()
/** Who's arrived and been greeted, and the banner (core/hogbucks/arrivals.ts). */
const board = new ArrivalBoard()
/** The hands-free wave, from the cadence (core/hogbucks/wave.ts). */
const waves = new WaveWatch({ handsFree: true, coast: false })
/** Sends already played, by the database's id: one heard twice plays once. */
const played = new Set<string>()
/** What each watcher rides and arrives by (shop ids), as the database stamped their last "here": only what they own. */
const skies = new Map<string, { ride: string | null; entrance: string | null }>()
let swapTimer: ReturnType<typeof setTimeout> | null = null
let chicken: { until: number; phase: number; by: string } | null = null
/** The room is up for this ride (watching on and a ride going). */
let hosting = false

const watchers = () => settingsStore.getState().community.watchers
const nameOf = (id: string): string => communityStore.getState().friends.find((f) => f.userId === id)?.name ?? 'A friend'

/** A sound of the watchers', at the beeps' volume, while the beeps are on. */
function sound(s: WatchSound): void {
  const b = settingsStore.getState().beeps
  if (b.enabled) playWatchSound(s, b.volume)
}

/**
 * A line in the coach's voice at banter's priority: it waits behind real coaching and never cuts it off, and it's
 * never put up as the coach's line (nothing but the voice; a banner shows it where it needs showing).
 */
function coachSpeak(text: string): void {
  try {
    getRuntime().coach.speak(text)
  } catch {
    // no runtime (tests): nothing to say it
  }
}

/** A line from what friends sent, in the arrival banner's place for a moment, and in the coach's voice. */
function note(text: string, now = Date.now()): void {
  watchHostStore.setState({ note: { text, at: now, shownAt: null } })
  coachSpeak(text)
}

/** The hands-free reactions while friends watch (core/hogbucks/dares.ts). */
const reacts = new ReactWatch()

/** The rider's dares (hogbucks/dare-host.ts), drawn and said through this host. */
const dares = new DareHost({
  view: () => watchHostStore.getState().dares,
  setView: (v) => watchHostStore.setState({ dares: v }),
  addMoment: (m) => watchHostStore.setState(withMoment(watchHostStore.getState(), m, m.at)),
  endMoment: (id, at) => {
    const sky = watchHostStore.getState()
    const moments = endMoment(sky.moments, id, at)
    if (moments !== sky.moments) watchHostStore.setState({ moments: [...moments] })
  },
  signal: (sig) => send(sig),
  sound: (s) => sound(s),
  // a dare's words are the coach's voice at banter's priority: a workout cue or a safety line always comes first
  speak: (text) => coachSpeak(text),
  note: (text) => note(text),
  // a chase's sounds and lines keep quiet while the coach is muted, in the distress window and after a safety line
  quiet: () => {
    try {
      return getRuntime().coach.quiet()
    } catch {
      return false
    }
  },
  show: (text) => watchHostStore.setState({ note: { text, at: Date.now(), shownAt: null } }),
  sharesPower: () => prefs().power,
  nameOf: (id) => nameOf(id),
  chain: (fn) => {
    opening = opening.then(fn).catch(() => undefined)
  },
  ended: (d) => recapDare(d, d.from ? nameOf(d.from) : 'The crowd'),
  bannerHeld,
})

/** A cue's banner is held a second past its own time: the warning never starts under one just going. */
export const CUE_MARGIN_MS = 1_000

/** A workout cue or a safety line holds the banner (CueBanner puts both first): a dare's warning waits for it. */
export function bannerHeld(): boolean {
  const r = rideStore.getState()
  if (r.cue && Date.now() - r.cue.at < CUE_SHOW_MS + CUE_MARGIN_MS) return true
  const talk = coachTalkStore.getState().line
  const coach = r.snapshot?.coachLine ?? null
  return coach !== null && talk !== null && talk.text === coach && talk.priority >= PRIORITY.safety
}

function send(signal: RiderSignal): void {
  void watchOp({ op: 'signal', signal }).catch(() => undefined)
}

/** The sky's watchers, from who's here now, with their names and avatars. */
function showWatchers(now: number): void {
  const friends = communityStore.getState().friends
  const ids = roster.present(now)
  const watchers = ids.map((id) => {
    const friend = friends.find((f) => f.userId === id)?.name ?? null
    const sky = skies.get(id)
    return { id, name: friend ?? 'A friend', avatar: avatars.get(id) ?? null, ride: rideOf(sky?.ride, isNative()), entrance: entranceOf(sky?.entrance), sign: skyName(friend, hasBlockedWords) }
  })
  const sky = watchHostStore.getState()
  if (sameWatchers(watchers, sky.watchers)) return
  // anyone gone takes their last cheer with them, and leaves the banner; gone quiet (no word they left), the dares they
  // still have waiting go back to them, stakes back (one already under way plays on: the rider is riding it)
  const gone = sky.watchers.filter((w) => !ids.includes(w.id))
  for (const w of gone) board.leave(w.id)
  watchHostStore.setState({ ...gone.reduce<SkyState>((acc, w) => withoutWatcher(acc, w.id), sky), watchers, banner: bannerOf(now) })
  // after the sky is laid (it's spread from the state as it was): the dares' own view then has the last word
  for (const w of gone) dares.callOffFrom(w.id, now, true)
}

/** The banner as the board has it now, the same object while it says the same. */
function bannerOf(now: number): WatchHostState['banner'] {
  const b = board.bannerAt(now)
  const was = watchHostStore.getState().banner
  if (!b) return null
  const ids = b.who.map((a) => a.id)
  if (was && was.ids.join() === ids.join()) return was
  return { ids, names: b.who.map((a) => a.name) }
}

/** Someone new on the sky: their cloud floats in, and unless three were already watching, a chime, a banner and the coach. */
function arrived(id: string, now: number): void {
  const name = nameOf(id)
  const bannered = board.arrive(id, name, now)
  recapWatcher(id, name)
  const sky = watchHostStore.getState()
  watchHostStore.setState({ ...withMoment(sky, { id: `arrive:${id}:${now}`, kind: 'arrive', from: id, at: now }, now), arrived: { ...sky.arrived, [id]: now }, banner: bannerOf(now) })
  if (bannered) sound('chime')
  // Auto-wave greets them for the rider, once their cloud has landed (by their entrance, if they came by one)
  const entrance = entranceOf(skies.get(id)?.entrance)
  if (watchers().autoWave) setTimeout(() => waveNow('auto'), (entrance ? ENTRANCE_MS[entrance] : ARRIVE_MS) + 200)
}

/** A gift or prank from the tray, as the database passed it on: played once, if the rider takes them. */
function gift(s: { id: string; from: string; item: string; amount: number; pot?: number }, now: number): void {
  // Dares Off: the database refuses sends; one already on its way as it was turned off is let go. A booted watcher's
  // app leaves the room, so only an odd one could still send: it isn't played
  if (played.has(s.id) || !takesGifts(watchers().dares) || roster.isBooted(s.from)) return
  // a chip into the hype train: the coins fly in, and the rider hears what's in the pot (the database's own sum)
  if (s.item === HYPE_ITEM) {
    played.add(s.id)
    sound('coins')
    watchHostStore.setState(withMoment(watchHostStore.getState(), { id: s.id, kind: 'hype', from: s.from, at: now, amount: s.amount }, now))
    const who = nameOf(s.from)
    // the pot as the database summed it, from the room's message, kept for the hello a later watcher gets
    const ride = rideStore.getState().rideId
    const was = hypePot.ride === ride ? hypePot.pot : 0
    hypePot.ride = ride
    hypePot.pot = s.pot ?? was + s.amount
    note(`${who} added ${s.amount.toLocaleString('en-US')} to your hype train${s.pot !== undefined ? `: ${s.pot.toLocaleString('en-US')} on it` : ''}. Finish the workout and it’s yours, up to 1,500 a day in tips.`)
    return
  }
  const item = trayItem(s.item)
  // an item this version doesn't know (a newer app's) is left unplayed
  if (!item) return
  played.add(s.id)
  const kind = MOMENT_OF[item.id]
  const name = nameOf(s.from)
  const m: Moment = { id: s.id, kind, from: s.from, at: now, amount: s.amount }
  switch (kind) {
    case 'compliment':
      // the database lets one through every 30 s at most (nobody pays for one that wouldn't be said), so it's said now
      note(complimentLine(s.id, name), now)
      break
    case 'swap': {
      // three a ride, as the database holds them to
      const pack = swapPick(s.id)
      if (pack) {
        m.personaId = pack.meta.id
        startSwap(pack, name, s.from)
      }
      break
    }
    case 'mustache':
      mustacheUntil(now + MUSTACHE_MS)
      break
    case 'cowbell':
      sound('clang')
      break
    case 'bottle':
    case 'tip':
      // the coins land as the throw does; the piggy bank has the tip by then
      setTimeout(() => {
        sound('coins')
        void hogbucksCloud
          .me()
          .then((me) => me && hogbucksStore.setState({ me }))
          .catch(() => undefined)
      }, 1_200)
      break
    case 'chicken':
      // another chicken carries the squeaking on, rather than doubling it
      chicken = { until: now + 30_000, phase: chicken?.phase ?? 0, by: s.from }
      break
    default:
      break
  }
  watchHostStore.setState(withMoment(watchHostStore.getState(), m, now))
  recapSend({ id: s.id, from: s.from, item: item.id, amount: s.amount }, name)
}

/**
 * A treat a watcher tossed the rider's pet, as the database passed it on: the pet's count is the database's whatever
 * plays (it's that big now); the toss plays once, with a line in the banner ("Dana tossed Biscuit a treat · 33 of 50",
 * the rider's own name for it, never anyone else's) and the coach saying who; the fiftieth fills it up once it's burped.
 */
function treat(s: { id: string; from: string; pet: string; fed: number }, now: number): void {
  const pet = petKindOf(s.pet)
  if (!pet) return
  setPetFed(pet, s.fed)
  if (played.has(s.id) || roster.isBooted(s.from)) return
  played.add(s.id)
  const name = nameOf(s.from)
  watchHostStore.setState(withMoment(watchHostStore.getState(), { id: s.id, kind: 'treat', from: s.from, at: now }, now))
  const id = `pet.${pet}`
  const called = settingsStore.getState().wardrobe.petNames[id] ?? `your ${petNoun(id)}`
  watchHostStore.setState({ note: { text: `${name} tossed ${called} a treat · ${s.fed} of ${PET_FULL}`, at: now, shownAt: null } })
  coachSpeak(`${name} tossed ${called} a treat.`)
  // the fiftieth fills it up once it's burped (one waiting at a time, gone when the room is)
  if (fullTimer) clearTimeout(fullTimer)
  fullTimer = s.fed >= PET_FULL ? setTimeout(() => ((fullTimer = null), fullUp(pet)), PET_ACT_S.toss * 1000) : null
  recapSend({ id: s.id, from: s.from, item: TOSS_ITEM, amount: TOSS_PRICE }, name)
}

/** A full-up toast waiting for a tossed fiftieth's burp. */
let fullTimer: ReturnType<typeof setTimeout> | null = null

/** A coach for the swap, from the send's id: one this build offers, never a secret one or the rider's own. */
function swapPick(seed: string): PersonaPack | null {
  const own = settingsStore.getState().coach.personaId
  const now = watchHostStore.getState().swap?.personaId
  const pool = availablePacks([]).filter((p) => p.meta.id !== own && p.meta.id !== now)
  if (pool.length === 0) return null
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (Math.imul(h, 31) + seed.charCodeAt(i)) >>> 0
  return pool[h % pool.length]!
}

function startSwap(pack: PersonaPack, name: string, by: string): void {
  if (swapTimer) clearTimeout(swapTimer)
  watchHostStore.setState({ swap: { personaId: pack.meta.id, until: Date.now() + SWAP_MS, by } })
  try {
    getRuntime().coach.swapPersona(pack)
  } catch {
    // no runtime (tests)
  }
  // in the new coach's own voice
  note(`${complimentName(name)} swapped your coach. ${pack.meta.name} has you for five minutes.`)
  swapTimer = setTimeout(() => endSwap(true), SWAP_MS)
}

/** The swap is over (or the ride is): the rider's own coach back. */
function endSwap(say: boolean): void {
  if (swapTimer) clearTimeout(swapTimer)
  swapTimer = null
  if (!watchHostStore.getState().swap) return
  watchHostStore.setState({ swap: null })
  try {
    getRuntime().coach.swapPersona(null)
  } catch {
    // no runtime (tests)
  }
  if (say) note('Your own coach is back.')
}

/**
 * Someone blocked (or no longer a friend): what they set going stops at once: their coach swap, their chicken; their
 * moments go off the sky with them (withoutWatcher). A mustache they drew comes off
 * free (hogbucks_shave_blocked), once the database has the block.
 */
function endFrom(id: string): void {
  dares.callOffFrom(id, Date.now())
  if (watchHostStore.getState().swap?.by === id) endSwap(true)
  if (chicken?.by === id) chicken = null
  setTimeout(() => {
    void hogbucksCloud
      .shaveBlocked()
      .then((off) => (off ? refreshShop() : undefined))
      .catch(() => undefined)
  }, 2_000)
}

/** The mustache is on until `until`: the wardrobe draws it from the piggy bank's list, and the database's copy follows. */
function mustacheUntil(until: number): void {
  const owned = hogbucksStore.getState().owned.filter((o) => o.item !== 'prank-mustache')
  hogbucksStore.setState({ owned: [...owned, { item: 'prank-mustache', uses: 0, until }] })
  setTimeout(() => void refreshShop(), 2_000)
}

/**
 * The rider waves at everyone not greeted yet (`how`: a button, the W key, hands-free, or Auto-wave for them): their
 * figure waves, those clouds get a tick, and the room hears who was greeted. Hands-free and Auto-wave only when someone's
 * waiting; a button or W waves anyway, a friendly wave greeting nobody new.
 */
export function waveNow(how: 'button' | 'key' | 'hands-free' | 'auto' = 'button'): void {
  if (!hosting || !rideStore.getState().active) return
  const now = Date.now()
  const sky = watchHostStore.getState()
  const waiting = board.waiting()
  // the rider's own wave takes a double dare on offer (a hands-free one only when it greets someone waiting; Auto-wave
  // never)
  dares.onWave(how, now, waiting.length > 0)
  if ((how === 'hands-free' || how === 'auto') && waiting.length === 0) return
  // a wave still going greets nobody new: a second press during it does nothing
  if (waiting.length === 0 && playing(sky.moments, 'wave', now)) return
  const to = board.wave()
  const greeted = { ...sky.greeted }
  for (const id of to) greeted[id] = now
  watchHostStore.setState({ ...withMoment(sky, { id: `wave:${now}`, kind: 'wave', from: null, at: now, to }, now), greeted, banner: null })
  send({ kind: 'wave', to })
}

function heard(h: WatchHeard): void {
  if (h.role !== 'rider') return
  const now = Date.now()
  if ('status' in h) {
    if (h.status === 'joined') watchHostStore.setState({ live: true })
    if (h.status === 'dropped') watchHostStore.setState({ live: false })
    return
  }
  const s = h.signal
  if (s.kind === 'here') {
    // what they ride and arrive by, as the database found they own it (before the arrival, which plays their entrance)
    const was = skies.get(s.from)
    const sky = { ride: s.ride ?? null, entrance: s.entrance ?? null }
    const rides = s.on && (was?.ride !== sky.ride || was?.entrance !== sky.entrance)
    if (s.on) skies.set(s.from, sky)
    const change = roster.here(s.from, s.on, now)
    // someone new, or back from a page that closed without saying goodbye (the database says it's their first "here"
    // since joining): they need the hello
    if (change === 'joined' || (s.on && s.first && roster.present(now).includes(s.from))) {
      const hello = helloNow(roster.present(now))
      if (hello) send({ kind: 'hello', hello })
      // and where the rider's dares stand, for their tray
      const room = dares.room()
      if (room) send({ kind: 'dares', dares: room })
    }
    if (change === 'joined') arrived(s.from, now)
    if (change === 'left') {
      board.leave(s.from)
      // their dares go with them, stakes back
      dares.callOffFrom(s.from, now)
    }
    if (change === 'joined') {
      if (!avatars.has(s.from))
        void community
          .riderAvatar(s.from)
          .then((a) => {
            avatars.set(s.from, a)
            showWatchers(Date.now())
          })
          .catch(() => avatars.set(s.from, null))
    }
    if (change || rides) showWatchers(now)
  } else if (s.kind === 'cheer') {
    // only from someone on the sky, and only while the rider wants them
    if (!prefs().cheers || !roster.present(now).includes(s.from)) return
    watchHostStore.setState(withCheer(watchHostStore.getState(), s, now))
    // a storm cloud rumbles as its watcher cheers
    if (rideOf(skies.get(s.from)?.ride) === 'storm') sound('rumble')
  } else if (s.kind === 'gift') {
    gift(s, now)
  } else if (s.kind === 'treat') {
    treat(s, now)
  } else if (s.kind === 'dare' && 'stake' in s) {
    // a dare the database held: from someone booted it's called off
    if (s.from && roster.isBooted(s.from)) return
    dares.heardDare(s, now)
    if (s.from) recapWatcher(s.from, nameOf(s.from))
  } else if (s.kind === 'storm') {
    dares.heardStorm(s.pooled)
  } else if (s.kind === 'stampede') {
    dares.heardHerd(s.pooled)
  }
}

/** How often a ride's app says its door again (watch_set): another device's launch may have closed it during a long pause. */
const DOOR_EVERY_MS = 5 * 60_000

let opening: Promise<unknown> = Promise.resolve()

/**
 * Opens (or with `fresh`, re-keys) the ride's room, or with `open` null shuts it. One at a time, in order. A room that
 * opens forgets the rider's Dares in the database (so an app too old for gifts is never sent one), so they're said again
 * right after.
 */
function room(open: boolean | null, fresh: boolean): void {
  opening = opening
    .then(() => watchOp({ op: 'room', open, fresh }))
    .then(() => (open === null ? undefined : hogbucksCloud.watchMode(dareModeHere(watchers().dares)).catch(() => undefined)))
    // and that this app plays treats tossed to the rider's pet: a new room forgets it, as it forgets the Dares
    .then(() => (open === null ? undefined : Promise.resolve().then(() => hogbucksCloud.watchTreats()).catch(() => undefined)))
    .then(() => (open === null ? undefined : dares.regate()))
    .catch(() => watchHostStore.setState({ live: false }))
}

/** The rider changed their Dares mid-ride: the database hears at once, in turn with the room's own ops. */
function tellDares(): void {
  opening = opening.then(() => hogbucksCloud.watchMode(dareModeHere(watchers().dares))).catch(() => undefined)
}

/** A new ride, or the end of one: nothing from the last carries over. */
function freshSky(): void {
  roster.clear()
  board.clear()
  waves.reset()
  played.clear()
  if (fullTimer) clearTimeout(fullTimer)
  fullTimer = null
  skies.clear()
  chicken = null
  reacts.reset()
  endSwap(false)
  dares.reset()
  watchHostStore.setState({ ...EMPTY_SKY, ...FRESH })
}

function leave(): void {
  hosting = false
  // whatever is left is called off, stakes back: a ride thrown away, watching turned off (a ride saved failed the dare
  // being ridden as it began saving, rideSaving)
  dares.callOffAll(Date.now())
  // and a highlight of the ride's dares on the crews' wires, once their results are in (the database counts them)
  if ((recapStore.getState().live?.dares ?? []).length > 0) setTimeout(() => void hogbucksCloud.dareWire().catch(() => undefined), 5_000)
  // and its chases' highlight ("Jack escaped Gary the razorback."), counted by the database too
  if ((recapStore.getState().live?.dares ?? []).some((d) => isChaseItem(d.item))) setTimeout(() => void hogbucksCloud.boarWire().catch(() => undefined), 5_500)
  saveRecap()
  freshSky()
  opening = opening.then(() => watchOp({ op: 'leaveRoom' })).catch(() => undefined)
}

export function startWatchHost(opts: { simulated: boolean }): void {
  onWatchHeard(heard)
  let on = false
  const check = () => {
    const want = rideStore.getState().active && allowed(opts.simulated)
    if (want === on) return
    on = want
    if (want) {
      // a new ride, a new key: nobody's in it yet
      freshSky()
      hosting = true
      startRecap(rideStore.getState().rideId ?? 'ride')
      room(true, true)
    } else {
      leave()
      // watching turned off altogether takes the room away; a ride ending only closes its door (leaveRoom)
      if (rideStore.getState().active) room(null, false)
    }
  }
  rideStore.subscribe((s, prev) => {
    // the ride is being saved: the dare being ridden fails (quitting mid-dare); the rest are called off
    if (on && s.saving && !prev.saving) dares.rideSaving(Date.now())
    if (s.active !== prev.active) {
      check()
      // every ride starts with the shield down, unless it's put up before the start (hogbucks/shield.ts)
      if (!s.active) setShield(false)
    }
    // pedalling again after a long pause: the door as this ride has it, in case another device's launch closed it
    // while "Riding now" had lapsed
    else if (on && s.snapshot?.state === 'riding' && prev.snapshot?.state === 'paused') room(watchHostStore.getState().open, false)
  })
  // and now and then while the ride goes on, for the same reason
  setInterval(() => {
    if (on && watchHostStore.getState().live) room(watchHostStore.getState().open, false)
  }, DOOR_EVERY_MS)
  settingsStore.subscribe((s, prev) => {
    if (s.community !== prev.community) {
      check()
      // the rider changed what friends see mid-ride: whoever's watching gets the new picture
      if (on && s.community.watch !== prev.community.watch) {
        const hello = helloNow(roster.present(Date.now()))
        if (hello) send({ kind: 'hello', hello })
      }
      if (on && s.community.watchers.dares !== prev.community.watchers.dares) {
        tellDares()
        // and the tray on each watcher's screen says whether gifts land now
        const hello = helloNow(roster.present(Date.now()))
        if (hello) send({ kind: 'hello', hello })
      }
    }
  })
  // a room an app never got to close (quit mid-ride, a crash, a Mac asleep on the trainer) shuts at the first sign-in
  // after launch, unless a ride has started since; with watching off, it goes
  let launched = false
  const tidyUp = () => {
    if (launched || !cloudStore.getState().status.signedIn) return
    launched = true
    if (!rideStore.getState().active) void watchOp({ op: 'reset', off: !allowed(opts.simulated) }).catch(() => undefined)
  }
  cloudStore.subscribe((s, prev) => {
    if (s.status.signedIn !== prev.status.signedIn) check()
    tidyUp()
  })
  tidyUp()
  // someone on the sky no longer a friend (blocked from the feed, Settings or another device, or unfriended): Realtime
  // only asks at joining, so the room gets a new key and leaves them behind
  communityStore.subscribe((s, prev) => {
    if (!on || !s.loaded || s.friends === prev.friends) return
    const friends = new Set(s.friends.filter((f) => f.direction === 'friend').map((f) => f.userId))
    // anyone the key may let in, not only those on the sky: one gone quiet can still be listening
    const gone = roster.admittedIds().filter((id) => !friends.has(id))
    if (gone.length > 0) leaveBehind(gone)
  })
  // W waves at everyone waiting (Space already pauses the ride), only while friends are watching; held a second, it
  // raises (or lowers) the shield instead, whoever is watching
  let wDown: { at: number; timer: ReturnType<typeof setTimeout> } | null = null
  window.addEventListener('keydown', (e) => {
    if ((e.key !== 'w' && e.key !== 'W') || !isShortcut(e) || dialogOpen()) return
    if (!on) return
    e.preventDefault()
    if (e.repeat || wDown) return
    const timer = setTimeout(() => {
      wDown = null
      toggleShields()
    }, SHIELD_HOLD_MS)
    wDown = { at: Date.now(), timer }
  })
  window.addEventListener('keyup', (e) => {
    if ((e.key !== 'w' && e.key !== 'W') || !wDown) return
    clearTimeout(wDown.timer)
    wDown = null
    if (roster.present(Date.now()).length > 0 || dares.busy()) waveNow('key')
  })
  // distress or a safety line calls a dare off at once, stakes back
  try {
    getRuntime().coach.onSafety(() => dares.safety(Date.now()))
  } catch {
    // no runtime (tests)
  }
  // the hands-free wave and the rubber chicken follow the cadence; the banner and the coach's announcements the clock
  setInterval(() => {
    if (!on) return
    const now = Date.now()
    // the dares first, in a try of their own: nothing else in this loop can stop them (or their safety checks)
    try {
      dares.tick(now)
    } catch {
      // a dare host that throws can't leave the trainer on a dare: its overlay ends by itself in the controller
    }
    const ride = rideStore.getState()
    const pedalling = ride.active && ride.snapshot?.state === 'riding'
    const cadence = liveStore.getState().cadence
    if (!pedalling) waves.reset()
    else {
      const w = watchers()
      waves.setPrefs({ handsFree: w.handsFreeWave, coast: w.coastWave })
      // a spin-up (or a coast, with that on) greets whoever's waiting; with nobody waiting it's no wave at all (a cadence
      // drill never opens the room for dares)
      if (waves.push({ t: now, cadence }) && board.waiting().length > 0) waveNow('hands-free')
    }
    if (chicken) {
      if (now >= chicken.until) chicken = null
      else if (pedalling && cadence) {
        // a squeak on every pedal stroke (each foot's push)
        const before = Math.floor(chicken.phase)
        chicken.phase += (cadence / 60) * 2 * 0.25
        if (Math.floor(chicken.phase) !== before) sound('squeak')
      }
    }
    // the hands-free reactions, for the clouds
    if (pedalling && roster.present(now).length > 0) {
      const live = liveStore.getState()
      const r = reacts.push({ t: now, power3s: live.power3s, cadence, ftpW: rideFtp() })
      if (r) {
        watchHostStore.setState(withMoment(watchHostStore.getState(), { id: `${r}:${now}`, kind: r, from: null, at: now }, now))
        send({ kind: 'react', what: r })
      }
    }
    const names = board.due(now)
    if (names.length > 0 && watchers().announce) coachSpeak(announceWords(names))
    const shown = watchHostStore.getState().note
    if (shown && ((shown.shownAt && now - shown.shownAt >= NOTE_MS) || (!shown.shownAt && now - shown.at >= NOTE_UNSEEN_MS))) watchHostStore.setState({ note: null })
    const banner = bannerOf(now)
    if (banner !== watchHostStore.getState().banner) watchHostStore.setState({ banner })
  }, 250)
  setInterval(() => {
    const now = Date.now()
    if (!on) return
    showWatchers(now)
    const sky = watchHostStore.getState()
    const tidied = tidySky(sky, now)
    if (tidied !== sky) watchHostStore.setState(tidied)
    if (!sky.live || roster.present(now).length === 0) return
    const t = tickNow()
    if (t) send({ kind: 'tick', tick: sharedTick(t, prefs()) })
  }, TICK_MS)
}

/** How long W is held to raise shields, ms. */
const SHIELD_HOLD_MS = 1_000

/** The ride's FTP, W. */
function rideFtp(): number {
  try {
    return getRuntime().rides.session?.options.athlete.ftpW ?? 0
  } catch {
    return 0
  }
}

/** The rider's shield up, or down again (the button by the door, holding W). */
export function toggleShields(): void {
  if (!hosting) return
  dares.toggleShield()
}

/** The banner's End dare: ending a dare early counts as failing it. */
export function endDareNow(): void {
  dares.endDare(Date.now())
}

/** A high five for one watcher: they see it on their screen. */
export function highFive(id: string): void {
  send({ kind: 'high-five', to: id })
  watchHostStore.setState({ highFive: { to: id, at: Date.now() } })
}

/** Boots a watcher off their cloud; they can come back. */
export function boot(id: string): void {
  roster.boot(id)
  board.leave(id)
  // their dares go with them, stakes back
  dares.callOffFrom(id, Date.now())
  send({ kind: 'boot', to: id })
  showWatchers(Date.now())
}

/** Opens the door to friends, or closes it to anyone new for the rest of this ride. */
export function setDoor(open: boolean): void {
  watchHostStore.setState({ open })
  room(open, false)
  send({ kind: 'door', open })
}

/** After blocking a watcher: the room gets a new key, so they're left behind, and they're off the sky at once. */
export function afterBlock(id: string): void {
  leaveBehind([id])
}

/**
 * Takes watchers off the sky at once and gives the room a new key: once, however many, for anyone the key as it is may
 * let in (heard from since it last changed, quiet or not), and not again for the same block (a block from a cloud is
 * heard twice, as the friends list refreshes and as the dialog closes; the first new key already left them behind).
 */
function leaveBehind(ids: readonly string[]): void {
  const now = Date.now()
  for (const id of ids) endFrom(id)
  if (!roster.leaveBehind(ids, now)) return
  for (const id of ids) board.leave(id)
  showWatchers(now)
  room(watchHostStore.getState().open, true)
}

