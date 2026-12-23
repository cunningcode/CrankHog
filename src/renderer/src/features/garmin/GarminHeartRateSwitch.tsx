import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { hrZoneRanges } from '@core/metrics/hr-zones5'
import { connectZones } from '../../db/hr-zones'
import { followGarminHeartRate, garminHeartRate, type GarminHeart } from '../../health/garmin-health'
import { followGarminZones } from '../../health/garmin-zones'
import { GARMIN_HEART_KEY, setGarminConsent, useGarminConsent } from '../../plan/garmin-consent'
import { Field, Switch } from '../../ui/form'

// Settings → Athlete & FTP, under Resting HR: Use my heart rate from Garmin Connect (Ray's call, December 2026: a
// switch of its own beside the weight's, on until the rider turns it off). The zones set on the rider's Garmin become
// theirs (health/garmin-zones.ts), Garmin's resting heart rate becomes theirs, and a higher max on a Garmin activity
// raises theirs, neither filling an empty field; Garmin doesn't share threshold heart rate. Shown only once Garmin has
// sent one of them. A consent the rider can take back, so a kv record of its own (`garmin.consent.heartRate`); turning
// it off puts the zones back to the next source and leaves the two numbers as they are. Credited to Garmin by name, as
// its brand rules ask.

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

export function GarminHeartRateSwitch() {
  const on = useGarminConsent(GARMIN_HEART_KEY)
  const zones = useLiveQuery(() => connectZones(), [])
  const [heart, setHeart] = useState<GarminHeart | null>(null)
  useEffect(() => {
    let live = true
    void garminHeartRate().then((h) => live && setHeart(h))
    return () => {
      live = false
    }
  }, [])
  if (!zones && !heart?.rest && !heart?.peak) return null
  return (
    <Field
      label="Use my heart rate from Garmin Connect"
      hint="The heart-rate zones set on your Garmin become yours, from your newest activity with them. Your resting HR becomes Garmin Connect’s, the middle of your last 7 days there, when that’s 2 bpm or more off. Your max HR goes up when a Garmin activity sees a higher one, never down and never for a one-off spike. An empty field stays empty, and a number you type here stands over anything from Garmin up to that day. Garmin doesn’t share threshold HR, so that one stays yours to set. They set your zones (on the rides friends see too), your Hogbucks and your crew race predictions. Your coach gets them only with Let my coach see Garmin data on, and Claude Desktop and Claude Code never do. Turning it off puts your zones back and keeps your resting and max HR as they are."
    >
      <div className="space-y-1">
        <Switch checked={on} onChange={(v) => void setGarminConsent(GARMIN_HEART_KEY, v).then(() => v && void followGarminHeartRate().then(() => followGarminZones()))} label={on ? 'On' : 'Off'} />
        {zones && (
          <p className="text-xs text-ink-dim" data-testid="garmin-zones">
            Zones set on your Garmin: <span className="font-display tabular text-ink">{hrZoneRanges(zones.bottoms).map((z) => z.lo).join(', ')} bpm</span>
            {zones.maxHr !== null && (
              <>
                {' '}
                and up, with a max of <span className="font-display tabular text-ink">{zones.maxHr} bpm</span>
              </>
            )}
            , from your activity on {DAY.format(new Date(zones.at))}
          </p>
        )}
        {heart?.rest && (
          <p className="text-xs text-ink-dim" data-testid="garmin-rest-hr">
            Your resting HR in Garmin Connect lately: <span className="font-display tabular text-ink">{heart.rest.bpm} bpm</span>, the middle of {heart.rest.days} days to {DAY.format(new Date(`${heart.rest.day}T12:00:00`))}
          </p>
        )}
        {heart?.peak && (
          <p className="text-xs text-ink-dim" data-testid="garmin-max-hr">
            The highest on a Garmin activity in 90 days: <span className="font-display tabular text-ink">{heart.peak.maxHr} bpm</span> on {DAY.format(new Date(heart.peak.startedAt))}
          </p>
        )}
      </div>
    </Field>
  )
}
