import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowDown, ChevronDown, Pencil, RotateCcw, SquarePen } from 'lucide-react'
import { CONTEXT_BUDGET } from '@core/ai/athlete-context'
import { CARD_NUDGE, claimsCard } from '@core/ai/card-claims'
import { MAX_IMAGES } from '@core/ai/images'
import type { AiMessage } from '@core/ai/types'
import { PROFESSIONAL } from '@core/persona'
import { asksForPulledPork } from '@core/pixel-road'
import { coachContext, coachVoiceNow, streamAi, type StreamHandle } from '../../ai/client'
import { trimChat, type ChatMessage } from '../../ai/chat-history'
import { DATA_PREFIX, contextFor, forAi } from '../../ai/chat-messages'
import { chatPhoto, photosOf, picturesIn, prunePhotos, withPhotos } from '../../ai/chat-photos'
import { cardsFor, clearCards, loadCards, type ChatCard } from '../../ai/coach-cards'
import { clearDrafts, draftForCoach, loadDrafts } from '../../ai/coach-plan'
import { handoffMessage, takeHandoff, type ChatHandoff } from '../../ai/handoff'
import { usePulledPork } from '../../brand/hog/use-pulled-pork'
import { PersonaAvatar } from '../../coach/PersonaAvatar'
import { db, type ChatPhotoRow } from '../../db/db'
import { useCoachPack } from '../../coach/custom'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { CopyButton } from '../../ui/CopyButton'
import { Markdown } from '../../ui/Markdown'
import { GarminCredit } from '../garmin/GarminCredit'
import { ChangesCard } from './ChangesCard'
import { ChatPhotos } from './ChatPhotos'
import { Composer } from './Composer'
import { PlanDraftCard } from './PlanDraftCard'
import { ShareHealthCard } from './ShareHealthCard'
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
  /** Pictures waiting to go with the next message, and what went wrong adding one. */
  const [photos, setPhotos] = useState<ChatPhotoRow[]>([])
  const [photoError, setPhotoError] = useState<string | null>(null)
  const pork = usePulledPork()
  const [running, setRunning] = useState<StreamHandle | null>(null)
  /** A question on its way, from reading the training data to the reply's last word. */
  const [asking, setAsking] = useState(false)
  /** Asking the coach for the call its reply described but didn't make. */
  const [fixing, setFixing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The last message is in the box to change: sending replaces it and its reply. */
  const [editing, setEditing] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  /** Whether the end of the chat is in view: a reply being written pulls the page along only then, so the rider can read back. */
  const [atEnd, setAtEnd] = useState(true)
  const follow = useRef(true)
  /** The rider pressed Stop (leaving the page stops a reply too, and keeps nothing of it). */
  const stopped = useRef(false)
  // set synchronously, so a double click (or a click while a handoff loads) can't start a second request
  const busy = useRef(false)
  /** The kept chat is read in: nothing is sent before then, or the chat read in would take the place of what was sent. */
  const [loaded, setLoaded] = useState(false)
  const stream = useRef<StreamHandle | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const coach = useSettings((s) => s.coach)
  const persona = useCoachPack(coach.personaId).meta

  const toEnd = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scroller.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior })
  }, [])
  const onScroll = () => {
    const el = scroller.current!
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    follow.current = end
    setAtEnd(end)
  }
  useEffect(() => {
    if (follow.current) toEnd()
  }, [messages, error, toEnd])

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
    stopped.current = false
    // a question of theirs is always brought into view
    follow.current = true
    const history = [...prior, { ...turn, at: Date.now() }]
    setMessages([...history, { role: 'assistant', content: '' }])
    // read for every message, so a ride, a plan or a calendar change since the last one is in it
    let data: string
    try {
      // a long master prompt or notes leave less room, so the data drops detail (far days, laps) rather than overfill the context
      const room = CONTEXT_ROOM - coachVoiceNow().length
      data = await coachContext(Date.now(), draftForCoach(), Math.max(MIN_CONTEXT, Math.min(CONTEXT_BUDGET, room)), { garmin: await garminConsent(GARMIN_COACH_KEY), whoop: true, calendar: true, hogbucks: true, health: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setMessages([...prior])
      return
    }
    let acc = ''
    const sent = await withPhotos(history, forAi(history))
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
    if (res.error && stopped.current && acc.trim()) {
      // stopped part way: what had come is the rider's to keep
      const kept = trimChat([...history, { role: 'assistant', content: acc, stopped: true, at: Date.now() }])
      setMessages(kept)
      await db().kv.put({ key: KV_KEY, value: kept })
      input.current?.focus()
      return
    }
    if (res.error && stopped.current) {
      setMessages(history)
      input.current?.focus()
      return
    }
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
    const final = trimChat([...history, { role: 'assistant', content: said, at: Date.now(), ...(cards.length > 0 ? { cards } : {}), ...(res.cutOff ? { cutShort: true as const } : {}) }])
    setMessages(final)
    await db().kv.put({ key: KV_KEY, value: final })
    input.current?.focus()
  }

  useEffect(() => {
    let live = true
    void Promise.all([loadCards(), loadDrafts()])
      .then(() => db().kv.get(KV_KEY))
      .then(async (row) => {
        const stored = Array.isArray(row?.value) ? (row.value as ChatMessage[]) : []
        // only here, before anything can be sent: later it could take a picture on its way into the chat
        await prunePhotos(stored).catch(() => {})
        if (!live) return
        setMessages(stored)
        setLoaded(true)
        // Something handed over from another page (the Fitness overview): share it, and let the coach say it's ready.
        const h = takeHandoff()
        if (h) void ask(stored, { role: 'user', content: handoffMessage(h), shared: h })
      })
      // the kept chat couldn't be read: a new one can still be had
      .catch(() => live && setLoaded(true))
    return () => {
      live = false
      // leaving the page stops the answer, so a stale stream can't overwrite a newer chat later
      stream.current?.cancel()
    }
    // once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** The rider's latest message, and the reply under it, when it can be asked again or changed. */
  const lastAsk = messages.findLastIndex((m) => m.role === 'user')
  // a reply with a card has one that may be applied, and its Undo: never taken away by asking again
  const canRedo = !asking && lastAsk >= 0 && !messages[lastAsk]!.shared && !messages.slice(lastAsk).some((m) => m.cards?.length)

  const addPhotos = async (files: File[]) => {
    setPhotoError(null)
    for (const f of files) {
      try {
        const p = await chatPhoto(f)
        setPhotos((now) => (now.length < MAX_IMAGES ? [...now, p] : now))
      } catch (e) {
        setPhotoError(e instanceof Error ? e.message : String(e))
      }
    }
    if (photos.length + files.length > MAX_IMAGES) setPhotoError(`A message takes ${MAX_IMAGES} pictures at most.`)
    input.current?.focus()
  }

  const send = async (text: string, pictures: readonly ChatPhotoRow[] = []) => {
    if ((!text.trim() && pictures.length === 0) || busy.current || !loaded) return
    // asked its own question, the pulled pork answers, and it never goes to the coach
    if (pictures.length === 0 && pork.allowed && asksForPulledPork(text, 'chat')) {
      setDraft('')
      return pork.show()
    }
    try {
      if (pictures.length > 0) await db().chatPhotos.bulkPut([...pictures])
    } catch {
      return setPhotoError('CrankHog couldn’t keep that picture: this device may be out of room.')
    }
    // a second press while that was being kept
    if (busy.current) return
    setDraft('')
    setPhotos([])
    setPhotoError(null)
    // that a message went, and to which coach: a rider's own coach counts as 'custom', never its id
    track('coach.chat', { coach: coachForStats(persona.id), photo: pictures.length > 0 })
    setEditing(false)
    // changed, it takes the place of the last one and its reply
    void ask(editing && canRedo ? messages.slice(0, lastAsk) : messages, { role: 'user', content: text.trim(), ...(pictures.length > 0 ? { photos: pictures.map((p) => p.id) } : {}) })
  }

  const clear = async () => {
    setEditing(false)
    setError(null)
    setMessages([])
    await Promise.all([db().chatPhotos.clear(), db().kv.delete(KV_KEY), clearCards(), clearDrafts()])
  }

  const askAgain = () => canRedo && void ask(messages.slice(0, lastAsk), messages[lastAsk]!)
  const editLast = () => {
    if (!canRedo) return
    setEditing(true)
    setDraft(shownText(messages[lastAsk]!))
    setPhotoError(null)
    void photosOf(messages[lastAsk]!.photos ?? []).then(setPhotos)
    input.current?.focus()
  }
  const stopEditing = () => {
    setEditing(false)
    setDraft('')
    setPhotos([])
  }
  const stop = () => {
    stopped.current = true
    running?.cancel()
  }

  const language = persona.id === PROFESSIONAL.meta.id ? 'clean' : coach.profanity
  return (
    <div
      className="mx-auto flex h-full max-w-3xl flex-col px-4 pb-3 md:px-8 md:pb-5"
      aria-busy={!loaded}
      data-testid="chat-page"
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        const dropped = picturesIn(e.dataTransfer)
        if (dropped.length > 0) void addPhotos(dropped)
      }}
    >
      <header className="flex items-center gap-3 border-b border-line pb-3 pt-3 text-sm text-ink-dim md:pt-14" data-testid="chat-persona">
        <PersonaAvatar persona={persona} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-lg font-bold leading-tight text-ink">{persona.name}</h1>
          <div className="truncate text-xs">
            {persona.id === PROFESSIONAL.meta.id ? 'Straight answers' : `Spice ${coach.spice} (${SPICE[coach.spice - 1]})`}<span className="max-sm:hidden">, {language} language</span>.{' '}
            <Link to="/settings" className="text-accent underline">
              Change the coach
            </Link>
          </div>
        </div>
        {messages.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => void clear()} disabled={asking}>
            <SquarePen className="size-3.5" /> New chat
          </Button>
        )}
      </header>
      {/* once, at the top, as Garmin's brand rules ask */}
      <div className="-mb-3 mt-6 empty:hidden">
        <GarminCredit coach />
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="h-full space-y-5 overflow-auto overscroll-contain py-5" data-testid="chat-scroll">
          {messages.length === 0 && (
            <div className="flex min-h-full flex-col items-center justify-center text-center">
              <PersonaAvatar persona={persona} size="lg" />
              <h2 className="mt-3 font-display text-xl font-bold">What are we working on?</h2>
              <p className="mt-1 max-w-md text-sm text-ink-dim">Ask about your training, plans and calendar, ask for changes and a plan, or send a picture of a workout. Nothing changes until you apply it.</p>
              <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)} className="rounded-2xl border border-line bg-panel px-4 py-3 text-left text-sm text-ink-dim transition-colors hover:border-line-strong hover:bg-panel-2 hover:text-ink">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <Fragment key={i}>
              {newDay(messages[i - 1]?.at, m.at) && (
                <div className="flex items-center gap-3 text-xs text-ink-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line" data-testid="chat-day">
                  {DAY.format(m.at)}
                </div>
              )}
              {m.role === 'user' ? (
                m.shared ? (
                  <SharedCard shared={m.shared} />
                ) : (
                  <div className={cn('group ml-auto flex w-fit max-w-[85%] flex-col items-end', editing && i === lastAsk && 'opacity-50')} data-testid="chat-mine">
                    {!!m.photos?.length && <ChatPhotos ids={m.photos} />}
                    {shownText(m) && <div className="whitespace-pre-wrap break-words rounded-3xl rounded-br-lg bg-panel-3 px-4 py-2.5 text-sm leading-relaxed text-ink">{shownText(m)}</div>}
                    <Actions at={m.at} always={i === lastAsk}>
                      {shownText(m) && <CopyButton text={() => shownText(m)} label="Copy your message" />}
                      {i === lastAsk && canRedo && (
                        <Button size="iconSm" variant="ghost" onClick={editLast} aria-label="Edit your message" title="Edit and ask again" data-testid="chat-edit">
                          <Pencil className="size-3.5" />
                        </Button>
                      )}
                    </Actions>
                  </div>
                )
              ) : (
                <div className="group flex items-start gap-3" data-testid="chat-reply">
                  <PersonaAvatar persona={persona} className="mt-0.5 max-sm:hidden" />
                  <div className="min-w-0 flex-1 space-y-2">
                    {(m.content || !m.cards?.length) &&
                      (m.content ? (
                        <Markdown text={m.content} breaks className={cn('break-words text-ink', running && i === messages.length - 1 && 'chat-writing')} />
                      ) : asking && i === messages.length - 1 ? (
                        <span className="flex items-center gap-2 py-1 text-sm text-ink-faint" data-testid="coach-thinking">
                          <span className="flex gap-1" aria-hidden>
                            {[0, 150, 300].map((d) => (
                              <span key={d} className="size-1.5 rounded-full bg-accent motion-safe:animate-bounce" style={{ animationDelay: `${d}ms` }} />
                            ))}
                          </span>
                          Thinking…
                        </span>
                      ) : (
                        // an empty answer kept by an older version: one now is never kept, the rider sees why instead
                        <span className="text-sm text-ink-faint">No answer came back. Ask again.</span>
                      ))}
                    {m.cutShort && (
                      <div className="text-xs text-ink-faint" data-testid="coach-cut-short">
                        Cut short: the coach ran out of room. Ask again, or ask something narrower.
                      </div>
                    )}
                    {m.stopped && <div className="text-xs text-ink-faint">You stopped this one.</div>}
                    {m.cards?.map((c, k) => <Card key={k} card={c} />)}
                    {fixing && i === messages.length - 1 && (
                      <div className="text-xs text-ink-faint" data-testid="coach-card-fixing">
                        Making the card…
                      </div>
                    )}
                    {m.content && !(asking && i === messages.length - 1) && (
                      <Actions at={m.at} always={i === messages.length - 1} start>
                        <CopyButton text={() => m.content} label="Copy the reply" />
                        {i === messages.length - 1 && canRedo && (
                          <Button size="iconSm" variant="ghost" onClick={askAgain} aria-label="Ask again" title="Get another answer" data-testid="chat-again">
                            <RotateCcw className="size-3.5" />
                          </Button>
                        )}
                      </Actions>
                    )}
                  </div>
                </div>
              )}
            </Fragment>
          ))}
          {error === 'not-configured' && (
            <div className="text-sm text-ink-dim">
              Set up AI in{' '}
              <Link to="/settings" search={{ tab: 'ai' }} className="text-accent underline">
                Settings → AI
              </Link>{' '}
              first.
            </div>
          )}
          {error && error !== 'not-configured' && (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-bad/40 bg-bad/5 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 text-bad">{error}</span>
              {canRedo && (
                <Button size="sm" onClick={askAgain}>
                  <RotateCcw className="size-3.5" /> Try again
                </Button>
              )}
            </div>
          )}
        </div>
        {!atEnd && (
          <Button size="icon" onClick={() => toEnd('smooth')} aria-label="To the latest" title="To the latest" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-lg" data-testid="chat-latest">
            <ArrowDown className="size-4" />
          </Button>
        )}
      </div>
      <ShareHealthCard />
      {editing && (
        <div className="mb-2 flex items-center justify-between gap-2 px-2 text-xs text-ink-dim">
          Changing your last message: the reply to it is replaced.
          <Button size="sm" variant="ghost" onClick={stopEditing}>
            Cancel
          </Button>
        </div>
      )}
      {photoError && (
        <div role="alert" className="mb-2 px-2 text-xs text-bad">
          {photoError}
        </div>
      )}
      <Composer ref={input} value={draft} onChange={setDraft} onSend={() => void send(draft, photos)} photos={photos} onAddPhotos={(f) => void addPhotos(f)} onRemovePhoto={(id) => setPhotos((now) => now.filter((p) => p.id !== id))} onStop={stop} onEditLast={canRedo ? editLast : undefined} running={!!running} placeholder={`Ask ${persona.name}…`} />
      <div className="mt-2 px-2 text-center text-[11px] leading-snug text-ink-faint">Your CrankHog data and the pictures you send go to your AI provider. Strava data never does.</div>
      {pork.reveal}
    </div>
  )
}

const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
/** Whether a message is the first on its day; older messages have no time, and get no line. */
const newDay = (before: number | undefined, at: number | undefined) => at !== undefined && (before === undefined || new Date(before).toDateString() !== new Date(at).toDateString())

/** What can be done with a message, under it: on the latest always, on the others when the pointer or the keyboard is on them, and always on a touch screen. */
function Actions({ at, always, start = false, children }: { at?: number; always: boolean; start?: boolean; children: ReactNode }) {
  return (
    <div className={cn('mt-0.5 flex items-center transition-opacity', start && '-ml-2', !always && 'focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0')} data-testid="chat-actions">
      {children}
      {at !== undefined && <span className={cn('px-1.5 text-[11px] text-ink-faint', !start && 'order-first')}>{TIME.format(at)}</span>}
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
