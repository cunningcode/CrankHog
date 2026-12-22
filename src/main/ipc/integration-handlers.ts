import { BrowserWindow, shell } from 'electron'
import { readFileSync } from 'node:fs'
import { IntervalsClient } from '../integrations/intervals'
import { MusicControl } from '../integrations/music'
import { UploadOutbox } from '../integrations/outbox'
import { STRAVA_ENDPOINTS, StravaClient, type StravaTokenServer } from '../integrations/strava'
import type { SecretStore } from '../secrets/secret-store'
import { emit, handle } from './register'

/** Strava / intervals.icu configuration and the upload outbox. */
export function registerIntegrationHandlers(deps: {
  secrets: SecretStore
  userData: string
  exportDir: () => string
  /** A new Strava connection: rides upload automatically from then on (the rider can turn it off). */
  onStravaConnected?: () => void
  /** An intervals.icu key saved: rides upload there and completed activities come in from then on (the rider can turn either off). */
  onIntervalsConfigured?: () => void
  /** Strava refused the refresh token: fetch the newest tokens from the cloud (another Mac may have rotated them). */
  onStravaRefreshRefused?: () => Promise<void>
  /** CrankHog's Strava token server, for riders on CrankHog's own Strava app (null: own apps only). */
  stravaServer?: StravaTokenServer | null
}): UploadOutbox {
  const strava = new StravaClient(deps.secrets, STRAVA_ENDPOINTS, undefined, deps.stravaServer ?? null)
  strava.refreshRefused = deps.onStravaRefreshRefused ?? null
  const intervals = new IntervalsClient(deps.secrets)

  const outbox = UploadOutbox.inDir(
    deps.userData,
    {
      strava: (item, bytes) => strava.uploadFit({ bytes, fileName: item.fileName, name: item.name, description: item.description, externalId: `freegaz-${item.rideId}` }),
      intervals: (item, bytes) => intervals.uploadFit({ bytes, fileName: item.fileName, name: item.name, description: item.description, externalId: `freegaz-${item.rideId}` }),
    },
    (path) => new Uint8Array(readFileSync(path)),
    (item) => {
      for (const w of BrowserWindow.getAllWindows()) emit(w.webContents, 'uploads.changed', item)
    },
  )
  outbox.kick()

  const music = new MusicControl()
  handle('music.status', () => music.status())
  handle('music.command', ({ action }) => music.command(action))

  handle('strava.status', () => strava.status())
  handle('strava.setApp', ({ clientId, clientSecret }) => {
    strava.setApp({ clientId, clientSecret })
    return { ok: true }
  })
  handle('strava.connect', async ({ via }) => {
    try {
      const t = await strava.connect(
        async (url) => {
          await shell.openExternal(url)
        },
        { via },
      )
      deps.onStravaConnected?.()
      return { ok: true, athleteName: t.athleteName }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  })
  handle('strava.disconnect', async () => {
    await strava.disconnect()
    return { ok: true }
  })
  // the web and iPhone apps' sign-in through the CrankHog account (platform/web-strava.ts); the Mac keeps its own tokens
  handle('strava.start', () => {
    throw new Error('The Mac app connects Strava itself: press Connect with Strava.')
  })
  handle('strava.finish', () => ({ ok: false, error: 'The Mac app connects Strava itself: press Connect with Strava.' }))

  handle('intervals.status', () => intervals.status())
  handle('intervals.configure', ({ apiKey, athleteId }) => {
    intervals.configure({ apiKey, athleteId: athleteId || '0' })
    deps.onIntervalsConfigured?.()
    return { ok: true }
  })
  handle('intervals.planned', async ({ oldest, newest }) => ({ events: await intervals.plannedWorkouts(oldest, newest) }))
  handle('intervals.activities', async ({ oldest, newest }) => intervals.activities(oldest, newest))
  handle('intervals.activityFit', async ({ id }) => ({ bytes: await intervals.activityFit(id) }))
  handle('intervals.putWorkout', async ({ eventId, workout }) => intervals.putPlannedWorkout(workout, eventId))
  handle('intervals.deleteWorkout', async ({ eventId }) => {
    await intervals.deletePlannedWorkout(eventId)
    return { ok: true }
  })
  // the web and iPhone apps' sign-in through the CrankHog account (platform/web-intervals.ts); the Mac keeps the rider's own key
  handle('intervals.start', () => {
    throw new Error('The Mac app uses your intervals.icu API key: paste it in Settings → Connections.')
  })
  handle('intervals.finish', () => ({ ok: false, error: 'The Mac app uses your intervals.icu API key: paste it in Settings → Connections.' }))
  handle('intervals.clear', () => {
    intervals.clear()
    return { ok: true }
  })

  handle('uploads.enqueue', (req) => {
    // Only files CrankHog itself exported may be uploaded.
    if (!req.fitPath.startsWith(deps.exportDir())) throw new Error('That FIT file isn’t in the CrankHog export folder.')
    const item = outbox.enqueue(req)
    return { id: item.id, status: item.status }
  })
  handle('uploads.list', () => ({ items: outbox.list() }))
  handle('uploads.retry', ({ id }) => {
    outbox.retry(id)
    return { ok: true }
  })
  return outbox
}
