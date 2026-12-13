// Watching a friend ride, live (src/cloud/watch.ts): the Realtime sockets live
// here, because the page may only talk to the app itself (CSP connect-src
// 'self') and never holds the cloud session. The page says what it wants over
// the one `watch` channel and hears the rooms back as `watch.heard`.
import type { BrowserWindow } from 'electron'
import { toCloudError } from '@cloud/api'
import { WatchSessions } from '@cloud/watch'
import type { CloudService } from '../cloud/service'
import { emit, handle } from './register'

export function registerWatchHandlers(cloud: CloudService, window: () => BrowserWindow | null): { pageReset: () => void } {
  const sessions = new WatchSessions(
    () => {
      if (!cloud.api) throw new Error('This build has no cloud project.')
      return cloud.api.watch
    },
    (heard) => {
      const w = window()
      if (w) emit(w.webContents, 'watch.heard', heard)
    },
  )
  handle('watch', async (op) => {
    try {
      return { ok: true, ...(await sessions.run(op)) }
    } catch (e) {
      const err = toCloudError(e)
      return { ok: false, error: err.message, code: err.kind }
    }
  })
  // a page that reloads starts again: out of its room and its seat, so nothing goes on talking for it
  return { pageReset: () => void sessions.closeAll() }
}
