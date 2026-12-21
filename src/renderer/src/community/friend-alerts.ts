// A notification when a friend starts riding (core/community/ride-texts.ts),
// free, on each device that turns it on (Settings → Community → Alerts when
// friends ride):
// - the web app: Web Push through its service worker (sw.js shows the note), on
//   an iPhone only once it's on the Home Screen;
// - the iPhone app: Apple's push (APNs) through @capacitor/push-notifications;
// - the Mac app: no push service reaches it, so while it's open it looks at
//   friends' "Riding now" every minute and says so itself.
// The server sends the first two from the texts function when a rider's
// "Riding now" stamp comes on; this device only registers or unregisters.
// Tapping a note opens the friend's profile, where Watch is while they ride.
import { RIDING_STALE_MS } from '@core/community/riding'
import { startedRiding, startedWords } from '@core/community/ride-texts'
import { cloudStore } from '../cloud/runtime'
import { isNative } from '../platform/native'
import { profileKey } from '../platform/web-profiles'
import { rideStore } from '../stores/ride'
import { community } from './client'

/** How this device can be told: Web Push, the iPhone app's push, the Mac app's own look, or not at all. */
export type AlertWay = 'web' | 'apns' | 'mac' | 'home-screen' | 'none'

export function alertWay(): AlertWay {
  if (!__CRANKHOG_WEB__) return 'mac'
  if (isNative()) return 'apns'
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined') return 'web'
  // Safari on an iPhone offers push only to a web app on the Home Screen
  if (typeof navigator !== 'undefined' && /iPhone|iPad/.test(navigator.userAgent)) return 'home-screen'
  return 'none'
}

/** On unless the rider turned them off ('off'): on by default (Ray, December 2026). */
const MAC_KEY = 'crankhog.friendRideAlerts'
const APNS_KEY = 'crankhog.friendRideAlerts.apns'
/** The iPhone app asked iOS once, on its own, for the default-on alerts; after that only the switch asks. */
const APNS_ASKED_KEY = 'crankhog.friendRideAlerts.apnsAsked'
const macOn = (): boolean => localStorage.getItem(profileKey(MAC_KEY)) !== 'off'
/** The account this device turned them on for, so another account signing in here takes them off. */
const OWNER_KEY = 'crankhog.friendRideAlerts.owner'

const owner = (): string | null => cloudStore.getState().status.email
const markOwner = () => {
  const who = owner()
  if (who) localStorage.setItem(profileKey(OWNER_KEY), who)
}

const zone = (): string | null => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

function bytes(b64url: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

/** Whether this device gets them now. */
export async function alertsOn(way: AlertWay): Promise<boolean> {
  if (way === 'mac') return macOn()
  if (way === 'web') {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    return sub ? community.pushRegistered(sub.endpoint) : false
  }
  if (way === 'apns') {
    const token = localStorage.getItem(profileKey(APNS_KEY))
    return token ? community.pushRegistered(token) : false
  }
  return false
}

/** Turns them on for this device; throws with words for the rider when it can't. */
export async function turnAlertsOn(way: AlertWay, webPushKey: string | null): Promise<void> {
  if (way === 'mac') {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission()
    localStorage.setItem(profileKey(MAC_KEY), 'on')
    markOwner()
    return
  }
  if (way === 'web') {
    if (!webPushKey) throw new Error('Notifications aren’t set up on CrankHog’s server yet.')
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for CrankHog. Allow them in your browser’s settings, then try again.')
    const reg = await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(webPushKey) }))
    const keys = sub.toJSON().keys ?? {}
    await community.pushRegister('web', sub.endpoint, keys.p256dh ?? null, keys.auth ?? null, zone())
    markOwner()
    return
  }
  if (way === 'apns') {
    const token = await apnsToken()
    await community.pushRegister('apns', token, null, null, zone())
    localStorage.setItem(profileKey(APNS_KEY), token)
    markOwner()
    return
  }
  throw new Error('This device can’t show notifications.')
}

export async function turnAlertsOff(way: AlertWay): Promise<void> {
  if (way === 'mac') {
    localStorage.setItem(profileKey(MAC_KEY), 'off')
    return
  }
  if (way === 'web') {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await community.pushUnregister(sub.endpoint)
      await sub.unsubscribe().catch(() => undefined)
    }
    return
  }
  if (way === 'apns') {
    const token = localStorage.getItem(profileKey(APNS_KEY))
    if (token) await community.pushUnregister(token)
    localStorage.removeItem(profileKey(APNS_KEY))
  }
}

/**
 * Takes this device off before signing out, and when another account has signed in on it, so it never shows one
 * account's friends to whoever uses it next. A few seconds at most; signing out goes on whatever happens. In the
 * web app every profile shares the browser's one subscription, so this takes it off for all of them.
 */
export async function dropAlertsHere(): Promise<void> {
  const way = alertWay()
  localStorage.removeItem(profileKey(OWNER_KEY))
  const work = (async () => {
    if (way === 'web') {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        if (cloudStore.getState().status.signedIn) await community.pushUnregister(sub.endpoint).catch(() => undefined)
        await sub.unsubscribe().catch(() => undefined)
      }
    }
    if (way === 'apns') {
      const token = localStorage.getItem(profileKey(APNS_KEY))
      localStorage.removeItem(profileKey(APNS_KEY))
      if (token && cloudStore.getState().status.signedIn) await community.pushUnregister(token).catch(() => undefined)
      await import('@capacitor/push-notifications').then(({ PushNotifications }) => PushNotifications.unregister()).catch(() => undefined)
    }
  })()
  await Promise.race([work.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 3000))])
}

/** Another account signed in where this device's alerts were someone else's: take them off. */
function watchAccount(): void {
  const check = () => {
    const was = localStorage.getItem(profileKey(OWNER_KEY))
    const now = owner()
    if (was && now && was !== now) {
      // another account: back to the defaults (on), its own choice to make
      localStorage.removeItem(profileKey(MAC_KEY))
      localStorage.removeItem(profileKey(APNS_ASKED_KEY))
      void dropAlertsHere()
    }
  }
  cloudStore.subscribe((s, prev) => {
    if (s.status.email !== prev.status.email) check()
  })
  check()
}

/** Asks iOS for permission and the device's token. */
async function apnsToken(): Promise<string> {
  const { PushNotifications } = await import('@capacitor/push-notifications')
  const asked = await PushNotifications.requestPermissions()
  if (asked.receive !== 'granted') throw new Error('Notifications are off for CrankHog. Turn them on in the iPhone’s Settings, then try again.')
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The iPhone didn’t answer. Try again in a minute.')), 15_000)
    void PushNotifications.addListener('registration', (t) => {
      clearTimeout(timer)
      resolve(t.value)
    })
    void PushNotifications.addListener('registrationError', () => {
      clearTimeout(timer)
      reject(new Error('The iPhone couldn’t sign up for notifications. Try again in a minute.'))
    })
    void PushNotifications.register()
  })
}

/** Where a tapped note goes: a friend's profile or Home (the morning check-in), nothing else. */
export function notePath(path: unknown): string | null {
  return typeof path === 'string' && /^\/(community\/rider\/[0-9a-f-]{36})?$/.test(path) ? path : null
}

/**
 * Starts what each app needs at launch: the iPhone app opens a tapped note's page; the Mac app looks for friends
 * starting while it's open. `open` goes to a route.
 */
export function startFriendAlerts(open: (path: string) => void): void {
  const way = alertWay()
  if (way !== 'none' && way !== 'home-screen') watchAccount()
  if (way === 'apns') {
    void import('@capacitor/push-notifications')
      .then(({ PushNotifications }) =>
        PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
          const path = notePath((a.notification.data as { path?: unknown } | undefined)?.path)
          if (path) open(path)
        }),
      )
      .catch(() => undefined)
    askOnceOnIphone()
  }
  if (way === 'mac') {
    markOwner()
    cloudStore.subscribe((s, prev) => {
      if (s.status.email !== prev.status.email) markOwner()
    })
    watchFriendsOnMac(open)
  }
}

/**
 * On by default in the iPhone app too: once signed in, and once CrankHog's server sends Apple's push, the app asks
 * iOS one time (iOS's own question, which the rider can turn down) and registers if allowed. Never again by itself:
 * after that only the switch asks, so a rider who said no or turned it off isn't asked over and over. Browsers
 * block a notification prompt nobody tapped for, so the web app keeps its switch.
 */
function askOnceOnIphone(): void {
  let trying = false
  const tryNow = async () => {
    if (trying || !cloudStore.getState().status.signedIn || localStorage.getItem(profileKey(APNS_ASKED_KEY))) return
    trying = true
    try {
      const offered = await community.rideTextsAvailable().catch(() => null)
      if (!offered?.apns) return
      localStorage.setItem(profileKey(APNS_ASKED_KEY), '1')
      await turnAlertsOn('apns', null).catch(() => undefined)
    } finally {
      trying = false
    }
  }
  cloudStore.subscribe((s, prev) => {
    if (s.status.signedIn && !prev.status.signedIn) void tryNow()
  })
  void tryNow()
}

const LOOK_MS = 60_000

function watchFriendsOnMac(open: (path: string) => void): void {
  let riding: Set<string> | null = null
  const look = async () => {
    if (!cloudStore.getState().status.signedIn || !macOn()) {
      riding = null
      return
    }
    const now = await community.friendsNow().catch(() => null)
    if (!now) return
    const seen = startedRiding(riding, now, Date.now(), RIDING_STALE_MS)
    riding = seen.riding
    // mid-ride, Ride with friends already shows who's out
    if (seen.started.length === 0 || rideStore.getState().active || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    // the server's rules (Tell my friends when I start, quiet hours, 6 hours, 10 a day), shared with the phone's
    // notes and texts, and recorded so the same start never comes twice
    const allowed = await community.alertClaim(seen.started.slice(0, 20), zone()).catch(() => [])
    for (const { userId: id, name } of allowed) {
      try {
        const n = new Notification(startedWords(name), { body: 'Open CrankHog to ride along or watch.', tag: `riding-${id}` })
        n.onclick = () => {
          window.focus()
          open(`/community/rider/${id}`)
        }
      } catch {
        // nothing to show it with
      }
    }
  }
  setInterval(() => void look(), LOOK_MS)
  void look()
}
