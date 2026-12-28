// What the avatar is doing at any moment, as a pose the pixel figure draws:
// alive like a Mii while it stands there (breathing, blinking, glancing
// about, shifting its weight, now and then a fidget), and an emote when one
// is asked for. Mood (0 worn out .. 1 fresh, from the rider's form) sets the
// pace: a tired rider breathes slowly, slumps and yawns; a fresh one bounces.
// Everything comes from the time and a seed, so it's the same every run.
import type { Slot } from '../wardrobe'

export type Emote = 'wave' | 'jump' | 'flex' | 'cheer' | 'spin' | 'stretch' | 'yawn' | 'dab' | 'salute' | 'moonwalk' | 'finger-guns'
export const EMOTES: readonly Emote[] = ['wave', 'jump', 'flex', 'cheer', 'spin', 'stretch', 'yawn', 'dab', 'salute', 'moonwalk', 'finger-guns']

/** Where the picture closes in, on the Wardrobe: the part being changed, or the whole fit. `back`: the torso, from behind. */
export type AvatarFocus = 'all' | 'head' | 'hat' | 'eyes' | 'torso' | 'back' | 'legs' | 'bike'

/**
 * What the Wardrobe's tabs close in on. The avatar wears the minutes ladder's hats, faces and backs (a back turned round
 * to show it); its bike bits, wheels, pets, trails and auras are on the road under it, so those show the whole fit.
 */
export const SLOT_FOCUS: Record<'you' | Slot, AvatarFocus> = {
  you: 'all',
  helmet: 'head',
  eyewear: 'eyes',
  jersey: 'torso',
  pants: 'legs',
  bike: 'bike',
  hat: 'hat',
  face: 'eyes',
  back: 'back',
  bits: 'all',
  wheels: 'all',
  trail: 'all',
  pet: 'all',
  aura: 'all',
}

/** What a click on the avatar can set off (a mouse over it waves instead). */
export const TRICKS: readonly Emote[] = ['jump', 'flex', 'cheer', 'spin']

/** The moves that throw the whole body about, left out under Reduce Motion. */
export const BIG_MOVES: readonly Emote[] = ['jump', 'spin']

/**
 * The trick for a click: any of TRICKS but the one just done, picked by `r` (0..1). With no mouse to hover (a phone),
 * a tap can wave too; under Reduce Motion there's no jumping or spinning.
 */
export function pickTrick(last: Emote | null, r: number, o: { canHover?: boolean; reduced?: boolean } = {}): Emote {
  const all = o.canHover === false ? (['wave', ...TRICKS] as Emote[]) : [...TRICKS]
  const allowed = all.filter((e) => !(o.reduced && BIG_MOVES.includes(e)))
  const pool = allowed.length > 1 ? allowed.filter((e) => e !== last) : allowed
  return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))]!
}

/** Where a hand is, with the elbow, for one arm (core/avatar/figure.ts has the shapes). */
export type ArmPose =
  | 'down'
  | 'rest'
  | 'walk'
  | 'hip'
  | 'wave1'
  | 'wave2'
  | 'up'
  | 'flex'
  | 'watch'
  | 'chin'
  | 'mouth'
  | 'stretch'
  // a coach's hand signals (coach-talk.ts)
  | 'cup'
  | 'megaphone'
  | 'point'
  | 'jab'
  | 'pump'
  | 'pumpLow'
  | 'clap'
  | 'clapOpen'
  | 'beckon'
  | 'beckonIn'
  | 'roll1'
  | 'roll2'
  | 'fold'
  // the Hogbucks shop's wave styles (core/hogbucks/flair.ts): a dab's arm up and out and its arm across the face, a salute
  | 'dabUp'
  | 'dabFace'
  | 'salute'
  | 'gun'
  | 'gunUp'

export interface Pose {
  /** The whole figure lifted off the ground, art px (a jump). */
  lift: number
  /** The upper body raised a pixel by a breath in. */
  breath: number
  /** Weight on one foot: the upper body a pixel to that side. */
  sway: -1 | 0 | 1
  /** The face turned a pixel toward the left or right of the screen; down looks at the ground. */
  look: -1 | 0 | 1
  lookDown: boolean
  eyes: 'open' | 'closed' | 'half'
  mouth: 'smile' | 'grin' | 'open' | 'yawn' | 'flat' | 'shout'
  /** The arm on the left of the screen (beside the bike) and the right. */
  armL: ArmPose
  armR: ArmPose
  /** Across the figure, for turning round: 1 facing out, 0 side on, -1 its back. */
  turn: number
  /** The head down a pixel (tired). */
  slump: boolean
  /** The ponytail's swing, px. */
  swing: number
  /** A propeller's quarter turn, 0..3. */
  spin: number
  /** A foot up off the ground mid-step (a coach roaming the infield): the leg on that side of the screen. */
  step?: -1 | 0 | 1
  /** The whole figure slid across, art px (a moonwalk), toward the right of the screen. */
  slide?: number
}

export const EMOTE_MS: Record<Emote, number> = {
  wave: 2000,
  jump: 950,
  flex: 1700,
  cheer: 1700,
  spin: 1100,
  stretch: 2400,
  yawn: 2200,
  dab: 1700,
  salute: 1700,
  moonwalk: 2400,
  'finger-guns': 1800,
}

type Fidget = 'watch' | 'chin' | 'look-bike' | 'hop' | 'yawn'
const FIDGET_MS: Record<Fidget, number> = { watch: 2200, chin: 1300, 'look-bike': 1600, hop: 600, yawn: 2200 }

/** A small seeded random number source (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface Event<K> {
  kind: K
  at: number
  until: number
  /** Which way, for a glance. */
  dir: -1 | 1
}

export class AvatarClock {
  private rnd: () => number
  private energy = 0.6
  private emote: Event<Emote> | null = null
  private fidget: Event<Fidget> | null = null
  private lastFidget: Fidget | null = null
  private glance: Event<'look'> | null = null
  private nextBlink: number
  private nextGlance: number
  private nextFidget: number
  private nextSway: number
  private swaySide: -1 | 0 | 1 = 0
  private blinkUntil = -1

  constructor(seed = 1, start = 0) {
    this.rnd = random(seed)
    this.nextBlink = start + 1200 + this.rnd() * 2000
    this.nextGlance = start + 2500 + this.rnd() * 3000
    this.nextFidget = start + 6000 + this.rnd() * 5000
    this.nextSway = start + 3000 + this.rnd() * 3000
  }

  /** 0 worn out .. 1 fresh. */
  setMood(energy: number): void {
    this.energy = Math.max(0, Math.min(1, energy))
  }

  get mood(): number {
    return this.energy
  }

  play(emote: Emote, now: number): void {
    this.emote = { kind: emote, at: now, until: now + EMOTE_MS[emote], dir: 1 }
    this.fidget = null
  }

  /** The emote playing at `now`, if any. */
  playing(now: number): Emote | null {
    return this.emote && now < this.emote.until ? this.emote.kind : null
  }

  /** The pose at `now`; `still` (Reduce Motion) holds the idle still, and only an emote asked for moves it. */
  pose(now: number, still = false): Pose {
    if (still) {
      const m = this.emote && now < this.emote.until ? this.emote : null
      const p = this.base(now, 0, 'open')
      // the ponytail hangs and the propeller rests, unless something asked for is playing
      if (!m) return { ...p, swing: 0, spin: 0 }
      this.emotePose(p, m, now, true)
      return p
    }
    this.schedule(now)
    const e = this.energy
    const period = 3200 + (1 - e) * 1600
    const breath = Math.sin((now / period) * Math.PI * 2) > 0.25 ? 1 : 0
    const pose = this.base(now, breath, now < this.blinkUntil ? 'closed' : e < 0.3 ? 'half' : 'open')
    if (this.glance && now < this.glance.until) pose.look = this.glance.dir
    const f = this.fidget && now < this.fidget.until ? this.fidget : null
    if (f) this.fidgetPose(pose, f, now)
    const m = this.emote && now < this.emote.until ? this.emote : null
    if (m) this.emotePose(pose, m, now)
    return pose
  }

  /** Standing at ease, breathing as given, before anything else happens. */
  private base(now: number, breath: number, eyes: Pose['eyes']): Pose {
    const e = this.energy
    return {
      lift: 0,
      breath,
      sway: this.swaySide,
      look: 0,
      lookDown: false,
      eyes,
      mouth: e > 0.75 ? 'grin' : e < 0.3 ? 'flat' : 'smile',
      armL: 'rest',
      armR: 'down',
      turn: 1,
      slump: e < 0.3,
      swing: Math.round(Math.sin((now / 1400) * Math.PI * 2) * (this.swaySide === 0 ? 0.6 : 1.2)),
      spin: Math.floor(now / 90) % 4,
    }
  }

  /** Blinks, glances, weight shifts and fidgets, each due at its own time. */
  private schedule(now: number): void {
    const r = this.rnd
    if (now >= this.nextBlink) {
      this.blinkUntil = now + 140
      // now and then a double blink
      this.nextBlink = now + (r() < 0.18 ? 260 : 2400 + r() * 3200)
    }
    if (now >= this.nextGlance) {
      this.glance = { kind: 'look', at: now, until: now + 900 + r() * 900, dir: r() < 0.5 ? -1 : 1 }
      this.nextGlance = now + 3500 + r() * 5000
    }
    if (now >= this.nextSway) {
      this.swaySide = this.swaySide === 0 ? (r() < 0.5 ? -1 : 1) : r() < 0.5 ? 0 : (-this.swaySide as -1 | 1)
      this.nextSway = now + 4000 + r() * 4000
    }
    if (now >= this.nextFidget) {
      if (!this.emote || now >= this.emote.until) {
        const e = this.energy
        const all: Fidget[] = ['watch', 'chin', 'look-bike', ...(e > 0.6 ? (['hop', 'hop'] as const) : []), ...(e < 0.35 ? (['yawn', 'yawn'] as const) : [])]
        // never the same one twice running
        const pool = all.filter((k) => k !== this.lastFidget)
        const kind = pool[Math.floor(r() * pool.length)]!
        this.lastFidget = kind
        this.fidget = { kind, at: now, until: now + FIDGET_MS[kind], dir: 1 }
      }
      this.nextFidget = now + 7000 + r() * 7000 + (1 - this.energy) * 4000
    }
  }

  private fidgetPose(p: Pose, f: Event<Fidget>, now: number): void {
    const u = (now - f.at) / (f.until - f.at)
    switch (f.kind) {
      case 'watch':
        // a look at the watch on the right wrist
        p.armR = 'watch'
        p.lookDown = u > 0.15 && u < 0.85
        p.look = 1
        return
      case 'chin':
        p.armR = 'chin'
        return
      case 'look-bike':
        p.look = -1
        p.lookDown = u > 0.3
        return
      case 'hop':
        p.lift = Math.round(Math.sin(u * Math.PI) * 3)
        p.mouth = 'grin'
        return
      case 'yawn':
        yawn(p, u)
        return
    }
  }

  /** The emote's pose at `now`; `still` (Reduce Motion) holds a wave style's pose rather than moving through it. */
  private emotePose(p: Pose, m: Event<Emote>, now: number, still = false): void {
    const t = now - m.at
    const u = t / (m.until - m.at)
    switch (m.kind) {
      case 'wave':
        p.armR = Math.floor(t / 220) % 2 === 0 ? 'wave1' : 'wave2'
        p.mouth = 'grin'
        p.look = 0
        return
      case 'jump': {
        // crouch, up, down, a little landing dip
        const air = u > 0.15 && u < 0.8 ? Math.sin(((u - 0.15) / 0.65) * Math.PI) : 0
        p.lift = Math.round(air * 9)
        p.armL = p.armR = air > 0.2 ? 'up' : 'down'
        p.mouth = air > 0.2 ? 'open' : 'grin'
        p.breath = u < 0.15 || u > 0.85 ? 0 : p.breath
        p.slump = u < 0.12 || u > 0.88
        return
      }
      case 'flex':
        // held, under Reduce Motion (a wave style's still)
        p.armL = p.armR = !still && (u < 0.12 || u > 0.92) ? 'hip' : 'flex'
        p.mouth = 'grin'
        p.breath = 1
        return
      case 'cheer':
        p.armL = p.armR = 'up'
        p.mouth = 'open'
        p.lift = Math.round(Math.abs(Math.sin(u * Math.PI * 3)) * 3)
        return
      case 'spin':
        p.turn = Math.cos(u * Math.PI * 2)
        p.armL = p.armR = 'down'
        p.mouth = 'grin'
        return
      case 'stretch':
        p.armL = p.armR = u < 0.15 || u > 0.85 ? 'up' : 'stretch'
        p.eyes = u > 0.2 && u < 0.8 ? 'closed' : p.eyes
        p.mouth = u > 0.25 && u < 0.7 ? 'open' : 'smile'
        p.sway = u < 0.4 ? 0 : u < 0.6 ? -1 : 1
        return
      case 'yawn':
        yawn(p, u)
        return
      // the shop's wave styles (core/hogbucks/flair.ts)
      case 'dab': {
        // down, then the dab held: one arm up and out, the other across the face, the head down into the elbow
        const held = still || (u > 0.18 && u < 0.86)
        p.armR = held ? 'dabUp' : 'down'
        p.armL = held ? 'dabFace' : 'down'
        p.lookDown = held
        p.look = held ? -1 : 0
        p.mouth = held ? 'flat' : 'grin'
        return
      }
      case 'salute':
        p.armR = still || (u > 0.12 && u < 0.84) ? 'salute' : 'down'
        p.mouth = still || u < 0.84 ? 'flat' : 'grin'
        p.breath = 1
        p.look = 0
        return
      case 'moonwalk': {
        if (still) {
          // the finish, held: leaning, a hand up
          p.sway = 1
          p.look = -1
          p.armR = 'up'
          p.mouth = 'open'
          return
        }
        // gliding back toward the left on alternate feet, leaning, then a hand up to finish
        const glide = u < 0.8 ? u / 0.8 : 1 - (u - 0.8) / 0.2
        p.slide = -Math.round(Math.sin((glide * Math.PI) / 2) * 6)
        p.step = u < 0.8 ? (Math.floor(t / 275) % 2 === 0 ? -1 : 1) : 0
        p.sway = 1
        p.look = -1
        p.armL = 'down'
        p.armR = u < 0.8 ? 'hip' : 'up'
        p.mouth = u < 0.8 ? 'smile' : 'open'
        return
      }
      case 'finger-guns': {
        // both hands out, pointing, each giving a little kick in turn
        const kick = still ? 0 : Math.floor(t / 300) % 2
        const out = still || (u >= 0.1 && u <= 0.9)
        p.armL = !out ? 'down' : kick === 0 ? 'gunUp' : 'gun'
        p.armR = !out ? 'down' : kick === 0 ? 'gun' : 'gunUp'
        p.mouth = 'grin'
        p.eyes = kick === 1 && out ? 'half' : p.eyes
        return
      }
    }
  }
}

function yawn(p: Pose, u: number): void {
  p.armR = u > 0.15 && u < 0.85 ? 'mouth' : 'down'
  p.mouth = u > 0.1 && u < 0.85 ? 'yawn' : 'flat'
  p.eyes = u > 0.15 && u < 0.85 ? 'closed' : 'half'
  p.breath = u > 0.1 && u < 0.6 ? 1 : 0
}

/** A rider's mood from their form (training stress balance): about 0.85 fresh, 0.5 neutral, 0.2 deep in a block. */
export function moodFromForm(tsb: number | null | undefined): number {
  if (tsb === null || tsb === undefined || !Number.isFinite(tsb)) return 0.6
  return Math.max(0.1, Math.min(0.95, 0.55 + tsb / 60))
}
