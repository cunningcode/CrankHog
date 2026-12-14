import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { CONTACT_EMAIL } from '@core/support/contact'
import { db } from '../../db/db'
import { settingsStore } from '../../stores/settings'

const native = vi.hoisted(() => ({ on: true }))
vi.mock('../../platform/native', () => ({ isNative: () => native.on }))
const { HostedGate } = await import('./HostedGate')

const invoke = vi.fn(async (channel: string) => (channel === 'files.saveAs' ? { path: 'CrankHog/CrankHog backup 2026-12-14.zip' } : { ok: true }))

beforeEach(async () => {
  await db().delete()
  await db().open()
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
  settingsStore.setState({ ...DEFAULT_SETTINGS }, true)
  invoke.mockClear()
})
afterEach(() => cleanup())

describe('the iPhone’s sign-in, for a rider who can’t get in', () => {
  it('says who to write to', () => {
    render(<HostedGate />)
    expect(screen.getByTestId('hosted-gate-way-out').textContent).toMatch(/^Can’t sign in\? Write to/)
    expect(screen.getByTestId('contact-email').textContent).toBe(CONTACT_EMAIL)
  })

  it('saves a backup of what’s on the phone, as Data & backup does', async () => {
    render(<HostedGate />)
    await act(async () => fireEvent.click(screen.getByTestId('hosted-gate-backup')))
    expect(invoke).toHaveBeenCalledWith('files.saveAs', expect.objectContaining({ defaultName: expect.stringMatching(/^CrankHog backup \d{4}-\d{2}-\d{2}\.zip$/) }))
    expect(screen.getByTestId('hosted-gate-way-out').textContent).toContain('Saved')
  })
})
