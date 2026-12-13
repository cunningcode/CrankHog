// The coach in the Home velodrome's infield, standing, alive: the avatar's
// own idle underneath (animate.ts AvatarClock: breathing, blinking, glances,
// weight shifts, a look at the watch), a stance of their own between lines
// (hands on hips, arms folded), eyes on whoever is coming round, and now and
// then a slow pace up or down the infield. When they talk, they shout: a
// gesture for the line (hands cupped round the mouth, the megaphone, a point
// at the track, a fist pump, a clap, a beckon, the "keep it rolling" roll),
// the mouth going with each word as the bubble writes it out, a nod on the
// stressed ones.
//
// They roam the whole infield: a walk to somewhere else every few seconds,
// across it and up and down it, a stop, a look round, off again, shouting
// on the move as often as not.
//
// Everything comes from the time and a seed, so it's the same every run.
import { AvatarClock, type ArmPose, type Pose } from './animate'
import { Art } from './art'
import { drawRide, rideGlides, rideLift } from './coach-rides'
import type { CoachRide } from '../hogbucks/coach-shop'
import type { CoachFace } from './coaches'
import { AVATAR_H, AVATAR_W, drawFigure, drawFigureLayers, drawShadow, FIGURE_CX, FIGURE_GROUND, SPRING_H, type Bobble } from './figure'
import { hex } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import { NO_EXTRAS, type Look } from '../wardrobe'

export type Gesture = 'cup' | 'megaphone' | 'point' | 'pump' | 'clap' | 'beckon' | 'roll'
export const GESTURES: readonly Gesture[] = ['cup', 'megaphone', 'point', 'pump', 'clap', 'beckon', 'roll']

/** How they stand between lines. */
export type Stance = 'hips' | 'fold' | 'down'

interface Word {
  at: number
  until: number
  /** Syllables, each an open mouth then shut. */
  beats: number
  /** Said harder: a nod, up on the toes. */
  stress: boolean
  /** The bubble shows up to here (characters of the line). */
  end: number
}

interface Talk {
  at: number
  /** The last word's end; the gesture holds a moment after it. */
  done: number
  until: number
  gesture: Gesture
  /** The arm that does the one-handed gestures, and where a point points: the side of the screen. */
  side: -1 | 1
  words: Word[]
}

/** How long the gesture holds after the last word. */
const HOLD_MS = 700

/** A line, word by word: a longer word takes longer, and a comma or a full stop is a breath. */
export function timeWords(text: string, at: number): { words: Word[]; done: number } {
  const words: Word[] = []
  let t = at
  const re = /\S+/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const w = m[0]
    const letters = w.replace(/[^\p{L}\p{N}]/gu, '').length
    const ms = Math.min(620, 150 + letters * 42)
    const stress = /[!?]$/.test(w) || (letters > 1 && w === w.toUpperCase() && /\p{L}/u.test(w))
    words.push({
      at: t,
      until: t + ms,
      beats: Math.max(1, Math.round(letters / 3)),
      stress,
      end: m.index + w.length,
    })
    t += ms + (/[.!?…]$/.test(w) ? 320 : /[,;:—-]$/.test(w) ? 200 : 40)
  }
  return { words, done: t }
}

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

/** A spot on the infield: across it, -1 .. 1 (0 the middle), and up it, 0 the back (the top of the screen) .. 1 the front. */
export interface Spot {
  x: number
  y: number
}

/** How far a walk is: the infield is much wider than it is deep, so a step up it counts for less. */
const DEPTH = 0.3
/** Walking pace, ms per unit across the infield. */
const MS_PER_UNIT = 2600

export interface CoachMoment {
  pose: Pose
  /** Across the infield, -1 .. 1 (0 the middle). */
  x: number
  /** Up the infield, 0 the back .. 1 the front. */
  y: number
  /** The gesture being made, while they talk. */
  gesture: Gesture | null
  /** Mouth open on a shout: the lines come off them. */
  shouting: boolean
  /** How much of the line the bubble shows (characters); the whole line once they're done. */
  shown: number
}

export class CoachClock {
  readonly body: AvatarClock
  private rnd: () => number
  private talk: Talk | null = null
  private lastGesture: Gesture | null = null
  private stance: Stance = 'hips'
  private nextStance: number
  private spot: Spot = { x: 0, y: 0.6 }
  private walk: { from: Spot; to: Spot; at: number; until: number } | null = null
  private nextWalk: number
  private roam: boolean

  /** `roam: false` keeps them on the spot, in the stance they're given (a picture of one move). */
  constructor(seed = 1, start = 0, o: { roam?: boolean } = {}) {
    this.roam = o.roam ?? true
    this.body = new AvatarClock(seed, start)
    this.body.setMood(0.7)
    this.rnd = random(seed * 7 + 3)
    this.nextStance = start + 7000 + this.rnd() * 6000
    this.nextWalk = start + 1200 + this.rnd() * 1500
  }

  /** Says `text` from `now`; the gesture is picked (never the same twice running) unless given. Returns how long it takes. */
  say(text: string, now: number, o: { gesture?: Gesture; side?: -1 | 1 } = {}): number {
    const pool = GESTURES.filter((g) => g !== this.lastGesture)
    const gesture = o.gesture ?? pool[Math.floor(this.rnd() * pool.length)]!
    this.lastGesture = gesture
    const { words, done } = timeWords(text, now)
    const side = o.side ?? (this.rnd() < 0.5 ? -1 : 1)
    this.talk = { at: now, done, until: done + HOLD_MS, gesture, side, words }
    // a coach shouts on the move: a walk going on carries on
    return done - now
  }

  setStance(stance: Stance): void {
    this.stance = stance
  }

  talking(now: number): boolean {
    return !!this.talk && now < this.talk.until
  }

  /** Where they are and how they stand at `now`. `still` (Reduce Motion) holds them still; `lookAt` is the side of the screen to watch. */
  at(now: number, o: { still?: boolean; lookAt?: -1 | 0 | 1; textLength?: number } = {}): CoachMoment {
    const talk = this.talk && now < this.talk.until ? this.talk : null
    if (o.still) {
      const pose = this.body.pose(now, true)
      pose.spin = 0
      pose.armL = pose.armR = 'hip'
      return {
        pose,
        ...this.spot,
        gesture: null,
        shouting: false,
        shown: o.textLength ?? Infinity,
      }
    }
    this.schedule(now, !!talk)
    const pose = this.body.pose(now)
    // no coach wears a propeller hat: a turning one would have every frame drawn again for nothing
    pose.spin = 0
    // the stance between lines, unless a fidget has a hand busy
    const busy = pose.armR !== 'down'
    const stanceArm: ArmPose = this.stance === 'hips' ? 'hip' : this.stance === 'fold' ? 'fold' : 'down'
    pose.armL = busy && stanceArm === 'fold' ? 'hip' : stanceArm
    if (!busy) pose.armR = stanceArm
    // eyes on the track
    if (pose.look === 0 && !pose.lookDown && o.lookAt !== undefined) pose.look = o.lookAt

    let at = this.spot
    if (this.walk) {
      at = this.walkAt(now)
      const dx = this.walk.to.x - this.walk.from.x
      const dy = (this.walk.to.y - this.walk.from.y) * DEPTH
      const dir = dx > 0 ? 1 : -1
      // a step every 220 ms, the foot on the side they're going first; looking where they're going, or at the
      // ground on a walk up or down the infield
      const k = Math.floor((now - this.walk.at) / 220)
      pose.step = (k % 2 === 0 ? dir : -dir) as -1 | 1
      pose.breath = 0
      const across = Math.abs(dx) > Math.abs(dy) * 1.5
      pose.look = across ? (dir as -1 | 1) : 0
      pose.lookDown = !across && dy > 0
      if (this.stance === 'fold') pose.armL = pose.armR = 'down'
      if (now >= this.walk.until) {
        this.spot = this.walk.to
        this.walk = null
        pose.step = 0
        // a stop, a look round, then off again
        this.nextWalk = now + 1000 + this.rnd() * 2800
      }
    }
    if (!talk) return { pose, ...at, gesture: null, shouting: false, shown: Infinity }
    return this.talkPose(pose, talk, now, at)
  }

  private walkAt(now: number): Spot {
    const w = this.walk!
    const u = Math.min(1, Math.max(0, (now - w.at) / (w.until - w.at)))
    // easing in and out of a walk would look like gliding; at a pixel figure's size, a steady pace reads as walking
    return {
      x: w.from.x + (w.to.x - w.from.x) * u,
      y: w.from.y + (w.to.y - w.from.y) * u,
    }
  }

  /** Somewhere else on the infield, a good way off: never just a shuffle on the spot. */
  private pickSpot(): Spot {
    const r = this.rnd
    let best: Spot = { x: r() * 2 - 1, y: r() }
    for (let i = 0; i < 4 && dist(best, this.spot) < 0.6; i++) best = { x: r() * 2 - 1, y: r() }
    return best
  }

  /** A new stance now and then (never mid-line), and a walk to somewhere else on the infield. */
  private schedule(now: number, talking: boolean): void {
    const r = this.rnd
    if (!this.roam) return
    if (now >= this.nextStance) {
      if (!talking) {
        const pool = (['hips', 'fold', 'down', 'hips'] as const).filter((s) => s !== this.stance)
        this.stance = pool[Math.floor(r() * pool.length)]!
      }
      this.nextStance = now + 8000 + r() * 8000
    }
    if (now >= this.nextWalk && !this.walk) {
      const to = this.pickSpot()
      this.walk = {
        from: this.spot,
        to,
        at: now,
        until: now + Math.max(700, dist(this.spot, to) * MS_PER_UNIT),
      }
      // pushed on when the walk ends
      this.nextWalk = Infinity
    }
  }

  private talkPose(pose: Pose, talk: Talk, now: number, at: Spot): CoachMoment {
    const t = now - talk.at
    const word = talk.words.find((w) => now >= w.at && now < w.until) ?? null
    const said = talk.words.filter((w) => now >= w.at)
    const shown = now >= talk.done ? Infinity : (said[said.length - 1]?.end ?? 0)
    // the mouth: open on each syllable, shut between them and between words
    let open = false
    if (word) {
      const u = ((now - word.at) / (word.until - word.at)) * word.beats
      open = u % 1 < 0.62
      // a nod into a stressed word, up on the toes for it
      if (word.stress) {
        pose.slump = now - word.at < 110
        pose.lift = now - word.at < 260 ? 1 : 0
      } else pose.slump = now - word.at < 70
    }
    pose.mouth = open ? 'shout' : now >= talk.done ? 'grin' : pose.mouth
    pose.eyes = pose.eyes === 'closed' && word?.stress ? 'open' : pose.eyes
    // facing you to say it, walking or not
    pose.look = 0
    pose.lookDown = false
    const s = talk.side
    const one = (a: ArmPose, other: ArmPose) => {
      if (s < 0) {
        pose.armL = a
        pose.armR = other
      } else {
        pose.armR = a
        pose.armL = other
      }
    }
    // the gesture comes up over the first fifth of a second
    const up = t < 180
    const n = said.length
    switch (talk.gesture) {
      case 'cup':
        pose.armL = pose.armR = up ? 'chin' : 'cup'
        break
      case 'megaphone':
        one(up ? 'chin' : 'megaphone', 'hip')
        break
      case 'point': {
        // jab at the track on each word
        const jab = !!word && now - word.at < 130
        one(up ? 'jab' : jab ? 'jab' : 'point', 'cup')
        pose.look = s
        break
      }
      case 'pump':
        one(up ? 'pumpLow' : n % 2 === 1 && word ? 'pump' : 'pumpLow', 'hip')
        if (now >= talk.done) one('pump', 'hip')
        break
      case 'clap': {
        const k = Math.floor(t / 170) % 2
        pose.armL = pose.armR = now >= talk.done ? 'clap' : k === 0 ? 'clap' : 'clapOpen'
        break
      }
      case 'beckon': {
        const k = Math.floor(t / 240) % 2
        one(k === 0 ? 'beckon' : 'beckonIn', 'cup')
        break
      }
      case 'roll': {
        const k = Math.floor(t / 130) % 2
        pose.armL = k === 0 ? 'roll1' : 'roll2'
        pose.armR = k === 0 ? 'roll2' : 'roll1'
        break
      }
    }
    return {
      pose,
      ...at,
      gesture: talk.gesture,
      shouting: open && (talk.gesture === 'cup' || talk.gesture === 'megaphone' || talk.gesture === 'point' || talk.gesture === 'beckon'),
      shown,
    }
  }
}

function dist(a: Spot, b: Spot): number {
  return Math.hypot(a.x - b.x, (a.y - b.y) * DEPTH)
}

/** The standing coach's picture: wide enough for a megaphone and the shout coming off it. */
export const COACH_SCENE = { w: 76, h: 86, feet: 83 } as const

/**
 * The coach standing on the infield in a moment: their shadow, the figure, and on a shout the lines coming off the
 * cupped hands or out of the megaphone.
 */
export function drawCoachScene(look: Look, face: CoachFace, m: CoachMoment, now: number, ride: CoachRide | null = null): Art {
  const p = rideGlides(ride) && m.pose.step ? { ...m.pose, step: 0 as const } : m.pose
  const full = new Art(AVATAR_W, AVATAR_H)
  drawShadow(full, p.lift, FIGURE_GROUND)
  // on a ride (the Hogbucks shop's, coach-rides.ts): up on the Segway's deck, down in the golf cart's seat
  const g = FIGURE_GROUND - p.lift - rideLift(ride)
  if (ride) full.paste(drawRide(ride, 'back', AVATAR_W, AVATAR_H, FIGURE_CX, FIGURE_GROUND, true))
  full.paste(drawFigure(look, p, g, { face }))
  if (ride) full.paste(drawRide(ride, 'front', AVATAR_W, AVATAR_H, FIGURE_CX, FIGURE_GROUND, true))
  if (m.shouting) {
    const hy = g - 60 - p.breath + (p.slump ? 1 : 0)
    shoutLines(full, m, now, hy + 7, 9, 17)
  }
  return crop(full)
}

function crop(full: Art): Art {
  const W = COACH_SCENE.w
  const H = COACH_SCENE.h
  const ox = FIGURE_CX - W / 2
  const oy = FIGURE_GROUND + 3 - H
  const art = new Art(W, H)
  for (let y = 0; y < H; y++) art.px.set(full.px.subarray((oy + y) * full.w + ox, (oy + y) * full.w + ox + W), y * W)
  return art
}

// ---------- the photo coaches (the real people, the goose, the chimp): a bobblehead on a pixel suit ----------

/** How the photo head sits: its size in art px, and where its mouth is (the jaw's top), as shares of the picture. */
export const BOBBLE_HEAD = { size: 36, mouth: 0.74, mouthHalf: 0.17 } as const

/** The suit a photo coach stands in: navy, white cartoon gloves, the tie their caricature wears. */
export function bobbleLook(): Look {
  const suit = '#22304f'
  return {
    helmet: { shape: 'road', shell: suit, trim: suit },
    jersey: { pattern: 'plain', base: suit, trim: [] },
    pants: { pattern: 'tights', base: suit, trim: suit, socks: suit },
    bike: { frame: 'road', colour: suit, trim: suit, wheels: 'spoked' },
    eyewear: { shape: 'none', frame: suit, lens: suit },
    ...NO_EXTRAS,
    body: { sex: 'male', skin: '#d9a066', hair: '#1d1a18' },
  }
}

export function bobbleFor(tie?: { colour: string; length: number }): Bobble {
  const H = BOBBLE_HEAD
  return {
    hands: '#f6f6f2',
    tie,
    mouthO: 46 + SPRING_H + Math.round(H.size * (1 - H.mouth)),
    mouthHalf: Math.round(H.size * H.mouthHalf),
  }
}

export interface BobbleScene {
  /** Shadow and body, the spring on the collar; the photo head goes over it. */
  body: Art
  /** The arms and anything they hold, and the shout, over the head. */
  arms: Art
  /** Where the chin sits (the spring's top), in the picture's px: the head turns round it. */
  chin: { x: number; y: number }
  /** How open the jaw is, 0 .. 1. */
  jaw: number
}

/** A photo coach in a moment, in two layers with their photo head to go between. */
export function drawBobbleScene(look: Look, bobble: Bobble, m: CoachMoment, now: number, ride: CoachRide | null = null): BobbleScene {
  const p = rideGlides(ride) && m.pose.step ? { ...m.pose, step: 0 as const } : m.pose
  const full = new Art(AVATAR_W, AVATAR_H)
  drawShadow(full, p.lift, FIGURE_GROUND)
  const g = FIGURE_GROUND - p.lift - rideLift(ride)
  const { body, arms } = drawFigureLayers(look, p, g, { bobble })
  full.paste(body)
  // a ride's front goes over the body and under the photo head (no canopy: the head stands too tall for one)
  if (ride) full.paste(drawRide(ride, 'front', AVATAR_W, AVATAR_H, FIGURE_CX, FIGURE_GROUND, false))
  // the shout goes over the head, with the arms
  if (m.shouting) shoutLines(arms, m, now, g - bobble.mouthO - p.breath, Math.round(BOBBLE_HEAD.size / 2) + 2, bobble.mouthHalf + 14)
  const W = COACH_SCENE.w
  const H = COACH_SCENE.h
  const chin = {
    x: FIGURE_CX + p.sway - (FIGURE_CX - W / 2),
    y: g - p.breath - 46 - SPRING_H - (FIGURE_GROUND + 3 - H),
  }
  return {
    body: crop(full),
    arms: crop(arms),
    chin,
    jaw: p.mouth === 'shout' ? 1 : p.mouth === 'open' ? 0.5 : 0,
  }
}

/** Short strokes flying off the mouth, flickering out of step so they read as noise: `reach` past the cheeks, `bell` out to a megaphone's end. */
function shoutLines(art: Art, m: CoachMoment, now: number, my: number, reach: number, bell: number): void {
  const c = hex(BRAND.board)
  const p = m.pose
  const hx = FIGURE_CX + p.sway
  const k = Math.floor(now / 120) % 2
  const sides: (-1 | 1)[] = m.gesture === 'megaphone' ? [p.armL === 'megaphone' ? -1 : 1] : [-1, 1]
  for (const s of sides) {
    const x0 = m.gesture === 'megaphone' ? hx + s * bell : hx + s * reach
    const y0 = m.gesture === 'megaphone' ? my : my - 3
    const d = k
    if (m.gesture === 'megaphone') {
      // three strokes fanning out of the bell
      art.line(x0 + s * d, y0 - 4, x0 + s * (d + 3), y0 - 6, c)
      art.line(x0 + s * (d + 1), y0, x0 + s * (d + 4), y0, c)
      art.line(x0 + s * d, y0 + 4, x0 + s * (d + 3), y0 + 6, c)
    } else {
      // two strokes up and out past the cheeks
      art.line(x0 + s * (3 + d), y0 - 2, x0 + s * (6 + d), y0 - 5, c)
      art.line(x0 + s * (4 + d), y0 + 2, x0 + s * (7 + d), y0 + 1, c)
    }
  }
}

/**
 * A bobblehead's head on its spring: it wobbles when they step, nods into a stressed word, leans a little toward
 * where they look, and settles. Degrees of turn round the chin, and px down.
 */
export class BobbleSpring {
  private angle = 0
  private speed = 0
  private last: number | null = null
  private lastStep: -1 | 0 | 1 = 0
  private lastNod = false
  private kicks = 0

  at(now: number, m: CoachMoment, still = false): { rot: number; drop: number } {
    const p = m.pose
    if (still) return { rot: 0, drop: 0 }
    const dt = this.last === null ? 0 : Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const step = p.step ?? 0
    if (step !== 0 && step !== this.lastStep) this.speed += step * 55
    this.lastStep = step
    if (p.slump && !this.lastNod) this.speed += (this.kicks++ % 2 ? 1 : -1) * 70
    this.lastNod = p.slump
    // a stiff spring, damped: a kick wobbles three or four times and settles in about a second
    const target = p.look * 5
    this.speed += (-140 * (this.angle - target) - 5 * this.speed) * dt
    this.angle += this.speed * dt
    return {
      rot: Math.max(-18, Math.min(18, this.angle)),
      drop: p.slump ? 1 : 0,
    }
  }
}
