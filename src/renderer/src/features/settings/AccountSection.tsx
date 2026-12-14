import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, CloudOff, RefreshCw } from 'lucide-react'
import type { HeldDelete } from '@core/cloud/plan'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { allowDeletes, bringBack, syncNow, useCloud } from '../../cloud/runtime'
import { Button } from '../../ui/Button'
import { Field, Section, Switch } from '../../ui/form'
import { clearPresence } from '../../community/presence'
import { forgetGarminHere } from '../../cloud/data-sync'
import { db } from '../../db/db'
import { askUsageAgain, setUsageOn, useUsage } from '../../usage/track'
import { SignInForm } from '../account/SignInForm'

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
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const navigate = useNavigate()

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
          isNative()
            ? // the iPhone app needs an account (HostedGate.tsx): signing out goes back to the sign-in
              'Everything CrankHog holds on this iPhone is kept in your own account, and on every device you sign in on. The iPhone app needs an account; it’s free.'
            : __CRANKHOG_WEB__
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
          <SignInForm onSignedIn={setMsg} onAddProfile={() => void navigate({ to: '/settings', search: { tab: 'profiles' } })} />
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
