import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight } from 'lucide-react'
import { listNames, otherSources } from '@core/sport/intervals-sources'
import type { InvokeRes } from '@shared/ipc/contract'
import { useLiveQuery } from 'dexie-react-hooks'
import { bridge } from '../../platform/bridge'
import { lastActivitySync } from '../../plan/intervals-activities'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'
import { stravaHint } from '../calendar/sync-text'
import { ServiceTitle } from './ServiceTitle'
import intervalsIcon from './brands/intervals-icu.png'

// Settings → Connections → intervals.icu, the one connection that still takes
// a key (intervals.icu has no sign-in button for apps like CrankHog). With
// Garmin Connect connected, Garmin's activities come straight from Garmin, so
// the card folds away to one line (Ray's call), saying whether it's connected
// and what else it still brings in (a COROS, a Wahoo, files uploaded there:
// core/sport/intervals-sources.ts). Folding only hides it: a connected
// intervals.icu keeps uploading rides, bringing activities in and importing
// planned workouts. The web and iPhone apps can't keep the key, so there it's
// a line saying so.

export function IntervalsSection({ garminConnected }: { garminConnected: boolean }) {
  const autoUpload = useSettings((s) => s.autoUpload)
  const intervalsSync = useSettings((s) => s.intervalsSync)
  const lastSync = useLiveQuery(() => lastActivitySync(), [])
  const [icu, setIcu] = useState<InvokeRes<'intervals.status'> | null>(null)
  const [icuKey, setIcuKey] = useState('')
  const [icuAthlete, setIcuAthlete] = useState('')
  /** Opened or closed by the rider; until then, folded while Garmin Connect is connected. */
  const [open, setOpen] = useState<boolean | null>(null)

  const refresh = () => bridge().invoke('intervals.status', {}).then(setIcu)
  useEffect(() => {
    if (__CRANKHOG_WEB__) return
    let live = true
    void bridge()
      .invoke('intervals.status', {})
      .then((s) => live && setIcu(s))
    return () => {
      live = false
    }
  }, [])

  const title = <ServiceTitle icon={intervalsIcon} name="intervals.icu" />

  if (__CRANKHOG_WEB__)
    return (
      <Section title={title}>
        <p className="py-2 text-sm text-ink-dim" data-testid="intervals-web">
          intervals.icu connects in the Mac app, which keeps its API key safe. What it brings in there shows up here too.
        </p>
      </Section>
    )

  const others = otherSources(lastSync?.sources)
  const shown = open ?? !garminConnected
  const summary = icu?.configured
    ? garminConnected && lastSync?.sources
      ? others.length > 0
        ? `Connected. Besides Garmin, it brings in activities from ${listNames(others)}.`
        : 'Connected. Lately everything it brought in came from Garmin, which Garmin Connect above covers.'
      : 'Connected.'
    : 'Not connected. Only needed for watches and apps other than Garmin, or for planned workouts from intervals.icu.'

  return (
    <Section title={title} description={shown ? 'Optional. Uses your personal API key (Settings → Developer Settings on intervals.icu).' : undefined}>
      {garminConnected && (
        <div className="flex flex-wrap items-center justify-between gap-2 py-1">
          <p className="text-sm text-ink-dim" data-testid="intervals-summary">
            {summary}
          </p>
          <Button size="sm" variant="ghost" aria-expanded={shown} onClick={() => setOpen(!shown)} data-testid="intervals-toggle">
            {shown ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} {shown ? 'Hide' : 'Show'}
          </Button>
        </div>
      )}
      {shown && (
        <>
          {icu?.configured ? (
            <Field label="Status">
              <div className="flex items-center gap-3 pt-2 text-sm">
                <CheckCircle2 className="size-4 text-good" /> Configured
                <Button size="sm" variant="ghost" onClick={() => void bridge().invoke('intervals.clear', {}).then(refresh)}>
                  Remove
                </Button>
              </div>
            </Field>
          ) : (
            <>
              <Field label="API key">
                <Input value={icuKey} onChange={(e) => setIcuKey(e.target.value)} type="password" className="max-w-md" />
              </Field>
              <Field label="Athlete ID" hint="Leave blank to use the key's owner.">
                <Input value={icuAthlete} onChange={(e) => setIcuAthlete(e.target.value)} placeholder="0" className="max-w-xs" />
              </Field>
              <Field label="">
                <Button
                  size="sm"
                  disabled={icuKey.length < 8}
                  onClick={() =>
                    void bridge()
                      .invoke('intervals.configure', { apiKey: icuKey.trim(), athleteId: icuAthlete.trim() || '0' })
                      .then(() => {
                        setIcuKey('')
                        return refresh()
                      })
                  }
                >
                  Save
                </Button>
              </Field>
            </>
          )}
          <Field label="Auto-upload">
            <Switch checked={autoUpload.intervals} disabled={!icu?.configured} onChange={(v) => void patchSettings({ autoUpload: { ...autoUpload, intervals: v } })} label={autoUpload.intervals ? 'On' : 'Off'} />
          </Field>
          <Field
            label="Completed activities"
            hint="Runs, swims, squash and outdoor rides recorded on your Garmin show on the Calendar and count in weekly volume and fitness. Turning it on brings in the last 90 days; after that it checks at launch and every two hours. Connect Garmin to intervals.icu directly: activities it got from Strava can't be shared. With Garmin Connect connected above too, an activity Garmin sent comes in once, as Garmin's. Like everything kept in CrankHog, they go to your AI provider when you chat (Garmin's only if you allow it)."
          >
            <Switch checked={intervalsSync.activities} disabled={!icu?.configured} onChange={(v) => void patchSettings({ intervalsSync: { ...intervalsSync, activities: v } })} label={intervalsSync.activities ? 'On' : 'Off'} />
            {intervalsSync.activities && lastSync && (
              <p className="mt-2 text-xs text-ink-dim" data-testid="activity-sync-status">
                Last checked {new Date(lastSync.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.{lastSync.fromStrava > 0 && <> {stravaHint(lastSync.fromStrava)}</>}
              </p>
            )}
          </Field>
        </>
      )}
    </Section>
  )
}
