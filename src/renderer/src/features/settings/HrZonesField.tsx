// Settings → Athlete & FTP: the rider's heart-rate zones, Garmin's five, from the
// best source there is (core/metrics/hr-zones5.ts, db/hr-zones.ts). Read only:
// a max set above, the rider's Garmin's FIT files, their rides, intervals.icu or
// their birthday move them.
import { useLiveQuery } from 'dexie-react-hooks'
import { hrZoneRanges, ZONE_SOURCE_WORDS, type HrZones } from '@core/metrics/hr-zones5'
import { hrZonesNow } from '../../db/athlete-repo'
import { Field } from '../../ui/form'
import { HR_ZONE_LABELS, zoneVar } from '../../ui/zones'

export function HrZonesField() {
  const zones = useLiveQuery(() => hrZonesNow(), [])
  return zones ? <HrZonesTable zones={zones} /> : null
}

export function HrZonesTable({ zones }: { zones: HrZones }) {
  return (
    <Field
      label="Heart-rate zones"
      hint={`${zones.own ? 'Your Garmin’s own zones, from its FIT files.' : 'Five zones by % of your max HR, from 50 % up.'} Anything under Zone 1 counts as Zone 1. The ride screen, your rides and your coach go by them.`}
    >
      <table className="w-full max-w-sm text-sm" data-testid="athlete-hr-zones">
        <tbody>
          {hrZoneRanges(zones.bottoms).map((r, i) => (
            <tr key={i} className="border-b border-line/50 last:border-0">
              <td className="py-1.5">
                <span className="inline-flex items-center gap-2">
                  <span className="size-2.5 rounded-sm" style={{ background: zoneVar(i) }} aria-hidden />
                  {HR_ZONE_LABELS[i]}
                </span>
              </td>
              <td className="tabular py-1.5 text-right text-ink-dim">{r.hi === null ? `${r.lo}+` : `${r.lo}–${r.hi}`} bpm</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-ink-dim" data-testid="athlete-hr-zones-source">
        {ZONE_SOURCE_WORDS[zones.source]} · Max {zones.maxHr} bpm{zones.floored ? ' (raised to fit what your strap has seen)' : ''}
      </p>
    </Field>
  )
}
