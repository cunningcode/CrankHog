// The coach chat as the AI reads it (features/ai/CoachChatPage.tsx): its messages, each as written with CrankHog's
// [App] notes, and its context, the coach's voice and the rider's training data as of now, which goes apart from the
// messages (the request's cached context: core/ai/types.ts AiRequest). Every message is sent the same way on every
// turn, so a chat's history only ever grows and the prompt cache holds from one turn to the next.
import { claimsCard, NO_CARD_NOTE } from '@core/ai/card-claims'
import type { AiMessage } from '@core/ai/types'
import type { ChatMessage } from './chat-history'
import { coachVoiceNow } from './client'
import { cardNote, cardsInWords } from './coach-cards'

/** How older chats, which sent the training data in the rider's message, began it. */
export const DATA_PREFIX = 'My training data (JSON):\n'
/** The [App] note, in the rider's next message, after a reply that stopped at the output limit. */
const CUT_SHORT_NOTE = 'Your last reply was cut off at the output limit: the rider saw it stop part way.'

/** And after one the rider stopped. */
const STOPPED_NOTE = 'The rider stopped your last reply part way.'

/** And after one the connection cut. */
const BROKEN_NOTE = 'The connection dropped part way through your last reply: the rider has only what you see of it.'

/** What stands for the words of a message that was only pictures. */
const NO_WORDS = '[App] The rider sent this with no words.'

/** A message from an older chat without the training data it carried, which the context brings now. */
function withoutData(content: string): string {
  if (!content.startsWith(DATA_PREFIX)) return content
  const cut = content.indexOf('\n\n', DATA_PREFIX.length)
  return cut < 0 ? content : content.slice(cut + 2)
}

/**
 * What the coach reads before the chat: its voice settings as they are now and `data`, everything CrankHog knows about
 * the rider as of now. It goes apart from the messages (the request's cached context), so it changes only when the
 * rider's data does, and a chat's next turn reads it, and the history, from the prompt cache.
 */
export const contextFor = (data: string) => `${coachVoiceNow()}\n\nThe rider's training data (JSON):\n${data}`

/**
 * The messages as sent: each as written, with CrankHog's [App] notes. Every message is sent the same way on every turn,
 * the latest too, so the history only ever grows and the cache holds.
 */
export function forAi(history: readonly ChatMessage[]): AiMessage[] {
  return history.map((m, i) => {
    const content = withoutData(m.content)
    // a reply that was only a proposal still says something, so no message is empty
    if (m.role === 'assistant') return { role: m.role, content: content.trim() || (m.cards?.length ? cardsInWords(m.cards) : '…') }
    // what became of the coach's last cards, as CrankHog tells it, or that a reply talking of one made none
    const before = i > 0 ? history[i - 1] : undefined
    const notes = (before?.cards ?? []).map(cardNote).filter((n): n is string => !!n)
    if (before?.role === 'assistant' && !before.cards?.length && claimsCard(before.content)) notes.push(NO_CARD_NOTE)
    if (before?.role === 'assistant' && before.cutShort) notes.push(CUT_SHORT_NOTE)
    if (before?.role === 'assistant' && before.stopped) notes.push(STOPPED_NOTE)
    if (before?.role === 'assistant' && before.broken) notes.push(BROKEN_NOTE)
    const noted = notes.length > 0 ? `${notes.map((n) => `[App] ${n}`).join('\n')}\n\n` : ''
    // no message is empty: pictures can come with no words
    return { role: m.role, content: `${noted}${content.trim() || !m.photos?.length ? content : NO_WORDS}` }
  })
}
