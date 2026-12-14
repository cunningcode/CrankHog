import { useState } from 'react'
import { agreedToTerms, answerTerms, COMMUNITY_TERMS_VERSION } from '@core/community/safety'
import { TERMS_URL } from '@core/support/contact'
import { isOtherAccount, maskEmail } from '@core/profiles/sign-in'
import { bridge } from '../../platform/bridge'
import { thrownText } from './sign-in-text'
import { isNative } from '../../platform/native'
import { THIS_DEVICE } from '../../platform/where'
import { community } from '../../community/client'
import { lastAccountEmail } from '../../cloud/data-sync'
import { db } from '../../db/db'
import { patchSettings, settingsStore, useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input } from '../../ui/form'

// Signing in or up to a CrankHog account: Settings → Account, and the iPhone
// app's Hosted gate (HostedGate.tsx). Riders sign in by an emailed 6-digit
// code, which makes the account the first time; a new rider agrees to the
// Community terms as they do. In the iPhone app, "Have a password?" swaps the
// code for a password box, for the few accounts CrankHog gave one (App
// Review's): nothing in the app sets a password. The channel behind it works on
// every platform; only the iPhone offers it.

const SIGNED_IN = 'Signed in. Everything on this device is on its way to your account.'
const EMAIL = /^\S+@\S+\.\S+$/
/** The longest password the channel takes (`cloud.signInWithPassword` in the IPC contract). */
const MAX_PASSWORD = 256

export function SignInForm({ onSignedIn, onAddProfile }: { onSignedIn?: (message: string) => void; onAddProfile: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [withPassword, setWithPassword] = useState(false)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // signing up agrees to the Community terms (a rider who already agreed on this device isn't asked again)
  const agreedBefore = useSettings((s) => agreedToTerms(s.community))
  const [agree, setAgree] = useState(false)
  // a password is only ever an account that's already there: nobody signs up with one, so the terms wait for the question at launch
  const termsOk = agreedBefore || agree || withPassword

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, done: string | null, after?: () => void) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fn()
      if (r.ok) {
        after?.()
        setMsg(done)
      } else setMsg(r.error ?? 'That didn’t work.')
    } catch (e) {
      setMsg(thrownText(e, withPassword))
    } finally {
      setBusy(false)
    }
  }

  // another account than the one this profile synced with: everything here would go into it, so ask first
  const [otherAccount, setOtherAccount] = useState<{ last: string; email: string } | null>(null)
  const sendCode = () =>
    run(
      () => bridge().invoke('cloud.sendCode', { email: email.trim() }),
      `A 6-digit code is on its way to ${email.trim()}. It can take a minute; check spam if it doesn’t turn up.`,
      () => setSent(true),
    )
  const signInWithPassword = () =>
    run(
      () => bridge().invoke('cloud.signInWithPassword', { email: email.trim(), password }),
      null,
      () => {
        setPassword('')
        onSignedIn?.(SIGNED_IN)
      },
    )
  const go = async (anyway = false) => {
    const last = anyway ? null : await lastAccountEmail(db()).catch(() => null)
    if (isOtherAccount(last, email)) return setOtherAccount({ last: last!, email: email.trim() })
    setOtherAccount(null)
    await (withPassword ? signInWithPassword() : sendCode())
  }
  const verify = async () => {
    const agreeing = !agreedBefore
    // kept on this device first, so the first sync takes the agreement to the account with the other settings
    if (agreeing) await patchSettings({ community: answerTerms(settingsStore.getState().community, true) })
    await run(
      () => bridge().invoke('cloud.verifyCode', { email: email.trim(), code: code.trim() }),
      null,
      () => {
        setSent(false)
        setCode('')
        onSignedIn?.(SIGNED_IN)
        // and, now there's a session, recorded in the cloud
        if (agreeing) void community.agreeToTerms(COMMUNITY_TERMS_VERSION).catch(() => undefined)
      },
    )
  }
  const switchMode = () => {
    setWithPassword((p) => !p)
    setSent(false)
    setCode('')
    setPassword('')
    setMsg(null)
    setOtherAccount(null)
  }
  const emailOk = EMAIL.test(email.trim())

  return (
    <div data-testid="cloud-sign-in">
      <Field
        label="Email"
        hint={
          withPassword
            ? 'Only for accounts CrankHog gave a password. Everyone else signs in with a code.'
            : 'No password: CrankHog emails you a 6-digit code each time you sign in. A new address makes a new account.'
        }
      >
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && termsOk && emailOk && (!withPassword || password)) void go()
          }}
        >
          <Input type="email" value={email} onChange={(e) => (setEmail(e.target.value), setOtherAccount(null))} placeholder="you@example.com" aria-label="Email" className="max-w-xs" autoComplete={withPassword ? 'username' : 'email'} />
          {withPassword ? (
            <>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                maxLength={MAX_PASSWORD}
                placeholder="Password"
                aria-label="Password"
                className="max-w-xs"
                autoComplete="current-password"
                data-testid="cloud-password"
              />
              <Button type="submit" size="md" variant="primary" disabled={busy || !emailOk || !password} data-testid="cloud-password-sign-in">
                Sign in
              </Button>
            </>
          ) : (
            <Button type="submit" size="md" variant={sent ? 'secondary' : 'primary'} disabled={busy || !termsOk || !emailOk} data-testid="cloud-send-code">
              {sent ? 'Send another code' : 'Email me a code'}
            </Button>
          )}
        </form>
        {!agreedBefore && !withPassword && (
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
        {/* only the iPhone app offers it (App Review signs in there); the channel itself works everywhere */}
        {isNative() && (
          <button type="button" className="mt-3 text-xs text-ink-faint underline underline-offset-2 hover:text-ink-dim" onClick={switchMode} data-testid="cloud-password-toggle">
            {withPassword ? 'Sign in with a code instead' : 'Have a password?'}
          </button>
        )}
      </Field>
      {otherAccount && (
        <div className="my-3 space-y-3 rounded-xl border border-warn/50 bg-warn/10 p-4 text-sm" role="alert" data-testid="cloud-other-account">
          <p className="text-ink">
            This profile was last signed in to another account ({maskEmail(otherAccount.last)}) and holds that rider’s rides, FTP, settings and keys. Signing in as {otherAccount.email} here would copy all of it into
            that account.
          </p>
          <p className="text-ink-dim">Someone else riding on {THIS_DEVICE}? Give them a profile of their own, then sign in there.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" onClick={onAddProfile} data-testid="cloud-other-account-profiles">
              Add a profile for them
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void go(true)} data-testid="cloud-other-account-anyway">
              It’s me: copy this profile into {otherAccount.email}
            </Button>
          </div>
        </div>
      )}
      {sent && !withPassword && (
        <Field label="Code">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy && termsOk && code.length >= 6) void verify()
            }}
          >
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="123456"
              aria-label="Code"
              className="max-w-[10rem] font-display tracking-widest"
            />
            <Button type="submit" size="md" variant="primary" disabled={busy || !termsOk || code.length < 6} data-testid="cloud-verify">
              Sign in
            </Button>
          </form>
        </Field>
      )}
      {msg && (
        <div className="py-2 text-sm text-ink-dim" role="status">
          {msg}
        </div>
      )}
    </div>
  )
}
