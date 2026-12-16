import { HR_ZONE_NAMES, hrZoneNow, hrZoneRangeWords } from '@core/metrics/hr-zones5'
import { useHrBottoms } from '../../db/use-athlete'
import { useLive } from '../../stores/live'
import { MetricTile } from '../../ui/MetricTile'
import { hrZoneVar } from '../../ui/zones'

/**
 * The live heart rate on the ride screen, in its zone's colour, Garmin's (Ray, December 2026), with the zone named
 * under it, and on the big tile its heart rates too ("Z4 Threshold · 164–179 bpm"), so colour is never the only cue.
 * Without a reading, a dash and no colour.
 */
export function HeartRateTile({ size, testId }: { size: 'md' | 'lg'; testId: string }) {
  const hr = useLive((f) => f.hr)
  const bottoms = useHrBottoms()
  const bpm = hr === null ? null : Math.round(hr)
  const z = hrZoneNow(bpm, bottoms)
  const range = z !== null && size === 'lg' ? hrZoneRangeWords(z, bottoms) : null
  return (
    <MetricTile
      label="Heart rate"
      value={bpm}
      unit="bpm"
      size={size}
      accent="var(--color-hr)"
      tone={z === null ? undefined : hrZoneVar(z)}
      sub={z === null ? undefined : `Z${z + 1} ${HR_ZONE_NAMES[z]}${range ? ` · ${range}` : ''}`}
      testId={testId}
    />
  )
}
