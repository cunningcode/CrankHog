// Operation Hoarfrost as a ride: the running order (Jackson's, December 2026,
// about 2:51), the workout it rides, and every line of text put over the
// footage. Times are seconds on the workout's own clock (its timeline
// position), so a pause holds the mission too.
//
// 0:00 climb the ice wall (loops, two gusts, top out, summit hold)
// 0:52 stealth through the boar fuel depot (creep loops, then mount up, or the alarm if spotted)
// 1:32 escape on the sled (three sprints, the jump, the sunrise ridge)
// 2:32 the medal ceremony, 2:40 the reward

import type { Segment, Workout } from '../../workout/model'
import type { ClipId } from './footage'

export type SceneId = 'climb' | 'stealth' | 'escape' | 'medal' | 'reward'

export interface Scene {
  id: SceneId
  startS: number
  endS: number
  /** The lap it starts in the saved ride (the medal and the reward share one). */
  lap: string | null
}

/** Where each scene starts on the clock, s. The climb ends as the top out does (two gusts, then the top out lands on the summit). */
export const STEALTH_AT_S = 52
export const ESCAPE_AT_S = 92
export const MEDAL_AT_S = 152
export const REWARD_AT_S = 160

export const SCENES: readonly Scene[] = [
  { id: 'climb', startS: 0, endS: STEALTH_AT_S, lap: 'Climb' },
  { id: 'stealth', startS: STEALTH_AT_S, endS: ESCAPE_AT_S, lap: 'Stealth' },
  { id: 'escape', startS: ESCAPE_AT_S, endS: MEDAL_AT_S, lap: 'Escape' },
  { id: 'medal', startS: MEDAL_AT_S, endS: REWARD_AT_S, lap: 'Ceremony' },
  { id: 'reward', startS: REWARD_AT_S, endS: REWARD_AT_S + 11, lap: null },
]

export const MISSION_S = SCENES.at(-1)!.endS

/** The laps the saved ride gets, in order: one a scene (the reward is the ceremony's). */
export const LAP_LABELS: readonly string[] = SCENES.flatMap((s) => (s.lap ? [s.lap] : []))

export function sceneAt(t: number): Scene {
  return SCENES.find((s) => t < s.endS) ?? SCENES.at(-1)!
}

/** The gusts on the climb: the steeper pitches (ridden at 115 % of FTP), and when their clip should start. */
export const GUSTS: readonly { atS: number; durationS: number }[] = [
  { atS: 16, durationS: 5 },
  { atS: 37, durationS: 5 },
]

/** The escape's sprints, all out: one sprint clip each, a sled loop either side. */
export const SPRINTS: readonly { atS: number; durationS: number }[] = [
  { atS: 98, durationS: 8 },
  { atS: 112, durationS: 8 },
  { atS: 126, durationS: 8 },
]

/** The crevasse jump's take-off, and the moment it lands on the ridge. */
export const JUMP_AT_S = 140
export const LANDED_AT_S = 148

/** Shares of FTP. The climb holds 80 to 95 % (under 80 % the axe slips), the stealth stays under 60 % or the boars hear. */
export const CLIMB_FTP = { value: 0.87, low: 0.8, high: 0.95 } as const
export const GUST_FTP = 1.15
export const STEALTH_QUIET_FTP = 0.6
export const SLED_FTP = 0.65
export const EASY_FTP = 0.45

/** The workout id: a built-in that never shows in the library, so a mission ride is known by it. */
export const HOARFROST_WORKOUT_ID = 'mission-hoarfrost'

/** The ice wall's grade, and the steeper pitch a gust leaves the rider on, % (Slope: the rider's own legs set the pace). */
export const WALL_GRADE_PCT = 6
export const GUST_GRADE_PCT = 9

/** What the mission rides: Slope on the climb (the rider's own effort sets the footage's pace and the slips), ERG on the sled, the rider's own effort in the stealth and the sprints. */
export function hoarfrostWorkout(): Workout {
  const climb = (durationS: number): Segment => ({ kind: 'freeride', durationS, label: 'Climb', flatRoad: false, gradePct: WALL_GRADE_PCT })
  const gust = (durationS: number): Segment => ({ kind: 'freeride', durationS, label: 'Gust', flatRoad: false, gradePct: GUST_GRADE_PCT })
  const sled = (durationS: number): Segment => ({ kind: 'steady', durationS, label: 'Sled', power: { unit: 'ftp', value: SLED_FTP } })
  const sprint = (durationS: number): Segment => ({ kind: 'maxeffort', durationS, label: 'Sprint' })
  const segments: Segment[] = [
    climb(16),
    gust(5),
    climb(16),
    gust(5),
    climb(10),
    { kind: 'freeride', durationS: 40, label: 'Stealth', flatRoad: true },
    sled(6),
    sprint(8),
    sled(6),
    sprint(8),
    sled(6),
    sprint(8),
    sled(6),
    { kind: 'steady', durationS: 12, label: 'Jump', power: { unit: 'ftp', value: SLED_FTP } },
    { kind: 'steady', durationS: 19, label: 'Ceremony', power: { unit: 'ftp', value: EASY_FTP } },
  ]
  return {
    id: HOARFROST_WORKOUT_ID,
    name: 'Operation Hoarfrost',
    author: 'CrankHog',
    description: 'Climb the north face, slip past the depot, outrun the boars.',
    tags: ['mission'],
    sportType: 'bike',
    segments,
    source: 'builtin',
  }
}

// ---------- what goes over the footage ----------

/** A title or location card: big words, on the footage or on black between scenes. */
export interface Card {
  atS: number
  untilS: number
  lines: readonly string[]
  /** `title` is the operation's name; `place` is a time and place; `banner` is a single loud word or two. */
  style: 'title' | 'place' | 'banner'
}

/** The mission objective, shown in the corner while its scene runs. */
export interface Objective {
  fromS: number
  untilS: number
  text: string
}

/** Snowcap on the radio: shown as a subtitle and said in the rider's own coach's voice. */
export interface RadioLine {
  atS: number
  text: string
}

/** A countdown to something the rider has to do: 3, 2, 1. */
export interface Countdown {
  atS: number
  label: string
}

export const CARDS: readonly Card[] = [
  { atS: 0, untilS: 6, lines: ['OPERATION HOARFROST', '0547 hrs · Tusk Ridge, north face'], style: 'title' },
  { atS: STEALTH_AT_S - 2, untilS: STEALTH_AT_S, lines: ['Summit reached.'], style: 'banner' },
  { atS: STEALTH_AT_S, untilS: STEALTH_AT_S + 4, lines: ['2210 hrs · Boar fuel depot'], style: 'place' },
  { atS: ESCAPE_AT_S, untilS: ESCAPE_AT_S + 3, lines: ['Objective: lose them.'], style: 'place' },
  { atS: JUMP_AT_S, untilS: JUMP_AT_S + 3, lines: ['Hit the ramp.'], style: 'banner' },
  { atS: LANDED_AT_S, untilS: MEDAL_AT_S, lines: ['Mission complete.'], style: 'banner' },
  { atS: MEDAL_AT_S, untilS: REWARD_AT_S, lines: ['The Hog Medal of Honor', 'awarded to Sir Loin'], style: 'place' },
]

export const OBJECTIVES: readonly Objective[] = [
  { fromS: 0, untilS: STEALTH_AT_S - 2, text: 'Objective: reach the summit.' },
  { fromS: STEALTH_AT_S, untilS: ESCAPE_AT_S, text: 'Objective: reach the sleds. Stay quiet.' },
  { fromS: ESCAPE_AT_S, untilS: LANDED_AT_S, text: 'Objective: lose them.' },
]

export const RADIO: readonly RadioLine[] = [
  { atS: 3, text: 'Snowcap to Trotter. Steady. The ridge doesn’t care how you feel.' },
  { atS: 26, text: 'Good rhythm. Bristle’s already on the shelf above you.' },
  { atS: 42, text: 'Last pitch. Drive the axes in and haul.' },
  { atS: STEALTH_AT_S + 4, text: 'Depot’s crawling with sentries. Stay low, keep it under sixty percent.' },
  { atS: STEALTH_AT_S + 26, text: 'Sleds at your two o’clock. Go.' },
  { atS: ESCAPE_AT_S + 2, text: 'They’re mobile. Open it up when I call it.' },
  { atS: 121, text: 'Ridge is close. One more push.' },
  { atS: LANDED_AT_S, text: 'Snowcap to Trotter. That was a hog’s work. Come home.' },
]

/** Said when the axe slips, the boars hear something, or the rider is spotted (the director says which). */
export const RADIO_SLIP = 'Axe slipped. Reset and drive.'
export const RADIO_CLOSE_CALL = 'Freeze. Sentry, right in front of you.'
export const RADIO_SPOTTED = 'You’re blown. Get to the sleds now.'

export const COUNTDOWNS: readonly Countdown[] = [
  ...GUSTS.map((g) => ({ atS: g.atS, label: 'GUST INBOUND · hold it' })),
  ...SPRINTS.map((s) => ({ atS: s.atS, label: 'SPRINT' })),
]

/** How long a countdown shows before its moment, s. */
export const COUNTDOWN_S = 3

/** Every scene change fades through black, with the next scene's card on the black: out, black, then in. */
export const FADE = { outS: 1.5, blackS: 1, inS: 1.5 } as const

/** The boundaries that fade, s (the reward fades only to its card, over the medal's last frame). */
export const FADES: readonly number[] = [STEALTH_AT_S, ESCAPE_AT_S, MEDAL_AT_S]
export const REWARD_FADE_AT_S = REWARD_AT_S

/** The reward card's words. */
export const REWARD_TITLE = 'Unlocked: Hoarfrost kit'
export const REWARD_ITEMS: readonly string[] = ['Hoarfrost helmet', 'Snow camo jersey', 'Hoarfrost bibs', 'White fatbike']

/** A clip the director plays once at its moment (`atS`, the start that lines it up best) or over a window. */
export interface Beat {
  clip: ClipId
  atS: number
  /** Keep playing the clip until this time (a sprint, while more than half a clip of it is left); omitted for a clip played once. */
  untilS?: number
  /** The scene's way out: after it, the last frame holds until the scene ends. */
  last?: boolean
}
