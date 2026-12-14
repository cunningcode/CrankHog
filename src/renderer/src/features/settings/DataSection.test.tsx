import 'fake-indexeddb/auto'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'

const native = vi.hoisted(() => ({ on: false }))
vi.mock('../../platform/native', () => ({ isNative: () => native.on }))
const { DataSection } = await import('./DataSection')

window.crankhog = { invoke: vi.fn(), on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge

describe('Data & backup', () => {
  afterEach(() => {
    cleanup()
    native.on = false
  })

  it('rebuilds from the ride folder in the Mac app', () => {
    render(<DataSection />)
    expect(screen.getByText('Scan ride folder')).toBeTruthy()
    expect(screen.getByText(/another Mac/)).toBeTruthy()
  })

  it('keeps backup and restore in the iPhone app, which has no ride folder to scan', () => {
    native.on = true
    render(<DataSection />)
    expect(screen.queryByText('Scan ride folder')).toBeNull()
    expect(screen.queryByText(/Mac/)).toBeNull()
    expect(screen.getByText('Save backup…')).toBeTruthy()
    expect(screen.getByText('Restore from backup…')).toBeTruthy()
  })
})
