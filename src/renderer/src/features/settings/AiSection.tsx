import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { PROVIDER_NAME } from '@core/ai/purposes'
import type { InvokeReq, InvokeRes } from '@shared/ipc/contract'
import { CONSENT_PROVIDERS, setAiConsent, useAiConsents } from '../../ai/cloud-consent'
import { useCloud } from '../../cloud/runtime'
import { aiConsentAccount, aiConsentFor } from '../../platform/ai-consent'
import { bridge } from '../../platform/bridge'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Select } from '../../ui/form'

type Provider = 'anthropic' | 'openai' | 'grok' | 'ollama'
/** The providers that need an API key, with where to get one and what it looks like. */
const KEYED: Partial<Record<Provider, { placeholder: string; where: string }>> = {
  anthropic: { placeholder: 'sk-ant-…', where: 'Get one at console.anthropic.com.' },
  openai: { placeholder: 'sk-…', where: 'Get one at platform.openai.com.' },
  grok: { placeholder: 'xai-…', where: 'Get one at console.x.ai.' },
}

const PROVIDERS: { id: Provider | 'off'; name: string; blurb: string }[] = [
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
      .invoke('ai.status', {})
      .then((s) => live && setStatus(s))
    return () => {
      live = false
    }
  }, [signedIn])

  const provider = status?.provider ?? null
  const configured = !!status?.configured
  const keySaved = provider !== null && provider !== 'ollama' && !!status?.keys[provider]
  const keyed = provider && provider !== 'ollama' ? provider : null
  // whoever's signed in now (the page re-renders as that changes): every answer is that account's
  const account = WEB && signedIn ? aiConsentAccount() : null
  const consents = useAiConsents(account)

  // The model list is fetched live from the provider whenever it (or its key) changes.
  useEffect(() => {
    if (!provider || !configured) return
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
  const loadingModels = !!provider && configured && !current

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
      <Field label="Provider">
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

      {WEB && ((keyed && configured) || consents.length > 0) && (
        <Field label="Sending your data" hint="What the AI needs goes to the provider, with your own key: rides, other workouts, plans, the calendar and your profile’s numbers, never your name or anything from Strava.">
          <div className="space-y-2">
            {keyed && configured && !consents.includes(keyed) && (
              <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="ai-consent-not-yet">
                <span className="text-ink-dim">Nothing goes to {PROVIDER_NAME[keyed]} until you allow it. CrankHog asks the first time you use AI yourself.</span>
                <Button size="sm" onClick={() => void aiConsentFor(keyed, { ask: true })} data-testid="ai-consent-review">
                  Review and allow
                </Button>
              </div>
            )}
            {/* every provider this account has allowed, the current one first: each can be taken back */}
            {[...CONSENT_PROVIDERS].sort((a, b) => Number(b === keyed) - Number(a === keyed))
              .filter((p) => consents.includes(p))
              .map((p) => (
                <div key={p} className="flex flex-wrap items-center gap-2 text-sm" data-testid={`ai-consent-allowed-${p}`}>
                  <span>You allowed CrankHog to send your training data to {PROVIDER_NAME[p]}.</span>
                  <Button size="sm" variant="ghost" onClick={() => void setAiConsent(p, null)} data-testid={`ai-consent-withdraw-${p}`}>
                    Take it back
                  </Button>
                </div>
              ))}
          </div>
        </Field>
      )}

      {provider && status?.configured && (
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
              {status.daily.used} of {status.daily.cap} AI requests used today, from the web and iPhone apps.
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
