import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { cloudStore } from '../../cloud/runtime'
import { db } from '../../db/db'
import { hostOf } from '../../mcp/asked'
import { ClaudeAccount } from './ClaudeAccount'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))

const ADDRESS = 'https://p.supabase.test/functions/v1/claude/mcp'
const carry = (redirect: string) => btoa(JSON.stringify({ redirect, state: 's', challenge: 'c' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const invoke = vi.fn()
const assign = vi.fn()
let links: object[] = []

beforeEach(async () => {
  await db().delete()
  await db().open()
  links = []
  sessionStorage.clear()
  assign.mockReset()
  vi.spyOn(window.location, 'assign').mockImplementation(assign)
  invoke.mockReset()
  invoke.mockImplementation(async (_c: string, op: { op: string }) => {
    if (op.op === 'status') return { ok: true, data: { address: ADDRESS, links, changes: true } }
    if (op.op === 'approve') return { ok: true, data: { url: 'https://claude.ai/api/mcp/auth_callback?code=c0de' } }
    return { ok: true }
  })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  cloudStore.setState({ status: { ...cloudStore.getState().status, available: true, signedIn: true } })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.location.hash = ''
})

const ops = (op: string) => invoke.mock.calls.map(([, r]) => r as { op: string }).filter((r) => r.op === op)

describe('Claude on the web and phone', () => {
  it('gives the address to add in Claude, and asks nothing unless Claude did', async () => {
    render(<ClaudeAccount />)
    expect((await screen.findByTestId('claude-address')).textContent).toBe(ADDRESS)
    expect(screen.queryByTestId('claude-asking')).toBeNull()
  })

  it('says what Claude will see and where a yes goes, and connects only on the rider’s press', async () => {
    const asked = carry('https://claude.ai/api/mcp/auth_callback')
    window.location.hash = `#/settings?tab=connections&claude=${asked}`
    render(<ClaudeAccount />)
    expect((await screen.findByTestId('claude-asking')).textContent).toMatch(/nothing from Garmin Connect[\s\S]*takes you back to claude\.ai/)
    expect(ops('approve')).toEqual([])
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByTestId('claude-allow'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=c0de'))
    expect(ops('approve')).toEqual([expect.objectContaining({ asked, changes: false })])
  })

  it('connects nothing on No', async () => {
    window.location.hash = `#/settings?tab=connections&claude=${carry('https://claude.ai/api/mcp/auth_callback')}`
    render(<ClaudeAccount />)
    fireEvent.click(await screen.findByTestId('claude-refuse'))
    expect(await screen.findByText(/Not connected/)).toBeTruthy()
    expect(screen.queryByTestId('claude-asking')).toBeNull()
    expect([ops('approve'), assign.mock.calls]).toEqual([[], []])
  })

  it('warns about Claude Code on this computer, and won’t connect a request it can’t read', async () => {
    window.location.hash = `#/settings?tab=connections&claude=${carry('http://localhost:3118/callback')}`
    render(<ClaudeAccount />)
    expect((await screen.findByTestId('claude-asking')).textContent).toMatch(/started this from Claude Code on this computer/)
    cleanup()
    window.location.hash = '#/settings?tab=connections&claude=nonsense'
    render(<ClaudeAccount />)
    expect(((await screen.findByTestId('claude-allow')) as HTMLButtonElement).disabled).toBe(true)
    expect(hostOf('nonsense')).toBeNull()
  })

  it('keeps the question while the rider signs in to CrankHog', async () => {
    cloudStore.setState({ status: { ...cloudStore.getState().status, signedIn: false } })
    window.location.hash = `#/settings?tab=connections&claude=${carry('https://claude.ai/api/mcp/auth_callback')}`
    render(<ClaudeAccount />)
    expect(screen.getByText('Claude is asking to connect')).toBeTruthy()
    cleanup()
    window.location.hash = '#/settings?tab=connections'
    cloudStore.setState({ status: { ...cloudStore.getState().status, signedIn: true } })
    render(<ClaudeAccount />)
    expect(await screen.findByTestId('claude-asking')).toBeTruthy()
  })

  it('cuts off a Claude, and turns changes off', async () => {
    links = [{ id: '00000000-0000-4000-8000-00000000000a', client: 'claude', connectedAt: 1, usedAt: null }]
    render(<ClaudeAccount />)
    fireEvent.click((await screen.findByTestId('claude-links')).querySelector('button')!)
    await waitFor(() => expect(ops('unlink')).toEqual([{ op: 'unlink', id: '00000000-0000-4000-8000-00000000000a' }]))
    await waitFor(() => expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(ops('changes')).toEqual([{ op: 'changes', on: false }]))
  })
})
