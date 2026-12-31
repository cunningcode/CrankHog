import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { windowCovered } from '../../moments/covered'
import { rideStore } from '../../stores/ride'
import { RideButtons } from './RideButtons'

const command = vi.fn()
vi.mock('../../runtime/composition', () => ({ getRuntime: () => ({ rides: { command } }) }))

const OFF = { running: false, url: null, qrDataUrl: null, allowControl: false, clients: [] as unknown[] }
const URL = 'http://192.168.1.20:5000/r/abc/'
let server = OFF as Record<string, unknown>
const invoke = vi.fn(async (channel: string, req: { allowControl?: boolean }) => {
  if (channel === 'remote.start') server = { running: true, url: URL, qrDataUrl: 'data:image/png;base64,AA', allowControl: req.allowControl, clients: [] }
  if (channel === 'remote.stop') server = OFF
  return server
})
const starts = () => invoke.mock.calls.filter(([c]) => c === 'remote.start')

beforeEach(() => {
  server = OFF
  invoke.mockClear()
  window.crankhog = { invoke, on: () => () => {} } as unknown as CrankHogBridge
  rideStore.setState({ active: true })
})
afterEach(() => {
  cleanup()
  rideStore.setState({ active: false })
})

describe('the phone remote during a ride', () => {
  it('starts from the ride’s own buttons, and leaves the ride alone', async () => {
    render(<RideButtons />)
    expect(invoke).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('phone-remote'))
    const start = screen.getByRole('button', { name: 'Start phone remote' })
    await waitFor(() => expect(start).toHaveProperty('disabled', false))
    fireEvent.click(start)
    expect(await screen.findByAltText('QR code for the phone remote')).toBeTruthy()
    expect(screen.getByText(URL)).toBeTruthy()
    expect(starts()).toEqual([['remote.start', { allowControl: true }]])
    expect(command).not.toHaveBeenCalled()
  })

  it('shows a remote already running as it is, never starting it over', async () => {
    server = { running: true, url: URL, qrDataUrl: null, allowControl: false, clients: [{ id: 'a' }] }
    render(<RideButtons overlay />)
    fireEvent.click(screen.getByTestId('expanded-phone-remote'))
    const dialog = within(await screen.findByRole('dialog', { name: 'Phone remote' }))
    expect(await dialog.findByText('1 connected')).toBeTruthy()
    expect(dialog.getByText('View-only')).toBeTruthy()
    expect(starts()).toEqual([])
  })

  it('says why it couldn’t start', async () => {
    render(<RideButtons />)
    fireEvent.click(screen.getByTestId('phone-remote'))
    const start = screen.getByRole('button', { name: 'Start phone remote' })
    await waitFor(() => expect(start).toHaveProperty('disabled', false))
    invoke.mockRejectedValueOnce(new Error("Error invoking remote method 'remote.start': Error: No local network connection found"))
    fireEvent.click(start)
    expect((await screen.findByRole('alert')).textContent).toBe('No local network connection found')
  })

  it('keeps its code out of ride moments', () => {
    render(<RideButtons />)
    expect(windowCovered()).toBe(false)
    fireEvent.click(screen.getByTestId('phone-remote'))
    expect(windowCovered()).toBe(true)
  })

  it('isn’t in a live bout’s footer', () => {
    render(<RideButtons compact />)
    expect(screen.queryByTestId('phone-remote')).toBeNull()
  })
})
