// Settings → Athlete & FTP: the rider's heart-rate zones, Garmin's five, from the
// best source there is (core/metrics/hr-zones5.ts, db/hr-zones.ts). The table is
// read only: a max set above, the rider's Garmin's FIT files, their WHOOP,
// intervals.icu or their birthday move it. Their Garmin's zones, then their WHOOP's max, come first, and
// they can overrule them with their own max (Ray: "garmin first, but you can
// overrule"): typing one above does, and so does the choice under the table.
import { useLiveQuery } from 'dexie-react-hooks'
import { hrZoneRanges, ZONE_SOURCE_WORDS, type HrZones } from '@core/metrics/hr-zones5'
import { hrZonesChoiceNow } from '../../db/athlete-repo'
import { setOwnMaxFirst, type HrZonesChoice } from '../../db/hr-zones'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/form'
import { HR_ZONE_LABELS, hrZoneVar } from '../../ui/zones'

export function HrZonesField() {
  const choice = useLiveQuery(() => hrZonesChoiceNow(), [])
  return choice ? <HrZonesTable zones={choice.zones} choice={choice} /> : null
}

export function HrZonesTable({ zones, choice }: { zones: HrZones; choice?: HrZonesChoice }) {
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
                  <span className="size-2.5 rounded-sm" style={{ background: hrZoneVar(i) }} aria-hidden />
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
      {choice && <WornOrYours choice={choice} />}
    </Field>
  )
}

/** With the rider's Garmin's zones or WHOOP's max in hand: which comes first, that or the max set above, and the switch between. */
function WornOrYours({ choice }: { choice: HrZonesChoice }) {
  const { garmin, whoop, setMax, ownFirst } = choice
  if (!garmin && whoop === null) return null
  const name = garmin ? 'Garmin' : 'WHOOP'
  const max = garmin ? garmin.maxHr : whoop
  const theirs = garmin?.own ? `its own zones, max ${max} bpm` : `max ${max} bpm`
  return (
    <div className="mt-2 flex max-w-sm flex-col items-start gap-1.5 text-xs text-ink-dim" data-testid="athlete-hr-zones-choice">
      {ownFirst ? (
        <>
          <span>Your max HR overrules your {name}’s ({theirs}).</span>
          <Button size="sm" variant="secondary" onClick={() => void setOwnMaxFirst(false)}>
            Use my {name}’s
          </Button>
        </>
      ) : setMax !== null ? (
        <>
          <span>
            Your {name}’s {garmin ? 'come' : 'comes'} first. Your max HR above is {setMax} bpm.
          </span>
          <Button size="sm" variant="secondary" onClick={() => void setOwnMaxFirst(true)}>
            Use {setMax} instead
          </Button>
        </>
      ) : (
        <span>
          Your {name}’s {garmin ? 'come' : 'comes'} first. Type a max HR above to use your own instead.
        </span>
      )}
    </div>
  )
}
