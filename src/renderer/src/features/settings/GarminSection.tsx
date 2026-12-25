import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, ExternalLink } from 'lucide-react'
import { useCloud } from '../../cloud/runtime'
import { bridge } from '../../platform/bridge'
import { syncGarminNow } from '../../plan/garmin-activities'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'
import { ServiceTitle } from './ServiceTitle'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { GARMIN_AUTOSEND_KEY, setGarminConsent, useGarminConsent } from '../../plan/garmin-consent'
import { AUTO_SEND_LAST_KEY, autoSendSkips, runGarminSends, type AutoSendLast } from '../../plan/garmin-push'
import garminTile from './brands/garmin-connect-tile.png'
import { GARMIN_IMPORT_URL } from '@core/support/garmin-import'

// Settings → Connections → Garmin Connect. Garmin only talks to a server, so
// it goes through the rider's CrankHog account: Connect opens Garmin's own page
// in the browser (CrankHog never sees the Garmin password), and the card waits
// for the account to say it's done. What it shares and why is
// crankhog.app/privacy/#garmin, linked before connecting. Garmin's brand rules:
// a connection shows the app's full name, Garmin Connect, with its tile.

const PRIVACY = 'https://crankhog.app/privacy/#garmin'
/** How long the card waits for the rider to finish on Garmin's page. */
const WAIT_MS = 5 * 60_000

interface Status {
  connected: boolean
  permissions: string[]
  connectedAt: number | null
}

/** What CrankHog asks Garmin for, by the names on Garmin's page. */
const ASKS = [
  ['ACTIVITY_EXPORT', 'Activities'],
  ['WORKOUT_IMPORT', 'Workouts'],
  ['HEALTH_EXPORT', 'Health'],
] as const
const missingOf = (s: Status) => ASKS.filter(([p]) => !s.permissions.includes(p)).map(([, name]) => name)
const open = (url: string) => void bridge().invoke('files.openUrl', { url })

async function garmin<T>(op: { op: 'status' } | { op: 'start' } | { op: 'finish'; claim: string } | { op: 'check' } | { op: 'disconnect' }): Promise<T> {
  const r = await bridge().invoke('garmin', op)
  if (!r.ok) throw new Error(r.error ?? 'Garmin Connect didn’t answer.')
  return r.data as T
}

/** The claim Garmin's landing page put in the web app's address (in its fragment, so it went to no server). */
function claimInUrl(): string | null {
  if (typeof window === 'undefined') return null
  return /[?&]garmin=([A-Za-z0-9-]{10,20})(?:&|$)/.exec(`${window.location.hash}&${window.location.search}`)?.[1] ?? null
}

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

const WHEN = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'long' })

/** `onConnected`: whether Garmin Connect is connected, each time the card finds out (Connections folds intervals.icu away then). */
export function GarminSection({ onConnected }: { onConnected?: (connected: boolean) => void } = {}) {
  const cloud = useCloud((s) => s.status)
  const autoSend = useGarminConsent(GARMIN_AUTOSEND_KEY)
  const lastSend = useLiveQuery(async () => (await db().kv.get(AUTO_SEND_LAST_KEY))?.value as AutoSendLast | undefined, [])
  const skips = useLiveQuery(async () => (autoSend ? await autoSendSkips() : []), [autoSend]) ?? []
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const live = useRef(true)
  // a sign-in's claim handed over by Garmin's landing page (the web app's link: `#/settings?…&garmin=…`), read once
  const [claimed] = useState(claimInUrl)

  const signedIn = cloud.available && cloud.signedIn
  const refresh = async () => {
    const s = await garmin<Status>({ op: 'status' })
    if (live.current) setStatus(s)
    return s
  }
  /** Asks Garmin itself what it allows now. */
  const check = async (): Promise<string[]> => {
    const r = await garmin<{ permissions: string[] }>({ op: 'check' })
    await refresh()
    return r.permissions
  }
  useEffect(() => {
    live.current = true
    if (signedIn)
      void refresh()
        // what the account holds may be from before the rider changed it at Garmin: with something missing, ask once
        .then((s) => (s.connected && missingOf(s).length > 0 ? check().catch(() => undefined) : undefined))
        .catch((e: unknown) => {
        if (!live.current) return
        setStatus({ connected: false, permissions: [], connectedAt: null })
        setMsg(`Couldn’t check Garmin Connect: ${e instanceof Error ? e.message : 'no answer'}`)
      })
    return () => {
      live.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn])

  useEffect(() => {
    if (status) onConnected?.(status.connected)
  }, [status, onConnected])

  const connected = (s: Status) =>
    setMsg(
      s.permissions.includes('ACTIVITY_EXPORT')
        ? 'Connected. Activities you record from now on show up on the Calendar a minute or so after your watch syncs.'
        : 'Connected, but Garmin isn’t sharing your activities: turn that on for CrankHog in Garmin Connect, under Connected apps.',
    )

  /** Links the account Garmin's page parked, with its one-time claim: only for the CrankHog account that started it. */
  const finish = async (claim: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await garmin({ op: 'finish', claim })
      setCode('')
      const s = await refresh()
      // Garmin's answer at the sign-in may not have come through: with something missing, ask once more
      const permissions = missingOf(s).length > 0 ? await check().catch(() => null) : null
      connected(permissions ? { ...s, permissions } : s)
      void syncGarminNow()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t finish connecting Garmin.')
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

  const recheck = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const missing = missingOf({ connected: true, permissions: await check(), connectedAt: null })
      setMsg(missing.length > 0 ? `Garmin still isn’t sharing ${missing.join(' or ')} with CrankHog.` : 'Garmin shares everything CrankHog asks for.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t ask Garmin.')
    } finally {
      if (live.current) setBusy(false)
    }
  }

  /** Garmin's page: to connect, or (already connected) to choose again what's shared, which keeps everything here. */
  const connect = async () => {
    const before = status?.connected ? [...status.permissions].sort().join() : null
    setBusy(true)
    setMsg(null)
    try {
      open(await garmin<{ url: string }>({ op: 'start' }).then((r) => r.url))
      setMsg(__CRANKHOG_WEB__ ? 'Finish on Garmin’s page, then follow its link back here, or type the code it shows below.' : 'Finish on Garmin’s page in your browser, then come back here.')
      setWaiting(true)
      // the Mac's loopback finishes it from the landing page; the web app's link or a typed code finish it here
      const until = Date.now() + WAIT_MS
      while (live.current && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2_000))
        const s = await refresh().catch(() => null)
        if (s?.connected && [...s.permissions].sort().join() !== before) {
          connected(s)
          void syncGarminNow()
          return
        }
      }
      if (live.current) setMsg(before === null ? 'Still not connected. If you finished on Garmin’s page, press Connect again.' : 'Nothing has changed at Garmin yet.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t start connecting to Garmin.')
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
      const r = await garmin<{ garmin: 'removed' | 'not-reached' | 'none' }>({ op: 'disconnect' })
      setConfirming(false)
      await refresh().catch(() => undefined)
      // this device's Garmin rows go now; the rider's other devices drop theirs on their next sync
      await syncGarminNow()
      setMsg(
        r.garmin === 'not-reached'
          ? 'Disconnected, and your Garmin activities are gone from CrankHog. Garmin couldn’t be reached, so also remove CrankHog in Garmin Connect, under Connected apps.'
          : 'Disconnected. Your Garmin activities are gone from CrankHog.',
      )
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t disconnect.')
    } finally {
      setBusy(false)
    }
  }

  const title = <ServiceTitle icon={garminTile} name="Garmin Connect" />
  const description = 'Your Garmin activities on the Calendar and in your fitness, a minute or so after your watch syncs. Works through your CrankHog account.'
  const fitImport = (
    <Field label="Your CrankHog rides" hint="Garmin doesn’t take rides from apps like CrankHog, so to have one in Garmin Connect, import its FIT file there by hand.">
      <Button size="sm" variant="ghost" onClick={() => open(GARMIN_IMPORT_URL)}>
        <ExternalLink className="size-3.5" /> Open Garmin Connect import
      </Button>
    </Field>
  )

  if (!signedIn) {
    return (
      <Section title={title} description={description}>
        <Field label="Connect" hint={cloud.available ? 'Garmin only talks to a server, so it needs a CrankHog account.' : 'This build has no CrankHog account to connect through.'}>
          {cloud.available && (
            <div className="pt-1">
              <Button size="sm" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })} data-testid="garmin-sign-in">
                Sign in to CrankHog first
              </Button>
            </div>
          )}
        </Field>
        {fitImport}
      </Section>
    )
  }

  return (
    <Section title={title} description={description}>
      {status?.connected ? (
        <>
          {missingOf(status).length > 0 && (
            <div className="my-3 space-y-2 rounded-xl border border-line-strong bg-panel-2 p-3 text-sm" role="status" data-testid="garmin-missing">
              <p>
                <strong>{missingOf(status).length === ASKS.length ? 'Connected, but Garmin isn’t sharing anything with CrankHog.' : `Garmin isn’t sharing ${missingOf(status).join(' or ')} with CrankHog.`}</strong>{' '}
                {!status.permissions.includes('ACTIVITY_EXPORT') && 'Nothing you record reaches the Calendar. '}
                {!status.permissions.includes('WORKOUT_IMPORT') && 'No planned workout reaches your watch. '}
                Choose again on Garmin’s page and turn every switch on; nothing you have here goes. Garmin sends what you record from then on. For something from before, import its FIT file on History, or mark it done on the Calendar.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void connect()} data-testid="garmin-choose">
                  {waiting ? 'Waiting for Garmin…' : 'Choose on Garmin’s page'}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy && !waiting} onClick={() => void recheck()} data-testid="garmin-recheck">
                  Check again
                </Button>
              </div>
            </div>
          )}
          <Field label="Status" hint={status.connectedAt ? `Since ${DAY.format(status.connectedAt)}. Garmin only sends what you record after connecting.` : undefined}>
            <div className="flex flex-wrap items-center gap-3 pt-2 text-sm" data-testid="garmin-connected">
              <CheckCircle2 className="size-4 text-good" /> Connected
              {!confirming && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
                  Disconnect
                </Button>
              )}
            </div>
            {confirming && (
              <div className="mt-3 space-y-2 rounded-xl border border-line bg-panel-2 p-3 text-sm" role="alert">
                <p>Disconnect Garmin? CrankHog deletes every Garmin activity it has, here, in your account and on your other devices. Nothing in Garmin Connect changes.</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void disconnect()} data-testid="garmin-disconnect">
                    Disconnect and delete
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            )}
          </Field>
          <Field
            label="Activities"
            hint="With intervals.icu connected too, each activity comes in once, as Garmin’s: it keeps intervals.icu’s load and eFTP. Your coach sees them only if you allow it, in Settings → Coach."
          >
            <p className="pt-2 text-sm text-ink-dim">
              {status.permissions.includes('ACTIVITY_EXPORT') ? 'Shared by Garmin.' : 'Not shared: turn it on for CrankHog in Garmin Connect, under Connected apps.'}
            </p>
          </Field>
          <Field
            label="Sleep and recovery"
            hint="Each night’s sleep, overnight HRV, resting heart rate, stress, Body Battery, VO2 max, pulse ox, breathing, skin temperature, weigh-ins and body composition, blood pressure, and food and water you log, for the readiness card on Home, the trends on Fitness and (only if you allow it in Settings → Coach) your coach. Friends never see them."
          >
            <p className="pt-2 text-sm text-ink-dim">
              {status.permissions.includes('HEALTH_EXPORT') ? 'Shared by Garmin.' : 'Not shared: turn on Health for CrankHog in Garmin Connect, under Connected apps.'}
            </p>
          </Field>
          <Field
            label="Send my week"
            hint={
              <>
                Each planned bike workout, run, swim and strength, cardio, yoga or pilates session with steps in the coming seven days goes to your Garmin calendar by itself, and from there to your watch or bike computer; moved or removed here, it changes there too. Without this, use Send to Garmin on each one.
                Their names, days, steps and notes go to Garmin, where{' '}
                <button type="button" className="text-accent underline" onClick={() => open('https://www.garmin.com/privacy/connect')}>
                  Garmin’s privacy policy
                </button>{' '}
                applies. Don’t turn it on if something, such as a law or an employer’s rules, stops you putting data in Garmin Connect.
              </>
            }
          >
            <div className="space-y-1">
              <Switch
                checked={autoSend}
                onChange={(v) => void setGarminConsent(GARMIN_AUTOSEND_KEY, v).then(() => v && void runGarminSends())}
                label={autoSend ? 'On' : 'Off'}
              />
              {!status.permissions.includes('WORKOUT_IMPORT') && (
                <p className="text-xs text-warn" data-testid="garmin-no-workouts">
                  Garmin isn’t letting CrankHog send workouts: allow Workouts for CrankHog in Garmin Connect, under Connected apps.
                </p>
              )}
              {autoSend && lastSend && lastSend.failed === 0 && lastSend.sent > 0 && (
                <p className="text-xs text-ink-dim" data-testid="garmin-autosend-last">
                  Last sent {lastSend.sent === 1 ? 'one session' : `${lastSend.sent} sessions`}, {WHEN.format(lastSend.at)}. Sync your watch with Garmin Connect to get them.
                </p>
              )}
              {autoSend && skips.length > 0 && (
                <div className="text-xs text-ink-dim" data-testid="garmin-autosend-skips">
                  Not going by themselves this week:
                  <ul className="list-disc pl-4">
                    {skips.map((s) => (
                      <li key={s.id}>
                        {s.name}, {WEEKDAY.format(new Date(`${s.date}T12:00`))}: {s.problem}
                      </li>
                    ))}
                  </ul>
                  Give them steps in the builder or ask the coach to. A run or gym session with only a length goes with Send to Garmin on it.
                </div>
              )}
              {autoSend && lastSend && lastSend.failed > 0 && (
                <p className="text-xs text-warn" data-testid="garmin-autosend-problem">
                  {lastSend.failed === 1 ? 'One session' : `${lastSend.failed} sessions`} didn’t go on the last try ({lastSend.problem}). CrankHog tries again later.
                </p>
              )}
            </div>
          </Field>
        </>
      ) : (
        <Field
          label="Connect"
          hint={
            <>
              You sign in on Garmin’s own page and choose what to share. CrankHog gets a summary of each activity you record from then on (sport, time, distance, climbing, heart rate, power, device) and keeps it in your account.{' '}
              <button type="button" className="text-accent underline" onClick={() => open(PRIVACY)}>
                How CrankHog uses Garmin data
              </button>
            </>
          }
        >
          <div className="pt-1">
            <Button size="sm" variant="primary" disabled={busy || status === null} onClick={() => void connect()} data-testid="garmin-connect">
              {waiting ? 'Waiting for Garmin…' : 'Connect Garmin'}
            </Button>
          </div>
          {/* the iPhone app (and anyone whose browser couldn't hand it over) types the code Garmin's landing page shows */}
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (code.trim()) void finish(code.trim())
            }}
          >
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCDE-FGHJK" aria-label="Code from Garmin’s page" className="w-40 font-display uppercase tracking-wider" maxLength={20} autoCapitalize="characters" autoComplete="off" />
            <Button size="sm" type="submit" disabled={busy || !code.trim()} data-testid="garmin-finish">
              Finish with the code
            </Button>
            <span className="text-xs text-ink-faint">The code from the page Garmin sends you back to.</span>
          </form>
        </Field>
      )}
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status" data-testid="garmin-message">
          {msg}
        </div>
      )}
      {fitImport}
    </Section>
  )
}
