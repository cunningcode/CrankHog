import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_IMAGE_CHARS } from '@core/ai/images'
import { db } from '../db/db'
import type { ChatMessage } from './chat-history'
import { forAi } from './chat-messages'
import { prunePhotos, withPhotos } from './chat-photos'

const ids = Array.from({ length: 6 }, (_, i) => `p${i}`)
beforeEach(async () => {
  await db().delete()
  await db().open()
  await db().chatPhotos.bulkPut(ids.map((id) => ({ id, data: 'A'.repeat(MAX_IMAGE_CHARS) })))
})
const chat = (...photos: string[][]): ChatMessage[] => photos.flatMap((p, i) => [{ role: 'user' as const, content: `m${i}`, photos: p }, { role: 'assistant' as const, content: 'ok' }])
const sent = async (h: ChatMessage[]) => (await withPhotos(h, forAi(h))).filter((m) => m.role === 'user')

describe('the pictures that go with a chat', () => {
  it('leaves the oldest out once there’s no more room, and tells the coach', async () => {
    const out = await sent(chat(['p0'], ['p1', 'p2'], ['p3', 'p4', 'p5']))
    expect(out.map((m) => m.images?.length ?? 0)).toEqual([0, 0, 3])
    expect(out[1]!.content).toMatch(/^\[App\] 2 pictures .*\n\nm1$/)
    expect(out[2]!.content).toBe('m2')
  })

  it('sends plain messages untouched', async () => {
    const h: ChatMessage[] = [{ role: 'user', content: 'hi' }]
    expect(await withPhotos(h, forAi(h))).toEqual([{ role: 'user', content: 'hi' }])
  })

  it('forgets those the chat no longer has', async () => {
    await prunePhotos(chat(['p1'], ['p4']))
    expect((await db().chatPhotos.toCollection().primaryKeys()).sort()).toEqual(['p1', 'p4'])
  })
})
