import 'fake-indexeddb/auto'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiMessage } from '@core/ai/types'
import type { ChatMessage } from '../../ai/chat-history'
import type { StreamEnd } from '../../ai/client'
import { db } from '../../db/db'

const ai = vi.hoisted(() => ({ calls: [] as { messages: AiMessage[]; delta: (t: string) => void; end: (e: unknown) => void }[] }))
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
}))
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
    expect(screen.getAllByTestId('chat-day')).toHaveLength(1)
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
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await answer(ok('Yes.'), 2)
    expect(ai.calls[1]!.messages.map((m) => m.content)).toEqual(['Am I fit?'])
    await screen.findByText('Yes.')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
