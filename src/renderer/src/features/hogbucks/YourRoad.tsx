import { owns, shopItem } from '@core/hogbucks/shop'
import { isWeatherPack, ROAD_SCENERY, ROAD_WEATHER, roadPackOn } from '@core/hogbucks/road'
import { setRoadPack, useRoadChoice } from '../../hogbucks/road'
import { useHogbucks } from '../../hogbucks/store'
import { Field, Section, Select, Switch } from '../../ui/form'
import { useNow } from '../../ui/useNow'

// Your road: turning the shop's road packs on and off for the rider's own rides
// (kv `hogbucks.road`, synced). One weather at a time, or none, and any of the
// rest. In the shop's item dialog, and in Settings → Journeys.

const WEATHER_IDS = Object.values(ROAD_WEATHER)
const NOTE = 'Only your screen changes: never the grade, the trainer or your speed, and nobody watching your ride sees it.'

/** The switch in a road pack's shop dialog, once it's the rider's. */
export function UseOnRides({ id }: { id: string }) {
  const choice = useRoadChoice()
  const on = roadPackOn(choice, id)
  const other = isWeatherPack(id) && choice.weather && choice.weather !== id ? shopItem(choice.weather)?.name : null
  return (
    <div className="mt-3 space-y-1" data-testid="road-use">
      <Switch checked={on} onChange={(v) => void setRoadPack(id, v)} label="Use on my rides" />
      <p className="text-xs text-ink-faint">
        {other ? `One weather at a time: this turns ${other} off. ` : isWeatherPack(id) ? 'One weather at a time. ' : ''}
        {NOTE}
      </p>
    </div>
  )
}

/** Settings → Journeys → Your road: every road pack the rider owns, on or off. Nothing shows until they own one. */
export function YourRoadSection() {
  const owned = useHogbucks((s) => s.owned)
  const choice = useRoadChoice()
  const now = useNow(60_000)
  const weather = WEATHER_IDS.filter((id) => owns(owned, id, now))
  const scenery = ROAD_SCENERY.filter((id) => owns(owned, id, now))
  if (weather.length === 0 && scenery.length === 0) return null
  return (
    <Section title="Your road" description={`Road packs from the Hogbucks shop, for your own rides on the Pixel Road and in 3D. ${NOTE}`}>
      {weather.length > 0 && (
        <Field label="Weather" hint="One at a time, over whatever the ride’s own weather would be.">
          <Select value={choice.weather && weather.includes(choice.weather) ? choice.weather : ''} onChange={(e) => void (e.target.value ? setRoadPack(e.target.value, true) : choice.weather && setRoadPack(choice.weather, false))} data-testid="road-weather">
            <option value="">The ride’s own</option>
            {weather.map((id) => (
              <option key={id} value={id}>
                {shopItem(id)?.name ?? id}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {scenery.map((id) => (
        <Field key={id} label={shopItem(id)?.name ?? id} hint={shopItem(id)?.blurb}>
          <Switch checked={roadPackOn(choice, id)} onChange={(v) => void setRoadPack(id, v)} label={roadPackOn(choice, id) ? 'On' : 'Off'} />
        </Field>
      ))}
    </Section>
  )
}
