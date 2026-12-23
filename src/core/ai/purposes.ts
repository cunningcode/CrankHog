// What every AI call is made of, whichever app makes it: the Mac's main
// process (src/main/ai/service.ts) and the web and iPhone apps, which call
// CrankHog's `ai` Edge Function through the rider's account
// (src/renderer/src/platform/web-ai.ts). Both send the same system prompt for
// a purpose, repair a structured answer the same way, and say the same thing
// about a reply with nothing in it.
import {
  CHAT_SYSTEM,
  DEBRIEF_SYSTEM,
  FITNESS_SUMMARY_SYSTEM,
  GYM_ENTRY_SYSTEM,
  LIVE_LINE_SYSTEM,
  PLAN_IMPORT_SYSTEM,
  PLAN_OUTLINE_SYSTEM,
  PLAN_WEEKS_SYSTEM,
  QUIP_PACK_SYSTEM,
  RACE_INFO_SYSTEM,
  RACE_ODDS_SYSTEM,
  RIDE_TITLE_SYSTEM,
  SESSION_WORKOUT_SYSTEM,
  SHOUT_OUT_SYSTEM,
  TRAINING_PLAN_SYSTEM,
  WORKOUT_SYSTEM,
} from './prompts'
import type { AiMessage, AiPurpose, AiRequest } from './types'

/** The system prompt each purpose is sent with. */
export const PURPOSE_SYSTEM: Record<AiPurpose, string> = {
  'quip-pack': QUIP_PACK_SYSTEM,
  'live-line': LIVE_LINE_SYSTEM,
  debrief: DEBRIEF_SYSTEM,
  workout: WORKOUT_SYSTEM,
  'session-workout': SESSION_WORKOUT_SYSTEM,
  chat: CHAT_SYSTEM,
  'ride-title': RIDE_TITLE_SYSTEM,
  'shout-out': SHOUT_OUT_SYSTEM,
  'fitness-summary': FITNESS_SUMMARY_SYSTEM,
  'training-plan': TRAINING_PLAN_SYSTEM,
  'plan-import': PLAN_IMPORT_SYSTEM,
  'plan-outline': PLAN_OUTLINE_SYSTEM,
  'plan-weeks': PLAN_WEEKS_SYSTEM,
  'race-info': RACE_INFO_SYSTEM,
  'race-odds': RACE_ODDS_SYSTEM,
  'gym-entry': GYM_ENTRY_SYSTEM,
}

/**
 * Purposes outside the circuit breaker: the rider starts them and sees each failure, part by part. Their failures
 * don't pause in-ride lines, and an open breaker doesn't stop them.
 */
export const OUTSIDE_BREAKER: ReadonlySet<AiPurpose> = new Set(['plan-import', 'plan-outline', 'plan-weeks', 'gym-entry'])

/**
 * The system prompt with the call's context after it, for a provider that takes one block of instructions (OpenAI,
 * xAI, Ollama). Claude gets them as two cached blocks (src/main/ai/providers/anthropic.ts systemBlocks).
 */
export const systemWithContext = (req: { system: string; context?: string }): string => (req.context ? `${req.system}\n\n${req.context}` : req.system)

/** A streamed reply that stopped at the output limit before saying anything. */
export const CUT_OFF = 'The AI ran out of room before it answered: it thought for too long. Ask again, or ask something narrower.'
/** A streamed reply with nothing in it. */
export const EMPTY_REPLY = 'The AI sent back an empty reply. Ask again.'

/** Who each provider is, in what the rider reads. */
export const PROVIDER_NAME = { anthropic: 'Anthropic', openai: 'OpenAI', grok: 'xAI (Grok)', ollama: 'Ollama', crankhog: 'CrankHog' } as const

/** Who the rider's data goes to: AI set up by CrankHog is Claude, so Anthropic. */
export const aiDestination = (p: keyof typeof PROVIDER_NAME): string => PROVIDER_NAME[p === 'crankhog' ? 'anthropic' : p]

/**
 * A structured answer that didn't match its schema, and the one chance the model gets to put it right: what it said,
 * then what was wrong with it.
 */
export function repairRequest(req: AiRequest, said: string, issues: readonly { path: readonly PropertyKey[]; message: string }[]): AiRequest {
  const repair: AiMessage[] = [
    { role: 'assistant', content: said },
    { role: 'user', content: `That JSON did not match the required schema: ${issues.slice(0, 8).map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`).join('; ')}. Reply with corrected JSON only.` },
  ]
  return { ...req, messages: [...req.messages, ...repair] }
}
