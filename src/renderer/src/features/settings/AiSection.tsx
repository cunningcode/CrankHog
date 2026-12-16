import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { HOSTED_PRICE } from '@core/ai/hosted'
import { PROVIDER_NAME, aiDestination } from '@core/ai/purposes'
import type { AiProviderId } from '@core/ai/types'
import type { InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { CONSENT_PROVIDERS, setAiConsent, useAiConsents } from '../../ai/cloud-consent'
import { useCloud } from '../../cloud/runtime'
import { aiConsentAccount, aiConsentFor } from '../../platform/ai-consent'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Select } from '../../ui/form'

type Provider = AiProviderId
/** The providers that need an API key, with where to get one and what it looks like. */
const KEYED: Partial<Record<Provider, { placeholder: string; where: string }>> = {
  anthropic: { placeholder: 'sk-ant-…', where: 'Get one at console.anthropic.com.' },
  openai: { placeholder: 'sk-…', where: 'Get one at platform.openai.com.' },
  grok: { placeholder: 'xai-…', where: 'Get one at console.x.ai.' },
}

/** The providers the rider sets up themselves; AI set up by CrankHog has its own card above them. */
const PROVIDERS: { id: Exclude<Provider, 'crankhog'> | 'off'; name: string; blurb: string }[] = [
  { id: 'off', name: 'Off', blurb: 'No AI. Canned coaching lines still work.' },
  { id: 'anthropic', name: 'Claude (Anthropic)', blurb: 'Default model: Claude Opus 5.5. Best analysis and workout design.' },
  { id: 'openai', name: 'OpenAI', blurb: 'Any GPT model your key can use.' },
  { id: 'grok', name: 'Grok (xAI)', blurb: 'Any Grok model your key can use.' },
  { id: 'ollama', name: 'Ollama (local)', blurb: 'Free and private: runs on your Mac. Install from ollama.com.' },
]

/**
 * The web and iPhone apps reach the provider through the rider's CrankHog account (platform/web-ai.ts): the key is
 * sent there once and kept, Ollama (which runs on a Mac) isn't offered, and nothing goes until the rider allows it.
 */
const WEB = __CRANKHOG_WEB__

const DESCRIPTION =
  'Optional. Used for post-ride debriefs, plain-English workout creation, the coach chat and tailored roasts. Only what you keep in CrankHog is ever sent, never Strava data. The coach chat sees all of it: rides, other sports, plans and the calendar.'

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

type Status = InvokeRes<'ai.status'>

/** The day the rider's next paid month starts ("January 16"), from the subscription's period end; null when unknown. */
function nextMonthDay(periodEnd: string | null): string | null {
  const at = periodEnd ? new Date(periodEnd) : null
  return at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : null
}
const backOn = (periodEnd: string | null) => {
  const day = nextMonthDay(periodEnd)
  return day ? `on ${day}` : 'when your next month starts'
}
const backOnDay = (periodEnd: string | null) => nextMonthDay(periodEnd) ?? 'your next month starts'

/**
 * AI set up for you: CrankHog runs Claude on its own key, for riders who'd rather not get one, for about what it
 * costs (supabase/functions/ai's `crankhog`, paid through Paddle: supabase/functions/billing). Offered on the web and
 * the Mac; the iPhone app shows it only to a rider who already has it, with nothing to buy and no price (App Review 3.1.1).
 */
function HostedCard(props: { status: Status | null; signedIn: boolean; onUse: () => Promise<boolean>; onTest: () => void; refresh: (fresh: boolean) => void }) {
  const { status, signedIn } = props
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  // a Paddle page is open: the checkout (`checkout`), or the page for managing the subscription
  const [opened, setOpened] = useState<'checkout' | 'portal' | null>(null)
  const switched = useRef(false)
  const native = isNative()
  const hosted = status?.hosted ?? null
  const provider = status?.provider ?? null
  const inUse = provider === 'crankhog'
  // a provider of the rider's own that works: nothing to offer them
  const ownWorks = !!status?.configured && provider !== null && provider !== 'crankhog'
  // a Paddle page is open and the account hasn't said it's paid yet
  const waiting = opened === 'checkout' && !hosted?.active

  // paid for from here: AI points at CrankHog's once the account says so, never before (a rider who only looked keeps
  // their own provider), and only after a checkout: managing a plan (to cancel, say) never moves a rider onto it
  useEffect(() => {
    if (opened !== 'checkout' || !hosted?.active || inUse || switched.current) return
    switched.current = true
    void props.onUse()
  }, [opened, hosted?.active, inUse, props])

  // back from Paddle's page (another tab, or the browser on the Mac): what the account says now
  useEffect(() => {
    if (!opened) return
    const back = () => {
      if (document.visibilityState === 'visible') props.refresh(true)
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [opened, props])
  const open = async (op: 'billing.checkout' | 'billing.portal') => {
    setBusy(true)
    setNote(null)
    try {
      const link = await bridge().invoke(op, {})
      if (!link.url) {
        setNote(link.error ?? 'That didn’t work. Try again in a minute.')
        return
      }
      const shown = await bridge().invoke('files.openUrl', { url: link.url })
      if (!shown.ok) {
        setNote('The page didn’t open. Try again once you’ve finished riding.')
        return
      }
      setOpened(op === 'billing.checkout' ? 'checkout' : 'portal')
      setNote(op === 'billing.checkout' ? 'Finish in the page that opened. This updates when you come back.' : null)
    } catch (e) {
      setNote(message(e))
    } finally {
      setBusy(false)
    }
  }

  // the provider stays as it is until Paddle says it's paid (the effect above switches it then)
  const setUp = () => open('billing.checkout')

  // signed out, or a server that doesn't offer it: nothing, and never a price for something not on sale
  if (!signedIn || !hosted) return null
  if (!hosted.active) {
    // the iPhone app sells nothing: a rider without it never hears of it there, only that their choice won't work
    if (native)
      return inUse ? (
        <div className="text-sm text-ink-dim" data-testid="ai-hosted-none">
          AI isn’t set up for this account. Pick a provider below.
        </div>
      ) : null
    // a rider whose own provider works needn't hear of it
    if (ownWorks) return null
  }

  if (!hosted.active) {
    return (
      <Field
        label="No AI key?"
        hint={`CrankHog can set the AI up for you: Claude, with nothing to sign up for or paste. ${HOSTED_PRICE}, about what the AI costs; cancel any time. CrankHog itself stays free.`}
      >
        <div className="flex flex-wrap items-center gap-2 pt-1" data-testid="ai-hosted-offer">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void setUp()} data-testid="ai-hosted-set-up">
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Set it up for me
          </Button>
          {waiting && (
            <Button size="sm" variant="ghost" onClick={() => props.refresh(true)}>
              I’ve paid
            </Button>
          )}
        </div>
        {hosted.status === 'canceled' && <div className="mt-2 text-xs text-ink-faint">You cancelled it before. Setting it up again starts a new month.</div>}
        {note && <div className="mt-2 text-xs text-ink-dim">{note}</div>}
      </Field>
    )
  }

  const pct = Math.min(100, Math.round(hosted.used * 100))
  return (
    <Field label="AI set up for you" hint="CrankHog runs Claude for you, on its own account. Nothing to sign up for, and no key to keep.">
      <div className="space-y-2" data-testid="ai-hosted-on">
        <div className="flex flex-wrap items-center gap-2">
          {inUse ? (
            <span className="inline-flex items-center gap-1 text-sm">
              <CheckCircle2 className="size-4 text-good" /> In use
            </span>
          ) : (
            <Button size="sm" variant="primary" onClick={() => void props.onUse()} data-testid="ai-hosted-use">
              Use it
            </Button>
          )}
          {inUse && (
            <Button size="sm" variant="ghost" onClick={props.onTest}>
              Test
            </Button>
          )}
          {!native && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void open('billing.portal')} data-testid="ai-hosted-manage">
              Manage or cancel
            </Button>
          )}
        </div>
        <div className="h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-panel-2" aria-hidden>
          <div className={`h-full ${hosted.small ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="text-xs text-ink-dim" data-testid="ai-hosted-use-line">
          {hosted.paused
            ? `This month’s AI is used up. It’s back ${backOn(hosted.periodEnd)}.`
            : hosted.small
              ? hosted.status === 'past_due'
                ? 'On a smaller, quicker model until the payment goes through.'
                : `This month’s AI is used up, so it’s on a smaller, quicker model until ${backOnDay(hosted.periodEnd)}.`
              : `${pct}% of this month’s AI used.`}
        </div>
        {hosted.status === 'past_due' && !native && <div className="text-xs text-warn">The last payment didn’t go through. Check the card under Manage or cancel.</div>}
        {note && <div className="text-xs text-ink-dim">{note}</div>}
      </div>
    </Field>
  )
}

export function AiSection() {
  const navigate = useNavigate()
  const cloud = useCloud((s) => s.status)
  const signedIn = cloud.available && cloud.signedIn
  const [status, setStatus] = useState<InvokeRes<'ai.status'> | null>(null)
  const [key, setKey] = useState('')
  const [modelList, setModelList] = useState<{ provider: Provider; models: string[]; error: string | null } | null>(null)
  const [host, setHost] = useState('')
  const [test, setTest] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // read again when the rider signs in or out: on the web and iPhone the choice and keys are the account's
  useEffect(() => {
    let live = true
    void bridge()
      // afresh: on the Mac a rider on their own key is otherwise never asked about a plan, which Settings must show
      // (to manage or cancel it)
      .invoke('ai.status', { fresh: true })
      .then((s) => live && setStatus(s))
    return () => {
      live = false
    }
  }, [signedIn])
  const refresh = (fresh: boolean) =>
    void bridge()
      .invoke('ai.status', { fresh })
      .then(setStatus)
      .catch(() => undefined)

  const provider = status?.provider ?? null
  const configured = !!status?.configured
  const keyed = provider && provider !== 'ollama' && provider !== 'crankhog' ? provider : null
  const keySaved = !!keyed && !!status?.keys[keyed]
  // whose say-so the data needs before it goes: the rider's provider's, or Anthropic's for AI set up by CrankHog
  const consentFor = provider === 'crankhog' ? 'crankhog' : keyed
  // whoever's signed in now (the page re-renders as that changes): every answer is that account's
  const account = WEB && signedIn ? aiConsentAccount() : null
  const consents = useAiConsents(account)

  // The model list is fetched live from the provider whenever it (or its key) changes. CrankHog picks its own.
  useEffect(() => {
    if (!provider || !configured || provider === 'crankhog') return
    let live = true
    void bridge()
      .invoke('ai.models', { provider })
      .then((r) => live && setModelList({ provider, models: r.models, error: r.error ?? null }))
    return () => {
      live = false
    }
  }, [provider, configured])
  const current = provider && configured && modelList?.provider === provider ? modelList : null
  const models = current?.models ?? []
  const modelsError = current?.error ?? null
  const loadingModels = !!provider && provider !== 'crankhog' && configured && !current

  const configure = async (patch: InvokeReq<'ai.configure'>) => {
    setError(null)
    try {
      setStatus(await bridge().invoke('ai.configure', patch))
      return true
    } catch (e) {
      setError(message(e))
      return false
    }
  }

  const choose = async (id: Provider | 'off') => {
    await configure({ provider: id === 'off' ? null : id })
    setTest(null)
  }

  const saveKey = async () => {
    if (await configure({ apiKey: key.trim() })) setKey('')
  }

  const runTest = async () => {
    setTest('…')
    // the rider pressed it: on the web and iPhone the consent question may be put for it
    const r = await bridge().invoke('ai.complete', { purpose: 'ride-title', input: 'Reply with a four-word motivational cycling phrase.', ask: true })
    setTest(r.ok ? `✓ ${r.model}: ${r.text}` : `✗ ${r.error}`)
  }

  if (WEB && !signedIn) {
    return (
      <Section title="AI provider" description={DESCRIPTION}>
        <Field
          label="Your CrankHog account"
          hint={
            cloud.available
              ? 'Here, your API key is kept in your CrankHog account, never on this device, so AI needs you signed in. A key you saved in the Mac app works here too.'
              : 'This build has no CrankHog account to keep a key in. Use the Mac app for AI.'
          }
        >
          {cloud.available && (
            <div className="pt-1">
              <Button size="sm" onClick={() => void navigate({ to: '/settings', search: { tab: 'account' } })} data-testid="ai-sign-in">
                Sign in to CrankHog first
              </Button>
            </div>
          )}
        </Field>
      </Section>
    )
  }

  return (
    <Section title="AI provider" description={DESCRIPTION}>
      <HostedCard status={status} signedIn={signedIn} onUse={() => configure({ provider: 'crankhog' })} onTest={() => void runTest()} refresh={refresh} />
      {test && provider === 'crankhog' && <div className="-mt-2 text-xs text-ink-dim">{test}</div>}

      <Field label={provider === 'crankhog' ? 'Or use your own AI provider' : 'Provider'}>
        <div className="grid grid-cols-2 gap-2">
          {PROVIDERS.filter((p) => !WEB || p.id !== 'ollama').map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => void choose(p.id)}
              className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${(provider ?? 'off') === p.id ? 'border-accent bg-accent/10' : 'border-line bg-panel-2 hover:border-line-strong'}`}
            >
              <div className="text-sm font-semibold">{p.name}</div>
              <div className="mt-0.5 text-xs text-ink-dim">{p.blurb}</div>
            </button>
          ))}
        </div>
        {WEB && provider === 'ollama' && (
          <div className="mt-2 text-xs text-ink-dim" data-testid="ai-ollama-here">
            Your Mac uses Ollama, which runs only there. Pick another provider to use AI here; your Mac will use it too.
          </div>
        )}
      </Field>

      {provider && KEYED[provider] && (
        <Field
          label="API key"
          hint={
            WEB
              ? `Kept encrypted in your CrankHog account and used only by CrankHog’s server to call ${PROVIDER_NAME[provider]}. CrankHog never sends it back to this device; the Mac app signed in to your account gets it too.`
              : 'Encrypted with your Keychain and only used from the main process.'
          }
        >
          <div className="flex items-center gap-2">
            <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={keySaved ? '•••••• (saved)' : KEYED[provider]!.placeholder} className="max-w-md" data-testid="ai-key" />
            <Button size="sm" disabled={key.trim().length < 8} onClick={() => void saveKey()} data-testid="ai-key-save">
              Save
            </Button>
            {keySaved && <CheckCircle2 className="size-4 text-good" />}
          </div>
          <div className="mt-2 text-xs text-ink-faint">{KEYED[provider]!.where}</div>
        </Field>
      )}

      {!WEB && provider === 'ollama' && (
        <Field label="Ollama host" hint="Where Ollama is listening. The default works if it runs on this Mac.">
          <div className="flex items-center gap-2">
            <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder={status?.ollamaHost ?? 'http://127.0.0.1:11434'} className="max-w-sm" />
            <Button size="sm" disabled={!host} onClick={() => void configure({ ollamaHost: host })}>
              Save
            </Button>
          </div>
        </Field>
      )}

      {WEB && ((consentFor && configured) || consents.length > 0) && (
        <Field
          label="Sending your data"
          hint={`What the AI needs goes to ${provider === 'crankhog' ? 'Anthropic, which runs the AI CrankHog set up for you' : 'the provider, with your own key'}: rides, other workouts, plans, the calendar and your profile’s numbers, never your name or anything from Strava.`}
        >
          <div className="space-y-2">
            {consentFor && configured && !consents.includes(consentFor) && (
              <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="ai-consent-not-yet">
                <span className="text-ink-dim">Nothing goes to {aiDestination(consentFor)} until you allow it. CrankHog asks the first time you use AI yourself.</span>
                <Button size="sm" onClick={() => void aiConsentFor(consentFor, { ask: true })} data-testid="ai-consent-review">
                  Review and allow
                </Button>
              </div>
            )}
            {/* every provider this account has allowed, the current one first: each can be taken back */}
            {[...CONSENT_PROVIDERS].sort((a, b) => Number(b === consentFor) - Number(a === consentFor))
              .filter((p) => consents.includes(p))
              .map((p) => (
                <div key={p} className="flex flex-wrap items-center gap-2 text-sm" data-testid={`ai-consent-allowed-${p}`}>
                  <span>You allowed CrankHog to send your training data to {aiDestination(p)}{p === 'crankhog' ? ' (AI set up for you)' : ''}.</span>
                  <Button size="sm" variant="ghost" onClick={() => void setAiConsent(p, null)} data-testid={`ai-consent-withdraw-${p}`}>
                    Take it back
                  </Button>
                </div>
              ))}
          </div>
        </Field>
      )}

      {provider && provider !== 'crankhog' && status?.configured && (
        <Field label="Model">
          <div className="flex items-center gap-2">
            <Select value={status.model ?? ''} onChange={(e) => void configure({ model: e.target.value })}>
              {status.model && !models.includes(status.model) && <option value={status.model}>{status.model}</option>}
              {!status.model && <option value="">Choose a model…</option>}
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
            {loadingModels && <Loader2 className="size-4 animate-spin text-ink-dim" />}
            <Button size="sm" variant="ghost" onClick={() => void runTest()} disabled={!status.model}>
              Test
            </Button>
          </div>
          {modelsError && <div className="mt-2 text-xs text-bad">{modelsError}</div>}
          {test && <div className="mt-2 text-xs text-ink-dim">{test}</div>}
          {status.breakerOpen && <div className="mt-2 text-xs text-warn">Paused after repeated errors; retrying in a few minutes.</div>}
          {status.daily && (
            <div className="mt-2 text-xs text-ink-faint" data-testid="ai-daily">
              {status.daily.used} of {status.daily.cap} AI requests used today through your CrankHog account.
            </div>
          )}
        </Field>
      )}

      {error && (
        <div className="text-sm text-bad" role="alert">
          {error}
        </div>
      )}
    </Section>
  )
}
