// Strava in the web and iPhone apps: the `strava.*` and `uploads.*` channels,
// answered through the rider's CrankHog account (src/cloud/strava.ts) where
// the Mac answers them in main with tokens of its own. Connecting needs the
// rider signed in to CrankHog; Settings → Connections opens Strava's page
// (`strava.start`) and finishes with the one-time claim Strava's landing page
// gives (`strava.finish`). Rides then go through the queue in web-uploads.ts,
// so saving a ride and History's Send to Strava work as on the Mac.
import type { StravaAccountApi, StravaAccountStatus } from '@cloud/strava'
import type { EventChannel, EventMap, InvokeChannel, InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { dropStashedFit, stashedFit } from './fit-stash'
import * as native from './native'
import { appleMobileBrowser } from './web-io'
import { WebUploadQueue, type WebUploadItem } from './web-uploads'
import { profileKey } from './web-profiles'

type StravaChannel = Extract<InvokeChannel, `strava.${string}` | `uploads.${string}`>
export type StravaHandlers = { [C in StravaChannel]: (req: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C> }

const QUEUE_KEY = profileKey('freegaz.web.uploads')
/** What the account said last, so a ride saved offline still knows Strava is connected. */
const KNOWN_KEY = profileKey('freegaz.web.strava')

const store = {
  get<T>(k: string): T | null {
    try {
      const raw = localStorage.getItem(k)
      return raw ? (JSON.parse(raw) as T) : null
    } catch {
      return null
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v))
    } catch {
      // private mode: this visit only
    }
  },
}

const fromBase64 = (b64: string): Uint8Array => {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

export function webStravaHandlers(opts: {
  /** CrankHog's Strava server, through the account; null in a build with no cloud project. */
  api: () => StravaAccountApi | null
  signedIn: () => boolean
  /** The signed-in account's user id: what this device remembers of Strava, and the rides it queues, hold only for that account. */
  account: () => string | null
  fire: <E extends EventChannel>(event: E, payload: EventMap[E]) => void
}): { handlers: StravaHandlers; signedInChanged: () => void } {
  type Known = Pick<StravaAccountStatus, 'connected' | 'athleteName'> & { account: string | null }
  let known = store.get<Known>(KNOWN_KEY)
  const remember = (s: Pick<StravaAccountStatus, 'connected' | 'athleteName'>) => {
    known = { connected: s.connected, athleteName: s.athleteName, account: opts.account() }
    store.set(KNOWN_KEY, known)
  }
  /** What the account said last, if it was this account. */
  const last = () => (known && known.account === opts.account() ? known : null)
  const ready = () => opts.api() !== null && opts.signedIn()

  const queue = new WebUploadQueue({
    load: () => store.get<WebUploadItem[]>(QUEUE_KEY) ?? [],
    save: (items) => store.set(QUEUE_KEY, items),
    // the iPhone's own file in Documents; in a browser, the copy kept when the ride was saved
    readFit: async (item) => {
      if (!native.isNative()) return stashedFit(item.fitPath)
      const b64 = await native.readFileBase64(item.fitPath)
      return b64 === null ? null : fromBase64(b64)
    },
    // an iPhone browser keeps no download of it, so its copy stays its 30 days, for Send to Garmin Connect
    sent: (item) => {
      if (!appleMobileBrowser(navigator, native.isNative())) void dropStashedFit(item.fitPath)
    },
    upload: async (u) => {
      try {
        return await opts.api()!.upload(u)
      } catch (e) {
        if ((e as { gone?: unknown }).gone === true) remember({ connected: false, athleteName: null })
        throw e
      }
    },
    uploadStatus: (id) => opts.api()!.uploadStatus(id),
    ready,
    account: opts.account,
    // one tab sends at a time; another tab finds it taken and leaves the pass to it
    exclusive: (pass) => {
      const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
      if (!locks) return pass()
      return locks.request(QUEUE_KEY, { ifAvailable: true }, (lock) => (lock ? pass() : undefined))
    },
    onChange: (item) => opts.fire('uploads.changed', item),
    later: (run, ms) => {
      const t = setTimeout(run, ms)
      return () => clearTimeout(t)
    },
  })
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => queue.kick())
    // another tab sending: its changes show here too
    window.addEventListener('storage', (e) => {
      if (e.key !== QUEUE_KEY) return
      for (const item of queue.list()) opts.fire('uploads.changed', item)
    })
  }
  queue.kick()

  const handlers: StravaHandlers = {
    'strava.status': async () => {
      const base = { configured: false, account: true, shared: opts.api() !== null, signedIn: ready() }
      if (!ready()) return { ...base, connected: false }
      try {
        const s = await opts.api()!.status()
        remember(s)
      } catch {
        // offline: what the account said last
      }
      const k = last()
      return { ...base, connected: k?.connected === true, ...(k?.connected ? { via: 'account' as const, ...(k.athleteName ? { athleteName: k.athleteName } : {}) } : {}) }
    },
    'strava.setApp': () => ({ ok: false }),
    'strava.connect': () => ({ ok: false, error: 'Connect with Strava from Settings → Connections.' }),
    'strava.start': async ({ client }) => {
      const api = opts.api()
      if (!api) throw new Error('This build has no CrankHog account to connect Strava through.')
      if (!opts.signedIn()) throw new Error('Sign in to CrankHog first.')
      return { url: await api.start(client) }
    },
    'strava.finish': async ({ claim }) => {
      const api = opts.api()
      if (!api || !opts.signedIn()) return { ok: false, error: 'Sign in to CrankHog first.' }
      try {
        const r = await api.finish(claim)
        remember({ connected: true, athleteName: r.athleteName })
        queue.kick()
        return { ok: true, ...(r.athleteName ? { athleteName: r.athleteName } : {}) }
      } catch (e) {
        return { ok: false, error: message(e, 'Couldn’t finish connecting Strava.') }
      }
    },
    'strava.disconnect': async () => {
      const api = opts.api()
      if (!api || !opts.signedIn()) return { ok: true, strava: 'none' as const }
      const strava = await api.disconnect()
      remember({ connected: false, athleteName: null })
      return { ok: true, strava }
    },
    // rides upload to intervals.icu from the Mac app: the account's sign-in there only reads activities
    'uploads.enqueue': (req) => {
      if (req.provider !== 'strava') return { id: `${req.provider}:${req.rideId}`, status: 'error' }
      const item = queue.enqueue(req)
      return { id: item.id, status: item.status }
    },
    'uploads.list': () => ({ items: queue.list() }),
    'uploads.retry': ({ id }) => {
      queue.retry(id)
      return { ok: true }
    },
  }
  return { handlers, signedInChanged: () => queue.kick() }
}
