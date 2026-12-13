// Billboards on the Pixel Road: now and then a board stands back among the
// trees, the way a city screensaver hides posters in its skyline. Most are hog
// riders at a gas station, in the limelight; a few are only words, and those
// only turn up in the right place or at the right time, to be found:
//   COME AND CRANK IT  only in the canyon
//   I'D RATHER BE…     only after dark
//   THE COMPANY TRUCK  only on a weekday between nine and five
//   DON'T MIND ME…     anywhere, about one board in thirty
// Like the rest of the world, which board stands where is a pure function of
// the ride's seed, so a ride always passes the same ones.
import { BOARD_H, BOARD_W, type BoardId } from './billboard-art'
import { biomeAt, type BiomeId, type World } from './biomes'
import { OBJ_BASE } from './layout'
import { clamp, hash, mod } from './noise'
import { PX_PER_M } from './road'

/** A board may stand once in every stretch this long, m. */
export const SLOT_M = 500
/** How often a stretch has one. */
export const BOARD_CHANCE = 0.45
/** How tall the legs are under the board, art px. */
export const BOARD_LEGS = 10
/** The highest any board reaches, art px from the top (its lamps at night included). */
export const BOARD_TOP = OBJ_BASE - BOARD_LEGS - BOARD_H - 1 - 5
/** How far a board reaches either side of its centre, art px (frame and catwalk included). */
export const BOARD_REACH = BOARD_W / 2 + 3

/** How fast the tree line the boards stand in scrolls, against the road. */
export const BOARD_PARALLAX = 0.55

export const LIMELIGHT: readonly BoardId[] = ['born-to-crank', 'day-6', 'hog-wild', 'whole-hog']
export const HIDDEN: readonly BoardId[] = ['come-and-crank-it', 'rather-be', 'company-truck', 'dont-mind-me']

export interface BillboardContext {
  /** 'tame' keeps only the hog riders (the iPhone build): the boards that are only the joke stay off. */
  set: 'all' | 'tame'
  /** A weekday between nine and five where the rider is. */
  onTheClock: boolean
  /**
   * The road before recording: hog riders' boards only, one at the start and then one every PREVIEW_EVERY_M, so
   * there's always one about to smoke off the bike, even while the rider warms up and the road scrolls.
   */
  start?: boolean
  /**
   * The boards on screen in the last frame, by stretch, kept as they were: the clock or the dusk changing which board
   * stands in a stretch only shows on the next one to come into view, never as a board changing in front of you.
   */
  keep?: ReadonlyMap<number, KeptBoard>
  /**
   * Boards friends bought for this rider's road (Hogbucks, core/hogbucks/silly.ts), by id: about every other board is
   * one of theirs, taking turns. None of the joke boards' rules, and never smoked.
   */
  friends?: readonly string[]
}

/** A board kept on screen: one of the pictures, or a friend's, by its id (`friend:<id>`), whichever turn it was. */
export type KeptBoard = BoardId | `friend:${string}`
/** How often a stretch with a board has a friend's, when friends bought some. */
export const FRIEND_SHARE = 0.5

/** Where the first board stands on the road before recording, m: whole on screen at the start, at any panel width. */
export const START_BOARD_M = 32
/** And then one every this far, m: one is nearly always on screen. */
export const PREVIEW_EVERY_M = 120
/** Which board stands at the start; the rest take turns after it. */
export const START_BOARD: BoardId = 'born-to-crank'
/** The start board's stretch. The boards before recording count down from it, so no board on a ride ever shares one. */
export const START_SLOT = -1

/** Monday to Friday, 9:00 to 16:59, from a weekday (0 is Sunday) and an hour in the rider's own time. */
export function onTheClock(weekday: number, hour: number): boolean {
  return weekday >= 1 && weekday <= 5 && hour >= 9 && hour < 17
}

/** Where slot `n`'s board stands, m along the world: somewhere in the middle of its stretch. */
export function boardCentreM(seed: number, n: number): number {
  return (n + 0.2 + 0.6 * hash(n, seed + 500)) * SLOT_M
}

/**
 * Which board stands in slot `n`, if any. `biome` is the one it stands in and `night` whether it is dark. The hog
 * riders take turns, so the same one never stands in two stretches running.
 */
export function boardFor(seed: number, n: number, biome: BiomeId, night: boolean, ctx: BillboardContext): BoardId | null {
  if (n < 0 || hash(n, seed + 501) >= BOARD_CHANCE) return null
  if (ctx.set === 'all') {
    const r = hash(n, seed + 502)
    if (biome === 'canyon' && r < 0.3) return 'come-and-crank-it'
    if (night && r < 0.25) return 'rather-be'
    if (ctx.onTheClock && r < 0.25) return 'company-truck'
    if (r >= 0.97) return 'dont-mind-me'
  }
  return LIMELIGHT[mod(Math.floor(hash(0, seed + 503) * LIMELIGHT.length) + n, LIMELIGHT.length)] ?? null
}

/** Dark enough for the night palette, the lamps and the after-dark board: the frame's own test, from 0 (day) to 1 (night). */
export function isDark(night: number): boolean {
  return Math.round(clamp(night, 0, 1) * 4) >= 2
}

export interface BoardInView {
  /** Its stretch, which says which board it is for the whole ride. */
  n: number
  id: BoardId
  /** A friend's board (Hogbucks): which of `BillboardContext.friends` it shows. `id` is then only a stand-in. */
  friend?: number
  /** That board's id, which keeps it on screen whatever else changes (`keptOf`). */
  friendId?: string
  /** Its middle across the screen, art px. */
  x: number
  /** Its picture's top left and size, art px (the frame and legs go round it). */
  rect: { x: number; y: number; w: number; h: number }
}

/** The boards on screen now, left to right: what the frame draws, and what a click can land on. */
export function boardsInView(world: World, artW: number, riderX: number, cameraM: number, night: number, ctx: BillboardContext): BoardInView[] {
  const seed = world.seed % 100000
  const per = SLOT_M * PX_PER_M * BOARD_PARALLAX
  const off = (cameraM * PX_PER_M - riderX) * BOARD_PARALLAX
  const dark = isDark(night)
  const out: BoardInView[] = []
  const place = (n: number, id: BoardId, x: number) => out.push({ n, id, x, rect: { x: Math.round(x - BOARD_W / 2), y: OBJ_BASE - BOARD_LEGS - BOARD_H - 1, w: BOARD_W, h: BOARD_H } })
  if (ctx.start) {
    const per = PREVIEW_EVERY_M * PX_PER_M * BOARD_PARALLAX
    const first = START_BOARD_M * PX_PER_M * BOARD_PARALLAX
    const turn = LIMELIGHT.indexOf(START_BOARD)
    for (let k = Math.max(0, Math.ceil((off - BOARD_REACH - first) / per)); first + k * per - off <= artW + BOARD_REACH; k++)
      place(START_SLOT - k, LIMELIGHT[(turn + k) % LIMELIGHT.length] ?? START_BOARD, first + k * per - off)
    return out
  }
  for (let n = Math.floor((off - BOARD_REACH) / per); n <= Math.floor((off + artW + BOARD_REACH) / per); n++) {
    const L = boardCentreM(seed, n) * PX_PER_M * BOARD_PARALLAX
    const x = L - off
    if (x < -BOARD_REACH || x > artW + BOARD_REACH) continue
    const m = biomeAt(world, L / BOARD_PARALLAX / PX_PER_M)
    const kept = ctx.keep?.get(n)
    // a friend's board on screen stays that friend's board while it's up (a list read again mid-ride can't swap it);
    // otherwise one where it's the stretch's turn, unless a board of the road's own is already on screen there
    const keptFriend = kept?.startsWith('friend:') ? (ctx.friends?.indexOf(kept.slice('friend:'.length)) ?? -1) : -1
    const friend = keptFriend >= 0 ? keptFriend : kept === undefined ? friendFor(seed, n, ctx) : null
    if (friend !== null) {
      place(n, LIMELIGHT[0]!, x)
      const b = out[out.length - 1]!
      b.friend = friend
      b.friendId = ctx.friends![friend]
      continue
    }
    // a kept board is never a joke board in the tame set (and a friend's taken down leaves the road's own there)
    const id = kept && !kept.startsWith('friend:') && (ctx.set === 'all' || LIMELIGHT.includes(kept as BoardId)) ? (kept as BoardId) : boardFor(seed, n, m.t < 0.5 ? m.a : m.b, dark, ctx)
    if (id) place(n, id, x)
  }
  return out
}

/** Which friend's board stands in stretch `n`, if it's one of theirs: only where a board stands at all, about every other one. */
export function friendFor(seed: number, n: number, ctx: Pick<BillboardContext, 'friends'>): number | null {
  const count = ctx.friends?.length ?? 0
  if (count <= 0 || n < 0 || hash(n, seed + 501) >= BOARD_CHANCE || hash(n, seed + 504) >= FRIEND_SHARE) return null
  return mod(Math.floor(hash(n, seed + 505) * count) + n, count)
}

/** What a frame's boards keep for the next one (BillboardContext.keep). */
export const keptOf = (b: BoardInView): KeptBoard => (b.friendId !== undefined ? `friend:${b.friendId}` : b.id)
