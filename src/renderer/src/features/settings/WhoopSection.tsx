import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { useCloud } from '../../cloud/runtime'
import { community } from '../../community/client'
import { setWhoopConsent, useWhoopConsent, WHOOP_COACH_KEY } from '../../health/whoop-consent'
import { forgetWhoopHealth } from '../../health/whoop-health'
import { followWhoopMax } from '../../health/whoop-max'
import { bridge } from '../../platform/bridge'
import { track } from '../../usage/track'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'

// Settings → Connections → WHOOP. As Garmin Connect's card: Connect opens WHOOP's own page in the browser (CrankHog
// never sees the WHOOP password), and the card waits for the account to say it's done. Reads only: recovery, sleep,
// strain and the max heart rate, never workouts, which come in from the watch or by hand.

/** How long the card waits for the rider to finish on WHOOP's page. */
const WAIT_MS = 5 * 60_000

interface Status {
  connected: boolean
  refused: boolean
  connectedAt: number | null
  maxHr?: number | null
}

interface Morning {
  notify: boolean
  text: boolean
  devices: number
  hasNumber: boolean
}

async function whoop<T>(op: { op: 'morning' } | { op: 'setMorning'; notify: boolean | null; text: boolean | null; zone: string | null } | { op: 'status' } | { op: 'start' } | { op: 'finish'; claim: string } | { op: 'disconnect' }): Promise<T> {
  const r = await bridge().invoke('whoop', op)
  if (!r.ok) throw new Error(r.error ?? 'WHOOP didn’t answer.')
  return r.data as T
}

/** The claim WHOOP's landing page put in the web app's address (in its fragment, so it went to no server). */
function claimInUrl(): string | null {
  if (typeof window === 'undefined') return null
  return /[?&]whoop=([A-Za-z0-9-]{10,20})(?:&|$)/.exec(`${window.location.hash}&${window.location.search}`)?.[1] ?? null
}

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const CONNECTED = 'Connected. This morning’s recovery is on Home once WHOOP has scored your sleep.'

export function WhoopSection() {
  const cloud = useCloud((s) => s.status)
  const coach = useWhoopConsent(WHOOP_COACH_KEY)
  const navigate = useNavigate()
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const live = useRef(true)
  const finished = useRef(false)
  const [claimed] = useState(claimInUrl)

  const signedIn = cloud.available && cloud.signedIn
  const refresh = async () => {
    const s = await whoop<Status>({ op: 'status' })
    // their heart-rate zones follow the max it has, or lose it when it's gone
    await followWhoopMax(s).catch(() => undefined)
    if (live.current) setStatus(s)
    return s
  }
  useEffect(() => {
    live.current = true
    if (signedIn)
      void refresh().catch((e: unknown) => {
        if (!live.current) return
        setStatus({ connected: false, refused: false, connectedAt: null })
        setMsg(`Couldn’t check WHOOP: ${e instanceof Error ? e.message : 'no answer'}`)
      })
    return () => {
      live.current = false
    }
  }, [signedIn])

  /** Links the account WHOOP's page parked, with its one-time claim: only for the CrankHog account that started it. */
  const finish = async (claim: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await whoop({ op: 'finish', claim })
      finished.current = true
      track('whoop.connect')
      setCode('')
      forgetWhoopHealth()
      await refresh()
      setMsg(CONNECTED)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t finish connecting WHOOP.')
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

  /** `forMax`: connected already, and connecting again to share the max heart rate too, so done only once that's in. */
  const connect = async (forMax = false) => {
    setBusy(true)
    setMsg(null)
    try {
      finished.current = false
      const { url } = await whoop<{ url: string }>({ op: 'start' })
      void bridge().invoke('files.openUrl', { url })
      setMsg(__CRANKHOG_WEB__ ? 'Finish on WHOOP’s page, then follow its link back here, or type the code it shows below.' : 'Finish on WHOOP’s page in your browser, then come back here.')
      setWaiting(true)
      // the Mac's loopback finishes it from the landing page; the web app's link or a typed code finish it here
      const until = Date.now() + WAIT_MS
      while (live.current && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 2_000))
        const s = await refresh().catch(() => null)
        if (s?.connected && !s.refused && (!forMax || (s.maxHr ?? null) !== null)) {
          // finished by the Mac's loopback: a code typed here meanwhile counted itself
          if (!finished.current) track('whoop.connect')
          forgetWhoopHealth()
          setMsg(CONNECTED)
          return
        }
      }
      if (live.current) setMsg(forMax ? 'No max heart rate from WHOOP yet. On WHOOP’s page, leave body measurements allowed.' : 'Still not connected. If you finished on WHOOP’s page, press Connect again.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t start connecting to WHOOP.')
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
      const r = await whoop<{ whoop: 'removed' | 'not-reached' | 'none' }>({ op: 'disconnect' })
      forgetWhoopHealth()
      setConfirming(false)
      await refresh().catch(() => undefined)
      setMsg(
        r.whoop === 'not-reached'
          ? 'Disconnected, and your WHOOP data is gone from CrankHog. WHOOP couldn’t be reached, so also remove CrankHog in the WHOOP app, under App Integrations.'
          : 'Disconnected. Your WHOOP data is gone from CrankHog.',
      )
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Couldn’t disconnect.')
    } finally {
      setBusy(false)
    }
  }

  const description = 'Your WHOOP recovery, sleep and strain, for the readiness card on Home, and your max heart rate, for your zones. Works through your CrankHog account.'
  if (!signedIn) {
    return (
      <Section title="WHOOP" description={description}>
        <Field label="Connect" hint={cloud.available ? 'WHOOP only talks to a server, so it needs a CrankHog account.' : 'This build has no CrankHog account to connect through.'}>
          {cloud.available && (
            <div className="pt-1">
              <Button size="sm" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })} data-testid="whoop-sign-in">
                Sign in to CrankHog first
              </Button>
            </div>
          )}
        </Field>
      </Section>
    )
  }

  // connected already, and connecting again only to share the max heart rate too
  const forMax = !!status?.connected && !status.refused
  const button = (
    <div className="pt-1">
      <Button size="sm" variant="primary" disabled={busy || status === null} onClick={() => void connect(forMax)} data-testid="whoop-connect">
        {waiting ? 'Waiting for WHOOP…' : status?.connected ? 'Connect again' : 'Connect WHOOP'}
      </Button>
      {/* the iPhone app (and anyone whose browser couldn't hand it over) types the code the landing page shows */}
      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.trim()) void finish(code.trim())
        }}
      >
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCDE-FGHJK" aria-label="Code from WHOOP’s page" className="w-40 font-display uppercase tracking-wider" maxLength={20} autoCapitalize="characters" autoComplete="off" />
        <Button size="sm" type="submit" disabled={busy || !code.trim()} data-testid="whoop-finish">
          Finish with the code
        </Button>
        <span className="text-xs text-ink-faint">The code from the page WHOOP sends you back to.</span>
      </form>
    </div>
  )

  const maxHr = status?.maxHr ?? null
  return (
    <Section title="WHOOP" description={description}>
      {status?.connected ? (
        <>
          <Field label="Status" hint={status.connectedAt ? `Since ${DAY.format(status.connectedAt)}.` : undefined}>
            <div className="flex flex-wrap items-center gap-3 pt-2 text-sm" data-testid="whoop-connected">
              {status.refused ? <TriangleAlert className="size-4 text-warn" /> : <CheckCircle2 className="size-4 text-good" />}
              {status.refused ? 'WHOOP needs you to connect again.' : 'Connected'}
              {!confirming && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
                  Disconnect
                </Button>
              )}
            </div>
            {status.refused && !confirming && button}
            {confirming && (
              <div className="mt-3 space-y-2 rounded-xl border border-line bg-panel-2 p-3 text-sm" role="alert">
                <p>Disconnect WHOOP? CrankHog deletes every WHOOP number it has. Nothing in WHOOP changes.</p>
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" disabled={busy} onClick={() => void disconnect()} data-testid="whoop-disconnect">
                    Disconnect and delete
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            )}
          </Field>
          <Field label="Recovery" hint="With Garmin Connect sharing sleep too, the readiness card goes by WHOOP whenever it has last night, and by Garmin when it doesn’t. The two are never mixed: they measure HRV and sleep differently. Friends never see either.">
            <p className="pt-2 text-sm text-ink-dim">Recovery score, HRV, resting heart rate, SpO2, sleep and its stages, breathing and strain.</p>
          </Field>
          {!status.refused && (
            <Field
              label="Max heart rate"
              hint={
                maxHr !== null
                  ? 'Your heart-rate zones go by it unless your Garmin’s FIT files bring zones of their own, or you put your own max first in Settings → Athlete & FTP. Friends never see it, though the time in each zone on rides you share comes from it.'
                  : 'WHOOP hasn’t shared your max heart rate. If you connected before CrankHog asked for it, connect again and allow body measurements: your heart-rate zones can then go by it. Your height and weight are never kept.'
              }
            >
              {maxHr !== null ? (
                <p className="pt-2 text-sm text-ink-dim" data-testid="whoop-max-hr">
                  {maxHr} bpm
                </p>
              ) : (
                !confirming && button
              )}
            </Field>
          )}
          <MorningField />
          <Field
            label="Let my coach see WHOOP data"
            hint="Your last few weeks of the numbers above, and heart-rate zones worked out from your WHOOP’s max, go to your AI provider when you chat with the coach, so it can plan around your recovery, and to Claude if you’ve connected it below. Drafts of a whole plan, debriefs, ride lines and anything friends or your crew see never get them. Off, they’re left out of everything the AI gets."
          >
            <Switch checked={coach} onChange={(v) => void setWhoopConsent(WHOOP_COACH_KEY, v)} label={coach ? 'On' : 'Off'} />
          </Field>
        </>
      ) : (
        <Field label="Connect" hint="You sign in on WHOOP’s own page and choose what to share. CrankHog reads your recovery, sleep, strain and max heart rate, keeps a few numbers a day in your account, and never changes anything in WHOOP.">
          {button}
        </Field>
      )}
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status" data-testid="whoop-message">
          {msg}
        </div>
      )}
    </Section>
  )
}

const zone = (): string | null => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

/**
 * One note each morning once the recovery is in, opening Home's readiness card; hidden where the server is too old for
 * it. A text is offered only where the server sends texts: until then Settings → Community has nowhere to type a number.
 */
function MorningField() {
  const navigate = useNavigate()
  const [m, setM] = useState<Morning | null>(null)
  const [texts, setTexts] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    community
      .rideTextsAvailable()
      .then((x) => live && setTexts(x.texts))
      .catch(() => undefined)
    whoop<Morning>({ op: 'morning' })
      .then((x) => live && setM(x))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  if (!m) return null
  const needsNumber = texts && !m.hasNumber
  const set = async (notify: boolean | null, text: boolean | null) => {
    setError(null)
    try {
      setM(await whoop<Morning>({ op: 'setMorning', notify, text, zone: zone() }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That didn’t work. Try again in a minute.')
    }
  }
  return (
    <Field label="Morning check-in" hint="Once WHOOP has scored your night, one note between 5 and 11 AM. Tap it to keep today’s session or make it easier. Neither says anything about your health: your score waits on Home.">
      <div className="space-y-2" data-testid="whoop-morning">
        <Switch checked={m.notify} onChange={(v) => void set(v, null)} label="Notification" />
        {(texts || m.text) && <Switch checked={m.text} disabled={!m.hasNumber && !m.text} onChange={(v) => void set(null, v)} label="Text" />}
        {((m.notify && m.devices === 0) || needsNumber) && (
          <p className="text-xs text-ink-faint">
            {m.notify && m.devices === 0 ? 'None of your phones or browsers takes CrankHog’s notifications yet. ' : ''}
            {needsNumber ? 'A text needs your number. ' : ''}
            <button type="button" className="text-accent underline" onClick={() => void navigate({ to: '/settings', search: { tab: 'community', alerts: 'open' } })}>
              {needsNumber ? 'Add it in Settings → Community → Alerts when friends ride' : 'Set them up in Settings → Community'}
            </button>
          </p>
        )}
        {error && <p className="text-xs text-bad">{error}</p>}
      </div>
    </Field>
  )
}
