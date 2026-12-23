// intervals.icu in the web and iPhone apps: the `intervals.*` channels, answered
// through the rider's CrankHog account (src/cloud/intervals.ts) where the Mac
// answers them in main with the rider's own API key. So the calendar's sync,
// Import from intervals.icu and Send to intervals.icu work as on the Mac.
// Uploading rides there, and a past race's file, stay with the Mac app: the
// sign-in asks only to read activities and keep planned sessions.
import type { IntervalsAccountApi } from '@cloud/intervals'
import type { InvokeChannel, InvokeReq, InvokeRes } from '@shared/ipc/contract'

type IntervalsChannel = Extract<InvokeChannel, `intervals.${string}`>
export type IntervalsHandlers = { [C in IntervalsChannel]: (req: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C> }

const SIGN_IN = 'Sign in to CrankHog first.'

export function webIntervalsHandlers(opts: { api: () => IntervalsAccountApi | null; signedIn: () => boolean }): IntervalsHandlers {
  const need = (): IntervalsAccountApi => {
    const api = opts.api()
    if (!api) throw new Error('This build has no CrankHog account to connect intervals.icu through.')
    if (!opts.signedIn()) throw new Error(SIGN_IN)
    return api
  }
  return {
    'intervals.status': async () => {
      const api = opts.api()
      if (!api || !opts.signedIn()) return { configured: false }
      const s = await api.status()
      return { configured: s.connected && !s.refused, ...(s.refused ? { refused: true } : {}) }
    },
    'intervals.configure': () => ({ ok: false }),
    'intervals.clear': async () => {
      const intervals = await need().disconnect()
      return { ok: true, intervals }
    },
    'intervals.start': async () => ({ url: await need().start() }),
    'intervals.finish': async ({ claim }) => {
      try {
        await need().finish(claim)
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e instanceof Error && e.message ? e.message : 'Couldn’t finish connecting intervals.icu.' }
      }
    },
    'intervals.planned': async ({ oldest, newest }) => ({ events: await need().planned(oldest, newest) }),
    'intervals.activities': ({ oldest, newest }) => need().activities(oldest, newest),
    'intervals.putWorkout': ({ eventId, workout }) => need().putWorkout(workout, eventId),
    'intervals.deleteWorkout': async ({ eventId }) => {
      await need().deleteWorkout(eventId)
      return { ok: true }
    },
    'intervals.activityFit': () => {
      throw new Error('A ride’s file from intervals.icu needs the Mac app. Once it’s fetched there, it syncs here.')
    },
  }
}
