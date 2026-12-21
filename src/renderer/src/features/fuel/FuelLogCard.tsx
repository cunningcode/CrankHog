import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bestTolerated, FUEL_FROM_S, FUEL_MAX, GUT_LABEL, ML_PER_FLOZ, perHour, type FuelLog, type Gut } from '@core/metrics/fuel'
import { fuelledSessions, fuelOf, saveFuel } from '../../db/fuel-repo'
import { useSettings } from '../../stores/settings'
import { track } from '../../usage/track'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { Input, Select } from '../../ui/form'
import { formatDate } from '../../ui/format'

// What the rider ate and drank on a session, on its page: a ride's, a Garmin activity's and the calendar's dialog. It
// offers itself on a long one (FUEL_FROM_S), and shows on any with a log.

export interface FuelSession {
  id: string
  movingS: number
}

interface Draft {
  carbs: string
  fluid: string
  sodium: string
  gut: Gut | ''
  note: string
}

const draftOf = (l: FuelLog | null, imperial: boolean): Draft => ({
  carbs: l?.carbsG?.toString() ?? '',
  fluid: l?.fluidMl === undefined ? '' : String(Math.round(imperial ? l.fluidMl / ML_PER_FLOZ : l.fluidMl)),
  sodium: l?.sodiumMg?.toString() ?? '',
  gut: l?.gut ?? '',
  note: l?.note ?? '',
})

/** The draft as a log, or words for what's wrong with it. An empty number is left out: unknown, not zero. */
export function readDraft(d: Draft, imperial: boolean): FuelLog | string {
  const out: FuelLog = {}
  for (const [text, key, name, times] of [
    [d.carbs, 'carbsG', 'carbs', 1],
    [d.fluid, 'fluidMl', 'fluid', imperial ? ML_PER_FLOZ : 1],
    [d.sodium, 'sodiumMg', 'sodium', 1],
  ] as const) {
    if (!text.trim()) continue
    const v = Number(text.trim().replace(',', '.')) * times
    if (!Number.isFinite(v) || v < 0 || v > FUEL_MAX[key]) return `Check the ${name}: it doesn’t look right.`
    out[key] = v
  }
  if (d.gut) out.gut = d.gut
  if (d.note.trim()) out.note = d.note
  return out
}

export function FuelLogCard({ session, className = 'mt-4' }: { session: FuelSession; className?: string }) {
  const imperial = useSettings((s) => s.units) === 'imperial'
  const log = useLiveQuery(() => fuelOf(session.id), [session.id])
  const best = useLiveQuery(async () => bestTolerated(await fuelledSessions()), [])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (log === undefined || (log === null && session.movingS < FUEL_FROM_S)) return null
  const unit = imperial ? 'fl oz' : 'ml'
  const save = async () => {
    const v = readDraft(draft!, imperial)
    if (typeof v === 'string') return setError(v)
    await saveFuel(session.id, v)
    // a log, not one emptied or put right
    if (!log && Object.keys(v).length > 0) track('fuel.log')
    setError(null)
    setDraft(null)
  }
  const rate = log ? perHour(log, session.movingS) : null
  const facts = rate
    ? [
        rate.carbsG !== null ? `${rate.carbsG} g carbs/h` : null,
        rate.fluidMl !== null ? `${Math.round(imperial ? rate.fluidMl / ML_PER_FLOZ : rate.fluidMl)} ${unit}/h` : null,
        rate.sodiumMg !== null ? `${rate.sodiumMg} mg sodium/h` : null,
        log!.gut ? `Stomach: ${GUT_LABEL[log!.gut].toLowerCase()}` : null,
      ].filter((x): x is string => x !== null)
    : []
  const field = (label: string, key: 'carbs' | 'fluid' | 'sodium') => (
    <label className="text-xs text-ink-dim">
      {label}
      <Input inputMode="decimal" value={draft![key]} onChange={(e) => setDraft({ ...draft!, [key]: e.target.value })} className="mt-1 w-full tabular" />
    </label>
  )
  return (
    <Card className={className} data-testid="fuel-log">
      <CardHeader
        title="Fuel"
        subtitle={log ? undefined : 'What you ate and drank, while you remember. It’s how you find out what you can race on.'}
        actions={
          !draft && (
            <Button size="sm" variant={log ? 'ghost' : 'secondary'} onClick={() => setDraft(draftOf(log, imperial))} data-testid="fuel-edit">
              {log ? 'Edit' : 'Log it'}
            </Button>
          )
        }
      />
      {draft ? (
        <CardBody>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {field('Carbs, g in all', 'carbs')}
              {field(`Fluid, ${unit} in all`, 'fluid')}
              {field('Sodium, mg in all', 'sodium')}
              <label className="text-xs text-ink-dim">
                Stomach
                <Select value={draft.gut} onChange={(e) => setDraft({ ...draft, gut: e.target.value as Gut | '' })} className="mt-1 w-full">
                  <option value="">Didn’t say</option>
                  {(Object.keys(GUT_LABEL) as Gut[]).map((g) => (
                    <option key={g} value={g}>
                      {GUT_LABEL[g]}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <label className="mt-3 block text-xs text-ink-dim">
              What it was
              <Input value={draft.note} maxLength={300} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="2 bottles of mix, 3 gels" className="mt-1 w-full" />
            </label>
            {error && <p className="mt-2 text-sm text-bad">{error}</p>}
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="primary" type="submit" data-testid="fuel-save">
                Save
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                onClick={() => {
                  setDraft(null)
                  setError(null)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </CardBody>
      ) : (
        <CardBody>
          {facts.length > 0 && <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular">{facts.map((f) => <span key={f}>{f}</span>)}</p>}
          {log?.note && <p className="mt-1 text-sm text-ink-dim">{log.note}</p>}
          {best && (
            <p className="mt-2 text-xs text-ink-faint" data-testid="fuel-best">
              The most that’s sat well on a long one: {best.carbsGPerH} g/h{best.session.id === session.id ? ', this one' : `, ${best.session.name} on ${formatDate(best.session.startedAt)}`}.
            </p>
          )}
        </CardBody>
      )}
    </Card>
  )
}
