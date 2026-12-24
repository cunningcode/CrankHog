import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2 } from 'lucide-react'
import type { RideSummary } from '@core/ride/types'
import type { InvokeRes } from '@shared/ipc/contract'
import { useCloud } from '../../cloud/runtime'
import { stravaBackfillRides } from '../../db/rides-repo'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'
import { track } from '../../usage/track'
import { RideDescriptionFields } from './RideDescriptionFields'
import { StravaBackfillDialog } from './StravaBackfillDialog'
import stravaCompatible from './brands/strava-compatible-orange.svg'
import stravaCompatibleWhite from './brands/strava-compatible-white.svg'
import stravaConnectButton from './brands/strava-connect-orange.svg'

// Settings → Connections → Strava. One way in for everyone: Strava's own
// Connect with Strava button, to CrankHog's Strava app, on Strava's page; no
// API app or Strava subscription of the rider's own. The Mac keeps the tokens
// itself (main/integrations/strava.ts); the web and iPhone apps connect
// through the rider's CrankHog account (platform/web-strava.ts), finishing
// with the one-time claim Strava's landing page gives (in the web app's
// address, or typed on the iPhone), as Garmin Connect does. A rider's own
// Strava API app, the only way before, only shows where it's in use already,
// or as the way round on the Mac when Strava turns CrankHog's app away (it
// takes a limited number of riders until Strava reviews it).

type Status = InvokeRes<'strava.status'>

const open = (url: string) => void bridge().invoke('files.openUrl', { url })
/** How long the card waits for the rider to finish on Strava's page. */
const WAIT_MS = 5 * 60_000
const UPLOAD_PAGE = 'https://www.strava.com/upload/select'

/** The claim Strava's landing page put in the web app's address (in its fragment, so it went to no server). */
function claimInUrl(): string | null {
  if (typeof window === 'undefined') return null
  return /[?&]strava=([A-Za-z0-9-]{10,20})(?:&|$)/.exec(`${window.location.hash}&${window.location.search}`)?.[1] ?? null
}

/**
 * A tab for Strava's page, opened while the click still counts as one (a browser blocks a window opened after an
 * await), and pointed at the page once the server has given it. The iPhone app opens its in-app Safari sheet instead.
 */
function reserveTab(): { go: (url: string) => void; close: () => void } {
  if (isNative() || !__CRANKHOG_WEB__) return { go: open, close: () => undefined }
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null
  return {
    go: (url) => {
      if (tab && !tab.closed) tab.location.href = url
      else window.location.assign(url)
    },
    close: () => tab?.close(),
  }
}

/** Strava's own Connect with Strava button, as its brand rules ask; it opens Strava's authorize page. */
function ConnectButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="no-drag rounded-md disabled:opacity-50" disabled={disabled} onClick={onClick} data-testid="strava-connect">
      <img src={stravaConnectButton} alt="Connect with Strava" className="h-12 w-auto" />
    </button>
  )
}

export function StravaSection() {
  const autoUpload = useSettings((s) => s.autoUpload)
  const rideSnapshots = useSettings((s) => s.rideSnapshots)
  const journeys = useSettings((s) => s.journeys)
  const signedIn = useCloud((s) => s.status.available && s.status.signedIn)
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [code, setCode] = useState('')
  /** The rider's own API app's setup: open where one is saved already, or offered when CrankHog's app was turned away. */
  const [ownOpen, setOwnOpen] = useState(false)
  const [offerOwn, setOfferOwn] = useState(false)
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  /** Rides saved before Strava was connected, offered once it is. */
  const [earlier, setEarlier] = useState<RideSummary[] | null>(null)
  const live = useRef(true)
  const [claimed] = useState(claimInUrl)

  const refresh = async () => {
    const s = await bridge().invoke('strava.status', {})
    if (live.current) setStatus(s)
    return s
  }
  useEffect(() => {
    live.current = true
    void refresh().then((s) => {
      if (s.configured && live.current) setOwnOpen(true)
    })
    return () => {
      live.current = false
    }
    // signing in or out changes what the web and iPhone apps can do
  }, [signedIn])

  const account = status?.account === true

  /** Connected: auto-upload on, say so, then offer the rides saved before. */
  const welcome = async (athleteName: string | null | undefined) => {
    setMsg(`Connected as ${athleteName ?? 'you'}. Rides now upload when you finish; switch Auto-upload off below if you’d rather not.`)
    // connecting Strava turns auto-upload on, as main does for the Mac (onStravaConnected); the web and iPhone apps
    // connect through the account, where nothing else would, so a rider who once switched it off connects to nothing
    if (!settingsStore.getState().autoUpload.strava) await patchSettings({ autoUpload: { strava: true } }).catch(() => undefined)
    await refresh()
    const rides = await stravaBackfillRides().catch(() => [])
    if (rides.length > 0 && live.current) setEarlier(rides)
  }

  // ---- the Mac: tokens kept here, the code swapped on CrankHog's server ----

  const connectHere = async (via: 'crankhog' | 'own') => {
    setBusy(true)
    setMsg('Finish authorizing in your browser…')
    const r = await bridge().invoke('strava.connect', { via })
    if (live.current) setBusy(false)
    if (r.ok) {
      track('connect', { service: 'strava' })
      return welcome(r.athleteName)
    }
    const failed = (r.error ?? 'Connection failed').replace(/\.$/, '')
    const declined = /access_denied/.test(failed)
    if (via === 'crankhog' && !declined) setOfferOwn(true)
    setMsg(
      via === 'crankhog' && !declined
        ? `${failed}. Strava lets CrankHog’s app connect a limited number of riders for now; if it said the app is full, you can use a Strava API app of your own instead (below).`
        : `${failed}.`,
    )
    await refresh()
  }

  const saveOwnApp = async () => {
    setMsg(null)
    try {
      await bridge().invoke('strava.setApp', { clientId: clientId.trim(), clientSecret: clientSecret.trim() })
      setClientSecret('')
      await refresh()
      setMsg('Strava app saved. Now press Connect Strava.')
    } catch {
      setMsg('That Client ID / Secret doesn’t look right. The ID is a number; the secret is a 40-character code.')
    }
  }

  // ---- the web and iPhone apps: through the CrankHog account ----

  /** Links the Strava account Strava's page parked, with its one-time claim: only for the CrankHog account that started it. */
  const finish = async (claim: string) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await bridge().invoke('strava.finish', { claim })
      if (!r.ok) {
        setMsg(r.error ?? 'Couldn’t finish connecting Strava.')
        return
      }
      setCode('')
      await welcome(r.athleteName)
    } finally {
      if (live.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (!signedIn || !claimed) return
    // once: the claim leaves the address bar whatever happens
    void navigate({ to: '/settings', search: { tab: 'connections' }, replace: true })
    void Promise.resolve().then(() => finish(claimed))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, claimed])

  const connectThroughAccount = async () => {
    const tab = reserveTab()
    setBusy(true)
    setMsg(null)
    try {
      const { url } = await bridge().invoke('strava.start', { client: isNative() ? 'ios' : 'web' })
      tab.go(url)
      setMsg(isNative() ? 'Finish on Strava’s page, then type the code it shows below.' : 'Finish on Strava’s page; it brings you back here.')
      setWaiting(true)
      // the web app's tab that comes back finishes it, or the code typed below: either way the account says so
      const until = Date.now() + WAIT_MS
      while (live.current && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2_000))
        const s = await refresh().catch(() => null)
        if (s?.connected) {
          await welcome(s.athleteName)
          return
        }
      }
      if (live.current) setMsg('Still not connected. If you finished on Strava’s page, press Connect with Strava again.')
    } catch (e) {
      tab.close()
      setMsg(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Couldn’t start connecting to Strava.')
    } finally {
      if (live.current) {
        setBusy(false)
        setWaiting(false)
      }
    }
  }

  const disconnect = async () => {
    setBusy(true)
    try {
      const r = await bridge().invoke('strava.disconnect', {})
      setMsg(r.strava === 'not-reached' ? 'Disconnected here. Strava couldn’t be reached, so also remove CrankHog on strava.com, under Settings → My Apps.' : null)
      await refresh()
    } finally {
      if (live.current) setBusy(false)
    }
  }

  /** The rider's own Strava API app (the Mac only): the way it always worked, for whoever has one or is turned away from CrankHog's. */
  const ownApp = (
    <>
      <Field
        label="Your own Strava API app"
        hint={
          status?.shared
            ? 'Only needed if Strava won’t take more riders on CrankHog’s app. Strava only lets subscribers make an API app.'
            : 'This build can’t use CrankHog’s Strava app, so it needs one of your own (Strava only lets subscribers make one). No subscription? Upload the FIT file on strava.com after a ride.'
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
        <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder={status?.clientId ?? '123456'} inputMode="numeric" className="max-w-xs" />
      </Field>
      <Field label="Client Secret" hint="Stored encrypted in your Keychain; never shown again.">
        <Input value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} type="password" placeholder={status?.configured ? '•••••• (saved)' : ''} className="max-w-md" />
      </Field>
      <Field label="">
        <div className="flex gap-2">
          <Button size="sm" disabled={!clientId || !clientSecret} onClick={() => void saveOwnApp()}>
            Save app
          </Button>
          <Button size="sm" variant="secondary" disabled={!status?.configured || busy} onClick={() => void connectHere('own')}>
            Connect Strava
          </Button>
        </div>
      </Field>
    </>
  )

  const connected = (
    <Field
      label="Status"
      hint={
        status?.via === 'own'
          ? 'Through your own Strava API app.'
          : // Strava keeps one connection to CrankHog's app per Strava account, so the Mac's and the account's are likely the same one
            `${status?.via === 'account' ? 'Through your CrankHog account, for your phone and browser.' : 'Through CrankHog’s Strava app.'} Strava keeps one connection to CrankHog per Strava account, so disconnecting may end it on your other devices too.`
      }
    >
      <div className="flex flex-wrap items-center gap-3 pt-2 text-sm" data-testid="strava-connected">
        <CheckCircle2 className="size-4 text-good" /> Connected{status?.athleteName ? ` as ${status.athleteName}` : ''}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void disconnect()}>
          Disconnect
        </Button>
      </div>
    </Field>
  )

  let connect: ReactNode
  if (status === null) connect = null
  else if (status.connected) connect = connected
  else if (account && !status.shared)
    connect = (
      <Field label="Connect" hint="This build has no CrankHog account to connect Strava through. After a ride, upload its FIT file on strava.com.">
        <div className="pt-1">
          <Button size="sm" variant="ghost" onClick={() => open(UPLOAD_PAGE)}>
            Upload on strava.com
          </Button>
        </div>
      </Field>
    )
  else if (account && !status.signedIn)
    connect = (
      <Field label="Connect" hint="Here Strava connects through your CrankHog account, so your rides can go from your phone or browser. Any Strava account works, free or subscribed.">
        <div className="pt-1">
          <Button size="sm" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })} data-testid="strava-sign-in">
            Sign in to CrankHog first
          </Button>
        </div>
      </Field>
    )
  else if (account)
    connect = (
      <Field label="Connect" hint="Any Strava account works, free or subscribed. You approve it on Strava’s own page; CrankHog keeps the connection in your account and only ever uploads.">
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <ConnectButton disabled={busy} onClick={() => void connectThroughAccount()} />
          {waiting && <span className="text-sm text-ink-dim">Waiting for Strava…</span>}
        </div>
        {/* the iPhone app's rider types the code Strava's landing page shows; a browser comes back by itself */}
        {isNative() && (
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (code.trim()) void finish(code.trim())
            }}
          >
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCDE-FGHJK" aria-label="Code from Strava’s page" className="w-40 font-display uppercase tracking-wider" maxLength={20} autoCapitalize="characters" autoComplete="off" />
            <Button size="sm" type="submit" disabled={busy || !code.trim()} data-testid="strava-finish">
              Finish with the code
            </Button>
          </form>
        )}
      </Field>
    )
  else if (status.shared)
    connect = (
      <>
        <Field label="Connect" hint="Any Strava account works, free or subscribed. You approve it on Strava’s own page.">
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <ConnectButton disabled={busy} onClick={() => void connectHere('crankhog')} />
            {(offerOwn || ownOpen) && (
              <Button size="sm" variant="ghost" aria-expanded={ownOpen} onClick={() => setOwnOpen((o) => !o)} data-testid="strava-own-app">
                Use your own Strava API app instead
              </Button>
            )}
          </div>
        </Field>
        {ownOpen && ownApp}
      </>
    )
  else connect = ownApp

  return (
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
      {connect}
      <Field label="Auto-upload" hint="Upload every real (non-simulated) ride when you finish.">
        <Switch checked={autoUpload.strava} disabled={!status?.connected} onChange={(v) => void patchSettings({ autoUpload: { ...autoUpload, strava: v } })} label={autoUpload.strava ? 'On' : 'Off'} />
      </Field>
      <Field label="Map on Strava" hint="Journey rides write the road you rode into the FIT file as GPS, so Strava draws the map. Flat rides go round the flat course you pick under Flat, out in CrankHogLandia's open ocean. It stays a virtual ride. Off: the ride has no map. The same switch is in Settings → Journeys.">
        <Switch checked={journeys.gps} onChange={(v) => void patchSettings({ journeys: { ...journeys, gps: v } })} label={journeys.gps ? 'On' : 'Off'} />
      </Field>
      <RideDescriptionFields />
      <Field
        label="Ride moments"
        hint="Capture your hardest effort and a coach line as pictures, saved next to the FIT file. Strava doesn't let apps add photos, so copy one from the saved-ride card and paste it into the post."
      >
        <Switch checked={rideSnapshots} onChange={(v) => void patchSettings({ rideSnapshots: v })} label={rideSnapshots ? 'On' : 'Off'} />
      </Field>
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status" data-testid="strava-message">
          {msg}
        </div>
      )}
      <StravaBackfillDialog
        earlier={earlier}
        onClose={(notice) => {
          setEarlier(null)
          if (notice) setMsg((m) => (m ? `${m} ${notice}` : notice))
        }}
      />
    </Section>
  )
}
