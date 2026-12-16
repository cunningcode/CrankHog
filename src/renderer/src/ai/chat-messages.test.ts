import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { settingsStore } from '../stores/settings'
import type { ChatMessage } from './chat-history'
import { DATA_PREFIX, contextFor, forAi } from './chat-messages'

afterEach(() => settingsStore.setState(DEFAULT_SETTINGS, true))

describe('the coach chat as the AI reads it', () => {
  it('sends the training data as the context, never in a message', () => {
    const ctx = contextFor('{"athlete":{"ftp":250}}')
    expect(ctx).toContain('[Coach settings]')
    expect(ctx).toContain('{"athlete":{"ftp":250}}')
    const sent = forAi([{ role: 'user', content: 'How was my week?' }])
    expect(sent).toEqual([{ role: 'user', content: 'How was my week?' }])
    expect(JSON.stringify(sent)).not.toContain('athlete')
  })

  it('sends every message the same way on every turn, so the history only grows and the cache holds', () => {
    const turn1: ChatMessage[] = [{ role: 'user', content: 'How was my week?' }]
    const turn2: ChatMessage[] = [...turn1, { role: 'assistant', content: 'Solid.' }, { role: 'user', content: 'And today?' }]
    const turn3: ChatMessage[] = [...turn2, { role: 'assistant', content: 'Rest.' }, { role: 'user', content: 'Why?' }]
    const a = forAi(turn1)
    const b = forAi(turn2)
    const c = forAi(turn3)
    expect(b.slice(0, a.length)).toEqual(a)
    expect(c.slice(0, b.length)).toEqual(b)
  })

  it('drops the training data an older chat kept in its messages', () => {
    const old = `${DATA_PREFIX}{"old":true}\n\nQuestion: Was I fast?`
    expect(forAi([{ role: 'user', content: old }])).toEqual([{ role: 'user', content: 'Question: Was I fast?' }])
  })
})
