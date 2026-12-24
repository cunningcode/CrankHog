// Cloud sync for the web and iPhone builds, which have no main process: the
// page talks to Supabase itself (src/cloud/api.ts) and keeps the session in
// localStorage. The channels match the Mac's (src/main/ipc/cloud-handlers.ts),
// so the sync engine never knows which it has.
import { CLOUD_AUTH_KEY, CloudApi, toCloudError, type CloudConfig } from '@cloud/api'
import type { CloudStatus, EventChannel, EventMap, InvokeChannel, InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { syncPhoneFiles } from '../cloud/phone-files'
import { runClaudeOp } from '@cloud/claude'
import { runCommunityOp } from '@cloud/community-ops'
import { WatchSessions } from '@cloud/watch'
import { runGarminOp } from '@cloud/garmin'
import { runWhoopOp } from '@cloud/whoop'
import { webIntervalsHandlers, type IntervalsHandlers } from './web-intervals'
import { runWorkoutLinkOp } from '@cloud/workout-links'
import { cloudAuthKey, profileKey } from './web-profiles'
import { webStravaHandlers, type StravaHandlers } from './web-strava'
import { webAiHandlers, type AiHandlers } from './web-ai'
import { setAiConsentAccount } from './ai-consent'

declare const __CRANKHOG_CLOUD__: CloudConfig | null | undefined

/** Keys keep the 'freegaz.web.' prefix like every other key the web build stores; each profile signs in on its own (web-profiles.ts). */
const SESSION_PREFIX = profileKey('freegaz.web.cloud.')

const sessionStorageAdapter = {
  getItem: (k: string) => {
    try {
      return localStorage.getItem(SESSION_PREFIX + k)
    } catch {
      return null
    }
  },
  setItem: (k: string, v: string) => {
    try {
      localStorage.setItem(SESSION_PREFIX + k, v)
    } catch {
      // private mode: the session lasts this visit
    }
  },
  removeItem: (k: string) => {
    try {
      localStorage.removeItem(SESSION_PREFIX + k)
    } catch {
      // ignore
    }
  },
}

/**
 * Whether the open profile keeps a sign-in on this device: supabase-js's stored session, under this profile's own key.
 * It stays through being offline (an expired token it can't refresh is left in place), and goes only when the rider
 * signs out or deletes the account, or the server refuses it. The iPhone's Hosted gate reads this
 * (features/account/hosted-gate.ts), so a phone that's offline is never taken for one that's signed out.
 */
export function webSessionKept(): boolean {
  try {
    return !!localStorage.getItem(SESSION_PREFIX + cloudAuthKey(CLOUD_AUTH_KEY))
  } catch {
    return false
  }
}

export function webCloudConfig(): CloudConfig | null {
  const c = typeof __CRANKHOG_CLOUD__ === 'undefined' ? null : __CRANKHOG_CLOUD__
  return c?.url && c.key ? c : null
}

async function result<T extends object>(fn: () => Promise<T>): Promise<{ ok: boolean; error?: string; code?: string } & Partial<T>> {
  try {
    return { ok: true, ...(await fn()) }
  } catch (e) {
    const err = toCloudError(e)
    return { ok: false, error: err.message, code: err.kind } as { ok: boolean; error?: string; code?: string } & Partial<T>
  }
}

type CloudChannel = Extract<InvokeChannel, `cloud.${string}` | `billing.${string}` | 'community' | 'watch' | 'garmin' | 'whoop' | 'workoutLinks'>

/** Paying for AI set up for you: never in the iPhone app, which sells nothing (App Review 3.1.1). */
const NOT_HERE = 'That isn’t available in this app.'
const SIGN_IN = 'Sign in to CrankHog first.'
type CloudHandlers = { [C in CloudChannel | 'claude']: (req: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C> } & StravaHandlers & IntervalsHandlers & AiHandlers

export function webCloudHandlers(opts: {
  fire: <E extends EventChannel>(event: E, payload: EventMap[E]) => void
  deviceId: () => string
  isNative: boolean
  config?: CloudConfig | null
}): CloudHandlers {
  const config = opts.config === undefined ? webCloudConfig() : opts.config
  let api: CloudApi | null = null
  let status: CloudStatus = { available: config !== null, signedIn: false, email: null, syncing: false, lastSyncAt: null, lastError: null, held: [] }
  const set = (patch: Partial<CloudStatus>) => {
    status = { ...status, ...patch }
    opts.fire('cloud.status', status)
  }
  // Strava through the account (web-strava.ts): its queue goes once the rider is signed in, for that account's rides
  let userId: string | null = null
  const strava = webStravaHandlers({
    api: () => (config ? need().strava : null),
    signedIn: () => status.signedIn,
    account: () => userId,
    fire: opts.fire,
  })
  // intervals.icu through the account (web-intervals.ts)
  const intervals = webIntervalsHandlers({ api: () => (config ? need().intervals : null), signedIn: () => status.signedIn })
  // AI through the account (web-ai.ts): the rider's key stays there, used only by CrankHog's server
  const ai = webAiHandlers({
    api: () => (config ? need().ai : null),
    signedIn: () => status.signedIn,
    account: () => userId,
    deviceId: opts.deviceId,
    fire: opts.fire,
  })
  // the AI consent asked and kept is always the account signed in now's (ai-consent.ts)
  setAiConsentAccount(() => (status.signedIn ? userId : null))
  const account = (a: { userId: string; email: string | null } | null) => {
    userId = a?.userId ?? null
    set({ signedIn: a !== null, email: a?.email ?? null })
    strava.signedInChanged()
    ai.signedInChanged()
  }
  const need = (): CloudApi => {
    if (!config) throw new Error('This build has no cloud project.')
    if (!api) {
      // its own key per profile: tabs open on two profiles never hear each other's sign-ins and token refreshes
      api = new CloudApi(config, sessionStorageAdapter, cloudAuthKey(CLOUD_AUTH_KEY))
      api.onAccountChange(account)
      void api.account().then(account)
    }
    return api
  }
  if (config) need()
  // the page holds the session here, so it opens the Realtime sockets itself (the Mac keeps them in main)
  const watching = new WatchSessions(
    () => need().watch,
    (heard) => opts.fire('watch.heard', heard),
  )

  return {
    'cloud.status': () => status,
    'cloud.sendCode': ({ email }) => result(async () => (await need().sendCode(email), {})),
    'cloud.verifyCode': ({ email, code }) =>
      result(async () => {
        const a = await need().verifyCode(email, code)
        set({ signedIn: true, email: a.email, lastError: null })
        return {}
      }),
    'cloud.signInWithPassword': ({ email, password }) =>
      result(async () => {
        const a = await need().signInWithPassword(email, password)
        set({ signedIn: true, email: a.email, lastError: null })
        return {}
      }),
    'cloud.signOut': () =>
      result(async () => {
        await need().signOut()
        set({ signedIn: false, email: null })
        return {}
      }),
    'cloud.deleteMe': () =>
      result(async () => {
        await need().deleteMe()
        set({ signedIn: false, email: null, lastSyncAt: null })
        return {}
      }),
    // The iPhone's own files (FIT exports) go up; there are no keys or tokens to sync here.
    'cloud.syncMain': ({ allowDeletes }) =>
      result(async () => {
        if (!opts.isNative || !status.signedIn) return {}
        set({ syncing: true })
        try {
          const { held } = await syncPhoneFiles(need(), opts.deviceId, new Set(allowDeletes ?? []))
          set({ syncing: false, lastSyncAt: Date.now(), lastError: null, held })
        } catch (e) {
          set({ syncing: false, lastError: toCloudError(e).message })
          throw e
        }
        return {}
      }),
    'cloud.push': ({ records }) => result(async () => ({ revs: [...(await need().push(records))] })),
    'cloud.pull': ({ since, limit }) => result(async () => ({ records: await need().pull('data', since, limit) })),
    'cloud.fetch': ({ kind, keys }) => result(async () => ({ records: await need().fetch(kind, keys) })),
    'cloud.putBlob': ({ path, bytes }) => result(async () => (await need().putBlob(path, bytes), {})),
    'cloud.getBlob': ({ path }) => result(async () => ({ bytes: await need().getBlob(path) })),
    'cloud.removeBlobs': ({ paths }) => result(async () => (await need().removeBlobs(paths), {})),
    claude: (op) => result(async () => ({ data: await runClaudeOp(need().claude, op) })),
    community: (op) => result(async () => ({ data: await runCommunityOp(need().community, op) })),
    watch: (op) => result(async () => watching.run(op)),
    garmin: (op) => result(async () => ({ data: await runGarminOp(need().garmin, op) })),
    whoop: (op) => result(async () => ({ data: await runWhoopOp(need().whoop, op) })),
    workoutLinks: (op) => result(async () => ({ data: await runWorkoutLinkOp(need().workoutLinks, op) })),
    // paying for AI set up for you: a Paddle page to open. Never from the iPhone app, which sells nothing (App Review 3.1.1)
    'billing.prices': async () => {
      if (opts.isNative) return { plans: [], error: NOT_HERE }
      if (!config || !status.signedIn) return { plans: [], error: SIGN_IN }
      return need().billing.prices()
    },
    'billing.checkout': ({ plan, cycle }) => billing((b) => b.checkout(plan, cycle)),
    'billing.extra': () => billing((b) => b.extra()),
    'billing.portal': () => billing((b) => b.portal()),
    ...strava.handlers,
    ...intervals,
    ...ai.handlers,
  }

  async function billing(go: (b: CloudApi['billing']) => Promise<InvokeRes<'billing.checkout'>>): Promise<InvokeRes<'billing.checkout'>> {
    if (opts.isNative) return { url: null, error: NOT_HERE }
    if (!config || !status.signedIn) return { url: null, error: SIGN_IN }
    const link = await go(need().billing)
    // the plan changes once the rider's been there: read it afresh next time
    ai.signedInChanged()
    return link
  }
}
