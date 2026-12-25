import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { HeartPulse } from 'lucide-react'
import type { HealthSource } from '@core/health/readiness'
import { healthToAskAbout } from '../../health/coach-health'
import { setWhoopConsent, WHOOP_COACH_KEY, WHOOP_COACH_TERMS, whoopConsentAnswered } from '../../health/whoop-consent'
import { GARMIN_COACH_KEY, GARMIN_COACH_TERMS, garminConsentAnswered, setGarminConsent } from '../../plan/garmin-consent'
import { track } from '../../usage/track'
import { Button } from '../../ui/Button'

const ASK = {
  garmin: {
    title: 'Let your coach see your Garmin data?',
    what: 'Your sleep, HRV, resting heart rate, stress, Body Battery and other daily numbers, and your Garmin activities, would go to your AI provider when you chat and when the coach drafts a plan. Never used to train AI.',
    terms: GARMIN_COACH_TERMS,
    where: 'Settings → Coach',
  },
  whoop: {
    title: 'Let your coach see your WHOOP data?',
    what: 'Your recovery, sleep, HRV, resting heart rate and strain would go to your AI provider when you chat, and to Claude if you’ve connected it.',
    terms: WHOOP_COACH_TERMS,
    where: 'Settings → Connections',
  },
} as const

/**
 * The coach chat's one-time question, over the box: may the coach see the rider's sleep and recovery? Their yes is
 * what Garmin's agreement and WHOOP's terms want before any of it goes to an AI, so it names what goes and to whom.
 * Either answer is kept, is the same switch as in Settings, and is never asked for again.
 */
export function ShareHealthCard() {
  const [source, setSource] = useState<HealthSource | null>(null)
  // answered here, in Settings or on another device: look again
  const answers = useLiveQuery(async () => `${await whoopConsentAnswered(WHOOP_COACH_KEY)} ${await garminConsentAnswered(GARMIN_COACH_KEY)}`, [])
  useEffect(() => {
    if (answers === undefined) return
    let live = true
    void healthToAskAbout().then((s) => live && setSource(s))
    return () => {
      live = false
    }
  }, [answers])
  if (!source) return null
  const ask = ASK[source]
  const answer = (on: boolean) => {
    track('coach.health', { source, on })
    setSource(null)
    void (source === 'whoop' ? setWhoopConsent(WHOOP_COACH_KEY, on) : setGarminConsent(GARMIN_COACH_KEY, on))
  }
  return (
    <section className="mb-3 max-h-[45vh] shrink-0 overflow-auto rounded-2xl border border-line bg-panel px-4 py-3" aria-label={ask.title} data-testid="share-health">
      <h2 className="flex items-center gap-2 font-display text-base font-semibold">
        <HeartPulse className="size-4 shrink-0 text-accent" aria-hidden /> {ask.title}
      </h2>
      <p className="mt-1 text-sm text-ink-dim">
        {ask.what} You can change this in {ask.where} at any time.
      </p>
      <details className="mt-1 text-xs text-ink-dim">
        <summary className="cursor-pointer text-accent">Everything it covers</summary>
        <p className="mt-1 leading-relaxed">{ask.terms}</p>
      </details>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" className="pointer-coarse:min-h-11" onClick={() => answer(true)}>
          Allow
        </Button>
        <Button size="sm" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => answer(false)}>
          No thanks
        </Button>
      </div>
    </section>
  )
}
