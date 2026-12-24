import { useEffect, useRef, useState } from 'react'
import { aiDestination } from '@core/ai/purposes'
import { aiConsent, setAiConsent } from '../../ai/cloud-consent'
import { aiConsentAccount, setAiConsentGate, type ConsentProvider } from '../../platform/ai-consent'
import { bridge } from '../../platform/bridge'
import { daresShown } from '../../hogbucks/dares-shown'
import { rideStore } from '../../stores/ride'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'

/** Each provider's own privacy policy, which covers what it does with what it's sent. */
const PROVIDER_PRIVACY: Record<ConsentProvider, string> = {
  anthropic: 'https://www.anthropic.com/legal/privacy',
  openai: 'https://openai.com/policies/privacy-policy/',
  grok: 'https://x.ai/legal/privacy-policy',
  // AI set up by CrankHog is Claude
  crankhog: 'https://www.anthropic.com/legal/privacy',
}

/**
 * The web and iPhone apps' question before the first thing goes to the rider's AI provider (App Review guideline
 * 5.1.2(i)): who gets what, and an explicit Allow. Put only for something the rider started themselves (the coach
 * chat, a debrief, a workout or plan, a race's facts, a coach's lines, Settings → AI's Review and allow): what the
 * app does by itself (the Fitness overview, crew race takes, shout-outs, a ride's lines) only looks the answer up
 * and waits for it (platform/web-ai.ts). Asked once per provider, the answer kept as its own synced record for the
 * account that gave it (ai/cloud-consent.ts) and taken back in Settings → AI. Never put during a ride: the call
 * then just doesn't go (the coach keeps to its canned lines).
 */
export function AiConsentPrompt() {
  const [asking, setAsking] = useState<{ provider: ConsentProvider; account: string } | null>(null)
  const answer = useRef<((yes: boolean) => void) | null>(null)

  useEffect(() => {
    const off = setAiConsentGate({
      allowed: aiConsent,
      ask: (provider, account) =>
        rideStore.getState().active
          ? Promise.resolve(false)
          : new Promise<boolean>((resolve) => {
              answer.current?.(false)
              answer.current = resolve
              setAsking({ provider, account })
            }),
    })
    return () => {
      off()
      answer.current?.(false)
      answer.current = null
    }
  }, [])

  if (!asking) return null
  const name = aiDestination(asking.provider)
  const hosted = asking.provider === 'crankhog'

  const reply = async (yes: boolean) => {
    // the account asked must still be the one signed in: another tab may have switched accounts while this was open, and
    // a yes then is nobody's (never kept, and the call doesn't go)
    const ok = yes && aiConsentAccount() === asking.account
    // kept, for the account asked, before the call goes, so a second call in the meantime finds it
    if (ok) await setAiConsent(asking.provider, asking.account).catch(() => undefined)
    answer.current?.(ok)
    answer.current = null
    setAsking(null)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && void reply(false)}
      title={`Send your training data to ${name}?`}
      description={
        hosted
          ? `To answer, CrankHog sends what the AI needs to ${name}, which runs the AI CrankHog set up for you, under CrankHog’s account.`
          : `To answer, CrankHog sends what the AI needs to ${name}, the AI provider you chose in Settings → AI, with your own API key.`
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => void reply(false)} data-testid="ai-consent-no">
            Not now
          </Button>
          <Button variant="primary" onClick={() => void reply(true)} data-testid="ai-consent-yes">
            Allow
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm" data-testid="ai-consent">
        <p>What goes, depending on what you ask:</p>
        <ul className="list-disc space-y-1 pl-5 text-ink-dim">
          <li>Your rides and other workouts, your training plans and calendar</li>
          <li>Your profile’s numbers: FTP, weight, height, heart rate and zones, age and sex</li>
          <li>Sleep and recovery from Garmin Connect, if you let your coach see Garmin data</li>
          <li>Your Hogbucks{daresShown() ? ' and the day’s dares' : ''}, in the coach chat</li>
          <li>What you write to the coach, your notes for it, and any picture or document you send it</li>
        </ul>
        <p className="text-ink-dim">
          Never your name, and never anything from Strava. {name} handles it under{' '}
          <button type="button" className="text-accent underline underline-offset-2" onClick={() => void bridge().invoke('files.openUrl', { url: PROVIDER_PRIVACY[asking.provider] })}>
            its privacy policy
          </button>
          . Nothing goes until you allow it, and you can take this back any time in Settings → AI.
        </p>
      </div>
    </Dialog>
  )
}
