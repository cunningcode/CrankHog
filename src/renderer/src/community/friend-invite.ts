// An invite a new rider opened, waiting for them to sign in and agree to the terms: kept by the page the link opens
// (features/community/AddFriendPage.tsx), offered again on Home and the Friends tab. Fourteen days at most, as long as
// the database counts it as an invite, and gone once it's used, refused or put away.
import { friendCode } from '@core/community/friend-invite'
import { profileKey } from '../platform/web-profiles'

const KEY = profileKey('freegaz.web.friend.inviteCode')
const KEEP_MS = 14 * 86_400_000

export function keepInvite(code: string, now = Date.now()): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: now }))
  } catch {
    // the link still works, opened again
  }
}

export function pendingInvite(now = Date.now()): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code?: unknown; at?: unknown } | null
    if (!kept || typeof kept.code !== 'string' || typeof kept.at !== 'number' || now - kept.at > KEEP_MS) return null
    return friendCode(kept.code)
  } catch {
    return null
  }
}

export function forgetInvite(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nothing kept
  }
}
