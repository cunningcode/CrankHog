// Whether the rider lets the web and iPhone apps send their data to their AI
// provider (App Review guideline 5.1.2(i)): asked once per provider, the first
// time the rider starts something that uses AI (features/settings/
// AiConsentPrompt.tsx), and taken back in Settings → AI. Each answer is a kv
// row, a synced record of its own, as Garmin's consents are
// (plan/garmin-consent.ts): one rider's yes holds on all their devices, and a
// device that slept through a withdrawal can't put the old answer back the way
// a settings record can. A yes names the account that gave it, and counts only
// for that account (another rider signing in on the device never borrows it,
// even before the sync has dropped it: cloud/data-sync.ts ensureAccount). The
// Mac app, which calls the provider the rider set up there itself, doesn't ask.
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type CrankHogDb } from '../db/db'
import type { ConsentProvider } from '../platform/ai-consent'

export const CONSENT_PROVIDERS: readonly ConsentProvider[] = ['anthropic', 'openai', 'grok', 'crankhog']

/** The kv row of each provider's answer. Never rename one: riders' answers are kept under it. */
export const aiConsentKey = (p: ConsentProvider) => `ai.consent.${p}`

/** A yes, as kept: who gave it and when. Anything else (a withdrawal is `false`) is no. */
interface Yes {
  user: string
  at: number
}

const yesFor = (v: unknown, account: string): boolean => typeof v === 'object' && v !== null && (v as Partial<Yes>).user === account

/** Whether `account` allows it now. Never throws: no answer, another account's, or a database that can't be read, is no. */
export async function aiConsent(p: ConsentProvider, account: string | null): Promise<boolean> {
  if (!account) return false
  try {
    return yesFor((await db().kv.get(aiConsentKey(p)))?.value, account)
  } catch {
    return false
  }
}

/** Keeps `account`'s yes, or (null) takes the answer back. */
export async function setAiConsent(p: ConsentProvider, account: string | null, now = Date.now()): Promise<void> {
  await db().kv.put({ key: aiConsentKey(p), value: account ? ({ user: account, at: now } satisfies Yes) : false })
}

/** The providers `account` allows now, for Settings: none until read. */
export function useAiConsents(account: string | null): ConsentProvider[] {
  return (
    useLiveQuery(async () => {
      if (!account) return []
      const rows = await db().kv.bulkGet(CONSENT_PROVIDERS.map(aiConsentKey))
      return CONSENT_PROVIDERS.filter((_, i) => yesFor(rows[i]?.value, account))
    }, [account]) ?? []
  )
}

/** Drops every answer on this device: another rider's account is signing in. */
export async function forgetAiConsent(d: CrankHogDb): Promise<void> {
  await d.kv.bulkDelete(CONSENT_PROVIDERS.map(aiConsentKey))
}
