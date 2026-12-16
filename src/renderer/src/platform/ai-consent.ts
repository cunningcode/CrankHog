// The rider's OK before the web or iPhone app sends anything to an AI provider
// (App Review guideline 5.1.2(i): personal data goes to a third party only
// with the person's permission). web-ai.ts asks here before every call; the
// answer is kept per provider and per account in ai/cloud-consent.ts, and the
// question is put by features/settings/AiConsentPrompt.tsx, which registers
// itself as the gate while the app is up. With no gate (a test, or before the
// app is up), or nobody signed in, the answer is no.
//
// An answer belongs to the account that gave it: the gate is always handed the
// account signed in now (web-cloud.ts sets it), and a yes kept for another
// account is no answer at all, whatever the sync has got to.

/** The rider's AI provider, or `crankhog`: Claude on CrankHog's own key (their data goes to Anthropic under CrankHog's account). */
export type ConsentProvider = 'anthropic' | 'openai' | 'grok' | 'crankhog'

export interface AiConsentGate {
  /** Whether `account` has said yes to this provider (and not taken it back). */
  allowed(p: ConsentProvider, account: string): Promise<boolean>
  /** Asks the rider signed in as `account`, resolving with their answer (no, when it can't ask now). */
  ask(p: ConsentProvider, account: string): Promise<boolean>
}

let gate: AiConsentGate | null = null
let signedIn: () => string | null = () => null
// one question at a time per account and provider: two calls at once wait for the same answer
const asking = new Map<string, Promise<boolean>>()

/** Puts the gate up; the returned function takes it down. */
export function setAiConsentGate(g: AiConsentGate): () => void {
  gate = g
  return () => {
    if (gate === g) gate = null
  }
}

/** Who's signed in now, by user id (web-cloud.ts, which knows): every answer is read and kept for them. */
export function setAiConsentAccount(account: () => string | null): void {
  signedIn = account
}

/** The account answers are read and kept for now, or null signed out. */
export const aiConsentAccount = (): string | null => signedIn()

/**
 * True once the rider signed in now allows `p`. `ask`: they started this themselves, so the question may be put if
 * they haven't answered; otherwise (a call the app makes by itself) it's only looked up, never asked.
 */
export async function aiConsentFor(p: ConsentProvider, opts: { ask: boolean }): Promise<boolean> {
  const g = gate
  const account = signedIn()
  if (!g || !account) return false
  // a yes counts only while the account it's for is still the one signed in (another tab can switch accounts meanwhile)
  const still = (yes: boolean) => yes && signedIn() === account
  if (await g.allowed(p, account)) return still(true)
  if (!opts.ask) return false
  const key = `${account}|${p}`
  const pending = asking.get(key)
  if (pending) return pending
  const answer = g
    .ask(p, account)
    .then(still)
    .finally(() => asking.delete(key))
  asking.set(key, answer)
  return answer
}
