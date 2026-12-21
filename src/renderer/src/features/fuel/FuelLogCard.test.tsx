import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../db/db'
import { fuelledSessions, fuelOf, saveFuel } from '../../db/fuel-repo'
import { FuelLogCard, readDraft } from './FuelLogCard'

const H = 3600
const ride = (id: string, hours: number, more = {}) => db().rides.put({ id, name: id, startedAt: 1, movingS: hours * H, simulated: false, ...more } as never)

beforeEach(async () => {
  await db().delete()
  await db().open()
})
afterEach(() => cleanup())

describe('the fuel card', () => {
  it('offers itself on a long session, and stays out of a short one', async () => {
    render(<FuelLogCard session={{ id: 'long', movingS: 2 * H }} />)
    expect((await screen.findByTestId('fuel-edit')).textContent).toBe('Log it')
    cleanup()
    render(<FuelLogCard session={{ id: 'short', movingS: H }} />)
    await new Promise((r) => setTimeout(r, 30))
    expect(screen.queryByTestId('fuel-log')).toBeNull()
  })

  it('takes totals and reads them back an hour, with what’s sat well', async () => {
    await ride('Long ride', 4)
    render(<FuelLogCard session={{ id: 'Long ride', movingS: 4 * H }} />)
    fireEvent.click(await screen.findByTestId('fuel-edit'))
    fireEvent.change(screen.getByLabelText('Carbs, g in all'), { target: { value: '320' } })
    fireEvent.change(screen.getByLabelText('Stomach'), { target: { value: 'good' } })
    fireEvent.click(screen.getByTestId('fuel-save'))
    await waitFor(() => expect(screen.getByTestId('fuel-log').textContent).toContain('80 g carbs/h'))
    expect((await screen.findByTestId('fuel-best')).textContent).toContain('80 g/h, this one')
    expect(await fuelOf('Long ride')).toEqual({ carbsG: 320, gut: 'good' })
  })

  it('reads fluid ounces for a rider on imperial, and refuses what can’t be', () => {
    const d = { carbs: '', fluid: '100', sodium: '', gut: '' as const, note: '' }
    expect(readDraft(d, true)).toEqual({ fluidMl: 100 * 29.5735 })
    expect(readDraft(d, false)).toEqual({ fluidMl: 100 })
    expect(readDraft({ ...d, carbs: '-3' }, false)).toMatch(/^Check the carbs/)
    expect(readDraft({ ...d, carbs: 'lots' }, false)).toMatch(/^Check the carbs/)
  })
})

describe('the logs', () => {
  it('go when emptied, and list only sessions still there and really ridden', async () => {
    await ride('a', 3)
    await ride('sim', 3, { simulated: true })
    await db().activities.put({ id: 'run', name: 'Run', label: 'Long run', startedAt: 2, movingS: 2 * H, sport: 'running' } as never)
    for (const id of ['a', 'sim', 'run', 'gone']) await saveFuel(id, { carbsG: 100 })
    expect((await fuelledSessions()).map((s) => s.name)).toEqual(['Long run', 'a'])
    await saveFuel('a', {})
    expect(await fuelOf('a')).toBeNull()
  })
})
