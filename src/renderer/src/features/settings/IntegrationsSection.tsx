import { useEffect, useState } from 'react'
import { CheckCircle2, FolderOpen } from 'lucide-react'
import type { RideSummary } from '@core/ride/types'
import type { InvokeRes } from '@shared/ipc/contract'
import { stravaBackfillRides } from '../../db/rides-repo'
import { bridge } from '../../platform/bridge'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'
import { RideDescriptionFields } from './RideDescriptionFields'
import { GoogleCalendarSection } from './GoogleCalendarSection'
import { ClaudeSection } from './ClaudeSection'
import { GarminSection } from './GarminSection'
import { StravaBackfillDialog } from './StravaBackfillDialog'
import { ServiceTitle } from './ServiceTitle'
import stravaCompatible from './brands/strava-compatible-orange.svg'
import stravaCompatibleWhite from './brands/strava-compatible-white.svg'
import stravaConnectButton from './brands/strava-connect-orange.svg'
import intervalsIcon from './brands/intervals-icu.png'
import { useLiveQuery } from 'dexie-react-hooks'
import { lastActivitySync } from '../../plan/intervals-activities'
import { stravaHint } from '../calendar/sync-text'

const open = (url: string) => void bridge().invoke('files.openUrl', { url })

const loadStatus = () => Promise.all([bridge().invoke('strava.status', {}), bridge().invoke('intervals.status', {}), bridge().invoke('files.exportDir', {})])

export function IntegrationsSection() {
  const autoUpload = useSettings((s) => s.autoUpload)
  const rideSnapshots = useSettings((s) => s.rideSnapshots)
  const journeys = useSettings((s) => s.journeys)
  const intervalsSync = useSettings((s) => s.intervalsSync)
  const lastSync = useLiveQuery(() => lastActivitySync(), [])
  const [strava, setStrava] = useState<InvokeRes<'strava.status'> | null>(null)
  const [icu, setIcu] = useState<InvokeRes<'intervals.status'> | null>(null)
  const [exportDir, setExportDir] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [icuKey, setIcuKey] = useState('')
  const [icuAthlete, setIcuAthlete] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  /** The rider's own API app's setup, folded under Connect with Strava (open when one is saved already). */
  const [ownOpen, setOwnOpen] = useState(false)
  /** Rides saved before Strava was connected, offered once it is. */
  const [earlier, setEarlier] = useState<RideSummary[] | null>(null)

  const apply = ([s, i, d]: Awaited<ReturnType<typeof loadStatus>>) => {
    setStrava(s)
    setIcu(i)
    setExportDir(d.dir)
  }
  const refresh = async () => apply(await loadStatus())
  useEffect(() => {
    let live = true
    void loadStatus().then((r) => {
      if (!live) return
      apply(r)
      if (r[0].configured) setOwnOpen(true)
    })
    return () => {
      live = false
    }
  }, [])

  const saveStravaApp = async () => {
    setMsg(null)
    try {
      await bridge().invoke('strava.setApp', { clientId: clientId.trim(), clientSecret: clientSecret.trim() })
      setClientSecret('')
      await refresh()
      setMsg('Strava app saved. Now press Connect.')
    } catch {
      setMsg('That Client ID / Secret doesn’t look right. The ID is a number; the secret is a 40-character code.')
    }
  }

  const connect = async (via: 'crankhog' | 'own') => {
    setBusy(true)
    setMsg('Finish authorizing in your browser…')
    const r = await bridge().invoke('strava.connect', { via })
    setBusy(false)
    const failed = (r.error ?? 'Connection failed').replace(/\.$/, '')
    setMsg(
      r.ok
        ? `Connected as ${r.athleteName ?? 'you'}. Rides now upload when you finish; switch Auto-upload off below if you’d rather not.`
        : via === 'crankhog' && !/access_denied/.test(failed)
          ? `${failed}. Strava lets CrankHog’s app connect a limited number of riders for now; if it says the app is full, use your own Strava API app below.`
          : `${failed}.`,
    )
    await refresh()
    if (!r.ok) return
    const rides = await stravaBackfillRides().catch(() => [])
    if (rides.length > 0) setEarlier(rides)
  }

  /** The rider's own Strava API app: the only way before CrankHog had one, and still there for anyone who'd rather. */
  const ownApp = (
    <>
      <Field
        label="One-time setup"
        hint={
          strava?.shared
            ? 'Already have a Strava API app of your own? It works too. Strava only lets subscribers make one.'
            : 'Strava requires each user to create their own API app, and since June 2026 that needs a Strava subscription. No subscription? Use “Upload manually” after a ride.'
        }
      >
        <ol className="list-decimal space-y-1.5 pl-5 pt-2 text-sm text-ink-dim">
          <li>
            Open{' '}
            <button type="button" className="text-accent underline" onClick={() => open('https://www.strava.com/settings/api')}>
              strava.com/settings/api
            </button>{' '}
            and create an app (any name, e.g. “CrankHog personal”).
          </li>
          <li>
            Set <b className="text-ink">Authorization Callback Domain</b> to <code className="rounded bg-panel-3 px-1">127.0.0.1</code>
          </li>
          <li>Paste the Client ID and Client Secret below, save, then Connect.</li>
        </ol>
      </Field>
      <Field label="Client ID">
        <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder={strava?.clientId ?? '123456'} inputMode="numeric" className="max-w-xs" />
      </Field>
      <Field label="Client Secret" hint="Stored encrypted in your Keychain; never shown again.">
        <Input value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} type="password" placeholder={strava?.configured ? '•••••• (saved)' : ''} className="max-w-md" />
      </Field>
      <Field label="">
        <div className="flex gap-2">
          <Button size="sm" disabled={!clientId || !clientSecret} onClick={() => void saveStravaApp()}>
            Save app
          </Button>
          <Button size="sm" variant={strava?.shared ? 'secondary' : 'primary'} disabled={!strava?.configured || busy} onClick={() => void connect('own')}>
            Connect Strava
          </Button>
        </div>
      </Field>
    </>
  )

  return (
    <>
      <Section
        title={
          // Strava's rules: its logo apart from CrankHog's, unaltered, and no bigger than the words around it
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>Strava</span>
            {/* the orange logo's words are black: Strava's white one on the dark theme; the name beside it says it already */}
            <img src={stravaCompatibleWhite} alt="" className="h-5 w-auto [[data-theme=light]_&]:hidden" />
            <img src={stravaCompatible} alt="" className="hidden h-5 w-auto [[data-theme=light]_&]:block" />
          </span>
        }
        description="CrankHog uploads your rides as Virtual Rides. It never reads anything from Strava."
      >
        {strava?.connected ? (
          <Field label="Status" hint={strava.via === 'crankhog' ? 'Through CrankHog’s Strava app.' : 'Through your own Strava API app.'}>
            <div className="flex items-center gap-3 pt-2 text-sm">
              <CheckCircle2 className="size-4 text-good" /> Connected{strava.athleteName ? ` as ${strava.athleteName}` : ''}
              <Button size="sm" variant="ghost" onClick={() => void bridge().invoke('strava.disconnect', {}).then(refresh)}>
                Disconnect
              </Button>
            </div>
          </Field>
        ) : strava?.shared ? (
          <>
            <Field label="Connect" hint="Any Strava account works, free or subscribed. You approve it on Strava’s own page.">
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {/* Strava's own Connect with Strava button, as its brand rules ask; it opens Strava's authorize page */}
                <button type="button" className="no-drag rounded-md disabled:opacity-50" disabled={busy} onClick={() => void connect('crankhog')} data-testid="strava-connect">
                  <img src={stravaConnectButton} alt="Connect with Strava" className="h-12 w-auto" />
                </button>
                <Button size="sm" variant="ghost" aria-expanded={ownOpen} onClick={() => setOwnOpen((o) => !o)} data-testid="strava-own-app">
                  Use your own Strava API app instead
                </Button>
              </div>
            </Field>
            {ownOpen && ownApp}
          </>
        ) : (
          ownApp
        )}
        <Field label="Auto-upload" hint="Upload every real (non-simulated) ride when you finish.">
          <Switch checked={autoUpload.strava} disabled={!strava?.connected} onChange={(v) => void patchSettings({ autoUpload: { ...autoUpload, strava: v } })} label={autoUpload.strava ? 'On' : 'Off'} />
        </Field>
        <Field label="Map on Strava" hint="Journey rides write the road you rode into the FIT file as GPS, so Strava draws the map. It stays a virtual ride. Off: the journey stays in CrankHog. The same switch is in Settings → Journeys.">
          <Switch checked={journeys.gps} onChange={(v) => void patchSettings({ journeys: { ...journeys, gps: v } })} label={journeys.gps ? 'On' : 'Off'} />
        </Field>
        <RideDescriptionFields />
        <Field
          label="Ride moments"
          hint="Capture your hardest effort and a coach line as pictures, saved next to the FIT file. Strava doesn't let apps add photos, so copy one from the saved-ride card and paste it into the post."
        >
          <Switch checked={rideSnapshots} onChange={(v) => void patchSettings({ rideSnapshots: v })} label={rideSnapshots ? 'On' : 'Off'} />
        </Field>
        {msg && <div className="py-2 text-sm text-ink-dim">{msg}</div>}
        <StravaBackfillDialog
          earlier={earlier}
          onClose={(notice) => {
            setEarlier(null)
            if (notice) setMsg((m) => (m ? `${m} ${notice}` : notice))
          }}
        />
      </Section>

      <GarminSection />

      <Section title={<ServiceTitle icon={intervalsIcon} name="intervals.icu" />} description="Optional. Uses your personal API key (Settings → Developer Settings on intervals.icu).">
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
              <Button size="sm" disabled={icuKey.length < 8} onClick={() => void bridge().invoke('intervals.configure', { apiKey: icuKey.trim(), athleteId: icuAthlete.trim() || '0' }).then(() => { setIcuKey(''); return refresh() })}>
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
      </Section>

      {!__CRANKHOG_WEB__ && <GoogleCalendarSection />}
      {!__CRANKHOG_WEB__ && <ClaudeSection />}

      <Section title="Ride files" description="Every finished ride is saved as a .fit file. Point this at iCloud Drive or Dropbox for free syncing.">
        <Field label="Save FIT files to">
          <div className="flex items-center gap-2">
            <code className="truncate rounded-lg bg-panel-2 px-3 py-2 text-xs">{exportDir}</code>
            <Button size="sm" onClick={() => void bridge().invoke('files.chooseExportDir', {}).then(refresh)}>
              <FolderOpen className="size-3.5" /> Change
            </Button>
          </div>
        </Field>
      </Section>
    </>
  )
}
