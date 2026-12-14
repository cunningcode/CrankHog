import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, CloudOff, RefreshCw } from 'lucide-react'
import type { HeldDelete } from '@core/cloud/plan'
import { agreedToTerms, answerTerms, COMMUNITY_TERMS_VERSION } from '@core/community/safety'
import { TERMS_URL } from '@core/support/contact'
import { bridge } from '../../platform/bridge'
import { allowDeletes, bringBack, syncNow, useCloud } from '../../cloud/runtime'
import { community } from '../../community/client'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'
import { clearPresence } from '../../community/presence'
import { isOtherAccount, maskEmail } from '@core/profiles/sign-in'
import { forgetGarminHere, lastAccountEmail } from '../../cloud/data-sync'
import { db } from '../../db/db'
import { askUsageAgain, setUsageOn, useUsage } from '../../usage/track'

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })

const NAMES: Record<string, string> = {
  'db:rides': 'rides',
  'db:rideStreams': 'ride recordings',
  'db:workouts': 'workouts',
  'db:ftpHistory': 'FTP entries',
  'db:profile': 'profile entries',
  'db:kv': 'saved items',
  'db:routes': 'routes',
  'db:routeRides': 'route rides',
  'db:journeys': 'journeys',
  'db:schedule': 'calendar entries',
  'db:plans': 'plans',
  'db:activities': 'activities',
  'db:dayMarks': 'events and days off',
  'db:sessionWorkouts': 'run, swim and other sessions',
  file: 'files',
  secret: 'keys and tokens',
}
const name = (kind: string) => NAMES[kind] ?? kind

/** Signing in to the rider's CrankHog account, and the cloud copy everything syncs to. */
export function AccountSection() {
  const status = useCloud((s) => s.status)
  const page = { syncing: useCloud((s) => s.syncing), lastSyncAt: useCloud((s) => s.lastSyncAt), lastError: useCloud((s) => s.lastError), held: useCloud((s) => s.held) }
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // signing up agrees to the Community terms (a rider who already agreed on this device isn't asked again)
  const agreedBefore = useSettings((s) => agreedToTerms(s.community))
  const [agree, setAgree] = useState(false)
  const termsOk = agreedBefore || agree

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string | null, after?: () => void) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fn()
      if (r.ok) {
        after?.()
        setMsg(done)
      } else setMsg(r.error ?? 'That didn’t work.')
    } finally {
      setBusy(false)
    }
  }

  // another account than the one this profile synced with: everything here would go into it, so ask first
  const navigate = useNavigate()
  const [otherAccount, setOtherAccount] = useState<{ last: string; email: string } | null>(null)
  const sendCode = async (anyway = false) => {
    const last = anyway ? null : await lastAccountEmail(db()).catch(() => null)
    if (isOtherAccount(last, email)) return setOtherAccount({ last: last!, email: email.trim() })
    setOtherAccount(null)
    await run(
      () => bridge().invoke('cloud.sendCode', { email: email.trim() }),
      `A 6-digit code is on its way to ${email.trim()}. It can take a minute; check spam if it doesn’t turn up.`,
      () => setSent(true),
    )
  }
  const verify = async () => {
    const agreeing = !agreedBefore
    // kept on this device first, so the first sync takes the agreement to the account with the other settings
    if (agreeing) await patchSettings({ community: answerTerms(settingsStore.getState().community, true) })
    await run(
      () => bridge().invoke('cloud.verifyCode', { email: email.trim(), code: code.trim() }),
      'Signed in. Everything on this device is on its way to your account.',
      () => {
        setSent(false)
        setCode('')
        // and, now there's a session, recorded in the cloud
        if (agreeing) void community.agreeToTerms(COMMUNITY_TERMS_VERSION).catch(() => undefined)
      },
    )
  }
  const signOut = () =>
    run(async () => {
      // friends stop seeing this device's last "On CrankHog" first
      await clearPresence()
      return bridge().invoke('cloud.signOut', {})
    }, 'Signed out. This device keeps everything, and so does your account.')
  const deleteAll = () =>
    run(
      async () => {
        const r = await bridge().invoke('cloud.deleteMe', {})
        // Garmin Connect's activities went with the account's Garmin connection: this device's copies go too
        await forgetGarminHere(db())
        return r
      },
      'Your account and its cloud copy are deleted. Everything else on this device is still here.',
      () => setConfirmDelete(false),
    )

  const held: HeldDelete[] = [...page.held, ...status.held.map((h) => ({ ...h, keys: [] }))]
  const syncing = page.syncing || status.syncing
  const error = page.lastError ?? status.lastError
  const last = Math.max(page.lastSyncAt ?? 0, status.lastSyncAt ?? 0)

  return (
    <>
      <Section
        title="Your CrankHog account"
        description={
          __CRANKHOG_WEB__
            ? 'Sign in to keep everything CrankHog holds on this device in your own account, and on every device you sign in on. CrankHog works the same signed in or not.'
            : 'Sign in to keep everything CrankHog holds (rides, workouts, plans, the calendar, settings, keys and tokens, and the files in Documents/CrankHog) in your own account, and on every device you sign in on. CrankHog works the same signed in or not.'
        }
      >
        {status.signedIn ? (
          <>
            <Field label="Signed in">
              <div className="flex flex-wrap items-center gap-3 pt-2 text-sm" data-testid="cloud-signed-in">
                <CheckCircle2 className="size-4 text-good" /> {status.email}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void signOut()}>
                  Sign out
                </Button>
              </div>
            </Field>
            <Field label="Sync" hint="After every change here, every 15 minutes, and when CrankHog opens. Never during a ride: a ride goes up as soon as it’s saved.">
              <div className="flex flex-wrap items-center gap-3 pt-2 text-sm text-ink-dim" data-testid="cloud-sync-status">
                <span>{syncing ? 'Syncing…' : error ? error : last ? `Up to date, last synced ${when(last)}.` : 'Waiting for the first sync.'}</span>
                <Button size="sm" variant="ghost" disabled={syncing} onClick={() => void syncNow()}>
                  <RefreshCw className={syncing ? 'size-3.5 animate-spin' : 'size-3.5'} /> Sync now
                </Button>
              </div>
            </Field>
            <UsageSwitch />
            {held.length > 0 && (
              <Field
                label="Waiting for you"
                hint="So many disappeared from this device at once that sync stopped before deleting them from your account too. A moved folder or a cleared browser can look like this."
              >
                <div className="space-y-3 pt-2 text-sm" data-testid="cloud-held">
                  {held.map((h) => (
                    <p key={h.kind}>
                      {h.count} of {h.of} {name(h.kind)} are gone from this device.
                    </p>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    {held.some((h) => h.kind.startsWith('db:')) && (
                      <Button size="sm" variant="primary" disabled={busy || syncing} onClick={() => void bringBack(held.filter((h) => h.kind.startsWith('db:')))}>
                        Bring them back
                      </Button>
                    )}
                    <Button size="sm" variant="danger" disabled={busy || syncing} onClick={() => void allowDeletes(held.map((h) => h.kind))}>
                      Delete them from my account too
                    </Button>
                  </div>
                  {held.some((h) => !h.kind.startsWith('db:')) && <p className="text-xs text-ink-faint">To keep files, put them back where they were and sync again.</p>}
                </div>
              </Field>
            )}
          </>
        ) : (
          <>
            <Field label="Email" hint="No password: CrankHog emails you a 6-digit code each time you sign in. A new address makes a new account.">
              <div className="flex flex-wrap gap-2">
                <Input type="email" value={email} onChange={(e) => (setEmail(e.target.value), setOtherAccount(null))} placeholder="you@example.com" aria-label="Email" className="max-w-xs" autoComplete="email" />
                <Button size="md" variant={sent ? 'secondary' : 'primary'} disabled={busy || !termsOk || !/^\S+@\S+\.\S+$/.test(email.trim())} onClick={() => void sendCode()} data-testid="cloud-send-code">
                  {sent ? 'Send another code' : 'Email me a code'}
                </Button>
              </div>
              {!agreedBefore && (
                <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 accent-accent" data-testid="cloud-agree-terms" />
                  <span>
                    By signing up you agree to the{' '}
                    <button type="button" className="text-accent underline underline-offset-2" onClick={() => void bridge().invoke('files.openUrl', { url: TERMS_URL })}>
                      Community terms
                    </button>
                    : no objectionable content or abusive behaviour, and reports acted on within 24 hours.
                  </span>
                </label>
              )}
            </Field>
            {otherAccount && (
              <div className="my-3 space-y-3 rounded-xl border border-warn/50 bg-warn/10 p-4 text-sm" role="alert" data-testid="cloud-other-account">
                <p className="text-ink">
                  This profile was last signed in to another account ({maskEmail(otherAccount.last)}) and holds that rider’s rides, FTP, settings and keys. Signing in as {otherAccount.email} here would copy all of
                  it into that account.
                </p>
                <p className="text-ink-dim">Someone else riding on {__CRANKHOG_WEB__ ? 'this device' : 'this Mac'}? Give them a profile of their own, then sign in there.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" onClick={() => void navigate({ to: '/settings', search: { tab: 'profiles' } })} data-testid="cloud-other-account-profiles">
                    Add a profile for them
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void sendCode(true)} data-testid="cloud-other-account-anyway">
                    It’s me: copy this profile into {otherAccount.email}
                  </Button>
                </div>
              </div>
            )}
            {sent && (
              <Field label="Code">
                <div className="flex flex-wrap gap-2">
                  <Input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="123456"
                    aria-label="Code"
                    className="max-w-[10rem] font-display tracking-widest"
                  />
                  <Button size="md" variant="primary" disabled={busy || !termsOk || code.length < 6} onClick={() => void verify()} data-testid="cloud-verify">
                    Sign in
                  </Button>
                </div>
              </Field>
            )}
          </>
        )}
        {msg && (
          <div className="py-2 text-sm text-ink-dim" role="status">
            {msg}
          </div>
        )}
      </Section>
      {status.signedIn && (
        <Section title="Delete my account" description="Deletes your account and everything in it, for good. Every device keeps what it has, and signing up again starts a new, empty account.">
          {confirmDelete ? (
            <div className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span>Delete your account and its whole cloud copy?</span>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => void deleteAll()} data-testid="cloud-delete-confirm">
                Delete everything in my account
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep it
              </Button>
            </div>
          ) : (
            <div className="py-2">
              <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
                <CloudOff className="size-3.5" /> Delete my account
              </Button>
            </div>
          )}
        </Section>
      )}
    </>
  )
}

/** Settings → Account: whether CrankHog may count how the rider uses it (src/renderer/src/usage/track.ts), for every device. */
function UsageSwitch() {
  const on = useUsage((s) => s.on)
  // not known yet (the ask at sign-in failed): ask again on opening Settings
  useEffect(() => askUsageAgain(), [])
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const flip = async (v: boolean) => {
    setBusy(true)
    setSaid(null)
    try {
      await setUsageOn(v)
      setSaid(v ? 'Thanks. CrankHog counts how you use it again.' : 'Off on every device. What was recorded is deleted.')
    } catch (e) {
      setSaid(e instanceof Error ? e.message : 'That didn’t work.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Field
      label="Share how you use CrankHog"
      hint="Which screens you open and a few things you do, like starting a ride (and how long it lasted), looking in the shop or watching a friend, so updates go where riders are. Never your rides’ power, heart rate, speed, distance or where you rode, anything you write, or your name. It’s kept with your account for 400 days. Off, nothing more is recorded, what was recorded is deleted, and you’re left out of every count, on all your devices."
    >
      <div className="flex flex-wrap items-center gap-3 text-sm text-ink-dim" data-testid="usage-switch">
        <Switch checked={on !== false} disabled={busy || on === null} onChange={(v) => void flip(v)} label={on === false ? 'Off' : 'On'} />
        {said && <span role="status">{said}</span>}
      </div>
    </Field>
  )
}
