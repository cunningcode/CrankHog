import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { db } from '../../db/db'
import { IntervalsSection } from './IntervalsSection'

let configured = true
const invoke = vi.fn(async (channel: string) => (channel === 'intervals.status' ? { configured } : { ok: true }))

beforeEach(async () => {
  await db().delete()
  await db().open()
  configured = true
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})
afterEach(cleanup)

const synced = (sources: Record<string, number>) => db().kv.put({ key: 'intervals.activities.lastSync', value: { added: 0, updated: 0, removed: 0, fromStrava: 0, sources, at: Date.now() } })

describe('intervals.icu in Connections', () => {
  it('shows the key and switches as before without Garmin Connect', async () => {
    configured = false
    render(<IntervalsSection garminConnected={false} />)
    expect(await screen.findByText('API key')).toBeTruthy()
    expect(screen.queryByTestId('intervals-toggle')).toBeNull()
  })

  it('folds away to one line with Garmin Connect connected, saying what else it still brings in', async () => {
    await synced({ GARMIN_CONNECT: 12, COROS: 3, UPLOAD: 1 })
    render(<IntervalsSection garminConnected />)
    expect(await screen.findByText('Connected. Besides Garmin, it brings in activities from COROS and files you upload.')).toBeTruthy()
    expect(screen.queryByText('Auto-upload')).toBeNull()
    fireEvent.click(screen.getByTestId('intervals-toggle'))
    expect(screen.getByText('Auto-upload')).toBeTruthy()
  })

  it('says when everything lately came from Garmin', async () => {
    await synced({ GARMIN_CONNECT: 12 })
    render(<IntervalsSection garminConnected />)
    expect(await screen.findByText(/everything it brought in came from Garmin/)).toBeTruthy()
  })

  it('says what it is for when it isn’t connected', async () => {
    configured = false
    render(<IntervalsSection garminConnected />)
    expect((await screen.findByTestId('intervals-summary')).textContent).toMatch(/^Not connected/)
    expect(screen.queryByText('API key')).toBeNull()
  })
})
