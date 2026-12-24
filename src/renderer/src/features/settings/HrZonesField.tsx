// Settings → Athlete & FTP: the rider's heart-rate zones, Garmin's five, from the
// best source there is (core/metrics/hr-zones5.ts, db/hr-zones.ts). The table is
// read only; under it the rider picks where the zones come from, out of the sources
// they have: their Garmin, their WHOOP, intervals.icu, the max typed above or their
// age, best first (Ray, December 2026: "a pretty easy switch"). Typing a max above
// picks it too.
import { useLiveQuery } from 'dexie-react-hooks'
import { hrZoneRanges, ZONE_SOURCE_WORDS, type HrZones, type ZoneSource } from '@core/metrics/hr-zones5'
import { hrZonesChoiceNow } from '../../db/athlete-repo'
import { chooseZoneSource, type HrZonesChoice } from '../../db/hr-zones'
import { Field } from '../../ui/form'
import { track } from '../../usage/track'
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
      {choice && <SourcePicker choice={choice} />}
    </Field>
  )
}

/** Where the zones come from, when the rider has more than one source: each with its max, and a tap to switch. */
function SourcePicker({ choice }: { choice: HrZonesChoice }) {
  const { zones, options } = choice
  const typeOne = !options.some((z) => z.source === 'set') && <p className="mt-1.5 text-xs text-ink-dim">Type a max HR above to use your own instead.</p>
  if (options.length < 2) return options.length === 1 ? typeOne || null : null
  // the best one is what they'd get without choosing, so picking it leaves a better one free to take over later
  const pick = (z: HrZones) => {
    track('zones.source', { source: z.source })
    void chooseZoneSource(z === options[0] ? null : z.source)
  }
  return (
    <fieldset className="mt-3 max-w-sm" data-testid="athlete-hr-zones-choice">
      <legend className="mb-1.5 text-xs text-ink-dim">Get my zones from</legend>
      <div className="divide-y divide-line/50 rounded-lg border border-line">
        {options.map((z) => (
          <label key={z.source} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-panel-2">
            <input type="radio" name="hr-zones-source" className="accent-accent" checked={z.source === zones.source} onChange={() => pick(z)} />
            <span className="flex-1">{SOURCE_NAME[z.source]}</span>
            <span className="tabular text-ink-dim">max {z.maxHr} bpm</span>
          </label>
        ))}
      </div>
      {typeOne}
    </fieldset>
  )
}

const SOURCE_NAME: Record<ZoneSource, string> = {
  garmin: 'Garmin',
  whoop: 'WHOOP',
  intervals: 'intervals.icu',
  set: 'The max HR I typed',
  age: 'My age (220 minus age)',
  learned: 'My rides',
  guess: 'A starting guess',
}
