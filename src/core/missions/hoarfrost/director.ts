// The mission's director: which clip plays next, how fast, and what the
// mission knows (the noise the rider makes in the depot, whether they were
// spotted, whether the axe slipped). Pure: the player (renderer) feeds it the
// workout clock and the rider's power every frame and tells it when a clip
// ends, and it answers with the clip to play. It only ever changes clip at a
// clip's end (every clip starts and ends on a key frame), except at a scene
// change, which the screen covers with a fade through black.
//
// The clock is the workout's: clips speed up and slow down with the rider's
// power (0.7 to 1.3 times), so the footage drifts from the clock, and each
// choice is the one that lines the next moment (a gust, a sprint, the way out
// of a scene) up best with when the workout has it.

import { clipS, type ClipId } from './footage'
import {
  CLIMB_FTP,
  GUST_FTP,
  GUSTS,
  JUMP_AT_S,
  LANDED_AT_S,
  MISSION_S,
  FADE,
  RADIO,
  RADIO_CLOSE_CALL,
  RADIO_SLIP,
  RADIO_SPOTTED,
  SCENES,
  SLED_FTP,
  SPRINTS,
  STEALTH_QUIET_FTP,
  sceneAt,
  type Beat,
  type SceneId,
} from './script'

export const MIN_RATE = 0.7
export const MAX_RATE = 1.3

/** Noise in the depot, 0 to 100: a close call at half, spotted when full. */
export const CLOSE_CALL_NOISE = 50
export const SPOTTED_NOISE = 100
/** Noise a second for each 1 % of FTP over the quiet line, and how fast it settles under it. */
const NOISE_PER_PCT = 1
const NOISE_SETTLE_PER_S = 8
/** No noise counts while the stealth fades in. */
const STEALTH_GRACE_S = 2.5

/** Under these shares of FTP, on average over a clip, the axe slips (the gust asks more). */
export const SLIP_BELOW_FTP = 0.8
export const GUST_SLIP_BELOW_FTP = 0.95

/** A sprint is paced against this share of FTP: a hard 8 s for most riders, so the sled flies at full power. */
export const SPRINT_REF_FTP = 1.5

/** How quickly the playback rate follows the power, s. */
const RATE_EASE_S = 1.5

/** How long the loud words stay up after a close call or being spotted, s. */
export const ALERT_S = 3

export interface DirectorInput {
  /** The workout's clock (its timeline position), s. */
  t: number
  /** Wall seconds since the last tick. */
  dtS: number
  powerW: number | null
  ftpW: number
  /** The ride is paused: the footage holds. */
  paused: boolean
}

export interface DirectorView {
  scene: SceneId
  /** The clip to show and its start count: a new `seq` means start `clip` from its first frame. */
  clip: ClipId
  seq: number
  /** The clip played out and its last frame holds until the scene ends. */
  holding: boolean
  /** Playback rate; 0 while paused. */
  rate: number
  /** Depot noise, 0 to 100 (stealth only). */
  noise: number
  spotted: boolean
  /** When the close call and being spotted happened (s on the clock), for their words on screen. */
  closeCallAtS: number | null
  spottedAtS: number | null
  slips: number
  /** The mission ran to its end. */
  finished: boolean
}

export type DirectorEvent = { type: 'radio'; text: string } | { type: 'scene'; scene: SceneId }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** The rate a clip plays at for this power: in step with the effort its moment asks, within 0.7 to 1.3 times. */
export function rateFor(clip: ClipId, powerW: number | null, ftpW: number): number {
  const share = { climb: CLIMB_FTP.value, slip: CLIMB_FTP.value, gust: GUST_FTP, sled: SLED_FTP, sprint: SPRINT_REF_FTP } as Partial<Record<ClipId, number>>
  const ref = share[clip]
  if (ref === undefined || powerW === null || !(ftpW > 0)) return 1
  return clamp(powerW / (ref * ftpW), MIN_RATE, MAX_RATE)
}

/** The scene's moments, in order: the gusts and the top out, the way out of the depot, the sprints and the jump, the medal. */
export function beatsOf(scene: SceneId, spotted: boolean): Beat[] {
  const end = SCENES.find((s) => s.id === scene)!.endS
  switch (scene) {
    case 'climb':
      // the top out lands on the summit two seconds before the fade, for "Summit reached."
      return [...GUSTS.map((g) => ({ clip: 'gust' as const, atS: g.atS })), { clip: 'top-out', atS: end - 2 - clipS('top-out'), last: true }]
    case 'stealth': {
      const out: ClipId = spotted ? 'alarm' : 'mount-up'
      return [{ clip: out, atS: end - clipS(out), last: true }]
    }
    case 'escape':
      return [...SPRINTS.map((s) => ({ clip: 'sprint' as const, atS: s.atS, untilS: s.atS + s.durationS })), { clip: 'jump', atS: JUMP_AT_S, last: true }]
    case 'medal':
      return [{ clip: 'medal', atS: SCENES.find((s) => s.id === 'medal')!.startS, last: true }]
    case 'reward':
      return []
  }
}

const sceneIndex = (id: SceneId): number => SCENES.findIndex((s) => s.id === id)

/** What plays between the moments. */
const FILLER: Record<SceneId, ClipId> = { climb: 'climb', stealth: 'creep', escape: 'sled', medal: 'medal', reward: 'medal' }

export class HoarfrostDirector {
  private scene: SceneId | null = null
  private clip: ClipId = 'climb'
  private seq = 0
  private holding = false
  private rate = 1
  private noise = 0
  private spotted = false
  private closeCallAtS: number | null = null
  private closeCallDue = false
  private spottedAtS: number | null = null
  private slips = 0
  private slipDue = false
  /** Power over the clip playing, for the slip rule: watt-seconds and seconds with a reading. */
  private clipWs = 0
  private clipPowerS = 0
  /** The beats of this scene already played (by index), and its last one. */
  private played = new Set<number>()
  private radioSaid = new Set<number>()
  private lastT = 0
  private ftpW = 0
  private readonly events: DirectorEvent[] = []

  /** Advances the mission to the clock's time. */
  tick(input: DirectorInput): DirectorView {
    const t = input.t
    this.ftpW = input.ftpW
    // scenes only go forward: a clock a moment behind never plays one again
    const scene = sceneAt(t).id
    if (scene !== this.scene && sceneIndex(scene) > (this.scene ? sceneIndex(this.scene) : -1)) this.enterScene(scene)
    // Snowcap's scripted lines, each once, as the clock passes them (not those long gone: a recovered ride starts mid-way)
    RADIO.forEach((r, i) => {
      if (this.radioSaid.has(i) || t < r.atS) return
      this.radioSaid.add(i)
      if (t - r.atS < 5) this.say(r.text)
    })
    const dt = input.paused ? 0 : clamp(input.dtS, 0, 1)
    if (input.powerW !== null && dt > 0) {
      this.clipWs += input.powerW * dt
      this.clipPowerS += dt
    }
    if (scene === 'stealth') this.listen(t, input.powerW, dt)
    const want = input.paused ? 0 : rateFor(this.clip, input.powerW, input.ftpW)
    if (input.paused) this.rate = 0
    else this.rate = this.rate === 0 ? want : this.rate + (want - this.rate) * Math.min(1, dt / RATE_EASE_S)
    this.lastT = t
    return this.view(t)
  }

  /** The player's clip `seq` reached its end at clock time `t`: what plays next. */
  clipEnded(seq: number, t: number = this.lastT): DirectorView {
    if (seq !== this.seq || this.holding || this.scene === null) return this.view(t)
    this.judgeClip()
    const next = this.choose(t)
    if (next === 'hold') this.holding = true
    else this.start(next)
    return this.view(t)
  }

  /** Events since the last call: Snowcap's lines and scene changes. */
  drain(): DirectorEvent[] {
    return this.events.splice(0)
  }

  private view(t: number): DirectorView {
    return {
      scene: this.scene ?? 'climb',
      clip: this.clip,
      seq: this.seq,
      holding: this.holding,
      rate: this.rate,
      noise: Math.round(this.noise),
      spotted: this.spotted,
      closeCallAtS: this.closeCallAtS,
      spottedAtS: this.spottedAtS,
      slips: this.slips,
      finished: t >= MISSION_S,
    }
  }

  private say(text: string): void {
    this.events.push({ type: 'radio', text })
  }

  private enterScene(scene: SceneId): void {
    this.scene = scene
    this.played = new Set()
    this.slipDue = false
    this.closeCallDue = false
    this.events.push({ type: 'scene', scene })
    // the reward is a card over the medal's last frame
    if (scene === 'reward') {
      this.holding = true
      return
    }
    this.holding = false
    const first = beatsOf(scene, this.spotted).findIndex((b) => b.atS <= SCENES.find((s) => s.id === scene)!.startS)
    if (first >= 0) this.played.add(first)
    this.start(first >= 0 ? beatsOf(scene, this.spotted)[first]!.clip : FILLER[scene])
  }

  private start(clip: ClipId): void {
    this.clip = clip
    this.seq++
    this.clipWs = 0
    this.clipPowerS = 0
    if (clip === 'slip') {
      this.slips++
      this.say(RADIO_SLIP)
    }
  }

  /** The slip rule, at the end of each climbing clip: too little power over it and the next swing slips. */
  private judgeClip(): void {
    if ((this.clip !== 'climb' && this.clip !== 'gust') || this.clipPowerS < 1 || !(this.ftpW > 0)) return
    const avg = this.clipWs / this.clipPowerS
    if (avg < (this.clip === 'gust' ? GUST_SLIP_BELOW_FTP : SLIP_BELOW_FTP) * this.ftpW) this.slipDue = true
  }

  /** The depot hears every watt over the quiet line; past half a sentry turns round, and full, the alarm goes. */
  private listen(t: number, powerW: number | null, dt: number): void {
    const start = SCENES.find((s) => s.id === 'stealth')!.startS
    if (this.spotted || dt === 0 || t < start + STEALTH_GRACE_S || !(this.ftpW > 0)) return
    const overPct = powerW === null ? 0 : (powerW / this.ftpW - STEALTH_QUIET_FTP) * 100
    this.noise = clamp(overPct > 0 ? this.noise + overPct * NOISE_PER_PCT * dt : this.noise - NOISE_SETTLE_PER_S * dt, 0, SPOTTED_NOISE)
    if (this.noise >= CLOSE_CALL_NOISE && this.closeCallAtS === null) {
      this.closeCallAtS = t
      this.closeCallDue = true
      this.say(RADIO_CLOSE_CALL)
    }
    if (this.noise >= SPOTTED_NOISE) {
      this.spotted = true
      this.spottedAtS = t
      this.closeCallDue = false
      this.say(RADIO_SPOTTED)
    }
  }

  /** The next clip at clock time `t`, or 'hold' once the scene's way out has played. */
  private choose(t: number): ClipId | 'hold' {
    const scene = this.scene!
    const sceneEnd = SCENES.find((s) => s.id === scene)!.endS
    const beats = beatsOf(scene, this.spotted)
    const lastIndex = beats.findIndex((b) => b.last)
    if (lastIndex >= 0 && this.played.has(lastIndex)) return 'hold'
    if (scene === 'reward') return 'hold'
    const r = Math.max(MIN_RATE, this.rate || 1)
    const filler = FILLER[scene]
    const fillerS = clipS(filler) / r
    // inside a window (a sprint): keep at it while more than half a clip of it is left
    for (const [i, b] of beats.entries()) {
      if (b.untilS === undefined || t < b.atS - 0.5 || t >= b.untilS) continue
      if (b.untilS - t > clipS(b.clip) / r / 2) return b.clip
      this.played.add(i)
    }
    // the next moment: now, or after one more of the filler, whichever lines it up better
    const nextIndex = beats.findIndex((b, i) => !this.played.has(i) && (b.untilS === undefined || t < b.untilS))
    if (nextIndex >= 0) {
      const b = beats[nextIndex]!
      // a way out may run under the black of the fade, never past it
      const noRoom = b.last === true && t + fillerS + clipS(b.clip) / r > sceneEnd + FADE.blackS
      if (noRoom || Math.abs(b.atS - t) <= Math.abs(b.atS - (t + fillerS))) {
        if (b.untilS === undefined) this.played.add(nextIndex)
        return b.clip
      }
    }
    if (this.slipDue && scene === 'climb') {
      this.slipDue = false
      return 'slip'
    }
    if (this.closeCallDue && scene === 'stealth') {
      this.closeCallDue = false
      return 'close-call'
    }
    return filler
  }
}

/** Whether a finished mission ride counts as done: it rode the workout to its end (the ridge is where it's won). */
export function missionComplete(positionS: number | null | undefined, planFinished: boolean): boolean {
  return planFinished || (positionS ?? 0) >= LANDED_AT_S
}
