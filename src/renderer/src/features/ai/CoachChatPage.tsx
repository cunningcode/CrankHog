import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown, Send, Square, Trash2 } from 'lucide-react'
import { CONTEXT_BUDGET } from '@core/ai/athlete-context'
import { CARD_NUDGE, claimsCard } from '@core/ai/card-claims'
import type { AiMessage } from '@core/ai/types'
import { PROFESSIONAL } from '@core/persona'
import { asksForPulledPork } from '@core/pixel-road'
import { coachContext, coachVoiceNow, streamAi, type StreamHandle } from '../../ai/client'
import { trimChat, type ChatMessage } from '../../ai/chat-history'
import { DATA_PREFIX, contextFor, forAi } from '../../ai/chat-messages'
import { cardsFor, clearCards, loadCards, type ChatCard } from '../../ai/coach-cards'
import { clearDrafts, draftForCoach, loadDrafts } from '../../ai/coach-plan'
import { handoffMessage, takeHandoff, type ChatHandoff } from '../../ai/handoff'
import { usePulledPork } from '../../brand/hog/use-pulled-pork'
import { PersonaAvatar } from '../../coach/PersonaAvatar'
import { db } from '../../db/db'
import { useCoachPack } from '../../coach/custom'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Markdown } from '../../ui/Markdown'
import { PageHeader } from '../../ui/PageHeader'
import { GarminCredit } from '../garmin/GarminCredit'
import { ChangesCard } from './ChangesCard'
import { PlanDraftCard } from './PlanDraftCard'
import { GARMIN_COACH_KEY, garminConsent } from '../../plan/garmin-consent'
import { coachForStats, track } from '../../usage/track'

const KV_KEY = 'coach.chat'
const SUGGESTIONS = [
  'Am I getting fitter? Be honest.',
  'What should I do tomorrow?',
  'Make me a 45-minute workout that hurts.',
  'Build me a training plan for my next race.',
]
/** What the context may hold (the IPC contract allows 60,000 characters), less a margin. */
const CONTEXT_ROOM = 56_000
/** The least training data a message carries, however long the coach's master prompt and notes. */
const MIN_CONTEXT = 15_000
const SPICE = ['gentle', 'cheeky', 'snarky', 'savage', 'feral']
/** What the rider sees for their own message. Older chats stored the training data with it. */
function shownText(m: ChatMessage): string {
  if (m.asked !== undefined) return m.asked
  return m.content.startsWith(DATA_PREFIX) ? (m.content.split('Question: ').pop() ?? '') : m.content
}

/** Chat with the coach about your training (everything kept in CrankHog), in the persona picked in Settings. */
export function CoachChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const pork = usePulledPork()
  const [running, setRunning] = useState<StreamHandle | null>(null)
  /** A question on its way, from reading the training data to the reply's last word. */
  const [asking, setAsking] = useState(false)
  /** Asking the coach for the call its reply described but didn't make. */
  const [fixing, setFixing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  // set synchronously, so a double click (or a click while a handoff loads) can't start a second request
  const busy = useRef(false)
  const stream = useRef<StreamHandle | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const coach = useSettings((s) => s.coach)
  const persona = useCoachPack(coach.personaId).meta

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' })
  }, [messages])

  const ask = async (prior: readonly ChatMessage[], turn: ChatMessage) => {
    if (busy.current) return
    busy.current = true
    setAsking(true)
    try {
      await askOnce(prior, turn)
    } finally {
      busy.current = false
      stream.current = null
      setAsking(false)
    }
  }

  /** The cards for a reply that said there was one and made no call: the coach is told so and makes the call; its words are dropped, the rider has the reply. */
  const missingCards = async (sent: readonly AiMessage[], context: string, said: string): Promise<ChatCard[]> => {
    setFixing(true)
    const h = streamAi('chat', [...sent, { role: 'assistant', content: said }, { role: 'user', content: CARD_NUDGE }], () => {}, { context })
    stream.current = h
    setRunning(h)
    const res = await h.done
    setRunning(null)
    setFixing(false)
    // stopped, failed or still no call: the reply stands alone, and the next message tells the coach
    return !res.error && res.toolCalls?.length ? cardsFor(res.toolCalls) : []
  }

  const askOnce = async (prior: readonly ChatMessage[], turn: ChatMessage) => {
    setError(null)
    const history = [...prior, turn]
    setMessages([...history, { role: 'assistant', content: '' }])
    // read for every message, so a ride, a plan or a calendar change since the last one is in it
    let data: string
    try {
      // a long master prompt or notes leave less room, so the data drops detail (far days, laps) rather than overfill the context
      const room = CONTEXT_ROOM - coachVoiceNow().length
      data = await coachContext(Date.now(), draftForCoach(), Math.max(MIN_CONTEXT, Math.min(CONTEXT_BUDGET, room)), { garmin: await garminConsent(GARMIN_COACH_KEY), whoop: true, calendar: true, hogbucks: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setMessages([...prior])
      return
    }
    let acc = ''
    const sent = forAi(history)
    const context = contextFor(data)
    const h = streamAi(
      'chat',
      sent,
      (d) => {
        acc += d
        setMessages([...history, { role: 'assistant', content: acc }])
      },
      { context },
    )
    stream.current = h
    setRunning(h)
    const res = await h.done
    setRunning(null)
    if (res.error) {
      setError(res.code === 'not-configured' ? 'not-configured' : res.error)
      setMessages(history)
      // ready to ask again
      input.current?.focus()
      return
    }
    const said = res.text ?? acc
    // what the coach proposed becomes cards: checked here, nothing changed until the rider says so
    let cards = res.toolCalls?.length ? cardsFor(res.toolCalls) : []
    // a reply that talks of a card it never made gets asked, once, for the call it described
    if (cards.length === 0 && claimsCard(said)) {
      setMessages([...history, { role: 'assistant', content: said }])
      cards = await missingCards(sent, context, said)
    }
    const final = trimChat([...history, { role: 'assistant', content: said, ...(cards.length > 0 ? { cards } : {}), ...(res.cutOff ? { cutShort: true as const } : {}) }])
    setMessages(final)
    await db().kv.put({ key: KV_KEY, value: final })
    input.current?.focus()
  }

  useEffect(() => {
    let live = true
    void Promise.all([loadCards(), loadDrafts()])
      .then(() => db().kv.get(KV_KEY))
      .then((row) => {
        if (!live) return
        const stored = Array.isArray(row?.value) ? (row.value as ChatMessage[]) : []
        setMessages(stored)
        // Something handed over from another page (the Fitness overview): share it, and let the coach say it's ready.
        const h = takeHandoff()
        if (h) void ask(stored, { role: 'user', content: handoffMessage(h), shared: h })
      })
    return () => {
      live = false
      // leaving the page stops the answer, so a stale stream can't overwrite a newer chat later
      stream.current?.cancel()
    }
    // once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const send = (text: string) => {
    if (!text.trim() || busy.current) return
    setDraft('')
    // asked its own question, the pulled pork answers, and it never goes to the coach
    if (pork.allowed && asksForPulledPork(text, 'chat')) return pork.show()
    // that a message went, and to which coach: a rider's own coach counts as 'custom', never its id
    track('coach.chat', { coach: coachForStats(persona.id) })
    void ask(messages, { role: 'user', content: text.trim() })
  }

  const clear = async () => {
    setMessages([])
    await Promise.all([db().kv.delete(KV_KEY), clearCards(), clearDrafts()])
  }

  const language = persona.id === PROFESSIONAL.meta.id ? 'clean' : coach.profanity
  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col px-4 md:px-8 pb-6">
      <PageHeader
        title="Coach"
        subtitle="Ask about your training, plans and calendar, or ask for changes and a plan: nothing changes until you apply it. What you keep in CrankHog is shared with your AI provider, never Strava data."
        actions={
          messages.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => void clear()}>
              <Trash2 className="size-3.5" /> New chat
            </Button>
          )
        }
      />
      <GarminCredit coach />
      <div className="mb-3 flex items-center gap-3 text-sm text-ink-dim" data-testid="chat-persona">
        <PersonaAvatar persona={persona} />
        <div className="min-w-0">
          <div className="font-semibold text-ink">{persona.name}</div>
          <div className="text-xs">
            {persona.id === PROFESSIONAL.meta.id ? 'Straight answers' : `Spice ${coach.spice} (${SPICE[coach.spice - 1]})`}, {language} language.{' '}
            <Link to="/settings" className="text-accent underline">
              Change the coach
            </Link>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto pb-4">
        {messages.length === 0 && (
          <div className="grid grid-cols-2 gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => send(s)} className="rounded-xl border border-line bg-panel px-4 py-3 text-left text-sm text-ink-dim hover:border-line-strong hover:text-ink">
                {s}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) =>
          m.role === 'user' ? (
            m.shared ? (
              <SharedCard key={i} shared={m.shared} />
            ) : (
              <div key={i} className="ml-auto max-w-[80%] rounded-2xl bg-panel-3 px-4 py-3 text-sm">
                {shownText(m)}
              </div>
            )
          ) : (
            <div key={i} className="flex max-w-[90%] items-start gap-2.5">
              <PersonaAvatar persona={persona} className="mt-1" />
              <div className="min-w-0 flex-1 space-y-2">
                {(m.content || !m.cards?.length) && (
                  <div className="w-fit max-w-full rounded-2xl border border-line bg-panel px-4 py-3">
                    {m.content ? (
                      <Markdown text={m.content} />
                    ) : asking && i === messages.length - 1 ? (
                      <span className="text-sm text-ink-faint motion-safe:animate-pulse" data-testid="coach-thinking">
                        Thinking…
                      </span>
                    ) : (
                      // an empty answer kept by an older version: one now is never kept, the rider sees why instead
                      <span className="text-sm text-ink-faint">No answer came back. Ask again.</span>
                    )}
                  </div>
                )}
                {m.cutShort && (
                  <div className="px-1 text-xs text-ink-faint" data-testid="coach-cut-short">
                    Cut short: the coach ran out of room. Ask again, or ask something narrower.
                  </div>
                )}
                {m.cards?.map((c, k) => <Card key={k} card={c} />)}
                {fixing && i === messages.length - 1 && (
                  <div className="px-1 text-xs text-ink-faint" data-testid="coach-card-fixing">
                    Making the card…
                  </div>
                )}
              </div>
            </div>
          ),
        )}
        {error === 'not-configured' && (
          <div className="text-sm text-ink-dim">
            Set up AI in{' '}
            <Link to="/settings" search={{ tab: 'ai' }} className="text-accent underline">
              Settings → AI
            </Link>{' '}
            first.
          </div>
        )}
        {error && error !== 'not-configured' && <div className="text-sm text-bad">{error}</div>}
        <div ref={bottom} />
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send(draft)
        }}
      >
        <input
          ref={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={`Ask ${persona.name}…`}
          aria-label="Message the coach"
          className="no-drag h-11 flex-1 rounded-xl border border-line bg-panel-2 px-4 text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
        />
        {running ? (
          <Button type="button" onClick={() => running.cancel()} aria-label="Stop">
            <Square className="size-4" />
          </Button>
        ) : (
          <Button type="submit" variant="primary" disabled={!draft.trim()} aria-label="Send">
            <Send className="size-4" />
          </Button>
        )}
      </form>
      {pork.reveal}
    </div>
  )
}

/** What the coach proposed: changes to apply, a plan to review, or why a proposal couldn't be used. */
function Card({ card }: { card: ChatCard }) {
  if (card.kind === 'changes') return <ChangesCard card={card} />
  if (card.kind === 'plan') return <PlanDraftCard id={card.id} />
  return (
    <div className="rounded-2xl border border-bad/40 bg-bad/5 px-4 py-2.5 text-sm" data-testid="coach-card-problem">
      {card.text} Ask again, and the coach can have another go.
    </div>
  )
}

/** A handed-over page (the Fitness overview), folded to its title. */
function SharedCard({ shared }: { shared: ChatHandoff }) {
  return (
    <details className="group ml-auto max-w-[80%] rounded-2xl border border-line bg-panel-2 px-4 py-2.5 text-sm" data-testid="chat-shared">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-ink-dim">
        Shared your {shared.title.toLowerCase()} with the coach
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-2 leading-relaxed text-ink">{shared.text}</p>
    </details>
  )
}
