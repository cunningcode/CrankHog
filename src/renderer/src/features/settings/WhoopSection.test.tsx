import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { WhoopSection } from './WhoopSection'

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
  invoke.mockImplementation(async (channel: string, req: { op?: string; claim?: string }) => {
    if (channel !== 'whoop') return { ok: true }
    if (req.op === 'status') return { ok: true, data: { connected, refused, connectedAt: connected ? 1 : null } }
    if (req.op === 'finish') {
      if (req.claim === 'ABCDE-FGHJK') {
        connected = true
        return { ok: true, data: { connected: true } }
      }
      return { ok: false, error: 'This WHOOP sign-in was started from another CrankHog account, so it wasn’t connected here.' }
    }
    return { ok: true, data: [] }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => {
  cleanup()
  window.location.hash = ''
})

const finishes = () => invoke.mock.calls.filter(([c, r]) => c === 'whoop' && (r as { op: string }).op === 'finish').map(([, r]) => (r as { claim: string }).claim)

describe('finishing a WHOOP sign-in in the app', () => {
  it('takes the code WHOOP’s page shows, typed in (the iPhone app)', async () => {
    render(<WhoopSection />)
    fireEvent.change(await screen.findByLabelText('Code from WHOOP’s page'), { target: { value: 'ABCDE-FGHJK' } })
    fireEvent.click(screen.getByTestId('whoop-finish'))
    await screen.findByTestId('whoop-connected')
    expect(finishes()).toEqual(['ABCDE-FGHJK'])
  })

  it('says why when the server won’t link it', async () => {
    render(<WhoopSection />)
    fireEvent.change(await screen.findByLabelText('Code from WHOOP’s page'), { target: { value: 'ZZZZZ-ZZZZZ' } })
    fireEvent.click(screen.getByTestId('whoop-finish'))
    expect(await screen.findByText(/started from another CrankHog account/)).toBeTruthy()
  })

  it('finishes with the claim the landing page put in the web app’s address, once', async () => {
    window.location.hash = '#/settings?tab=connections&whoop=ABCDE-FGHJK'
    render(<WhoopSection />)
    await waitFor(() => expect(finishes()).toEqual(['ABCDE-FGHJK']))
    await screen.findByTestId('whoop-connected')
  })

  it('offers to connect again when WHOOP stopped taking the connection', async () => {
    connected = true
    refused = true
    render(<WhoopSection />)
    expect((await screen.findByTestId('whoop-connected')).textContent).toContain('needs you to connect again')
    expect(screen.getByTestId('whoop-connect').textContent).toBe('Connect again')
  })
})
