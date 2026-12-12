// While a page showing friends' presence is open (the Friends tab, a profile, or
// any page with a friend's face on it, shared.tsx), their stamps are read every
// minute rather than only with the friends list after each sync, so "On
// CrankHog" comes and goes as it happens.
import { useEffect } from 'react'
import { windowShown } from '../stores/window-shown'
import { refreshFriendsNow } from './runtime'

const EVERY_MS = 60_000
/** Going from one page with faces to the next reads them again only if they're older than this. */
const FRESH_MS = 30_000

let watching = 0
let timer: ReturnType<typeof setInterval> | null = null
let readAt = 0

const read = () => {
  readAt = Date.now()
  void refreshFriendsNow()
}

/** Keeps friends' stamps fresh while `on`; every face and page that wants it shares one timer. */
export function useFreshPresence(on = true): void {
  useEffect(() => {
    if (!on) return
    watching += 1
    if (watching === 1) {
      if (Date.now() - readAt >= FRESH_MS) read()
      timer = setInterval(() => {
        if (windowShown() && !(typeof document !== 'undefined' && document.hidden)) read()
      }, EVERY_MS)
    }
    return () => {
      watching -= 1
      if (watching === 0 && timer) {
        clearInterval(timer)
        timer = null
      }
    }
  }, [on])
}
