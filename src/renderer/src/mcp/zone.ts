// Keeps the account's time zone the rider's own, for Claude on the web and
// phone: its calls run on CrankHog's server (mcp/hosted.ts), which has no clock
// of theirs, and "tomorrow" has to be tomorrow where they are. Said once a
// launch and when the zone changes as they travel; the server keeps it only for
// a rider with Claude connected.
import { cloudStore } from '../cloud/runtime'
import { bridge } from '../platform/bridge'

/** The zone this device is in ("America/New_York"), or UTC when it won't say. */
export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function startClaudeZone(): () => void {
  let said: string | null = null
  const say = () => {
    const { available, signedIn } = cloudStore.getState().status
    if (!available || !signedIn) {
      said = null
      return
    }
    const zone = deviceZone()
    if (zone === said) return
    said = zone
    bridge()
      .invoke('claude', { op: 'zone', zone })
      .then(
        // offline, or a server without Claude: the next launch or focus says it again
        (r) => void (!r.ok && (said = null)),
        () => void (said = null),
      )
  }
  say()
  const off = cloudStore.subscribe((s, was) => {
    if (s.status.signedIn !== was.status.signedIn) say()
  })
  window.addEventListener('focus', say)
  return () => {
    off()
    window.removeEventListener('focus', say)
  }
}
