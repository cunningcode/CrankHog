// What happens on a watched ride's road, and when (December 2026): a friend's
// cloud floating in, the rider waving back, and the gifts and pranks watchers
// send for Hogbucks (core/hogbucks/tray.ts). The rider's app (and each
// watcher's, for what it sees of the ride) keeps the moments playing now in a
// list; the Pixel Road (core/pixel-road/moments.ts), the 3D view
// (features/journeys/rider) and the sky over both (features/watch/WatchSky)
// read it every frame and draw each moment from its phase. Pure: the same list
// and clock always say the same thing.
//
// Under Reduce Motion nothing moves and nothing flashes: each drawer shows a
// still symbol for a moment instead of its animation (`still`), and anything
// that changes colour does so no faster than once every two seconds (0.5 Hz).
//
// Dares (core/hogbucks/dares.ts) play here too: each is warned of for three
// seconds (the sender's cloud lit), then ridden; its end is a moment of its
// own (`pass` or `fail`, naming the dare), and a dare cut short (the rider
// ended it, or a safety stop called it off) carries `endAt`. A bolt is one
// small white flash, never a strobe (`flashNow`), and none under Reduce
// Motion. The collector (a grey pig, never pink) comes for what a lost dare
// pays.
//
// Boar chases (core/hogbucks/boars.ts) are dares too: the hedge rustles through
// the warning and the boar bursts out at its end, then chases for the effort,
// its gap behind the rider read off the moment's `track`; a chase ends in its
// own moment, `escaped` or `caught`, and a bacon decoy is `decoy`.

import type { Emote } from '../avatar/animate'
import type { BoarTag, ChaseTrack } from './boars'
import type { TrayId } from './tray'

export type MomentKind =
  /** A watcher's cloud floats in from the top right and lands with a puff (`from`: the watcher). */
  | 'arrive'
  /** The rider takes a hand off the bars and waves three times; the clouds in `to` wave back and get a tick. */
  | 'wave'
  /** Gifts: a bottle lobbed from the sender's cloud, caught, squirted and tossed, with a coin sparkle; coins for a tip; a heart and the coach's compliment. */
  | 'bottle'
  | 'tip'
  | 'compliment'
  /** The hype train (core/hogbucks/hype.ts): a little train of coin wagons rolls from the sender's cloud to the rider, and the coins go in their back pocket. */
  | 'hype'
  /** Pranks. */
  | 'cowbell'
  | 'confetti'
  | 'banana'
  | 'chicken'
  | 'fog'
  | 'disco'
  | 'swap'
  | 'mustache'
  /**
   * Dares (core/hogbucks/dares.ts), each warned of for WARN_MS with the sender's cloud lit, then ridden: a bolt from the
   * sender's cloud (one small white flash, a cartoon x-ray, arcs on the bike); a headwind the sender blows (streaks,
   * leaves, trees bent back, the rider tucked, a tumbleweed); a wall (the road kicks up into a ramp with chevrons, the
   * rider standing); Sir Loin hitching a ride on the rack (the only pink); a mosquito swarm round the head; paparazzi
   * at the roadside, each flash single and spaced out.
   */
  | 'bolt'
  | 'headwind'
  | 'wall'
  | 'hitch'
  | 'mosquito'
  | 'paparazzi'
  /** A kind gift that changes the trainer: a breeze from behind, sparkly streaks and leaves forward, the rider sitting up, a small heart. */
  | 'tailwind'
  /** The watchers' pooled thunderstorm: the whole sky dark with rain, and a bolt at each of `strikes` (s into `hold`). */
  | 'storm'
  /** A double dare offered: the sender's cloud holds up a ×2 for the rider to wave at (cut short, `endAt`, by the wave or by nobody). */
  | 'double'
  /** The rider's lightning rod: the bolt hits it and goes straight back up to zap the sender, frazzled and smoking. */
  | 'rod'
  /** The rider's umbrella: it opens into a headwind's gust, turns inside out once, then holds, the streaks splitting round it. */
  | 'umbrella'
  /** How a dare ended (`dare` says which): ridden (the arcs run into the road, coins to the rider) or failed (a slump, a tiny rain cloud, coins to the sender). */
  | 'pass'
  | 'fail'
  /** The collector: a grey pig in a waistcoat with a clipboard trots in, holds up "PAID `amount`", takes the coins and trots off. */
  | 'collector'
  /** The rider's hands-free reactions: a flex at the clouds (a sprint over 150 % FTP), a thumbs up (two quick spin-ups). */
  | 'flex'
  | 'thumbs'
  /**
   * Boar chases (core/hogbucks/boars.ts), one kind a size and the stampede: the hedge behind the rider rustles and eyes
   * glint through the warning, the boar crashes out in a spray of leaves with its name tag at its end, then gallops after
   * the rider, as far back as its `track` says (red eyes and the heartbeat under RED_SHARE, a lunge under LUNGE_SHARE).
   */
  | 'piglet'
  | 'wildboar'
  | 'razorback'
  | 'hogfather'
  | 'stampede'
  /** How a chase ended: the boar runs out of steam, skids, sits panting, flops on its back; or it headbutts the back wheel, coins spill, and it trots off with one. */
  | 'escaped'
  | 'caught'
  /** The rider's bacon decoy: a rasher lands off the road and the boar veers after it (Sir Loin plays no part in it). */
  | 'decoy'
  /**
   * A treat tossed to the rider's pet (core/wardrobe/pet-growth.ts): a big biscuit arcs down from the sender's cloud to
   * the pet behind the rider (the sky's), the pet leaps up and catches it, swells like a balloon, burps and settles a
   * treat bigger (the pet's own act, `toss`, pixel-road/extras/pet-acts.ts and the 3D one).
   */
  | 'treat'

/** How long a tossed treat's biscuit takes to fall from the cloud to the pet, ms (the pet's `toss` act catches it then). */
export const TREAT_FALL_MS = 1_000

/** The dares' own moments: the ones a `pass` or `fail` names. */
export type DareMoment = 'bolt' | 'headwind' | 'wall' | 'hitch' | 'mosquito' | 'paparazzi'
export const DARE_MOMENTS: readonly DareMoment[] = ['bolt', 'headwind', 'wall', 'hitch', 'mosquito', 'paparazzi']
export const isDareMoment = (k: MomentKind): k is DareMoment => (DARE_MOMENTS as readonly string[]).includes(k)

export interface Moment {
  /** Unique for its life: the database's send id for a gift or prank, made up here otherwise. */
  id: string
  kind: MomentKind
  /** Who sent it (a watcher's id), or null for the rider's own (a wave). */
  from: string | null
  /** When it began, ms on this device's clock (Date.now()). */
  at: number
  /** The Hogbucks it carried (a tip, the bottle), for the coins. */
  amount?: number
  /** A wave: the watchers it greeted (empty: a friendly wave, nobody new). */
  to?: readonly string[]
  /** A coach swap: the coach swapped in. */
  personaId?: string
  /** A `pass`, `fail` or `collector`: the dare it was about (a storm's bolts are bolts). */
  dare?: DareMoment
  /** Cut short at this time, ms: a dare the rider ended or a safety stop called off, a double dare answered. Over from then. */
  endAt?: number
  /** A dare for twice the stakes: a ×2 on the sender's cloud while it plays. */
  double?: boolean
  /** The storm: when each bolt lands, s into its `hold`. */
  strikes?: readonly number[]
  /** The storm: the watchers who chipped in, whose clouds point at the rider as it gathers. */
  crowd?: readonly string[]
  /** A chase, its end or a decoy: the boar (its size, name, and whose sibling it is). */
  boar?: BoarTag
  /** A stampede (and its end): its three or four boars, the lead first. */
  herd?: readonly BoarTag[]
  /**
   * A chase: how far behind the rider the boar is as it goes, fed by the rider's app (and the room, on a watcher's
   * screen). The same object for the moment's life, read every frame, so a new reading never makes a new list.
   */
  track?: ChaseTrack
}

/**
 * Each moment's phases in order, with how long each lasts, ms. A drawer reads the phase and how far into it the
 * moment is (`phaseAt`), never these numbers directly, so a phase can be retimed in one place.
 */
export const PHASES: { readonly [K in MomentKind]: readonly (readonly [string, number])[] } = {
  arrive: [['in', 1_600]],
  // three waves of the hand, as the mockup was approved
  wave: [['wave', 1_800]],
  // up from the sender's cloud and down into the rider's hand; held up a moment; squirted; tossed away behind
  bottle: [
    ['throw', 1_200],
    ['catch', 300],
    ['drink', 1_400],
    ['toss', 900],
  ],
  // the coins fly from the sender's cloud to the rider, then sparkle into their back pocket
  tip: [
    ['throw', 1_200],
    ['coins', 900],
  ],
  // a little engine pulling wagons heaped with coins rolls from the sender's cloud down to the rider (the sky's); the
  // coins hop off into their back pocket (the road's, and the 3D train pulling up beside them)
  hype: [
    ['roll', 2_400],
    ['coins', 1_400],
  ],
  // a heart floats from the sender's cloud; the coach says the compliment (speech, in the bubble or the banner)
  compliment: [['heart', 2_400]],
  // the bell swings from the sender's cloud, CLANG; the cow pops up out of the grass, looks round and ducks
  cowbell: [['ring', 2_200]],
  confetti: [['burst', 2_500]],
  // the peel falls from the sender's cloud onto the road just ahead; the rider rolls onto it; fishtails, arms
  // windmilling; recovers as the peel flies off
  banana: [
    ['drop', 1_000],
    ['roll', 600],
    ['slip', 1_600],
    ['gone', 600],
  ],
  // taped to the bars, squashed on every pedal stroke
  chicken: [['squeak', 30_000]],
  fog: [
    ['in', 2_000],
    ['hold', 56_000],
    ['out', 2_000],
  ],
  // the ball hangs from the sender's cloud; coloured spots drift slowly over the road (each colour held 2 s or more)
  disco: [
    ['in', 1_000],
    ['hold', 58_000],
    ['out', 1_000],
  ],
  // a puff of smoke where the coach rides, and another coach in their place for five minutes
  swap: [
    ['poof', 1_200],
    ['hold', 298_800],
  ],
  // a marker pen floats down and draws the mustache on; it stays for 24 hours (the look's `mustache`)
  mustache: [['draw', 1_500]],
  // the dares: WARN_MS of warning (a countdown, the sender's cloud lit), then the effort, as long as dares.ts says
  // a dark cloud gathers over the rider while the sender holds up a crackling bolt; the strike (one small white flash,
  // the x-ray) starts the ten seconds; arcs crawl over the bike and the wheels glow blue
  bolt: [
    ['warn', 3_000],
    ['strike', 600],
    ['effort', 9_400],
  ],
  // the sender puffs its cheeks; streaks and leaves at the rider, trees bent back, the rider tucked, a tumbleweed
  headwind: [
    ['warn', 3_000],
    ['effort', 30_000],
  ],
  // a ramp rises out of the road ahead with chevron boards; the rider stands on the pedals, sweat flying
  wall: [
    ['warn', 3_000],
    ['climb', 20_000],
  ],
  // Sir Loin hops onto the rack, then rides along waving while the rider strains (he hops off in the pass or fail)
  hitch: [
    ['warn', 3_000],
    ['hop', 1_000],
    ['ride', 59_000],
  ],
  // a buzzing swarm round the head, falling behind while the legs spin at MOSQUITO_RPM or more
  mosquito: [
    ['warn', 3_000],
    ['swarm', 20_000],
  ],
  // photographers at the roadside, each flash single and spaced (PAPARAZZI_GAP_MS at least); the rider sits tall
  paparazzi: [
    ['warn', 3_000],
    ['flash', 15_000],
  ],
  tailwind: [['breeze', 30_000]],
  // the storm gathers over the whole sky, then rains for a minute with a bolt at each of `strikes`
  storm: [
    ['gather', 3_000],
    ['hold', 60_000],
  ],
  double: [['offer', 10_000]],
  rod: [
    ['strike', 600],
    ['reflect', 1_200],
  ],
  umbrella: [
    ['open', 800],
    ['flip', 700],
    ['hold', 3_500],
  ],
  pass: [['pass', 2_500]],
  fail: [['fail', 2_500]],
  collector: [
    ['in', 1_200],
    ['collect', 2_000],
    ['out', 1_200],
  ],
  flex: [['flex', 1_800]],
  thumbs: [['thumbs', 1_500]],
  // the chases: WARN_MS of warning (the hedge rustles, the boar bursts out in its last 800 ms), then the effort, as long
  // as boars.ts says (a test keeps them the same)
  piglet: [
    ['warn', 3_000],
    ['chase', 45_000],
  ],
  wildboar: [
    ['warn', 3_000],
    ['chase', 60_000],
  ],
  razorback: [
    ['warn', 3_000],
    ['chase', 75_000],
  ],
  hogfather: [
    ['warn', 3_000],
    ['chase', 90_000],
  ],
  stampede: [
    ['warn', 3_000],
    ['chase', 60_000],
  ],
  // out of steam: a skid, sitting panting with its tongue out, then a flop onto its back
  escaped: [
    ['skid', 700],
    ['pant', 1_800],
    ['flop', 1_500],
  ],
  // the lunge, the headbutt on the back wheel (the rider wobbles), the coins spilling, and the trot off with one
  caught: [
    ['lunge', 350],
    ['butt', 450],
    ['spill', 1_400],
    ['trot', 1_800],
  ],
  // the rasher flies off the road, the boar veers after it, and it's gone
  decoy: [
    ['toss', 700],
    ['veer', 2_600],
    ['gone', 700],
  ],
  // the biscuit falls from the sender's cloud to the pet (the sky's), then the pet's own act: the catch, the swell, the
  // burp (PET_ACT_S.toss in all, pixel-road/extras/pet-acts.ts)
  treat: [
    ['fall', TREAT_FALL_MS],
    ['munch', 3_500],
  ],
}

/** Every dare is warned of this long: a countdown with a sound, the sender's cloud lit, the coach's "Bolt from Dana in 3… 2… 1." */
export const WARN_MS = 3_000
/** A strike's flash lasts this long, ms: one small white flash, kept small, never repeated in a strike. */
export const FLASH_MS = 120
/** The paparazzi's flashes are at least this far apart, ms: single and spaced out, never a strobe. */
export const PAPARAZZI_GAP_MS = 1_400
/** The mosquitoes fall behind at this cadence or more, rpm. */
export const MOSQUITO_RPM = 100
/** When the storm's three bolts land, s into its `hold`: well over a second apart, each judged like a bolt. */
export const STORM_STRIKES: readonly number[] = [5, 27, 49]

/** How long a moment plays, ms. */
export const momentMs = (kind: MomentKind): number => PHASES[kind].reduce((a, [, ms]) => a + ms, 0)

export interface Phase {
  phase: string
  /** Seconds since this phase began, and how long it lasts. */
  t: number
  len: number
  /** How far through this phase, 0 to 1. */
  u: number
  /** How far through the whole moment, 0 to 1. */
  all: number
}

/** Where a moment is at `now` (ms): its phase and how far into it, or null before it starts or once it's over. */
export function phaseAt(m: Moment, now: number): Phase | null {
  const phases = PHASES[m.kind]
  const total = momentMs(m.kind)
  let e = now - m.at
  if (e < 0 || e >= total || (m.endAt !== undefined && now >= m.endAt)) return null
  const all = e / total
  for (const [phase, ms] of phases) {
    if (e < ms) return { phase, t: e / 1000, len: ms / 1000, u: e / ms, all }
    e -= ms
  }
  return null
}

/**
 * The pet's act a tossed treat plays now (pixel-road/extras/pet-acts.ts `toss`), from the newest treat moment playing,
 * or null with none: the rider's road and 3D read it from the room's moments, the rider's screen and a watcher's alike.
 */
export function tossActOf(list: readonly Moment[], now: number): { kind: 'toss'; s: number } | null {
  const t = playing(list, 'treat', now)
  return t ? { kind: 'toss', s: (now - t.m.at) / 1000 } : null
}

/** The moments still playing at `now`, oldest first (a list only ever loses what's over). */
export function liveMoments(list: readonly Moment[], now: number): Moment[] {
  return list.filter((m) => now - m.at < momentMs(m.kind) && now >= m.at - 60_000 && (m.endAt === undefined || now < m.endAt))
}

/** The list with a moment cut short at `at` (a dare ended early, a double dare answered); the same list when it isn't there. */
export function endMoment(list: readonly Moment[], id: string, at: number): readonly Moment[] {
  const i = list.findIndex((m) => m.id === id)
  if (i < 0 || (list[i]!.endAt !== undefined && list[i]!.endAt! <= at)) return list
  const out = list.slice()
  out[i] = { ...list[i]!, endAt: at }
  return out
}

/** No more moments than this kept at once (a flood of sends drops the oldest first). */
export const MAX_MOMENTS = 50

/** What lays a layer over the road (the fog, the disco) or the bike (the chicken): a second one extends the first rather than stacking. */
const EXTENDS: ReadonlySet<MomentKind> = new Set(['fog', 'disco', 'chicken'])

/**
 * The list with `m` playing from `now`: once only (the same id again changes nothing); a fog, disco or chicken
 * already playing is carried on for the new one's full length from where it is (no second layer, no fresh fade);
 * what's over is let go; and never more than MAX_MOMENTS, the oldest dropped first.
 */
export function addMoment(list: readonly Moment[], m: Moment, now: number): Moment[] {
  if (list.some((x) => x.id === m.id)) return list as Moment[]
  let next = liveMoments(list, now)
  let add = m
  if (EXTENDS.has(m.kind)) {
    const on = playing(next, m.kind, now)
    if (on) {
      const first = PHASES[m.kind][0]!
      // how far in it is now (all the way once past its first phase), so the new one takes over at that point
      const inMs = PHASES[m.kind].length > 1 ? (on.p.phase === first[0] ? on.p.u : on.p.phase === PHASES[m.kind].at(-1)![0] ? 1 - on.p.u : 1) * first[1] : 0
      add = { ...m, at: now - inMs }
      next = next.filter((x) => x.kind !== m.kind)
    }
  }
  next.push(add)
  return next.length > MAX_MOMENTS ? next.slice(next.length - MAX_MOMENTS) : next
}

/** The newest moment of a kind playing now, with its phase. */
export function playing(list: readonly Moment[], kind: MomentKind, now: number): { m: Moment; p: Phase } | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]!
    if (m.kind !== kind) continue
    const p = phaseAt(m, now)
    if (p) return { m, p }
  }
  return null
}

/** The tray item a send was, as the moment it plays. */
export const MOMENT_OF: Readonly<Record<TrayId, MomentKind>> = {
  'gift-bottle': 'bottle',
  'gift-tip': 'tip',
  'gift-compliment': 'compliment',
  'prank-cowbell': 'cowbell',
  'prank-confetti': 'confetti',
  'prank-banana': 'banana',
  'prank-chicken': 'chicken',
  'prank-fog': 'fog',
  'prank-disco': 'disco',
  'prank-swap': 'swap',
  'prank-mustache': 'mustache',
}

// What the rider's own figure does -------------------------------------------------------------------------------------

/**
 * The rider's hands and bike this frame, from the moments playing: a banana's fishtail beats the bottle, which beats a
 * wave. `t` is seconds into the gesture, `u` how far through it (0 to 1). Both the Pixel Road's sprite and the 3D rig
 * pose from this, so the two views always agree.
 */
export type Gesture =
  /**
   * One hand up off the bars, waving: three waves over the gesture; or in the rider's wave style from the shop
   * (core/hogbucks/flair.ts: a dab, a salute, a flex, finger guns, the moonwalk's hand on the hat).
   */
  | { kind: 'wave'; t: number; u: number; style?: Emote | null }
  /** A hand up to catch the bottle coming in. */
  | { kind: 'catch'; t: number; u: number }
  /** The bottle to the mouth, squirting. */
  | { kind: 'drink'; t: number; u: number }
  /** The bottle tossed away behind. */
  | { kind: 'toss'; t: number; u: number }
  /** Fishtailing on the peel, both arms windmilling, then back on the bars. */
  | { kind: 'wobble'; t: number; u: number }
  /** Struck by a bolt: a cartoon x-ray, hair on end, arms stiff (the strike and the first moment after). */
  | { kind: 'zapped'; t: number; u: number }
  /** A flex at the clouds, both arms up (a sprint over 150 % FTP). */
  | { kind: 'flex'; t: number; u: number }
  /** A thumbs up at the clouds, one hand off the bars (two quick spin-ups). */
  | { kind: 'thumbs'; t: number; u: number }
  /** Swatting at the mosquitoes with one hand: a mosquito dare failed. */
  | { kind: 'swat'; t: number; u: number }
  /** Slumped over the bars: a dare failed. */
  | { kind: 'slump'; t: number; u: number }
  /** Standing on the pedals: up a surprise wall. */
  | { kind: 'stand'; t: number; u: number }
  /** Low in a tuck, jersey flapping: into a headwind. */
  | { kind: 'tuck'; t: number; u: number }
  /** Straining, head down, with Sir Loin on the rack. */
  | { kind: 'strain'; t: number; u: number }
  /** Sitting tall, chest out, for the paparazzi. */
  | { kind: 'pose'; t: number; u: number }
  /** Sitting up, relaxed, hands light on the bars: a tailwind. */
  | { kind: 'situp'; t: number; u: number }

/** How long the x-ray holds after a bolt's strike, ms (into the effort). */
const ZAPPED_AFTER_MS = 600

/** `style`: the rider's wave style from the shop, worn now (the database's word for it), for a wave. */
export function riderGesture(list: readonly Moment[], now: number, style: Emote | null = null): Gesture | null {
  const banana = playing(list, 'banana', now)
  if (banana && banana.p.phase === 'slip') return { kind: 'wobble', t: banana.p.t, u: banana.p.u }
  const bottle = playing(list, 'bottle', now)
  if (bottle && bottle.p.phase !== 'throw') return { kind: bottle.p.phase as 'catch' | 'drink' | 'toss', t: bottle.p.t, u: bottle.p.u }
  // the hand comes up in the last of the throw, to meet it
  if (bottle && bottle.p.u > 0.75) return { kind: 'catch', t: 0, u: 0 }
  const z = zappedNow(list, now)
  if (z) return { kind: 'zapped', t: z.t, u: z.u }
  for (const kind of ['flex', 'thumbs'] as const) {
    const r = playing(list, kind, now)
    if (r) return { kind, t: r.p.t, u: r.p.u }
  }
  const wave = playing(list, 'wave', now)
  if (wave) return style ? { kind: 'wave', t: wave.p.t, u: wave.p.u, style } : { kind: 'wave', t: wave.p.t, u: wave.p.u }
  // caught by a boar: the headbutt knocks the rider into a wobble
  const caught = playing(list, 'caught', now)
  if (caught && (caught.p.phase === 'butt' || caught.p.phase === 'spill')) return { kind: 'wobble', t: caught.p.phase === 'butt' ? caught.p.t : caught.p.t + 0.45, u: caught.p.phase === 'butt' ? 0 : caught.p.u }
  const fail = playing(list, 'fail', now)
  if (fail) return { kind: fail.m.dare === 'mosquito' ? 'swat' : 'slump', t: fail.p.t, u: fail.p.u }
  const effort = (kind: MomentKind, phase: string, as: 'stand' | 'tuck' | 'strain' | 'pose' | 'situp'): Gesture | null => {
    const r = playing(list, kind, now)
    return r && r.p.phase === phase ? { kind: as, t: r.p.t, u: r.p.u } : null
  }
  // a chase: low and flat out, away from the boar; sitting up, relieved, once it's escaped
  const chase = chaseNow(list, now)
  if (chase && chase.p.phase === 'chase') return { kind: 'tuck', t: chase.p.t, u: chase.p.u }
  const escaped = playing(list, 'escaped', now)
  if (escaped) return { kind: 'situp', t: escaped.p.t, u: escaped.p.u }
  return effort('wall', 'climb', 'stand') ?? effort('headwind', 'effort', 'tuck') ?? effort('hitch', 'ride', 'strain') ?? effort('paparazzi', 'flash', 'pose') ?? effort('tailwind', 'breeze', 'situp')
}

/** The chase moments (core/hogbucks/boars.ts ChaseMoment), the ones with a boar behind the rider. */
export const CHASE_KINDS: readonly MomentKind[] = ['piglet', 'wildboar', 'razorback', 'hogfather', 'stampede']
export const isChaseKind = (k: MomentKind): boolean => CHASE_KINDS.includes(k)

/** The newest chase playing now (warned of, or being ridden), with its phase. */
export function chaseNow(list: readonly Moment[], now: number): { m: Moment; p: Phase } | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]!
    if (!isChaseKind(m.kind)) continue
    const p = phaseAt(m, now)
    if (p) return { m, p }
  }
  return null
}

/** The x-ray of a bolt's strike (a dare's, or one of the storm's), `t` s into it and `u` 0 to 1, or null. */
function zappedNow(list: readonly Moment[], now: number): { t: number; u: number } | null {
  const len = PHASES.bolt[1]![1] + ZAPPED_AFTER_MS
  const bolt = playing(list, 'bolt', now)
  if (bolt && (bolt.p.phase === 'strike' || (bolt.p.phase === 'effort' && bolt.p.t * 1000 < ZAPPED_AFTER_MS))) {
    const e = now - bolt.m.at - WARN_MS
    return { t: e / 1000, u: Math.min(1, e / len) }
  }
  const s = stormStrike(list, now)
  if (s && s.e < len) return { t: s.e / 1000, u: s.e / len }
  return null
}

/** How many times the hand goes back and forth in a wave. */
export const WAVES = 3

/**
 * Which way the waving hand leans, -1 to 1, `t` seconds into a wave: up in the first sixth, three waves, down in the
 * last sixth. Under Reduce Motion the hand is simply held up (0).
 */
export function waveSwing(t: number, len = PHASES.wave[0]![1] / 1000, still = false): number {
  if (still) return 0
  const u = t / len
  if (u < 1 / 6 || u > 5 / 6) return 0
  return Math.sin(((u - 1 / 6) / (4 / 6)) * WAVES * Math.PI * 2)
}

/** How far the hand is up in a wave, 0 to 1: up in the first sixth, down in the last. Under Reduce Motion, all the way at once. */
export function waveLift(t: number, len = PHASES.wave[0]![1] / 1000, still = false): number {
  if (still) return 1
  const u = t / len
  if (u < 1 / 6) return u * 6
  if (u > 5 / 6) return (1 - u) * 6
  return 1
}

/** The fishtail on the peel, -1 to 1 (the bike's yaw or tilt): a few swings that die away. Still under Reduce Motion. */
export function fishtail(t: number, len = PHASES.banana[2]![1] / 1000, still = false): number {
  if (still) return 0
  const u = Math.min(1, t / len)
  return Math.sin(u * Math.PI * 5) * (1 - u) ** 1.5
}

// The road's weather and lights ---------------------------------------------------------------------------------------

/** How thick the fog prank is now, 0 to 1 (rolling in, holding, rolling out). Under Reduce Motion it steps in whole. */
export function fogAmount(list: readonly Moment[], now: number, still = false): number {
  const f = playing(list, 'fog', now)
  if (!f) return 0
  if (still) return 1
  if (f.p.phase === 'in') return f.p.u
  if (f.p.phase === 'out') return 1 - f.p.u
  return 1
}

/** The rider's bike light is on: fog over their road. */
export const lightOn = (list: readonly Moment[], now: number): boolean => playing(list, 'fog', now) !== null

/** How strong the disco is, 0 to 1, and how long it has played (s): its ball under the sender's cloud and its spots on the road. */
export function discoNow(list: readonly Moment[], now: number, still = false): { amount: number; t: number; from: string | null } | null {
  const d = playing(list, 'disco', now)
  if (!d) return null
  const amount = still ? 1 : d.p.phase === 'in' ? d.p.u : d.p.phase === 'out' ? 1 - d.p.u : 1
  return { amount, t: (now - d.m.at) / 1000, from: d.m.from }
}

/** The disco's spots change colour at most this often, s: 0.5 Hz, as BRAND.md holds anything that blinks to. */
export const DISCO_STEP_S = 2

/** The rubber chicken on the bars now. */
export const chickenOn = (list: readonly Moment[], now: number): boolean => playing(list, 'chicken', now) !== null

/**
 * The mustache being drawn on, 0 to 1, or null when no pen is drawing. While it draws, the look's mustache shows only
 * this much of itself; outside it, the look says whether it's there.
 */
export function mustacheDrawn(list: readonly Moment[], now: number, still = false): number | null {
  const m = playing(list, 'mustache', now)
  if (!m) return null
  return still ? 1 : m.p.u
}

// The sky ----------------------------------------------------------------------------------------------------------

/**
 * What a watcher's figure on their cloud does now: throwing (a bottle, a tip, a banana, the hype train's push), ringing the cowbell, waving
 * back at a wave that greeted them (or at a friendly wave, which greets nobody new), or nothing special.
 */
export type CloudArms = 'throw' | 'ring' | 'wave' | 'point' | 'blow' | 'zapped' | 'sign' | 'cheer' | null

/**
 * …and for the dares: pointing a crackling bolt at the rider (a bolt's warning, the storm gathering over those who chipped
 * in), cheeks puffed and blowing (a headwind, a tailwind, the gust an umbrella meets), frazzled and smoking (their bolt
 * came back off a lightning rod), holding up a ×2 (a double dare offered), or cheering (their dare beat the rider).
 */
export function cloudArms(list: readonly Moment[], watcher: string, now: number): CloudArms {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]!
    const p = phaseAt(m, now)
    if (!p) continue
    if (m.from === watcher && (m.kind === 'bottle' || m.kind === 'tip' || m.kind === 'banana' || m.kind === 'treat') && (p.phase === 'throw' || p.phase === 'drop' || p.phase === 'fall') && p.u < 0.5) return 'throw'
    // a push to send the hype train on its way
    if (m.from === watcher && m.kind === 'hype' && p.phase === 'roll' && p.u < 0.2) return 'throw'
    if (m.from === watcher && m.kind === 'cowbell') return 'ring'
    if (m.kind === 'wave' && (!m.to || m.to.length === 0 || m.to.includes(watcher))) return 'wave'
    if (m.from === watcher && m.kind === 'rod') return 'zapped'
    if (m.from === watcher && m.kind === 'double') return 'sign'
    if (m.from === watcher && (m.kind === 'bolt' || isChaseKind(m.kind)) && p.phase === 'warn') return 'point'
    if (m.kind === 'storm' && p.phase === 'gather' && (m.crowd ?? []).includes(watcher)) return 'point'
    if (m.from === watcher && (m.kind === 'headwind' || m.kind === 'umbrella') && (p.phase === 'warn' || p.phase === 'open' || p.phase === 'flip' || (p.phase === 'effort' && p.t < 2))) return 'blow'
    if (m.from === watcher && m.kind === 'tailwind' && p.t < 2.5) return 'blow'
    if (m.from === watcher && (m.kind === 'fail' || m.kind === 'caught')) return 'cheer'
  }
  return null
}

/**
 * How lit a watcher's cloud is, 0 to 1: their dare's warning (and a double dare they're offering), so the rider sees who
 * it's from before anything happens. Held steady, never pulsing; under Reduce Motion simply on.
 */
export function cloudLit(list: readonly Moment[], watcher: string, now: number, still = false): number {
  let lit = 0
  for (const m of list) {
    if (m.from !== watcher) continue
    const p = phaseAt(m, now)
    if (!p) continue
    if (m.kind === 'double') lit = 1
    else if ((isDareMoment(m.kind) || isChaseKind(m.kind)) && p.phase === 'warn') lit = Math.max(lit, still ? 1 : Math.min(1, p.t / 0.3))
  }
  return lit
}

// The dares on the road --------------------------------------------------------------------------------------------------

/**
 * One small white flash, 0 to 1, at a strike (a bolt's, a storm's, the one a lightning rod sends back): only in the first
 * FLASH_MS of each, so never more than one a strike and never faster than a strike comes (they're seconds apart). Never
 * under Reduce Motion, where a bolt is a still symbol. Drawers keep it small: a burst at the strike, never the screen.
 */
export function flashNow(list: readonly Moment[], now: number, still = false): number {
  if (still) return 0
  let f = 0
  for (const m of list) {
    const p = phaseAt(m, now)
    if (!p) continue
    if ((m.kind === 'bolt' || m.kind === 'rod') && p.phase === 'strike' && p.t * 1000 < FLASH_MS) f = Math.max(f, 1 - (p.t * 1000) / FLASH_MS)
  }
  const s = stormStrike(list, now)
  if (s && s.e < FLASH_MS) f = Math.max(f, 1 - s.e / FLASH_MS)
  return f
}

/**
 * The storm now: how dark and wet the sky is (0 to 1; still under Reduce Motion), and the bolt landing, if one is (which
 * of the three, and `e` ms since it struck, while it's within a strike's length).
 */
export function stormNow(list: readonly Moment[], now: number, still = false): { amount: number; from: Moment; strike: { index: number; e: number } | null } | null {
  const st = playing(list, 'storm', now)
  if (!st) return null
  const amount = still ? 1 : st.p.phase === 'gather' ? st.p.u : Math.min(1, (momentMs('storm') - (now - st.m.at)) / 1500)
  return { amount, from: st.m, strike: stormStrike(list, now) }
}

/** The storm's bolt landing now: which (0 to 2) and ms since it struck, within a strike phase's length. */
function stormStrike(list: readonly Moment[], now: number): { index: number; e: number } | null {
  const st = playing(list, 'storm', now)
  if (!st || st.p.phase !== 'hold') return null
  const strikes = st.m.strikes ?? STORM_STRIKES
  const len = PHASES.bolt[1]![1]
  for (let i = 0; i < strikes.length; i++) {
    const e = st.p.t * 1000 - strikes[i]! * 1000
    if (e >= 0 && e < len) return { index: i, e }
  }
  return null
}

/** A storm's bolt is being ridden (the ten seconds after each strike): which, and how far through, 0 to 1. */
export function stormEffort(list: readonly Moment[], now: number): { index: number; u: number } | null {
  const st = playing(list, 'storm', now)
  if (!st || st.p.phase !== 'hold') return null
  const strikes = st.m.strikes ?? STORM_STRIKES
  for (let i = 0; i < strikes.length; i++) {
    const e = st.p.t - strikes[i]!
    if (e >= 0 && e < 10) return { index: i, u: e / 10 }
  }
  return null
}

/** Electric arcs crawling over the bike and blue wheels throwing sparks: a bolt's effort, or a storm bolt's, 0 to 1 (1 under Reduce Motion). */
export function arcsNow(list: readonly Moment[], now: number, still = false): number {
  const b = playing(list, 'bolt', now)
  if (b && b.p.phase === 'effort') return still ? 1 : Math.min(1, b.p.t / 0.4)
  if (stormEffort(list, now)) return 1
  return 0
}

/**
 * The wind on the rider's road, for streaks, leaves, bent trees and grass and flapping jerseys: `push` −1 a headwind
 * into the rider's face, +1 a tailwind behind; `amount` 0 to 1, rising in a headwind's warning and an umbrella's gust,
 * full while it blows, dying in its pass or fail. Under Reduce Motion it steps in whole: the drawers hold the streaks
 * still and the trees bent.
 */
export function windNow(list: readonly Moment[], now: number, still = false): { push: number; amount: number } | null {
  const tail = playing(list, 'tailwind', now)
  if (tail) return { push: 1, amount: still ? 1 : Math.min(1, tail.p.t / 1.2, (momentMs('tailwind') - (now - tail.m.at)) / 1500) }
  const head = playing(list, 'headwind', now)
  if (head) return { push: -1, amount: still ? 1 : head.p.phase === 'warn' ? 0.25 + 0.75 * head.p.u : 1 }
  const gust = playing(list, 'umbrella', now)
  if (gust) return { push: -1, amount: still ? 1 : gust.p.phase === 'hold' ? 1 - gust.p.u : 1 }
  const end = playing(list, 'pass', now) ?? playing(list, 'fail', now)
  if (end && end.m.dare === 'headwind') return { push: -1, amount: still ? 0 : 1 - end.p.u }
  return null
}

/** The surprise wall's ramp, 0 to 1: rising in the warning, standing for the climb, sinking in its pass or fail (1, then gone, under Reduce Motion). */
export function wallNow(list: readonly Moment[], now: number, still = false): number {
  const w = playing(list, 'wall', now)
  if (w) return still ? 1 : w.p.phase === 'warn' ? w.p.u : 1
  const end = playing(list, 'pass', now) ?? playing(list, 'fail', now)
  if (end && end.m.dare === 'wall') return still ? 0 : 1 - end.p.u
  return 0
}

/**
 * Sir Loin on the rack: hopping on (`hop`, u 0 to 1), riding and waving (`ride`), or hopping off in the dare's end
 * (`off`). Null when he isn't there. He's the only pink thing, and the one Sir Loin on screen (the rickshaw's rider never
 * gets the hitch, mascot/hog.ts).
 */
export function hitchNow(list: readonly Moment[], now: number): { phase: 'hop' | 'ride' | 'off'; t: number; u: number } | null {
  const h = playing(list, 'hitch', now)
  if (h && (h.p.phase === 'hop' || h.p.phase === 'ride')) return { phase: h.p.phase, t: h.p.t, u: h.p.u }
  const end = playing(list, 'pass', now) ?? playing(list, 'fail', now)
  if (end && end.m.dare === 'hitch') return end.p.u < 0.4 ? { phase: 'off', t: end.p.t, u: end.p.u / 0.4 } : null
  return null
}

/** The mosquito swarm round the head, 0 to 1 (gathering in the warning), or null; the drawers leave it behind at MOSQUITO_RPM. */
export function swarmNow(list: readonly Moment[], now: number, still = false): number | null {
  const s = playing(list, 'mosquito', now)
  if (s) return still ? 1 : s.p.phase === 'warn' ? s.p.u : 1
  const end = playing(list, 'fail', now)
  if (end && end.m.dare === 'mosquito') return 1
  return null
}

/**
 * The paparazzi's flash now, 0 to 1 (a single short pop), and which photographer (0 to 2): one every PAPARAZZI_GAP_MS
 * or more, never a strobe, and none under Reduce Motion (the photographers stand with their cameras up).
 */
export function paparazziNow(list: readonly Moment[], now: number, still = false): { on: boolean; flash: number; who: number } | null {
  const p = playing(list, 'paparazzi', now)
  if (!p) return null
  if (still || p.p.phase !== 'flash') return { on: true, flash: 0, who: 0 }
  const k = Math.floor((p.p.t * 1000) / PAPARAZZI_GAP_MS)
  const e = p.p.t * 1000 - k * PAPARAZZI_GAP_MS
  return { on: true, flash: e < FLASH_MS ? 1 - e / FLASH_MS : 0, who: k % 3 }
}

/** The collector now: trotting in, holding up "PAID `amount`" and taking the coins, trotting off. */
export function collectorNow(list: readonly Moment[], now: number): { phase: 'in' | 'collect' | 'out'; t: number; u: number; amount: number } | null {
  const c = playing(list, 'collector', now)
  return c ? { phase: c.p.phase as 'in' | 'collect' | 'out', t: c.p.t, u: c.p.u, amount: c.m.amount ?? 0 } : null
}

/** The sign the collector holds up. */
export const collectorSign = (amount: number): string => `PAID ${Math.max(0, Math.round(amount)).toLocaleString('en-US')}`
