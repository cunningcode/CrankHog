import { useState } from 'react'
import { X } from 'lucide-react'
import { useCloud } from '../cloud/runtime'
import { useRide } from '../stores/ride'
import { addedUnderOldStatusBar, dismissReinstallNotice, readInstallFacts, reinstallNoticeDismissed, syncedForReinstall } from './old-install'

/**
 * Over the page in a Home Screen app added before the status bar fix (old-install.ts), where iOS blurs
 * the top bar and nothing the page does can stop it. Removing the icon removes the install's storage, so
 * only for a rider signed in, once a sync has gone through with nothing held (their rides are in the
 * account), and it says what doesn't come back: other profiles, and anything changed since. Never over a ride.
 */
export function ReinstallNotice() {
  const synced = useCloud((s) => syncedForReinstall({ signedIn: s.status.signedIn, syncing: s.syncing, lastSyncAt: s.lastSyncAt, lastError: s.lastError, held: s.held }))
  const riding = useRide((s) => s.active)
  const [shown, setShown] = useState(() => !reinstallNoticeDismissed() && addedUnderOldStatusBar(readInstallFacts()))
  if (!shown || !synced || riding) return null
  return (
    <div className="mx-4 mt-4 flex items-start gap-3 rounded-2xl border border-line bg-panel px-4 py-3 text-sm md:hidden" role="note">
      <div className="flex-1">
        <div className="font-semibold">Add CrankHog to your Home Screen again</div>
        <div className="text-ink-dim">
          This icon was added before an iPhone fix, so iOS blurs the top of the app. Remove it, then open CrankHog in Safari and add it from the Share menu. You'll sign in again, and your rides come back from your account. Other profiles on this iPhone, and anything not yet synced, don't.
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
