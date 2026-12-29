import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const call = vi.fn()
vi.mock('./client', () => ({ call: (op: unknown) => call(op) }))
const { useHogRanks } = await import('./social')

afterEach(() => {
  cleanup()
  call.mockReset()
})

const rider = (userId: string, meter: number) => ({ userId, meter, boars: null, bolts: null, burned: 0, given: 0 })

describe('friends’ Hogbucks ranks', () => {
  it('are by the lifetime meter, for those who show it, and read again only when who’s a friend changes', async () => {
    call.mockResolvedValue({ period: 'all', riders: [rider('jax', 0), rider('dee', 10_000)] })
    const h = renderHook(({ ids }) => useHogRanks(ids), { initialProps: { ids: 'dee,jax,sam' } })
    await waitFor(() => expect(h.result.current.get('dee')?.name).toBe('Porker'))
    expect(h.result.current.get('jax')?.name).toBe('Piglet')
    expect(h.result.current.get('sam')).toBeUndefined()
    expect(call).toHaveBeenCalledWith({ op: 'hogbucksBoards', period: 'all' })
    h.rerender({ ids: 'dee,jax,sam' })
    expect(call).toHaveBeenCalledTimes(1)
    h.rerender({ ids: 'dee,jax' })
    await waitFor(() => expect(call).toHaveBeenCalledTimes(2))
  })

  it('are none with no friends, or when the board can’t be read', async () => {
    call.mockRejectedValue(new Error('offline'))
    const h = renderHook(({ ids }) => useHogRanks(ids), { initialProps: { ids: '' } })
    expect(call).not.toHaveBeenCalled()
    h.rerender({ ids: 'dee' })
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1))
    expect(h.result.current.size).toBe(0)
  })
})
