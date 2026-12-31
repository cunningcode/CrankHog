import { MonitorUp, Smartphone } from 'lucide-react'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Switch } from '../../ui/form'
import { PHONE_REMOTE_TESTID } from './phone-remote-on-page'
import { usePhoneRemote, type PhoneRemote } from './use-phone-remote'

// Starting the phone remote: in Settings → Remote & mini-HUD, and during a ride from its own dialog (RideButtons), for
// a rider who forgot before they set off. Both read the one server in main, so a remote started in either shows in the
// other, and opening the dialog never starts a new one over a phone already connected.

export function AllowControlSwitch({ phone }: { phone: PhoneRemote }) {
  return <Switch checked={phone.allowControl} disabled={phone.remote?.running} onChange={phone.setAllowControl} label={phone.allowControl ? 'Buttons enabled' : 'View-only'} />
}

/** The button that starts it, then the code to scan, how many phones are on it and the way to stop it. */
export function PhoneRemoteCode({ phone: { remote, busy, error, start, stop } }: { phone: PhoneRemote }) {
  return (
    <>
      {remote?.running ? (
        <div className="flex flex-wrap items-start gap-6 pt-1">
          {remote.qrDataUrl && <img src={remote.qrDataUrl} alt="QR code for the phone remote" className="size-44 rounded-xl bg-white p-2" />}
          <div className="min-w-0 space-y-2 text-sm">
            <div className="text-ink-dim">Scan with your phone camera, or open:</div>
            <code className="block break-all rounded-lg bg-panel-2 px-3 py-2 text-xs">{remote.url}</code>
            <div className="text-ink-dim" role="status">
              {remote.clients.length} connected
            </div>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void stop()}>
              Stop remote
            </Button>
          </div>
        </div>
      ) : (
        // until main has said, a remote already running mustn't be started over
        <Button size="sm" variant="primary" disabled={busy || !remote} onClick={() => void start()}>
          <Smartphone className="size-3.5" /> Start phone remote
        </Button>
      )}
      {error && (
        <div className="mt-2 text-xs text-bad" role="alert">
          {error}
        </div>
      )}
    </>
  )
}

export function LocalNetworkNote() {
  return (
    <div className="flex items-center gap-2 text-xs text-ink-faint">
      <MonitorUp className="size-3.5 shrink-0" /> macOS may ask to allow CrankHog to find devices on your local network. Allow it.
    </div>
  )
}

/** The phone remote over the ride, which goes on under it. `overlay`: over the full-window view, which sits at z-50. */
export function PhoneRemoteDialog({ open, onOpenChange, overlay = false }: { open: boolean; onOpenChange: (open: boolean) => void; overlay?: boolean }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className={overlay ? 'z-[60]' : undefined}
      overlayClassName={overlay ? 'z-[60]' : undefined}
      title="Phone remote"
      description="Live numbers and ride buttons on your phone, over your local Wi-Fi. Your ride keeps going."
    >
      <DialogBody />
    </Dialog>
  )
}

/** Mounted only while the dialog is open, so nothing asks main for the remote during the rest of the ride. */
function DialogBody() {
  const phone = usePhoneRemote()
  return (
    // Space works the switch and buttons here rather than pausing the ride (app/hotkeys.ts)
    <div className="space-y-4" data-own-space data-testid={PHONE_REMOTE_TESTID}>
      <AllowControlSwitch phone={phone} />
      <PhoneRemoteCode phone={phone} />
      <LocalNetworkNote />
    </div>
  )
}
