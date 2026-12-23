import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { IntervalsAccount } from './IntervalsAccount'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))

const invoke = vi.fn()
let connected = false
let refused = false

beforeEach(async () => {
  await db().delete()
  await db().open()
  connected = false
  refused = false
  invoke.mockReset()
  invoke.mockImplementation(async (channel: string, req: { claim?: string }) => {
    if (channel === 'intervals.status') return { configured: connected, ...(refused ? { refused } : {}) }
    if (channel === 'intervals.finish') {
      if (req.claim !== 'ABCDE-FGHJK') return { ok: false, error: 'That sign-in has run out: connect intervals.icu again.' }
      connected = true
      return { ok: true }
    }
    if (channel === 'intervals.clear') {
      connected = false
      return { ok: true, intervals: 'not-reached' }
    }
    return { ok: true }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

describe('intervals.icu in the web and iPhone apps', () => {
  it('needs a CrankHog account', () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, signedIn: false } })
    render(<IntervalsAccount />)
    expect(screen.getByTestId('intervals-sign-in')).toBeTruthy()
    expect(invoke).not.toHaveBeenCalled()
  })

  it('finishes with the claim in the web app’s address, and turns completed activities on', async () => {
    window.location.hash = '#/settings?tab=connections&intervals=ABCDE-FGHJK'
    render(<IntervalsAccount />)
    await screen.findByTestId('intervals-connected')
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('settings.patch', { intervalsSync: { activities: true } }))
  })

  it('takes a typed code, and says why one won’t do', async () => {
    render(<IntervalsAccount />)
    fireEvent.change(await screen.findByLabelText('Code from intervals.icu’s page'), { target: { value: 'ZZZZZ-ZZZZZ' } })
    fireEvent.click(screen.getByTestId('intervals-finish'))
    expect(await screen.findByText(/has run out/)).toBeTruthy()
    expect(screen.queryByTestId('intervals-connected')).toBeNull()
  })

  it('asks to connect again once intervals.icu refuses the sign-in', async () => {
    refused = true
    render(<IntervalsAccount />)
    await waitFor(() => expect(screen.getByTestId('intervals-connect').textContent).toBe('Connect again'))
  })

  it('says to finish disconnecting on intervals.icu when it couldn’t be reached', async () => {
    connected = true
    render(<IntervalsAccount />)
    await screen.findByTestId('intervals-connected')
    fireEvent.click(screen.getByText('Disconnect'))
    expect(await screen.findByText(/also remove CrankHog there/)).toBeTruthy()
  })
})
