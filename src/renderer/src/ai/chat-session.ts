// The coach chat under way, apart from the page that shows it (features/ai/CoachChatPage.tsx), so a reply goes on
// whatever the rider does meanwhile: another page in CrankHog, another app, a locked phone, a reload.
//  - The question is kept the moment it's sent, marked `waiting` with its reply's stream. The reply takes its place there
//    when it's in, whether or not the page is open.
//  - A page put away keeps what had come so far with it.
//  - Opened again with a question still waiting (the app was reloaded, or it was asked on another device), the chat goes
//    back for the reply: to CrankHog's server in the web and iPhone apps (platform/web-ai.ts), to main on the desktop.
import { createStore, useStore } from 'zustand'
import { CONTEXT_BUDGET } from '@core/ai/athlete-context'
import { CARD_NUDGE, claimsCard } from '@core/ai/card-claims'
import { db } from '../db/db'
import { GARMIN_COACH_KEY, garminConsent } from '../plan/garmin-consent'
import { trimChat, type ChatMessage } from './chat-history'
import { contextFor, forAi } from './chat-messages'
import { prunePhotos, withPhotos } from './chat-photos'
import { coachContext, coachVoiceNow, newStreamId, resumeAi, streamAi, type StreamEnd, type StreamHandle } from './client'
import { cardsFor, clearCards, loadCards, type ChatCard } from './coach-cards'
import { clearDrafts, draftForCoach, loadDrafts } from './coach-plan'

const KV_KEY = 'coach.chat'
/** What the context may hold (the IPC contract allows 60,000 characters), less a margin. */
const CONTEXT_ROOM = 56_000
/** The least training data a message carries, however long the coach's master prompt and notes. */
const MIN_CONTEXT = 15_000
/** How long a reply can be come back for: the server keeps one a day. */
const KEPT_MS = 24 * 3_600_000

export interface ChatSession {
  messages: ChatMessage[]
  /** The kept chat is read in: nothing is sent before then, or the chat read in would take the place of what was sent. */
  loaded: boolean
  /** A question on its way, from reading the training data to the reply's last word. */
  asking: boolean
  /** The coach is answering, and can be stopped. */
  running: boolean
  /** Asking the coach for the call its reply described but didn't make. */
  fixing: boolean
  error: string | null
}

const EMPTY: ChatSession = { messages: [], loaded: false, asking: false, running: false, fixing: false, error: null }
export const chatSession = createStore<ChatSession>(() => ({ ...EMPTY }))
export const useChatSession = () => useStore(chatSession)
const set = (s: Partial<ChatSession>) => chatSession.setState(s)

let stream: StreamHandle | null = null
let stopped = false
/** The question being answered, and what has come of its reply. */
let now: { history: ChatMessage[]; id: string; text: string } | null = null
/** Replies looked for and not found, so opening the chat doesn't look again every time. */
const gone = new Set<string>()
let pruned = false

const read = async (): Promise<ChatMessage[]> => {
  const row = await db().kv.get(KV_KEY)
  return Array.isArray(row?.value) ? (row.value as ChatMessage[]) : []
}
const isAsk = (m: ChatMessage, ask: ChatMessage) => m.role === 'user' && m.at === ask.at && m.content === ask.content

/**
 * Keeps the chat, unless this question was answered meanwhile (another tab, or another device through the account): that
 * one stays, and is what's shown. Returns what's kept.
 */
async function keep(history: readonly ChatMessage[], next: ChatMessage[]): Promise<ChatMessage[]> {
  const ask = history.at(-1)!
  const d = db()
  return d.transaction('rw', d.kv, async () => {
    const stored = await read()
    const at = stored.findIndex((m) => isAsk(m, ask))
    if (at >= 0 && stored[at + 1]?.role === 'assistant') return stored
    await d.kv.put({ key: KV_KEY, value: next })
    return next
  })
}

/** The question without its mark: nothing more is coming for it. */
const settled = (history: readonly ChatMessage[]): ChatMessage[] => {
  const { waiting: _waiting, ...ask } = history.at(-1)!
  return [...history.slice(0, -1), ask]
}

/**
 * The chat page opened. The kept chat is read afresh (it may have grown on another device) unless a reply is on its way
 * here, and a question still waiting for one gets it fetched.
 */
export async function openChat(): Promise<void> {
  if (chatSession.getState().asking) return
  set({ loaded: false })
  let stored: ChatMessage[]
  try {
    await Promise.all([loadCards(), loadDrafts()])
    stored = await read()
    // once, before anything can be sent: later it could take a picture on its way into the chat
    if (!pruned) await prunePhotos(stored).catch(() => {})
    pruned = true
  } catch {
    // the kept chat couldn't be read: a new one can still be had
    return set({ loaded: true })
  }
  // something was sent, or come back for, while that was read
  if (chatSession.getState().asking) return set({ loaded: true })
  const last = stored.at(-1)
  // why the last question failed stays under it, unless it's been answered elsewhere
  set({ messages: stored, loaded: true, ...(last?.role === 'user' ? {} : { error: null }) })
  if (last?.role === 'user' && last.waiting && !gone.has(last.waiting.id) && Date.now() - (last.at ?? 0) < KEPT_MS) await comeBack(stored)
}

/** Sends `turn` after `prior`, and sees its reply in. Nothing while another is being answered. */
export async function askCoach(prior: readonly ChatMessage[], turn: ChatMessage): Promise<void> {
  // set at once, so a double click (or a click while a handoff loads) can't start a second request
  if (chatSession.getState().asking) return
  const id = newStreamId()
  const { waiting: _waiting, ...ask } = turn
  const history: ChatMessage[] = trimChat([...prior, { ...ask, at: Date.now(), waiting: { id } }])
  stopped = false
  now = { history, id, text: '' }
  set({ asking: true, error: null, messages: [...history, { role: 'assistant', content: '' }] })
  try {
    // kept before anything else: a question is never lost, whatever becomes of its reply
    await db().kv.put({ key: KV_KEY, value: history }).catch(() => {})
    let request: Awaited<ReturnType<typeof build>>
    try {
      request = await build(history)
    } catch (e) {
      const messages = await keep(history, settled(history))
      return set({ messages, error: e instanceof Error ? e.message : String(e) })
    }
    // stopped while the training data was read
    if (stopped) return set({ messages: await keep(history, settled(history)) })
    await see(streamAi('chat', request.sent, came, { context: request.context, id }), history, request)
  } finally {
    over()
  }
}

/** Goes back for the reply to the last question of `history`, asked before this page loaded. */
async function comeBack(history: ChatMessage[]): Promise<void> {
  const { id, partial = '' } = history.at(-1)!.waiting!
  stopped = false
  now = { history, id, text: partial }
  set({ asking: true, error: null, messages: [...history, { role: 'assistant', content: partial }] })
  try {
    await see(resumeAi(id, came), history, null)
  } finally {
    over()
  }
}

function over(): void {
  stream = null
  now = null
  set({ asking: false, running: false, fixing: false })
}

/** More of the reply. */
function came(text: string): void {
  if (!now) return
  now.text += text
  set({ messages: [...now.history, { role: 'assistant', content: now.text }] })
}

/** What goes with a question: read for every message, so a ride, a plan or a calendar change since the last one is in it. */
async function build(history: readonly ChatMessage[]) {
  // a long master prompt or notes leave less room, so the data drops detail (far days, laps) rather than overfill the context
  const room = CONTEXT_ROOM - coachVoiceNow().length
  const data = await coachContext(Date.now(), draftForCoach(), Math.max(MIN_CONTEXT, Math.min(CONTEXT_BUDGET, room)), { garmin: await garminConsent(GARMIN_COACH_KEY), whoop: true, calendar: true, hogbucks: true, health: true })
  return { sent: await withPhotos(history, forAi(history)), context: contextFor(data) }
}

/** Sees a reply to its end, and keeps it. `request`: what was asked, when this page asked it. */
async function see(h: StreamHandle, history: ChatMessage[], request: Awaited<ReturnType<typeof build>> | null): Promise<void> {
  stream = h
  set({ running: true })
  // Stop pressed as it started
  if (stopped) h.cancel()
  const res = await h.done
  stream = null
  set({ running: false })
  const text = now?.text ?? ''
  if (res.error) return ended(res, text, history)
  const said = res.text ?? text
  const reply = (cards: ChatCard[]) => trimChat([...settled(history), { role: 'assistant' as const, content: said, at: Date.now(), ...(cards.length > 0 ? { cards } : {}), ...(res.cutOff ? { cutShort: true as const } : {}) }])
  // what the coach proposed becomes cards: checked here, nothing changed until the rider says so
  let cards = res.toolCalls?.length ? cardsFor(res.toolCalls) : []
  // a reply that talks of a card it never made gets asked, once, for the call it described
  if (cards.length === 0 && claimsCard(said)) {
    // the words are kept first: the server has let go of them
    set({ messages: await keep(history, reply([])) })
    cards = await missingCards(history, request, said)
    return cards.length > 0 ? addCards(history.at(-1)!, cards) : undefined
  }
  set({ messages: await keep(history, reply(cards)) })
}

/** Puts cards that came after their reply on it. */
async function addCards(ask: ChatMessage, cards: ChatCard[]): Promise<void> {
  const d = db()
  await d.transaction('rw', d.kv, async () => {
    const stored = await read()
    const at = stored.findIndex((m) => isAsk(m, ask)) + 1
    if (at === 0 || stored[at]?.role !== 'assistant') return
    const messages = stored.map((m, i) => (i === at ? { ...m, cards } : m))
    await d.kv.put({ key: KV_KEY, value: messages })
    set({ messages })
  })
}

/** Stopped, failed, or never found: what had come is the rider's to keep, and the question always is. */
async function ended(res: StreamEnd, text: string, history: ChatMessage[]): Promise<void> {
  if (res.code === 'lost') gone.add(now!.id)
  const cut = res.code === 'network' || res.code === 'timeout' || res.code === 'lost'
  if (text.trim() && (stopped || cut)) {
    const kept = trimChat([...settled(history), { role: 'assistant', content: text, ...(stopped ? { stopped: true as const } : { broken: true as const }), at: Date.now() }])
    return set({ messages: await keep(history, kept) })
  }
  // asked on another device, its reply may still come through the account: the question keeps its mark
  const messages = res.code === 'lost' ? history : await keep(history, settled(history))
  set({ messages, error: stopped || res.code === 'lost' ? null : res.code === 'not-configured' ? 'not-configured' : res.error })
}

/** The cards for a reply that said there was one and made no call: the coach is told so and makes the call; its words are dropped, the rider has the reply. */
async function missingCards(history: readonly ChatMessage[], request: Awaited<ReturnType<typeof build>> | null, said: string): Promise<ChatCard[]> {
  set({ fixing: true })
  try {
    const { sent, context } = request ?? (await build(history))
    const h = streamAi('chat', [...sent, { role: 'assistant', content: said }, { role: 'user', content: CARD_NUDGE }], () => {}, { context })
    stream = h
    set({ running: true })
    const res = await h.done
    // stopped, failed or still no call: the reply stands alone, and the next message tells the coach
    return !res.error && res.toolCalls?.length ? cardsFor(res.toolCalls) : []
  } catch {
    return []
  } finally {
    stream = null
    set({ running: false, fixing: false })
  }
}

export function stopCoach(): void {
  stopped = true
  stream?.cancel()
}

/** A new chat. Not while a reply is on its way. */
export async function clearChat(): Promise<void> {
  if (chatSession.getState().asking) return
  set({ messages: [], error: null })
  await Promise.all([db().chatPhotos.clear(), db().kv.delete(KV_KEY), clearCards(), clearDrafts()])
}

/** The page is being put away, perhaps for good: what has come of the reply is kept with its question. */
async function putAway(): Promise<void> {
  const n = now
  if (!n?.text.trim()) return
  const ask = n.history.at(-1)!
  const d = db()
  await d.transaction('rw', d.kv, async () => {
    const stored = await read()
    // only on the question still waiting: never over a reply, or a chat that has moved on
    const last = stored.at(-1)
    if (!last?.waiting || last.waiting.id !== n.id) return
    await d.kv.put({ key: KV_KEY, value: [...stored.slice(0, -1), { ...ask, waiting: { id: n.id, partial: n.text } }] })
  })
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void putAway().catch(() => {})
  })
}

/** As the app starts (tests). */
export function resetChatSession(): void {
  stream = null
  now = null
  stopped = false
  gone.clear()
  pruned = false
  chatSession.setState({ ...EMPTY }, true)
}
