import { afterEach, describe, expect, it, vi } from 'vitest'
import { BETTING_WORDS } from '@core/hogbucks/bets'
import { SHOP, shopShows } from '@core/hogbucks/shop'

const native = vi.hoisted(() => ({ on: false }))
vi.mock('../platform/native', () => ({ isNative: () => native.on }))

import host from '../community/watch-host.ts?raw'
import { dareModeHere, daresShown } from './dares-shown'

afterEach(() => {
  native.on = false
})

describe('dares, left out of the iPhone build', () => {
  it('keeps what the rider chose on the Mac and the web', () => {
    expect(daresShown()).toBe(true)
    for (const m of ['off', 'pranks', 'wave', 'anytime'] as const) expect(dareModeHere(m)).toBe(m)
  })

  it('takes gifts and pranks only on an iPhone, whatever the synced setting says', () => {
    native.on = true
    expect(daresShown()).toBe(false)
    expect(dareModeHere('anytime')).toBe('pranks')
    expect(dareModeHere('wave')).toBe('pranks')
    expect(dareModeHere('pranks')).toBe('pranks')
    expect(dareModeHere('off')).toBe('off')
  })

  it('tells the database the iPhone’s mode, never the synced one', () => {
    const said = host.split('hogbucksCloud.watchMode(').slice(1)
    expect(said.length).toBe(2)
    for (const after of said) expect(after.startsWith('dareModeHere(watchers().dares)')).toBe(true)
  })

  it('sells nothing for dares on an iPhone, and no betting words in what it does sell', () => {
    const phone = SHOP.filter((i) => shopShows(i, { phone: true, secrets: [] }))
    expect(phone.length).toBeGreaterThan(50)
    expect(phone.filter((i) => i.shelf === 'dares')).toEqual([])
    for (const i of phone) expect(`${i.name} ${i.blurb}`).not.toMatch(BETTING_WORDS)
    expect(SHOP.filter((i) => i.shelf === 'dares' && shopShows(i, { phone: false, secrets: [] })).length).toBe(3)
  })
})
