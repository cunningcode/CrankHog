// The coach chat as stored in Dexie, and how it is kept to a size the IPC
// contract (60 messages) and the providers accept.
import type { AiMessage } from '@core/ai/types'
import type { ChatCard } from './coach-cards'
import type { ChatHandoff } from './handoff'

/** A chat turn as stored. `shared` marks a context handoff, shown as a card rather than the raw prompt. */
export interface ChatMessage extends Omit<AiMessage, 'images'> {
  shared?: ChatHandoff
  /** Older chats: what the rider typed, when the stored content also carried the training data. */
  asked?: string
  /** The coach's reply: what it proposed, shown as cards under the text (coach-cards.ts). */
  cards?: ChatCard[]
  /** The coach's reply stopped at the model's output limit: the rider is told, and so is the coach with the next message. */
  cutShort?: true
  /** The rider pressed Stop part way: what had come is kept, and the coach is told. */
  stopped?: true
  /** The connection went part way and the rest never came: what had come is kept, and the coach is told. */
  broken?: true
  /**
   * The rider's question, until its reply is in: the stream the reply is coming down, so a page that was reloaded (or
   * another device) can come back for it, and what had come when the page was put away.
   */
  waiting?: { id: string; partial?: string }
  /** The rider's pictures with it, by id (chat-photos.ts): kept on the device they were sent from only. */
  photos?: string[]
  /** When it was sent or came, ms; missing on messages from before the chat kept it. */
  at?: number
}

export const MAX_KEPT = 40

/**
 * The chat trimmed to its newest `max` messages, from a rider message on, so
 * rider and coach still alternate. No older message has to stay: the latest
 * one carries the training data.
 */
export function trimChat(messages: readonly ChatMessage[], max = MAX_KEPT): ChatMessage[] {
  if (messages.length <= max) return [...messages]
  let tail = messages.slice(-max)
  while (tail.length > 0 && tail[0]!.role !== 'user') tail = tail.slice(1)
  return tail
}
