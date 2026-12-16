import { useEffect, useState } from 'react'
import type { OutboxItemDto } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'
import { X } from 'lucide-react'
import { useCloud } from '../cloud/runtime'
import { useRide } from '../stores/ride'
import { addedUnderOldStatusBar, dismissReinstallNotice, nothingOnlyHere, readInstallFacts, reinstallNoticeDismissed, syncedForReinstall } from './old-install'

/**
 * Over the page in a Home Screen app added before the status bar fix (old-install.ts), where iOS blurs
 * the top bar and nothing the page does can stop it. Removing the icon removes the install's storage, so
 * only for a rider signed in, once a sync has gone through with nothing held (their rides are in the
 * account), and nothing is held only here (`nothingOnlyHere`: a ride to recover, an upload on its way, another
 * profile). It still says what doesn't come back: anything changed since. Never over a ride.
 */
export function ReinstallNotice() {
  const synced = useCloud((s) => syncedForReinstall({ signedIn: s.status.signedIn, syncing: s.syncing, lastSyncAt: s.lastSyncAt, lastError: s.lastError, held: s.held }))
  const riding = useRide((s) => s.active)
  const [shown, setShown] = useState(() => !reinstallNoticeDismissed() && addedUnderOldStatusBar(readInstallFacts()))
  const recoveries = useRide((s) => s.recoveries.length)
  const uploadsWaiting = useUploadsWaiting(shown)
  const profiles = useProfileCount(shown)
  if (!shown || !synced || riding || !nothingOnlyHere({ recoveries, uploadsWaiting, profiles })) return null
  return (
    <div className="mx-4 mt-4 flex items-start gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm md:hidden" role="note">
      <div className="flex-1">
        <div className="font-semibold">Add CrankHog to your Home Screen again</div>
        <div className="text-ink-dim">
          This icon was added before an iPhone fix, so iOS blurs the top of the app. Remove it, then open CrankHog in Safari and add it from the Share menu. You'll sign in again, and your rides come back from your account. Anything changed since the last sync doesn't.
        </div>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        className="-m-1 p-1 text-ink-dim"
        onClick={() => {
          dismissReinstallNotice()
          setShown(false)
        }}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

/** Rides in the upload queue not yet done (queued, going, or stopped on an error the rider may still retry). */
function useUploadsWaiting(on: boolean): number {
  const [items, setItems] = useState<ReadonlyMap<string, OutboxItemDto>>(new Map())
  useEffect(() => {
    if (!on) return
    const take = (item: OutboxItemDto) =>
      setItems((prev) => {
        const was = prev.get(item.id)
        return was && was.updatedAt > item.updatedAt ? prev : new Map(prev).set(item.id, item)
      })
    void bridge()
      .invoke('uploads.list', {})
      .then((r) => r.items.forEach(take))
      .catch(() => setItems(new Map([['?', { status: 'queued' } as OutboxItemDto]]))) // unknown: hold off
    return bridge().on('uploads.changed', take)
  }, [on])
  return [...items.values()].filter((i) => i.status !== 'done').length
}

/** How many profiles this device has; null until known (or when it can't be read, which holds the note off). */
function useProfileCount(on: boolean): number | null {
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    void bridge()
      .invoke('profiles.list', {})
      .then((r) => live && setCount(r.profiles.length))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [on])
  return count
}
