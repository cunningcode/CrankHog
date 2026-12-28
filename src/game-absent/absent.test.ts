import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { gameCloud } from './cloud'
import { GAME_HERE, GAME_SHOP } from './core'
import { GAME_MERGES } from './merges'
import { gameWaiting } from './state'

describe('CrankHog without Hoggeymon', () => {
  it('has nothing of the game to sell, count or merge', () => {
    expect([GAME_HERE, GAME_SHOP, GAME_MERGES, gameWaiting('me')]).toEqual([false, [], {}, 0])
  })
  it('refuses the game’s calls without touching the cloud', async () => {
    await expect(gameCloud({} as SupabaseClient, async () => Promise.reject(new Error('asked'))).run({ op: 'petBoutsMine' })).rejects.toThrow(/isn’t in this version/)
  })
})
