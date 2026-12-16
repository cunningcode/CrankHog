import { useEffect, useState } from 'react'
import type { OutboxItemDto } from '@shared/ipc/contract'
import { bridge } from '../platform/bridge'
import { X } from 'lucide-react'
import { useCloud } from '../cloud/runtime'
import { useRide } from '../stores/ride'
import { addedUnderOldStatusBar, dismissReinstallNotice, readInstallFacts, reinstallNoticeDismissed, reinstallNoticeShows, syncedForReinstall } from './old-install'

/** Where this install was added from, to open in Safari: the web app's own address, as the address bar shows it. */
const webAppAddress = (): string => `${location.host}${location.pathname}`.replace(/\/(index\.html)?$/, '')

/**
 * Over the page in a Home Screen app added before the status bar fix (old-install.ts), where iOS blurs
 * the top bar and nothing the page does can stop it. Removing the icon removes the install's storage, so
 * only for a rider signed in, once every change here is in the account (synced, nothing held, nothing
 * waiting for the next pass), and nothing is held only here (`nothingOnlyHere`: a ride to recover, an upload
 * on its way, another profile). It says what doesn't come back: the browser's copies of the last 30 days'
 * FIT files (fit-stash.ts), which FIT file and Send to Strava read. Never over a ride.
 */
export function ReinstallNotice() {
  const synced = useCloud((s) =>
    syncedForReinstall({ signedIn: s.status.signedIn, syncing: s.syncing, lastSyncAt: s.lastSyncAt, lastError: s.lastError, held: s.held, pending: s.pending }),
  )
  const riding = useRide((s) => s.active || s.saving)
  const [oldInstall, setOldInstall] = useState(() => !reinstallNoticeDismissed() && addedUnderOldStatusBar(readInstallFacts()))
  const recoveries = useRide((s) => s.recoveries.length)
  const uploadsWaiting = useUploadsWaiting(oldInstall)
  const profiles = useProfileCount(oldInstall)
  if (!reinstallNoticeShows({ oldInstall, synced, riding, recoveries, uploadsWaiting, profiles })) return null
  return (
    <div className="mx-4 mt-4 flex items-start gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm md:hidden" role="note" data-testid="reinstall-notice">
      <div className="flex-1 space-y-1.5">
        <div className="font-semibold">Add CrankHog to your Home Screen again</div>
        <p className="text-ink-dim">
          This icon was added before CrankHog fixed its top bar, so iOS blurs the top of the app. Remove the icon, then open{' '}
          <span className="font-semibold text-ink select-all">{webAppAddress()}</span> in Safari. Tap ••• beside the address bar, then Share, then Add to
          Home Screen, and leave Open as Web App on.
        </p>
        <p className="text-ink-dim">
          You'll sign in again, and your rides come back from your account, but not their FIT files. Rides from the last 30 days lose FIT file and Send to
          Strava, so save or send any you need first.
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        className="-m-1 p-1 text-ink-dim"
        onClick={() => {
          dismissReinstallNotice()
          setOldInstall(false)
        }}
      >
        <X className="size-4" />
      </button>
    </div>
  )
}

/**
 * Rides on their way to Strava from here, queued or going; null until the queue's been read, and when it can't
 * be (which holds the note off). One stopped on an error doesn't count: the rider sees it on the ride, and the
 * note says Send to Strava doesn't come back. Every account's rides count, as the list doesn't say whose each is.
 */
function useUploadsWaiting(on: boolean): number | null {
  const [queue, setQueue] = useState<{ listed: boolean; items: ReadonlyMap<string, OutboxItemDto> }>({ listed: false, items: new Map() })
  useEffect(() => {
    if (!on) return
    let live = true
    const merge = (items: ReadonlyMap<string, OutboxItemDto>, more: readonly OutboxItemDto[]) => {
      const next = new Map(items)
      for (const item of more) {
        const was = next.get(item.id)
        if (!was || was.updatedAt <= item.updatedAt) next.set(item.id, item)
      }
      return next
    }
    const off = bridge().on('uploads.changed', (item) => setQueue((q) => ({ ...q, items: merge(q.items, [item]) })))
    void bridge()
      .invoke('uploads.list', {})
      .then((r) => live && setQueue((q) => ({ listed: true, items: merge(q.items, r.items) })))
      .catch(() => undefined) // never listed: held off
    return () => {
      live = false
      off()
    }
  }, [on])
  if (!queue.listed) return null
  return [...queue.items.values()].filter((i) => i.status === 'queued' || i.status === 'uploading').length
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
