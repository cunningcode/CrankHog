// The phone remote's layout (src/main/remote/phone-page.ts): which numbers it
// shows and which buttons it has, in the rider's order, chosen in Settings →
// Remote & mini-HUD. Stored as plain ids (settings `remote`), so an id this
// build doesn't know (a newer build's) is skipped rather than failing the file.

/** The numbers the phone can show. The first one shown is the big one at the top. */
export const REMOTE_TILES = ['power', 'hr', 'cadence', 'interval', 'elapsed', 'speed', 'distance', 'workoutLeft', 'np', 'load', 'wbal'] as const
export type RemoteTile = (typeof REMOTE_TILES)[number]

/** The phone's buttons. `shift` is the Zwift Click stand-in: − and + with the gear between them. */
export const REMOTE_CONTROLS = ['shift', 'pause', 'intensity', 'skip', 'back', 'extend', 'lap', 'mute'] as const
export type RemoteControl = (typeof REMOTE_CONTROLS)[number]

export const TILE_LABELS: Record<RemoteTile, string> = {
  power: 'Power',
  hr: 'Heart rate',
  cadence: 'Cadence',
  interval: 'Interval',
  elapsed: 'Elapsed',
  speed: 'Speed',
  distance: 'Distance',
  workoutLeft: 'Workout left',
  np: 'Normalized power',
  load: 'TSS and kJ',
  wbal: 'W′ balance',
}

export const CONTROL_LABELS: Record<RemoteControl, string> = {
  shift: 'Shift − and +',
  pause: 'Pause and resume',
  intensity: '−1 % and +1 %',
  skip: 'Skip interval',
  back: 'Previous interval',
  extend: '+30 s',
  lap: 'Lap',
  mute: 'Mute coach',
}

export interface RemoteLayout {
  tiles: RemoteTile[]
  controls: RemoteControl[]
  /** The coach's latest line under the buttons. */
  coachLine: boolean
}

export const DEFAULT_REMOTE_LAYOUT: RemoteLayout = {
  tiles: ['power', 'hr', 'cadence', 'interval', 'elapsed'],
  controls: ['shift', 'pause', 'intensity', 'skip', 'extend', 'lap', 'mute'],
  coachLine: true,
}

const isTile = (id: string): id is RemoteTile => (REMOTE_TILES as readonly string[]).includes(id)
const isControl = (id: string): id is RemoteControl => (REMOTE_CONTROLS as readonly string[]).includes(id)
const unique = <T>(ids: T[]): T[] => [...new Set(ids)]

/** The stored layout as this build can draw it: unknown ids and repeats left out, and never without a number to show. */
export function readRemoteLayout(stored: { tiles: readonly string[]; controls: readonly string[]; coachLine: boolean }): RemoteLayout {
  const tiles = unique(stored.tiles.filter(isTile))
  return {
    tiles: tiles.length ? tiles : [...DEFAULT_REMOTE_LAYOUT.tiles],
    controls: unique(stored.controls.filter(isControl)),
    coachLine: stored.coachLine,
  }
}

/** Moves `id` one place up (-1) or down (+1) in `list`; the list unchanged at either end or when it isn't there. */
export function moveId<T>(list: readonly T[], id: T, by: -1 | 1): T[] {
  const i = list.indexOf(id)
  const j = i + by
  if (i < 0 || j < 0 || j >= list.length) return [...list]
  const out = [...list]
  ;[out[i], out[j]] = [out[j]!, out[i]!]
  return out
}

/** Shows `id` (at the end) or hides it. */
export function toggleId<T>(list: readonly T[], id: T, on: boolean): T[] {
  if (on) return list.includes(id) ? [...list] : [...list, id]
  return list.filter((x) => x !== id)
}
