import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FOOTAGE_BYTES } from '@core/missions/hoarfrost'
import type { Fetch } from '../voices/download'
import { MissionFootage } from './footage'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'crankhog-footage-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const nowhere: Fetch = async () => ({ ok: false, status: 404, body: null })

const settled = async (f: MissionFootage) => {
  for (let i = 0; i < 50 && (await f.status()).state === 'downloading'; i++) await new Promise((r) => setTimeout(r, 10))
  return f.status()
}

describe('MissionFootage', () => {
  it('says the footage is absent before it downloads, with its whole size', async () => {
    const f = new MissionFootage({ dir, fetch: nowhere })
    expect(await f.status()).toEqual({ state: 'absent', receivedBytes: 0, totalBytes: FOOTAGE_BYTES })
  })

  it('fails, saying why, when the host has nothing', async () => {
    const f = new MissionFootage({ dir, fetch: nowhere, base: 'https://example.test/hf/' })
    await f.download()
    const s = await settled(f)
    expect(s.state).toBe('failed')
    expect(s.error).toMatch(/404/)
  })

  it('hands out a clip only when it matches its checksum', async () => {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'gust.mp4'), Buffer.from('not the gust'))
    const f = new MissionFootage({ dir, fetch: nowhere })
    await expect(f.clip('gust')).rejects.toThrow(/checksum/)
  })
})
