import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { InvokeRes } from '@shared/ipc/contract'
import { useCloud } from '../../cloud/runtime'
import { bridge } from '../../platform/bridge'
import { lastActivitySync } from '../../plan/intervals-activities'
import { patchSettings, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'
import { stravaHint } from '../calendar/sync-text'
import { ServiceTitle } from './ServiceTitle'
import intervalsIcon from './brands/intervals-icu.png'

// Settings → Connections → intervals.icu in the web and iPhone apps, which have
// nowhere safe for the API key the Mac's card takes (IntervalsSection.tsx):
// Connect opens intervals.icu's own page, as WHOOP's card does, and the sign-in
// lives in the rider's CrankHog account. It reads completed activities and
// keeps planned sessions there; rides upload from the Mac app.

/** How long the card waits for the rider to finish on intervals.icu's page. */
const WAIT_MS = 5 * 60_000

/** The claim intervals.icu's landing page put in the web app's address (in its fragment, so it went to no server). */
function claimInUrl(): string | null {
  if (typeof window === 'undefined') return null
  return /[?&]intervals=([A-Za-z0-9-]{10,20})(?:&|$)/.exec(`${window.location.hash}&${window.location.search}`)?.[1] ?? null
}

const words = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

export function IntervalsAccount() {
  const cloud = useCloud((s) => s.status)
  const signedIn = cloud.available && cloud.signedIn
  const intervalsSync = useSettings((s) => s.intervalsSync)
  const lastSync = useLiveQuery(() => lastActivitySync(), [])
  const navigate = useNavigate()
  const [status, setStatus] = useState<InvokeRes<'intervals.status'> | null>(null)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const live = useRef(true)
  const [claimed] = useState(claimInUrl)

  const refresh = async () => {
    const s = await bridge().invoke('intervals.status', {})
    if (live.current) setStatus(s)
    return s
  }
  useEffect(() => {
    live.current = true
    if (signedIn)
      void refresh().catch((e: unknown) => {
        if (!live.current) return
        setStatus({ configured: false })
        setMsg(`Couldn’t check intervals.icu: ${words(e, 'no answer')}`)
      })
    return () => {
      live.current = false
    }
  }, [signedIn])

  /** Links the account intervals.icu's page parked, with its one-time claim: only for the CrankHog account that started it. */
  const finish = async (claim: string) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await bridge().invoke('intervals.finish', { claim })
      if (!r.ok) throw new Error(r.error)
      setCode('')
      await refresh()
      // as saving a key on the Mac does: completed activities come in from now on, unless the rider turns it off
      await patchSettings({ intervalsSync: { ...intervalsSync, activities: true } })
      setMsg('Connected. Your activities are coming in now.')
    } catch (e) {
      setMsg(words(e, 'Couldn’t finish connecting intervals.icu.'))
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

  const connect = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const { url } = await bridge().invoke('intervals.start', {})
      void bridge().invoke('files.openUrl', { url })
      setMsg('Finish on intervals.icu’s page, then follow its link back here, or type the code it shows below.')
      setWaiting(true)
      // the link may open the app in another tab, which finishes it: this one notices
      const until = Date.now() + WAIT_MS
      while (live.current && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2_000))
        const s = await refresh().catch(() => null)
        if (s?.configured) {
          setMsg('Connected.')
          return
        }
      }
      if (live.current) setMsg('Still not connected. If you finished on intervals.icu’s page, press Connect again.')
    } catch (e) {
      setMsg(words(e, 'Couldn’t start connecting to intervals.icu.'))
    } finally {
      if (live.current) {
        setBusy(false)
        setWaiting(false)
      }
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await bridge().invoke('intervals.clear', {})
      await refresh()
      setMsg(r.intervals === 'not-reached' ? 'Disconnected here. intervals.icu couldn’t be reached, so also remove CrankHog there, under Settings.' : 'Disconnected. What it brought in stays on your calendar.')
    } catch (e) {
      setMsg(words(e, 'Couldn’t disconnect.'))
    } finally {
      setBusy(false)
    }
  }

  const title = <ServiceTitle icon={intervalsIcon} name="intervals.icu" />
  const description = 'Optional. Brings in activities from other watches and apps, and planned workouts, through your CrankHog account.'
  if (!signedIn) {
    return (
      <Section title={title} description={description}>
        <Field label="Connect" hint={cloud.available ? 'The sign-in is kept in your CrankHog account, so it needs one.' : 'This build has no CrankHog account to connect through.'}>
          {cloud.available && (
            <div className="pt-1">
              <Button size="sm" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })} data-testid="intervals-sign-in">
                Sign in to CrankHog first
              </Button>
            </div>
          )}
        </Field>
      </Section>
    )
  }

  return (
    <Section title={title} description={description}>
      {status?.configured ? (
        <Field label="Status">
          <div className="flex items-center gap-3 pt-2 text-sm" data-testid="intervals-connected">
            <CheckCircle2 className="size-4 text-good" /> Connected
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void disconnect()}>
              Disconnect
            </Button>
          </div>
        </Field>
      ) : (
        <Field label="Connect" hint="You sign in on intervals.icu’s own page. CrankHog reads your activities and planned workouts, and puts there only the sessions you send. Rides you do in CrankHog upload from the Mac app.">
          {status?.refused && (
            <p className="flex items-center gap-2 pt-2 text-sm">
              <TriangleAlert className="size-4 text-warn" /> intervals.icu needs you to connect again.
            </p>
          )}
          <div className="pt-1">
            <Button size="sm" variant="primary" disabled={busy || status === null} onClick={() => void connect()} data-testid="intervals-connect">
              {waiting ? 'Waiting for intervals.icu…' : status?.refused ? 'Connect again' : 'Connect intervals.icu'}
            </Button>
            {/* the iPhone app types the code the landing page shows */}
            <form
              className="mt-3 flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (code.trim()) void finish(code.trim())
              }}
            >
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCDE-FGHJK" aria-label="Code from intervals.icu’s page" className="w-40 font-display uppercase tracking-wider" maxLength={20} autoCapitalize="characters" autoComplete="off" />
              <Button size="sm" type="submit" disabled={!code.trim() || (busy && !waiting)} data-testid="intervals-finish">
                Finish with the code
              </Button>
              <span className="text-xs text-ink-faint">The code from the page intervals.icu sends you back to.</span>
            </form>
          </div>
        </Field>
      )}
      {status?.configured && (
        <Field
          label="Completed activities"
          hint="Runs, swims and outdoor rides intervals.icu has show on the Calendar and count in weekly volume and fitness. It checks when you open CrankHog and every two hours. Activities it got from Strava can’t be shared. With Garmin Connect connected above too, one Garmin sent comes in once, as Garmin’s. Like everything kept in CrankHog, they go to your AI provider when you chat (Garmin’s only if you allow it)."
        >
          <Switch checked={intervalsSync.activities} onChange={(v) => void patchSettings({ intervalsSync: { ...intervalsSync, activities: v } })} label={intervalsSync.activities ? 'On' : 'Off'} />
          {intervalsSync.activities && lastSync && (
            <p className="mt-2 text-xs text-ink-dim" data-testid="activity-sync-status">
              Last checked {new Date(lastSync.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.{lastSync.fromStrava > 0 && <> {stravaHint(lastSync.fromStrava)}</>}
            </p>
          )}
        </Field>
      )}
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status" data-testid="intervals-message">
          {msg}
        </div>
      )}
    </Section>
  )
}
