// The watch rooms through the bridge (src/cloud/watch.ts): main keeps the
// sockets on the Mac, the page itself on the web and iPhone
// (platform/web-cloud.ts). One channel there, one event back.
import type { WatchHeard } from '@core/community/watch'
import type { WatchOpReq } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'

export interface WatchOpAnswer {
  topic: string | null
  refused: 'closed' | 'off' | null
  id: string | null
}

/** One op on the rooms; throws with the cloud's own words when it fails. */
export async function watchOp(op: WatchOpReq): Promise<WatchOpAnswer> {
  const r = await bridge().invoke('watch', op)
  if (!r.ok) throw new Error(r.error ?? 'That didn’t go through.')
  return { topic: r.topic ?? null, refused: r.refused ?? null, id: r.id ?? null }
}

/** Everything the rooms say, as it comes. Returns the way to stop listening. */
export const onWatchHeard = (listener: (h: WatchHeard) => void): (() => void) => bridge().on('watch.heard', listener)
