import { useEffect, useState } from 'react'
import { followGarminHeartRate, garminHeartRate, type GarminHeart } from '../../health/garmin-health'
import { GARMIN_HEART_KEY, setGarminConsent, useGarminConsent } from '../../plan/garmin-consent'
import { Field, Switch } from '../../ui/form'

// Settings → Athlete & FTP, under Resting HR: Use my heart rate from Garmin Connect (Ray's call, December 2026: a
// switch of its own beside the weight's, and like it never filling an empty field). Garmin's resting heart rate
// becomes the rider's, and a higher max on a Garmin activity raises theirs; Garmin doesn't share threshold heart rate.
// Shown only once Garmin has sent one or the other. A consent the rider can take back, so a kv record of its own
// (`garmin.consent.heartRate`), off until they turn it on; turning it off leaves the numbers as they are. Credited to
// Garmin by name, as its brand rules ask.

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

export function GarminHeartRateSwitch() {
  const on = useGarminConsent(GARMIN_HEART_KEY)
  const [heart, setHeart] = useState<GarminHeart | null>(null)
  useEffect(() => {
    let live = true
    void garminHeartRate().then((h) => live && setHeart(h))
    return () => {
      live = false
    }
  }, [])
  if (!heart || (!heart.rest && !heart.peak)) return null
  return (
    <Field
      label="Use my heart rate from Garmin Connect"
      hint="Your resting HR becomes Garmin Connect’s, the middle of your last 7 days there, when that’s 2 bpm or more off. Your max HR goes up when a Garmin activity sees a higher one, never down and never for a one-off spike. An empty field stays empty, and a number you type here stands over anything from Garmin up to that day. Garmin doesn’t share threshold HR, so that one stays yours to set. They go where numbers you type go: your heart-rate zones (on the rides friends see too), the coach and Claude, and crew race predictions. Turning it off keeps them as they are."
    >
      <div className="space-y-1">
        <Switch checked={on} onChange={(v) => void setGarminConsent(GARMIN_HEART_KEY, v).then(() => v && void followGarminHeartRate())} label={on ? 'On' : 'Off'} />
        {heart.rest && (
          <p className="text-xs text-ink-dim" data-testid="garmin-rest-hr">
            Your resting HR in Garmin Connect lately: <span className="font-display tabular text-ink">{heart.rest.bpm} bpm</span>, the middle of {heart.rest.days} days to {DAY.format(new Date(`${heart.rest.day}T12:00:00`))}
          </p>
        )}
        {heart.peak && (
          <p className="text-xs text-ink-dim" data-testid="garmin-max-hr">
            The highest on a Garmin activity in 90 days: <span className="font-display tabular text-ink">{heart.peak.maxHr} bpm</span> on {DAY.format(new Date(heart.peak.startedAt))}
          </p>
        )}
      </div>
    </Field>
  )
}
