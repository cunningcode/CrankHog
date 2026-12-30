import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Play, Trash2 } from 'lucide-react'
import { journeyTotals, type Journey } from '@core/journeys/progress'
import { distanceUnit, formatLongDistance } from '@core/units'
import { db } from '../../db/db'
import { GRAND, loadCourse, routeJourneys } from '../../journeys/catalogue'
import { deleteJourney, startJourney } from '../../journeys/repo'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, Section, Select, Switch } from '../../ui/form'
import { Segmented } from '../../ui/Segmented'
import { YourRoadSection } from '../hogbucks/YourRoad'

const setPrefs = (p: Partial<ReturnType<typeof settingsStore.getState>['journeys']>) => void patchSettings({ journeys: { ...settingsStore.getState().journeys, ...p } })

/** Settings → Journeys: send free rides and workouts somewhere real. */
export function JourneysSection() {
  const prefs = useSettings((s) => s.journeys)
  const units = useSettings((s) => s.units)
  const journeys = useLiveQuery(async () => (await db().journeys.toArray()).sort((a, b) => b.updatedAt - a.updatedAt), [], [])
  const routes = useLiveQuery(() => routeJourneys().catch(() => []), [], [])
  const [pick, setPick] = useState(GRAND[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [doomed, setDoomed] = useState<Journey | null>(null)
  const km = (m: number) => `${formatLongDistance(m, units, m < 100_000 ? 1 : 0)} ${distanceUnit(units)}`

  const begin = async () => {
    if (!pick) return
    setBusy(true)
    try {
      const j = await startJourney(await loadCourse(pick))
      setPrefs({ enabled: true, activeId: j.id, mode: 'continue' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Section
        title="Journeys"
        description="Free rides and workouts go somewhere real: a dot moves along a real road at the speed your watts would take you, and the ride lands on Strava with a map. In Road, a free ride’s mode on a journey, the trainer feels the road’s climbs and descents, and a workout’s ERG-off blocks follow them too; ERG, Level and Slope stay yours. Off, a ride can still go somewhere at random just for the view (nothing of it is kept), or show no map at all."
      >
        <Field label="Journeys">
          <Switch checked={prefs.enabled} onChange={(v) => setPrefs({ enabled: v })} label={prefs.enabled ? 'On' : 'Off'} />
        </Field>
        {prefs.enabled ? (
          <Field label="Unless I pick" hint="What a ride does when you don't pick a route (a workout's Route card, or Where to? on the ride screen).">
            {/* Ray's order (December 2026): your journey if one is going, else somewhere random; 'drop' and 'continue' both mean that now */}
            <Select value={prefs.mode === 'none' ? 'none' : 'drop'} onChange={(e) => setPrefs({ mode: e.target.value === 'none' ? 'none' : 'drop' })} data-testid="journey-mode">
              <option value="drop">Carry on my journey, else somewhere famous</option>
              <option value="none">No journey</option>
            </Select>
          </Field>
        ) : (
          <Field
            label="Unless I pick"
            hint="With Journeys off, what a ride shows when you don't pick a route: a famous road picked at random, just to look at, or no map. The road's map and photos come from the services under Real map; with no map, nothing is downloaded."
          >
            {/* the journeys' own "no journey" is this "no map": the other choices only mean something with Journeys on */}
            <Select value={prefs.mode === 'none' ? 'none' : 'drop'} onChange={(e) => setPrefs({ mode: e.target.value === 'none' ? 'none' : 'drop' })} data-testid="journey-mode">
              <option value="drop">Somewhere random, for the view</option>
              <option value="none">No map</option>
            </Select>
          </Field>
        )}
        <Field label="Terrain" hint="Real terrain: the road's hills slow you down and speed you up, and in Road the trainer feels them. Flat: watts to distance only, and Road stays flat.">
          <Segmented
            ariaLabel="Terrain"
            value={prefs.terrain}
            onChange={(terrain) => setPrefs({ terrain })}
            options={[
              { value: 'real', label: 'Real terrain' },
              { value: 'flat', label: 'Flat' },
            ]}
          />
        </Field>
        <Field label="Map on Strava" hint="Writes the road you rode into the FIT file as GPS, so Strava draws the map. Flat rides go round the flat course you pick under Flat, out in CrankHogLandia's open ocean. It stays a virtual ride. Off: the ride has no map.">
          <Switch checked={prefs.gps} onChange={(v) => setPrefs({ gps: v })} label={prefs.gps ? 'On' : 'Off'} />
        </Field>
        <Field
          label="Real map"
          hint="The ride screen shows the journey on a real map, with hills and a 3D view. The map comes from OpenFreeMap and the hills from AWS terrain tiles. In 3D, the aerial photos come from EOX and, where one publishes them, the mapping agency of the country or region you ride in (the map's credits name it). Those services see which part of the world is on screen. Off: nothing is downloaded, and 3D makes up the countryside around your road."
        >
          <Select value={prefs.realMap} onChange={(e) => setPrefs({ realMap: e.target.value as typeof prefs.realMap })} data-testid="journey-real-map">
            <option value="famous">For famous journeys</option>
            <option value="all">For my imported routes too</option>
            <option value="off">Off</option>
          </Select>
        </Field>
      </Section>

      <YourRoadSection />

      <Section title="Your journeys" description="Multi-day trips pick up where the last ride stopped. Simulated rides never move them.">
        <Field label="Start one">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={pick} onChange={(e) => setPick(e.target.value)} data-testid="journey-start-select">
              {GRAND.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {km(g.lengthM)}
                </option>
              ))}
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (your route) · {km(r.lengthM)}
                </option>
              ))}
            </Select>
            <Button size="sm" onClick={() => void begin()} disabled={busy || !pick} data-testid="journey-start">
              <Play className="size-3.5" /> Start
            </Button>
          </div>
        </Field>
        {journeys.length === 0 ? (
          <p className="py-3 text-sm text-ink-dim">No journeys yet. Start one above, or pick one under Where to? before a ride.</p>
        ) : (
          <ul className="py-1">
            {journeys.map((j) => {
              const t = journeyTotals(j)
              const pct = Math.min(100, (100 * j.progressM) / Math.max(1, j.lengthM))
              const active = prefs.activeId === j.id
              return (
                <li key={j.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="journey-row">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="truncate font-semibold">{j.name}</span>
                      {active && j.finishedAt === null && <span className="eyebrow text-accent">Next ride</span>}
                      {j.finishedAt !== null && <span className="eyebrow text-good">Finished</span>}
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel-3" aria-hidden>
                      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="tabular mt-1 text-xs text-ink-dim">
                      {km(j.progressM)} of {km(j.lengthM)} · {t.rides} {t.rides === 1 ? 'ride' : 'rides'}
                    </div>
                  </div>
                  {j.finishedAt === null && !active && (
                    <Button size="sm" variant="ghost" onClick={() => setPrefs({ activeId: j.id, mode: 'continue', enabled: true })}>
                      Ride this next
                    </Button>
                  )}
                  <Button size="iconSm" variant="ghost" aria-label={`Delete ${j.name}`} onClick={() => setDoomed(j)}>
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <Section title="Where the roads come from">
        <p className="py-3 text-sm text-ink-dim">
          Roads: © OpenStreetMap contributors, available under the Open Database License, routed for bikes with BRouter. Elevation: NASA SRTM. The roads ship with the app, so riding a journey sends nothing anywhere.
        </p>
      </Section>

      <Dialog
        open={doomed !== null}
        onOpenChange={(o) => !o && setDoomed(null)}
        title={`Delete ${doomed?.name ?? 'this journey'}?`}
        description="Its progress is gone for good. Your rides stay in History."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDoomed(null)}>
              Keep it
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const j = doomed
                setDoomed(null)
                if (!j) return
                void deleteJourney(j.id)
                if (settingsStore.getState().journeys.activeId === j.id) setPrefs({ activeId: null })
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <span />
      </Dialog>
    </>
  )
}
