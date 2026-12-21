// Browser-mode implementation of the preload bridge: the installable web app
// (phones, via the browser) and `npm run dev:web`. Devices are real, over Web
// Bluetooth where the browser has it (Chrome on Android and desktop), or the
// simulator: always in dev, and with ?sim=1 in the built app. Services that
// need the main process (the file system, intervals.icu's key) have in-browser
// stand-ins; Strava and AI go through the rider's CrankHog account instead
// (web-cloud.ts).
import type { EventChannel, EventMap, CrankHogBridge, GroupRideState, InvokeChannel, InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { AppSettingsPatchSchema, AppSettingsSchema, DEFAULT_SETTINGS, mergeSettings, migrateStoredSettings, type AppSettings } from '@shared/settings'
import { bugIssueUrl } from '@core/support/bug-report'
import { demoMode } from './demo'
import * as native from './native'
import { webCloudConfig, webCloudHandlers } from './web-cloud'
import { ScreenWake, appleMobileBrowser, openExternal, saveBlob } from './web-io'
import { stashFit, stashedFit } from './fit-stash'
import { downloadFootage, footageClip, footageStatus } from './web-footage'
import { profileKey, webProfileHandlers } from './web-profiles'
import { pushToast } from '../stores/ride'

// Storage keys keep the old brand so the rename doesn't wipe an iPhone's
// settings or lose a ride that was recording when the app updated. Each is the
// open profile's (web-profiles.ts): the first profile's are these very keys.
const SETTINGS_KEY = profileKey('freegaz.web.settings')
const query = () => new URLSearchParams(location.search)
/** Simulated devices: the default while developing, opt-in (?sim=1) in the built web app. */

function webOs(): string {
  const ua = navigator.userAgent
  const ios = ua.match(/(?:iPhone|iPad); CPU (?:iPhone )?OS ([\d_]+)/)
  if (ios) return `iOS ${ios[1]!.replace(/_/g, '.')}`
  const android = ua.match(/Android ([\d.]+)/)
  if (android) return `Android ${android[1]}`
  return ua.match(/Mac OS X ([\d_]+)/)?.[1]?.replace(/_/g, '.') ?? 'unknown'
}
const JOURNAL_PREFIX = profileKey('freegaz.web.journal.')
const updateReason = () => (native.isNative() ? ('app-store' as const) : ('web' as const))
const groupRideOff = (): GroupRideState => ({ status: 'off', route: null, riders: [], riding: false, hold: null, problem: null, retryAt: null })

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v)
    } catch {
      // quota / private mode: journal is best-effort in the browser build
    }
  },
  del: (k: string) => {
    try {
      localStorage.removeItem(k)
    } catch {
      // ignore
    }
  },
  keys: (prefix: string) => {
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith(prefix))
    } catch {
      return []
    }
  },
}

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const parsed = raw ? AppSettingsSchema.safeParse(migrateStoredSettings(JSON.parse(raw))) : null
    return parsed?.success ? parsed.data : { ...DEFAULT_SETTINGS }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

type Handlers = { [C in InvokeChannel]: (req: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C> }

export function createWebShim(): CrankHogBridge {
  const listeners = new Map<string, Set<(payload: unknown) => void>>()
  const fire = <E extends EventChannel>(event: E, payload: EventMap[E]) => {
    for (const l of listeners.get(event) ?? []) l(payload)
  }
  let settings = loadSettings()
  // This install's id for cloud sync, made once and kept with the settings.
  if (!settings.cloud.deviceId) {
    settings = mergeSettings(settings, { cloud: { deviceId: crypto.randomUUID() } })
    ls.set(SETTINGS_KEY, JSON.stringify(settings))
  }
  const screenWake = new ScreenWake()
  // rides being journaled now: switching profiles waits for them, and no link takes the page away from them
  const riding = new Set<string>()
  /** A new tab, or this one where the browser won't open one, but never this one mid-ride: false then. */
  const openLink = (url: string) => openExternal(url, { stay: riding.size > 0 }) !== 'blocked'

  const handlers: Handlers = {
    'app.ping': ({ msg }) => ({ pong: msg, version: `${__CRANKHOG_VERSION__}-${native.isNative() ? 'ios' : 'web'}`, platform: 'web' }),
    'app.info': () => ({
      version: `${__CRANKHOG_VERSION__}-${native.isNative() ? 'ios' : 'web'}`,
      electron: 'n/a',
      chrome: navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? 'unknown',
      node: 'n/a',
      userData: 'IndexedDB (browser)',
      documents: 'Downloads (browser)',
      isPackaged: false,
      isTest: false,
      sim: demoMode(),
      warp: Number(query().get('warp') ?? '1') || 1,
      os: webOs(),
      arch: 'browser',
    }),
    // the browser build opens the issue itself
    'support.reportBug': async ({ title, body }) => {
      const { url, trimmed } = bugIssueUrl(title, body)
      if (native.isNative()) await native.openUrl(url)
      else if (!openLink(url)) return { ok: false, trimmed }
      return { ok: true, trimmed }
    },
    // the web app updates itself through its service worker, the iPhone app through the App Store
    'update.status': () => ({ state: 'unsupported', reason: updateReason() }),
    'update.check': () => ({ state: 'unsupported', reason: updateReason() }),
    'update.download': () => ({ state: 'unsupported', reason: updateReason() }),
    // the natural voices need the Mac app's voice process
    'voices.status': () => ({ state: 'unsupported' }),
    'voices.download': () => ({ state: 'unsupported' }),
    'voices.stop': () => ({ state: 'unsupported' }),
    'voices.remove': () => ({ state: 'unsupported' }),
    'voices.say': () => ({ ok: false, error: 'unsupported' }),
    'voices.hush': () => ({ ok: true }),
    'voices.warm': () => ({ ok: false }),
    'voices.check': () => ({ ok: false, runtime: null, error: 'unsupported' }),
    // Operation Hoarfrost's footage, fetched into the page's own cache
    'mission.footage': ({ op }) => (op === 'download' ? downloadFootage() : footageStatus()),
    'mission.clip': async ({ clip }) => ({ bytes: await footageClip(clip) }),
    'update.install': () => ({ ok: false }),
    'settings.get': () => settings,
    'settings.patch': (raw) => {
      // held to the channel's schema first, as the Mac's main process does (src/main/ipc/register.ts): a value a patch
      // leaves out is left out here too, rather than given its load-time fallback, and a bad patch is refused
      const patch = AppSettingsPatchSchema.safeParse(raw)
      if (!patch.success) throw new Error(`Invalid request for "settings.patch": ${patch.error.message}`)
      settings = mergeSettings(settings, patch.data)
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
      } catch {
        // storage unavailable (private window): keep in memory
      }
      fire('settings.changed', settings)
      return settings
    },
    // Chrome shows its own device chooser; nothing to bridge.
    'ble.prepare': () => ({ ok: true }),
    'ble.choose': () => ({ ok: false }),
    'ble.requestAutoConnect': () => ({ ok: false }),

    // Journals live in localStorage in the browser build (best-effort).
    'journal.begin': ({ rideId, meta }) => {
      ls.set(JOURNAL_PREFIX + rideId, `${meta}\n`)
      riding.add(rideId)
      return { ok: true }
    },
    'journal.append': ({ rideId, seq, lines }) => {
      const k = JOURNAL_PREFIX + rideId
      if (lines.length) ls.set(k, (ls.get(k) ?? '') + lines.join('\n') + '\n')
      return { durableSeq: seq }
    },
    'journal.close': ({ rideId }) => {
      riding.delete(rideId)
      return { ok: true }
    },
    'journal.remove': ({ rideId }) => {
      riding.delete(rideId)
      ls.del(JOURNAL_PREFIX + rideId)
      return { ok: true }
    },
    'journal.pending': () => ({
      journals: ls.keys(JOURNAL_PREFIX).map((k) => {
        const text = ls.get(k) ?? ''
        const firstLine = text.slice(0, text.indexOf('\n'))
        let meta: { name?: string; startedAt?: number; simulated?: boolean } = {}
        try {
          meta = JSON.parse(firstLine)
        } catch {
          // torn meta
        }
        return {
          rideId: k.slice(JOURNAL_PREFIX.length),
          name: meta.name ?? null,
          startedAt: meta.startedAt ?? null,
          records: Math.max(0, text.split('\n').filter(Boolean).length - 1),
          lastTs: null,
          simulated: meta.simulated ?? true,
        }
      }),
    }),
    'journal.read': ({ rideId }) => ({ text: ls.get(JOURNAL_PREFIX + rideId) ?? '' }),

    // Files download instead of landing in ~/Documents.
    'files.saveFit': async ({ fileName, bytes }) => {
      const name = fileName.endsWith('.fit') ? fileName : `${fileName}.fit`
      if (native.isNative()) return { path: await native.saveFile('Rides', name, bytes), fileName: name }
      const path = `Downloads/${name}`
      // An iPhone browser (Bluefy, to ride) may do nothing with a download, or open the file in place
      // of the app while the ride saves: the file stays in the browser, and the ride's page saves it
      // with the share sheet when the rider asks (Send to Garmin Connect).
      if (appleMobileBrowser(navigator)) {
        // Never a share or download here: this runs before the ride is written, with no tap behind it. A browser that
        // won't keep the file holds it in memory for this visit (fit-stash.ts), for the saved ride's FIT file button.
        await stashFit(path, bytes)
        return { path, fileName: name }
      }
      // a download can't be read back: a copy stays in the browser for Strava (fit-stash.ts), where Strava can connect at all
      if (webCloudConfig()) await stashFit(path, bytes)
      await saveBlob(name, new Blob([bytes.slice()], { type: 'application/vnd.ant.fit' }))
      return { path, fileName: name }
    },
    'files.saveAs': async ({ defaultName, bytes }) => {
      if (native.isNative()) return { path: await native.saveFile('', defaultName, bytes, true) }
      const how = await saveBlob(defaultName, new Blob([bytes.slice()]), { share: appleMobileBrowser(navigator) })
      return { path: how === 'cancelled' ? null : `Downloads/${defaultName}` }
    },
    'files.exportDir': () => ({ dir: native.isNative() ? 'On My iPhone → CrankHog → Rides' : 'Downloads' }),
    'files.chooseExportDir': () => ({ dir: null }),
    // "FIT file": the phone's share sheet for its own copy; in a browser, the copy kept when the ride saved
    'files.reveal': async ({ path }) => {
      if (native.isNative()) return { ok: await native.shareFile(path) }
      const bytes = await stashedFit(path)
      if (!bytes) {
        pushToast(
          appleMobileBrowser(navigator)
            ? { tone: 'info', title: 'This ride’s FIT file isn’t here', body: 'This browser couldn’t keep it, or it’s past the 30 days it keeps one.' }
            : { tone: 'info', title: 'No copy of this FIT file here', body: 'It downloaded when the ride saved: look in your Downloads folder.' },
        )
        return { ok: false }
      }
      const name = path.split('/').pop() || 'ride.fit'
      await saveBlob(name, new Blob([bytes.slice()], { type: 'application/vnd.ant.fit' }), { share: appleMobileBrowser(navigator) })
      return { ok: true }
    },
    // ride moments need the Mac app's window capture
    'ride.capture': () => ({ image: null, width: 0, height: 0 }),
    'files.saveImage': ({ fileName }) => ({ path: '', fileName }),
    'files.copyImage': () => ({ ok: false }),
    'music.status': () => ({ player: null, state: null, track: null, artist: null, volume: null }),
    'music.command': () => ({ player: null, state: null, track: null, artist: null, volume: null }),
    'files.listFits': () => ({ dir: 'browser', files: [] }),
    'files.readFit': () => {
      throw new Error('Reading the FIT folder needs the desktop app')
    },
    'files.exportZwift': async ({ fileName, text }) => {
      if (native.isNative()) {
        await native.saveFile('Workouts', fileName, new TextEncoder().encode(text), true)
        return { paths: [], error: null }
      }
      await saveBlob(fileName, new Blob([text], { type: 'application/xml' }), { share: appleMobileBrowser(navigator) })
      return { paths: [], error: null }
    },
    'files.openUrl': async ({ url }) => {
      // a mail link goes to the mail app: on the iPhone, Capacitor hands it to iOS (a Safari sheet takes only web pages)
      if (url.startsWith('mailto:')) {
        window.location.href = url
        return { ok: true }
      }
      if (native.isNative()) {
        await native.openUrl(url)
        return { ok: true }
      }
      // a new tab, or this one where the browser won't open one (Strava's sign-in comes back either way)
      if (openLink(url)) return { ok: true }
      pushToast({ tone: 'info', title: 'Link not opened', body: 'Leaving this page would end the ride. Open it after you finish.' })
      return { ok: false }
    },
    // Strava goes through the rider's CrankHog account (web-strava.ts, in webCloudHandlers below); the rest
    // need the main process (secrets, loopback OAuth): unavailable in the browser build.
    'intervals.status': () => ({ configured: false }),
    'intervals.configure': () => ({ ok: false }),
    'intervals.clear': () => ({ ok: true }),
    'intervals.planned': () => {
      throw new Error('Importing from intervals.icu needs the Mac app, which keeps your API key.')
    },
    'intervals.putWorkout': () => {
      throw new Error('Sending to intervals.icu needs the Mac app, which keeps your API key.')
    },
    'intervals.deleteWorkout': () => ({ ok: false }),
    'intervals.activities': () => {
      throw new Error('Activities from intervals.icu need the Mac app, which keeps your API key.')
    },
    'intervals.activityFit': () => {
      throw new Error('A ride’s file from intervals.icu needs the Mac app, which keeps your API key. Once it’s fetched there, it syncs here.')
    },
    'google.status': () => ({ configured: false, builtInApp: false, connected: false, syncing: false }),
    'google.setApp': () => ({ ok: false }),
    'google.connect': () => ({ ok: false, error: 'Google Calendar needs the Mac app, which keeps your sign-in safe.' }),
    'google.disconnect': () => ({ ok: true }),
    'google.busy': () => ({ ok: false }),
    'google.calendar.sync': () => ({ ok: false }),
    'minihud.toggle': () => ({ open: false }),
    'minihud.setClickThrough': () => ({ ok: true }),
    'ride.command': (cmd) => {
      fire('ride.command', cmd)
      return { ok: true }
    },
    'remote.start': ({ allowControl }) => ({ running: false, url: null, qrDataUrl: null, allowControl, clients: [] }),
    'remote.stop': () => ({ running: false, url: null, qrDataUrl: null, allowControl: false, clients: [] }),
    'remote.status': () => ({ running: false, url: null, qrDataUrl: null, allowControl: false, clients: [] }),
    'remote.kick': () => ({ ok: true }),
    // Claude reaches the Mac app only
    'mcp.status': () => ({ enabled: false, running: false, clients: 0, error: null, claudeCode: '' }),
    'mcp.installDesktop': () => ({ ok: false, error: 'Claude works with the Mac app.' }),
    'mcp.ready': () => ({}),
    'mcp.result': () => ({}),
    // Ride with others needs the Mac app: its connection lives in the main process
    'groupRide.set': groupRideOff,
    'groupRide.status': groupRideOff,
    // Cloud sync talks to Supabase from the page here (there's no main process), and Strava and AI go through it
    ...webCloudHandlers({ fire, deviceId: () => settings.cloud.deviceId, isNative: native.isNative() }),
    ...webProfileHandlers({ settings: () => settings, riding: () => riding.size > 0, native: native.isNative }),
    'power.keepAwake': async ({ on }) => {
      if (native.isNative()) {
        await native.keepAwake(on).catch(() => undefined)
        return { ok: true }
      }
      // iOS lets go of it whenever the page is hidden; ScreenWake asks again as it comes back
      return { ok: await screenWake.set(on) }
    },
  }

  return {
    platform: 'web',
    async invoke<C extends InvokeChannel>(channel: C, req: InvokeReq<C>): Promise<InvokeRes<C>> {
      const handler = handlers[channel] as (r: InvokeReq<C>) => Promise<InvokeRes<C>> | InvokeRes<C>
      if (!handler) throw new Error(`web shim: unsupported channel ${channel}`)
      return handler(req)
    },
    send() {
      // no main process in the browser build: live broadcasts go nowhere
    },
    on<E extends EventChannel>(event: E, listener: (payload: EventMap[E]) => void) {
      const set = listeners.get(event) ?? new Set()
      set.add(listener as (p: unknown) => void)
      listeners.set(event, set)
      return () => set.delete(listener as (p: unknown) => void)
    },
  }
}
