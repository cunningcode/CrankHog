// The KICKR CLIMB on the Devices page: it pairs with the KICKR, so it has no
// card. Saying there's one turns on its choice by each ride's route and, where
// the KICKR lets an app tilt it, following the hills in ERG.
import { useState } from 'react'
import { useDevices } from '../../stores/devices'
import { tryTilt, useClimb } from '../../runtime/climb'
import { patchSettings, useSettings } from '../../stores/settings'
import { useRide } from '../../stores/ride'
import { Button } from '../../ui/Button'
import { Switch } from '../../ui/form'

const TRY_PCT = 5

export function ClimbNote() {
  const climb = useSettings((s) => s.climb)
  const tilt = useClimb()
  const riding = useRide((s) => s.active)
  const connected = useDevices((s) => s.devices.some((d) => d.role === 'trainer' && d.state === 'connected'))
  const [up, setUp] = useState(false)
  const says = !connected
    ? 'Connect your KICKR to see whether it can tilt the CLIMB in ERG too.'
    : tilt?.status === 'ready'
      ? tilt.locked
        ? 'Your CLIMB is locked. Tap the center button on its remote to unlock it.'
        : 'Your KICKR can tilt it in ERG too. New, and not tried on every KICKR yet: see that it moves before you ride.'
      : tilt?.status === 'opening'
        ? 'Asking your KICKR…'
        : 'Your KICKR hasn’t offered its tilt control, so the CLIMB follows the hills in Road and Slope and stays put in ERG. If you paired the KICKR before this version, disconnect it above and pick it from the list again.'
  const tryIt = async () => {
    if (await tryTilt(up ? 0 : TRY_PCT)) setUp(!up)
  }
  return (
    <div className="mt-4 space-y-3 rounded-2xl border border-line bg-panel px-5 py-4 text-sm" data-testid="climb-note">
      <div className="flex items-center justify-between gap-4">
        <p className="font-medium">Have a KICKR CLIMB?</p>
        <Switch checked={climb.have} onChange={(have) => void patchSettings({ climb: { ...climb, have } })} label="I have a KICKR CLIMB" />
      </div>
      <p className="text-ink-dim">
        It pairs with your KICKR, not with CrankHog, so it has no card here. Hold the center button on its remote for 3 seconds, then hold the remote near the KICKR until the white light stays on. Tap the center button to unlock it before each ride.{' '}
        {climb.have ? 'By each ride’s route you pick whether it follows the hills or stays level.' : 'It follows the grade in Road and Slope, and doesn’t tilt in ERG. Turn this on to choose ride by ride, and to try it in ERG.'}{' '}
        <a href="https://support.wahoofitness.com/hc/en-us/articles/115001263184-Pair-the-CLIMB-to-a-Wahoo-smart-trainer" target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
          Wahoo's steps
        </a>
      </p>
      {climb.have && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <p className="min-w-48 flex-1 text-ink-dim" role="status" data-testid="climb-status">
            {says}
          </p>
          {tilt?.status === 'ready' && !riding && (
            <Button size="sm" onClick={() => void tryIt()} data-testid="climb-try" title="Hold the bike steady: the front wheel moves">
              {up ? 'Back to level' : `Try it: tilt to ${TRY_PCT} %`}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
