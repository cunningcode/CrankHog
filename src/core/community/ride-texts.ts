// Texts when friends ride (December 2026, migration *_friend_ride_texts.sql,
// supabase/functions/texts/): a rider gives a mobile number, proves it with a
// code texted to it, and gets a text when a friend starts riding. The number
// lives only in the database and Twilio; the app only ever sees its last four
// digits.

import { hasBlockedWords } from './filter'

/** What the rider's app knows of their texts (ride_texts_me). */
export interface RideTexts {
  /** The proven number's last four digits, or null. */
  phoneEnd: string | null
  verified: boolean
  on: boolean
  /** Friends get a text when this rider starts (on unless they say not). */
  tellFriends: boolean
  /** A code went out in the last 10 minutes and hasn't been typed. */
  codeWaiting: boolean
  /** The number replied STOP to CrankHog. */
  stopped: boolean
}

export const NO_RIDE_TEXTS: RideTexts = { phoneEnd: null, verified: false, on: false, tellFriends: true, codeWaiting: false, stopped: false }

/** The database's row, read with care. */
export function readRideTexts(rows: unknown): RideTexts {
  const r = (Array.isArray(rows) ? rows[0] : null) as Record<string, unknown> | null | undefined
  if (!r) return NO_RIDE_TEXTS
  const end = typeof r.phone_end === 'string' && /^[0-9]{4}$/.test(r.phone_end) ? r.phone_end : null
  return {
    phoneEnd: end,
    verified: r.verified === true && end !== null,
    on: r.texts_on === true,
    tellFriends: r.tell_friends !== false,
    codeWaiting: r.code_waiting === true,
    stopped: r.stopped === true,
  }
}

/**
 * A number as typed, written in full (E.164: +15552345678), or null when it can't be one. US and Canadian numbers
 * only: CrankHog's toll-free number texts nowhere else, and other countries' numbers are where SMS pumping lives.
 */
/** A US or Canadian mobile number written in full, the only ones texts go to (the database holds to it too). */
export const NANP = /^\+1[2-9][0-9]{2}[2-9][0-9]{6}$/

export function phoneE164(typed: string): string | null {
  const t = typed.trim()
  if (!t || /[^0-9+()\-.\s]/.test(t)) return null
  const plus = t.startsWith('+') || t.startsWith('00')
  let digits = t.replace(/[^0-9]/g, '')
  if (t.startsWith('00')) digits = digits.slice(2)
  if (!plus) {
    if (digits.length === 10) digits = `1${digits}`
    else if (!(digits.length === 11 && digits.startsWith('1'))) return null
  }
  // North American numbers only: area code and exchange never start with 0 or 1
  return NANP.test(`+${digits}`) ? `+${digits}` : null
}

/** "the number ending 4567" */
export const numberWords = (end: string): string => `the number ending ${end}`

/** What CrankHog's server sends (the texts function's status): texts, and push for the web app and the iPhone app. */
export interface AlertsAvailable {
  texts: boolean
  /** The Web Push application server key, or null when the web app can't be notified. */
  webPushKey: string | null
  apns: boolean
}

export const NO_ALERTS: AlertsAvailable = { texts: false, webPushKey: null, apns: false }

export function readAlertsAvailable(r: unknown): AlertsAvailable {
  const o = (r ?? {}) as { available?: unknown; push?: { web?: unknown; apns?: unknown } | null }
  const key = typeof o.push?.web === 'string' && /^[A-Za-z0-9_-]{80,100}$/.test(o.push.web) ? o.push.web : null
  return { texts: o.available === true, webPushKey: key, apns: o.push?.apns === true }
}

/**
 * The Mac app's own notice (no push service reaches a Mac app): friends whose "Riding now" stamp came on since the
 * last look. The first look only learns who's riding, so opening the app never announces rides already going.
 */
export function startedRiding(
  before: ReadonlySet<string> | null,
  rows: readonly { userId: string; ridingAt: number | null }[],
  now: number,
  stale: number,
): { riding: Set<string>; started: string[] } {
  const riding = new Set(rows.filter((r) => r.ridingAt !== null && Math.abs(now - r.ridingAt) < stale).map((r) => r.userId))
  return { riding, started: before ? [...riding].filter((id) => !before.has(id)) : [] }
}

/** The note's words: the friend's first name, or "A friend". */
export function startedWords(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? ''
  return `${first && first !== 'Rider' && !hasBlockedWords(first) ? first : 'A friend'} just started riding`
}
