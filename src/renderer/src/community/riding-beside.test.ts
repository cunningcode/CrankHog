import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ridingBeside = vi.fn<(rider: string) => Promise<{ userId: string; name: string }[]>>()
const riderAvatar = vi.fn(async () => null)
vi.mock('./client', () => ({ community: { ridingBeside: (r: string) => ridingBeside(r), riderAvatar: () => riderAvatar() } }))

import { BESIDE_EVERY_MS, followRidingBeside, ridingBesideStore } from './riding-beside'

const names = () => ridingBesideStore.getState().friends.map((f) => f.name)
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
let stop: () => void = () => undefined

beforeEach(() => {
  vi.useFakeTimers()
  ridingBeside.mockReset()
  riderAvatar.mockClear()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})

describe('who rides beside the friend being watched', () => {
  it('shows them with no watts, reads each look once, and keeps their order', async () => {
    ridingBeside.mockResolvedValueOnce([{ userId: 'w', name: 'Will' }])
    ridingBeside.mockResolvedValue([{ userId: 's', name: 'Sam' }, { userId: 'w', name: 'Will' }])
    stop = followRidingBeside('jax')
    await tick(0)
    expect(ridingBeside).toHaveBeenCalledWith('jax')
    expect(ridingBesideStore.getState().friends[0]).toMatchObject({ userId: 'w', watts: null, paused: false })
    expect(ridingBesideStore.getState().looks.w).toBeDefined()
    await tick(BESIDE_EVERY_MS)
    expect(names()).toEqual(['Will', 'Sam'])
    await tick(BESIDE_EVERY_MS)
    expect(riderAvatar).toHaveBeenCalledTimes(2)
  })

  it('takes them off when they stop, and when answers stop coming', async () => {
    ridingBeside.mockResolvedValueOnce([{ userId: 'w', name: 'Will' }]).mockResolvedValueOnce([])
    stop = followRidingBeside('jax')
    await tick(0)
    await tick(BESIDE_EVERY_MS)
    expect(names()).toEqual([])
    ridingBeside.mockResolvedValueOnce([{ userId: 'w', name: 'Will' }]).mockRejectedValue(new Error('offline'))
    await tick(BESIDE_EVERY_MS)
    expect(names()).toEqual(['Will'])
    await tick(BESIDE_EVERY_MS * 2)
    expect(names()).toEqual(['Will'])
    await tick(BESIDE_EVERY_MS * 4)
    expect(names()).toEqual([])
  })

  it('forgets everyone, and a late answer, once the page is left', async () => {
    let answer: (f: { userId: string; name: string }[]) => void = () => undefined
    ridingBeside.mockReturnValue(new Promise((r) => (answer = r)))
    followRidingBeside('jax')()
    answer([{ userId: 'w', name: 'Will' }])
    await tick(0)
    expect(ridingBesideStore.getState()).toEqual({ rider: null, friends: [], looks: {} })
  })
})
