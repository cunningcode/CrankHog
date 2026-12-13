import { useEffect, useState } from 'react'
import { formatWeight, weightUnit } from '@core/units'
import { followGarminWeight, latestWeighIn, type WeighIn } from '../../health/garmin-health'
import { GARMIN_WEIGHT_KEY, setGarminConsent, useGarminConsent } from '../../plan/garmin-consent'
import { useSettings } from '../../stores/settings'
import { Field, Switch } from '../../ui/form'

// Settings → Athlete & FTP, under the weight: Use my weight from Garmin Connect (Ray's call, December 2026): a weight
// typed into Garmin Connect counts the same as a scale's. Shown only while Garmin is connected with Health shared and
// has sent a weight. A consent the rider can take back, so a kv record of its own (`garmin.consent.weight`), off until
// they turn it on; turning it off leaves the weight as it is. Credited to Garmin by name, as its brand rules ask.

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

export function GarminWeightSwitch() {
  const on = useGarminConsent(GARMIN_WEIGHT_KEY)
  const units = useSettings((s) => s.weightUnit)
  const [latest, setLatest] = useState<WeighIn | null>(null)
  useEffect(() => {
    let live = true
    void latestWeighIn().then((w) => live && setLatest(w))
    return () => {
      live = false
    }
  }, [])
  if (!latest) return null
  const shown = `${formatWeight(latest.weightKg, units)} ${weightUnit(units)}`
  return (
    <Field
      label="Use my weight from Garmin Connect"
      hint="Each new weight in Garmin Connect, typed in there or from a Garmin scale, becomes your weight here, unless you type one here on its day or later. It then goes where a weight you type goes: your W/kg, the coach and Claude, crew race predictions, and the weight friends see on your rides. Turning it off keeps your weight as it is."
    >
      <div className="space-y-1">
        <Switch checked={on} onChange={(v) => void setGarminConsent(GARMIN_WEIGHT_KEY, v).then(() => v && void followGarminWeight())} label={on ? 'On' : 'Off'} />
        <p className="text-xs text-ink-dim" data-testid="garmin-weight-latest">
          Your latest weight in Garmin Connect: <span className="font-display tabular text-ink">{shown}</span> on {DAY.format(new Date(`${latest.day}T12:00:00`))}
        </p>
      </div>
    </Field>
  )
}
