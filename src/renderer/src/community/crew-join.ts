// A crew code waiting for the rider to sign in (or agree to the terms): kept by
// the join page (features/community/JoinCrewPage.tsx) and offered by the Crews
// tab's "Join with a code". Seven days at most, and gone once it's used or
// refused. A convenience: a private window, or storage that's blocked, just
// forgets it.
import { profileKey } from '../platform/web-profiles'
// the open profile's (web-profiles.ts): the code is for whoever opened the link
const KEY = profileKey('freegaz.web.crew.joinCode')
const KEEP_MS = 7 * 86_400_000

export function keepJoinCode(code: string, now = Date.now()): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: now }))
  } catch {
    // the code is still on the page to type in
  }
}

export function pendingJoinCode(now = Date.now()): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code?: unknown; at?: unknown } | null
    if (!kept || typeof kept.code !== 'string' || typeof kept.at !== 'number') return null
    if (now - kept.at > KEEP_MS || kept.at > now + 60_000) {
      forgetJoinCode()
      return null
    }
    return kept.code
  } catch {
    return null
  }
}

export function forgetJoinCode(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nothing kept
  }
}
