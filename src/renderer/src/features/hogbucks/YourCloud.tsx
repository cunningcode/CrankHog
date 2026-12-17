import { owns, shopItem } from '@core/hogbucks/shop'
import { isSkyRide, SKY_ENTRANCE_IDS, SKY_RIDE_IDS, skyItemOn } from '@core/hogbucks/sky'
import { setSkyItem, useSkyChoice } from '../../hogbucks/sky'
import { useHogbucks } from '../../hogbucks/store'
import { Field, Section, Select, Switch } from '../../ui/form'
import { useNow } from '../../ui/useNow'
import { isNative } from '../../platform/native'

// Your ride in the sky: which of the shop's rides the rider watches friends
// from, and which entrance they arrive by (kv `hogbucks.cloud`, synced). One of
// each at a time, or none. In the shop's item dialog, and in Settings →
// Community.

const NOTE = 'Everyone sees it: the friend you watch and everyone watching with you.'

/** The switch in a ride's or an entrance's shop dialog, once it's the rider's. */
export function UseInSky({ id }: { id: string }) {
  const choice = useSkyChoice()
  const on = skyItemOn(choice, id)
  const ride = isSkyRide(id)
  const other = ride ? choice.ride : choice.entrance
  const otherName = other && other !== id ? shopItem(other)?.name : null
  return (
    <div className="mt-3 space-y-1" data-testid="sky-use">
      <Switch checked={on} onChange={(v) => void setSkyItem(id, v)} label={ride ? 'Watch from it' : 'Arrive this way'} />
      <p className="text-xs text-ink-faint">
        {otherName ? `One at a time: this puts away your ${otherName}. ` : 'One at a time. '}
        {NOTE}
      </p>
    </div>
  )
}

/** Settings → Community → Your ride in the sky: the owned rides and entrances, one of each. Nothing until they own one. */
export function YourCloudSection() {
  const owned = useHogbucks((s) => s.owned)
  const choice = useSkyChoice()
  const now = useNow(60_000)
  const rides = SKY_RIDE_IDS.filter((id) => owns(owned, id, now) && !(isNative() && shopItem(id)?.noPhone))
  const entrances = SKY_ENTRANCE_IDS.filter((id) => owns(owned, id, now))
  if (rides.length === 0 && entrances.length === 0) return null
  return (
    <Section title="Your ride in the sky" description={`What you watch friends ride from, and how you arrive, from the Hogbucks shop. ${NOTE}`}>
      {rides.length > 0 && (
        <Field label="Watch from" hint="Instead of a plain cloud. Your head and shoulders still pop out of it.">
          <Select value={choice.ride && rides.includes(choice.ride) ? choice.ride : ''} onChange={(e) => void (e.target.value ? setSkyItem(e.target.value, true) : choice.ride && setSkyItem(choice.ride, false))} data-testid="sky-ride">
            <option value="">A plain cloud</option>
            {rides.map((id) => (
              <option key={id} value={id}>
                {shopItem(id)?.name ?? id}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {entrances.length > 0 && (
        <Field label="Arrive by" hint="How your cloud comes into their sky.">
          <Select value={choice.entrance && entrances.includes(choice.entrance) ? choice.entrance : ''} onChange={(e) => void (e.target.value ? setSkyItem(e.target.value, true) : choice.entrance && setSkyItem(choice.entrance, false))} data-testid="sky-entrance">
            <option value="">Floating in</option>
            {entrances.map((id) => (
              <option key={id} value={id}>
                {shopItem(id)?.name ?? id}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </Section>
  )
}
