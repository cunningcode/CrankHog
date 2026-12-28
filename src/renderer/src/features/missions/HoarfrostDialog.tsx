import { useState } from 'react'
import { footageBytes } from '@core/missions/hoarfrost'
import { isNative } from '../../platform/native'
import { closeHoarfrost, downloadFootage, startHoarfrost, useHoarfrost } from '../../missions/hoarfrost'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { useReducedMotion } from '../../ui/use-reduced-motion'

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`

/** The mission's briefing: what it asks of the rider, the footage to fetch the first time, and the way in. */
export function HoarfrostDialog() {
  const asked = useHoarfrost((s) => s.asked)
  const footage = useHoarfrost((s) => s.footage)
  const still = useReducedMotion()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = footage?.state === 'ready'
  const downloading = footage?.state === 'downloading'

  const go = async () => {
    setBusy(true)
    setError(null)
    try {
      const s = ready ? footage : await downloadFootage()
      if (s.state !== 'ready') throw new Error(s.error ?? 'The footage didn’t download.')
      await startHoarfrost()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={asked}
      onOpenChange={(open) => !open && !busy && closeHoarfrost()}
      title="Operation Hoarfrost"
      description="A hidden mission, about three minutes."
      footer={
        <>
          <Button variant="ghost" onClick={closeHoarfrost} disabled={busy}>
            Not now
          </Button>
          <Button variant="primary" onClick={() => void go()} disabled={busy} data-testid="hoarfrost-start">
            {downloading ? `Downloading ${mb(footage.receivedBytes)} of ${mb(footage.totalBytes)}` : busy ? 'Starting' : ready ? 'Start the mission' : `Download ${mb(footageBytes(isNative()))} and start`}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-ink-dim" data-testid="hoarfrost-briefing">
        <p>Climb the north face of Tusk Ridge at 80 to 95 % of your FTP, and hold on through the gusts. Slip into the boar fuel depot under 60 %, or they hear you. Then outrun them on the sled: three sprints, all out, and a jump.</p>
        <p>It rides as a workout, saved with a lap for each scene. Finish it on a real ride and the Hoarfrost kit is yours.</p>
        {still && <p data-testid="hoarfrost-still">Reduce Motion is on, so the footage shows as still pictures, without its sound.</p>}
        {!ready && <p>The footage downloads once ({mb(footageBytes(isNative()))}) and stays on this device for next time.</p>}
        {error && (
          <p className="text-bad" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
