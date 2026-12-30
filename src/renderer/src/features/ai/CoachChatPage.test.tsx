import 'fake-indexeddb/auto'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiMessage } from '@core/ai/types'
import type { ChatMessage } from '../../ai/chat-history'
import type { StreamEnd } from '../../ai/client'
import { db } from '../../db/db'

const ai = vi.hoisted(() => ({ calls: [] as { messages: AiMessage[]; delta: (t: string) => void; end: (e: unknown) => void }[], resumed: [] as { id: string; delta: (t: string) => void; end: (e: unknown) => void }[] }))
vi.mock('../../ai/client', async (real) => ({
  ...(await real<object>()),
  coachContext: async () => '{}',
  coachVoiceNow: () => '[Coach settings]',
  streamAi: (_p: string, messages: AiMessage[], delta: (t: string) => void) => {
    let end!: (e: unknown) => void
    const done = new Promise((r) => (end = r))
    ai.calls.push({ messages, delta, end })
    return { done, cancel: () => end({ text: null, error: 'Stopped.', code: 'cancelled', model: null }) }
  },
  resumeAi: (id: string, delta: (t: string) => void) => {
    let end!: (e: unknown) => void
    const done = new Promise((r) => (end = r))
    ai.resumed.push({ id, delta, end })
    return { done, cancel: () => end({ text: null, error: 'Stopped.', code: 'cancelled', model: null }) }
  },
}))
// jsdom draws nothing: the shrinking itself is tested in the built app (tests/e2e/coach-photo.spec.ts)
vi.mock('../../ai/chat-photos', async (real) => ({
  ...(await real<object>()),
  chatPhoto: async (f: File) => {
    if (f.name === 'bad.png') throw new Error('CrankHog couldn’t read that picture.')
    return { id: f.name, data: btoa(f.name) }
  },
}))
import { resetChatSession } from '../../ai/chat-session'
import { CoachChatPage } from './CoachChatPage'

const ok = (text: string): StreamEnd => ({ text, error: null, code: null, model: 'm' })
const box = () => screen.getByLabelText('Message the coach') as HTMLTextAreaElement
const stored = async () => ((await db().kv.get('coach.chat'))?.value ?? []) as ChatMessage[]
async function open(messages: ChatMessage[] = []) {
  if (messages.length > 0) await db().kv.put({ key: 'coach.chat', value: messages })
  const root = createRootRoute()
  const page = createRoute({ getParentRoute: () => root, path: '/', component: CoachChatPage })
  render(<RouterProvider router={createRouter({ routeTree: root.addChildren([page]), history: createMemoryHistory({ initialEntries: ['/'] }) }) as never} />)
  await screen.findByTestId('chat-persona')
  // the kept chat is read in before anything can be sent
  await waitFor(() => expect(screen.getByTestId('chat-page').getAttribute('aria-busy')).toBe('false'))
  if (messages.length > 0) await screen.findAllByTestId('chat-mine')
}
async function answer(end: unknown, n = ai.calls.length) {
  await waitFor(() => expect(ai.calls.length).toBe(n))
  await act(async () => ai.calls[n - 1]!.end(end))
}
const CHAT: ChatMessage[] = [
  { role: 'user', content: 'Line one\nLine two' },
  { role: 'assistant', content: 'First\nSecond' },
]

beforeEach(async () => {
  ai.calls.length = 0
  ai.resumed.length = 0
  resetChatSession()
  await db().delete()
  await db().open()
})
afterEach(() => cleanup())

describe('the coach chat', () => {
  it('keeps the rider’s line breaks and the coach’s, and copies either as written', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await open(CHAT)
    expect(screen.getByTestId('chat-mine').querySelector('.whitespace-pre-wrap')!.textContent).toBe('Line one\nLine two')
    expect(screen.getByTestId('chat-reply').querySelectorAll('br')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Copy your message' }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy the reply' }))
    await waitFor(() => expect(writeText.mock.calls).toEqual([['Line one\nLine two'], ['First\nSecond']]))
    vi.unstubAllGlobals()
  })

  it('sends on Enter, and Shift+Enter is a new line', async () => {
    await open()
    fireEvent.change(box(), { target: { value: 'Hello' } })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    expect(ai.calls).toHaveLength(0)
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(box().value).toBe('')
    await answer(ok('Hi.'), 1)
    await waitFor(async () => expect(await stored()).toMatchObject([{ content: 'Hello', at: expect.any(Number) }, { content: 'Hi.', at: expect.any(Number) }]))
    // the page shows the stored times a render after they're kept: wait for it, don't read it straight off
    expect(await screen.findAllByTestId('chat-day')).toHaveLength(1)
  })

  it('asks again, and changes the last question, in place of the reply', async () => {
    await open([{ role: 'user', content: 'Older' }, { role: 'assistant', content: 'Old' }, ...CHAT])
    fireEvent.click(screen.getByTestId('chat-again'))
    await answer(ok('Another'), 1)
    expect(ai.calls[0]!.messages.map((m) => m.content)).toEqual(['Older', 'Old', 'Line one\nLine two'])
    await screen.findByText('Another')
    await screen.findByTestId('chat-edit')
    // ↑ in the empty box brings it back
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(box().value).toBe('Line one\nLine two')
    fireEvent.change(box(), { target: { value: 'Shorter' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await answer(ok('Short.'), 2)
    await waitFor(async () => expect((await stored()).map((m) => m.content)).toEqual(['Older', 'Old', 'Shorter', 'Short.']))
  })

  it('never takes a reply with a card away', async () => {
    await open([CHAT[0]!, { ...CHAT[1]!, cards: [{ kind: 'problem', text: 'x' }] }])
    expect(screen.queryByTestId('chat-again')).toBeNull()
    expect(screen.queryByTestId('chat-edit')).toBeNull()
    fireEvent.keyDown(box(), { key: 'ArrowUp' })
    expect(box().value).toBe('')
  })

  it('keeps what had come when the rider stops it, and tells the coach', async () => {
    await open()
    fireEvent.change(box(), { target: { value: 'Go on' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await waitFor(() => expect(ai.calls).toHaveLength(1))
    act(() => ai.calls[0]!.delta('Half an ans'))
    fireEvent.keyDown(box(), { key: 'Escape' })
    await screen.findByText('You stopped this one.')
    expect(await stored()).toMatchObject([{}, { content: 'Half an ans', stopped: true }])
    fireEvent.change(box(), { target: { value: 'Shorter' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await waitFor(() => expect(ai.calls).toHaveLength(2))
    expect(ai.calls[1]!.messages.at(-1)!.content).toBe('[App] The rider stopped your last reply part way.\n\nShorter')
  })

  it('says why there’s no answer, and tries again with the same question', async () => {
    await open()
    fireEvent.change(box(), { target: { value: 'Am I fit?' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await answer({ text: null, error: 'The provider is busy.', code: 'provider', model: null }, 1)
    expect((await screen.findByRole('alert')).textContent).toContain('The provider is busy.')
    // Try again comes once the failed turn is in the page's history, which can be a render after the alert
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await answer(ok('Yes.'), 2)
    expect(ai.calls[1]!.messages.map((m) => m.content)).toEqual(['Am I fit?'])
    await screen.findByText('Yes.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  const ask = async (text: string) => {
    fireEvent.change(box(), { target: { value: text } })
    fireEvent.keyDown(box(), { key: 'Enter' })
  }
  /** The app closed and opened again: nothing in memory, only what was kept. */
  const reload = async () => {
    cleanup()
    resetChatSession()
    await open()
  }
  const hide = (hidden: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: hidden ? 'hidden' : 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  }

  it('goes on answering when the rider leaves the page, and shows the reply when they’re back', async () => {
    await open()
    await ask('Am I fit?')
    await waitFor(() => expect(ai.calls).toHaveLength(1))
    act(() => ai.calls[0]!.delta('Fit'))
    cleanup()
    ai.calls[0]!.delta(' enough')
    // back while it's still writing
    await open()
    await screen.findByText('Fit enough')
    cleanup()
    ai.calls[0]!.end(ok('Fit enough. Now sleep.'))
    await waitFor(async () => expect((await stored()).map((m) => m.content)).toEqual(['Am I fit?', 'Fit enough. Now sleep.']))
    await open()
    await screen.findByText('Fit enough. Now sleep.')
    expect((await stored())[0]!.waiting).toBeUndefined()
    expect(ai.calls).toHaveLength(1)
  })

  it('keeps the question from the moment it’s sent, and goes back for its reply when the app was closed', async () => {
    await open()
    await ask('Am I fit?')
    await waitFor(() => expect(ai.calls).toHaveLength(1))
    act(() => ai.calls[0]!.delta('Half'))
    act(() => hide(true))
    await waitFor(async () => expect(await stored()).toMatchObject([{ content: 'Am I fit?', waiting: { partial: 'Half' } }]))
    act(() => hide(false))
    const id = (await stored())[0]!.waiting!.id
    await reload()
    await waitFor(() => expect(ai.resumed.map((r) => r.id)).toEqual([id]))
    // what had come shows meanwhile
    await screen.findByText('Half')
    await act(async () => ai.resumed[0]!.end(ok('Half an answer, whole.')))
    await screen.findByText('Half an answer, whole.')
    await waitFor(async () => expect(await stored()).toMatchObject([{ content: 'Am I fit?' }, { content: 'Half an answer, whole.' }]))
    expect((await stored())[0]!.waiting).toBeUndefined()
  })

  it('offers to ask again when no reply is to be had, and doesn’t look twice', async () => {
    await open()
    await ask('Am I fit?')
    await waitFor(() => expect(ai.calls).toHaveLength(1))
    await reload()
    await waitFor(() => expect(ai.resumed).toHaveLength(1))
    await act(async () => ai.resumed[0]!.end({ text: null, error: 'That reply is gone.', code: 'lost', model: null }))
    await screen.findByTestId('chat-unanswered')
    cleanup()
    await open()
    await screen.findByTestId('chat-unanswered')
    expect(ai.resumed).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }))
    await answer(ok('Yes.'), 2)
    await screen.findByText('Yes.')
    await waitFor(async () => expect((await stored()).map((m) => m.content)).toEqual(['Am I fit?', 'Yes.']))
  })

  it('keeps what had come when the connection drops for good, and tells the coach', async () => {
    await open()
    await ask('Go on')
    await waitFor(() => expect(ai.calls).toHaveLength(1))
    act(() => ai.calls[0]!.delta('Half an ans'))
    await act(async () => ai.calls[0]!.end({ text: null, error: 'Broke off.', code: 'network', model: null }))
    await screen.findByText(/The connection dropped part way/)
    await ask('And?')
    await waitFor(() => expect(ai.calls).toHaveLength(2))
    expect(ai.calls[1]!.messages.at(-1)!.content).toMatch(/^\[App\] The connection dropped/)
  })

  it('never puts a late failure or reply over one that came another way', async () => {
    await open()
    await ask('Am I fit?')
    await waitFor(() => expect(ai.calls).toHaveLength(1))
    // the rider's laptop fetched the reply first, and it synced here
    const { waiting: _w, ...q } = (await stored())[0]!
    await db().kv.put({ key: 'coach.chat', value: [q, { role: 'assistant', content: 'From the laptop' }] })
    await act(async () => ai.calls[0]!.end({ text: null, error: 'Broke off.', code: 'network', model: null }))
    await screen.findByText('From the laptop')
    expect((await stored()).map((m) => m.content)).toEqual(['Am I fit?', 'From the laptop'])
  })

  it('keeps a reply before asking for the card it left out', async () => {
    await open()
    await ask('Move my run')
    await answer(ok('I moved it. Apply the card below.'), 1)
    await waitFor(() => expect(ai.calls).toHaveLength(2))
    expect((await stored()).map((m) => m.content)).toEqual(['Move my run', 'I moved it. Apply the card below.'])
    await answer({ ...ok(''), toolCalls: [{ name: 'propose_changes', input: { nonsense: true } }] }, 2)
    await waitFor(async () => expect((await stored())[1]!.cards).toHaveLength(1))
  })

  const png = (name: string) => new File(['x'], name, { type: 'image/png' })
  const pick = (...files: File[]) => fireEvent.change(screen.getByTestId('chat-photo-input'), { target: { files } })
  const waiting = () => screen.queryAllByAltText('A picture to send')
  const pictures = (call: number) => ai.calls[call]!.messages.map((m) => m.images?.map((p) => atob(p.data)) ?? [])

  it('sends a picture with no words, keeps it on this device, and sends it again with the next message', async () => {
    await open()
    pick(png('plan.png'))
    await waitFor(() => expect(waiting()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await answer(ok('Eight by 400.'), 1)
    expect(ai.calls[0]!.messages[0]!.content).toMatch(/no words/)
    expect(pictures(0)).toEqual([['plan.png']])
    expect(waiting()).toHaveLength(0)
    await screen.findByAltText('A picture you sent')
    // the stored chat, which syncs, names it and never holds it
    await waitFor(async () => expect((await stored())[0]).toMatchObject({ content: '', photos: ['plan.png'] }))
    expect(JSON.stringify(await stored())).not.toContain(btoa('plan.png'))
    fireEvent.change(box(), { target: { value: 'Plan it for Tuesday' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    await answer(ok('Done.'), 2)
    expect(pictures(1)).toEqual([['plan.png'], [], []])
    // a new chat forgets it
    const fresh = screen.getByRole('button', { name: /New chat/ }) as HTMLButtonElement
    await waitFor(() => expect(fresh.disabled).toBe(false))
    fireEvent.click(fresh)
    await waitFor(async () => expect(await db().chatPhotos.count()).toBe(0))
  })

  it('takes a pasted screenshot, but words that bring a picture along stay words', async () => {
    await open()
    fireEvent.paste(box(), { clipboardData: { files: [png('table.png')], getData: () => 'Mon 5k' } })
    fireEvent.paste(box(), { clipboardData: { files: [png('shot.png')], getData: () => '' } })
    await waitFor(() => expect(waiting()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Remove the picture' }))
    expect(waiting()).toHaveLength(0)
  })

  it('takes four at most, and says so, and says when one can’t be read', async () => {
    await open()
    pick(...['1', '2', '3', '4', '5'].map(png))
    await screen.findByText('A message takes 4 pictures at most.')
    expect(waiting()).toHaveLength(4)
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove the picture' })[0]!)
    pick(png('bad.png'))
    await screen.findByText('CrankHog couldn’t read that picture.')
    expect(waiting()).toHaveLength(3)
  })

  it('changing a message brings its pictures back, and one from another device is told to the coach', async () => {
    await db().chatPhotos.put({ id: 'a', data: btoa('a') })
    await open([{ role: 'user', content: 'From my phone', photos: ['elsewhere'] }, { role: 'assistant', content: 'Nice' }, { role: 'user', content: 'Look', photos: ['a'] }, { role: 'assistant', content: 'Seen' }])
    await screen.findByText(/on the device you sent it from/)
    fireEvent.click(screen.getByTestId('chat-edit'))
    await waitFor(() => expect(waiting()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await answer(ok('Again.'), 1)
    expect(pictures(0)).toEqual([[], [], ['a']])
    expect(ai.calls[0]!.messages[0]!.content).toMatch(/^\[App\] A picture came with this message.*\n\nFrom my phone$/)
  })
})
