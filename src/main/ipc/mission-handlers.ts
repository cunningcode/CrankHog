import { footageDir, MissionFootage } from '../missions/footage'
import { handle } from './register'

/** Operation Hoarfrost's footage: its download, and each clip for the page to play. */
export function registerMissionHandlers(opts: { base: string }): void {
  const footage = new MissionFootage({ dir: footageDir(opts.base), fetch: (url, init) => fetch(url, init) })
  handle('mission.footage', ({ op }) => (op === 'download' ? footage.download() : footage.status()))
  handle('mission.clip', async ({ clip }) => ({ bytes: await footage.clip(clip) }))
}
