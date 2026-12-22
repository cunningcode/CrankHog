import { Link } from '@tanstack/react-router'
import { useLiveQuery } from 'dexie-react-hooks'
import { HeartPulse } from 'lucide-react'
import { garminHeartInUse } from '../../health/garmin-health'
import { GARMIN_HEART_KEY, garminConsentAnswered, setGarminConsent } from '../../plan/garmin-consent'
import { Button } from '../../ui/Button'

// Home's one-time note that heart rate comes from Garmin Connect: Use my heart rate from Garmin Connect starts on
// (Ray's call, December 2026), so a rider who never touched the switch is told, once Garmin has changed something, with
// the way to turn it off beside it. Either answer is kept as theirs, on every device.
export function GarminHeartNote() {
  const show = useLiveQuery(async () => !(await garminConsentAnswered(GARMIN_HEART_KEY)) && (await garminHeartInUse()), []) ?? false
  if (!show) return null
  const answer = (on: boolean) => void setGarminConsent(GARMIN_HEART_KEY, on)
  return (
    <section className="mt-4 rounded-2xl border border-line bg-panel px-5 py-4" aria-label="Heart rate from Garmin Connect" data-testid="garmin-heart-note">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
        <HeartPulse className="size-4 text-accent" aria-hidden /> Your heart rate now comes from Garmin Connect
      </h2>
      <p className="mt-1 text-sm text-ink-dim">
        CrankHog uses the heart-rate zones set on your Garmin, and its resting and max heart rate where you’ve set yours. They set the zones on your rides, your Hogbucks and your crew race predictions. You can change this in{' '}
        <Link to="/settings" search={{ tab: 'athlete' }} className="text-accent underline underline-offset-2">
          Settings
        </Link>{' '}
        at any time.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => answer(true)}>
          Got it
        </Button>
        <Button size="sm" variant="ghost" onClick={() => answer(false)}>
          Turn it off
        </Button>
      </div>
    </section>
  )
}
