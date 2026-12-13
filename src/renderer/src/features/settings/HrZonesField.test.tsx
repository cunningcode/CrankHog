import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { updateProfile } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { GARMIN_ZONES_KEY, OWN_MAX_FIRST_KEY } from '../../db/hr-zones'
import { HrZonesField, HrZonesTable } from './HrZonesField'

beforeEach(async () => {
  await db().delete()
  await db().open()
})
afterEach(cleanup)

const rows = () => within(screen.getByTestId('athlete-hr-zones')).getAllByRole('row').map((r) => r.textContent)

describe('Settings → Athlete & FTP: heart-rate zones', () => {
  it('lists the five zones in bpm, from the max set above', async () => {
    await updateProfile({ maxHr: 190 })
    render(<HrZonesField />)
    expect(await screen.findByTestId('athlete-hr-zones')).toBeTruthy()
    expect(rows()).toEqual(['Z1 Warm up95–113 bpm', 'Z2 Easy114–132 bpm', 'Z3 Aerobic133–151 bpm', 'Z4 Threshold152–170 bpm', 'Z5 Maximum171+ bpm'])
    expect(screen.getByTestId('athlete-hr-zones-source').textContent).toBe('Set by you · Max 190 bpm')
    expect(screen.getByText(/Five zones by % of your max HR, from 50 % up/)).toBeTruthy()
  })

  it('says so when the zones are the rider’s Garmin’s own', async () => {
    await updateProfile({ maxHr: 190 })
    await db().kv.put({ key: GARMIN_ZONES_KEY, value: { lthr: null, maxHr: 186, bottoms: [95, 112, 125, 149, 167], at: 1 } })
    render(<HrZonesField />)
    expect(await screen.findByText('From your Garmin · Max 186 bpm')).toBeTruthy()
    expect(screen.getByText(/Your Garmin’s own zones, from its FIT files/)).toBeTruthy()
    expect(rows()[2]).toBe('Z3 Aerobic125–148 bpm')
  })

  it('lets the rider overrule their Garmin’s with the max set above, and go back', async () => {
    await updateProfile({ maxHr: 190 })
    await db().kv.put({ key: GARMIN_ZONES_KEY, value: { lthr: null, maxHr: 186, bottoms: [95, 112, 125, 149, 167], at: 1 } })
    render(<HrZonesField />)
    expect(await screen.findByText('From your Garmin · Max 186 bpm')).toBeTruthy()
    expect(screen.getByTestId('athlete-hr-zones-choice').textContent).toContain('Your Garmin’s come first. Your max HR above is 190 bpm.')
    fireEvent.click(screen.getByRole('button', { name: 'Use 190 instead' }))
    expect(await screen.findByText('Set by you · Max 190 bpm')).toBeTruthy()
    expect(rows()[2]).toBe('Z3 Aerobic133–151 bpm')
    expect(screen.getByTestId('athlete-hr-zones-choice').textContent).toContain('Your max HR overrules your Garmin’s (its own zones, max 186 bpm).')
    expect((await db().kv.get(OWN_MAX_FIRST_KEY))?.value).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Use my Garmin’s' }))
    expect(await screen.findByText('From your Garmin · Max 186 bpm')).toBeTruthy()
  })

  it('tells a rider with only their Garmin’s numbers how to use their own, and says nothing without a Garmin', async () => {
    await db().kv.put({ key: GARMIN_ZONES_KEY, value: { lthr: null, maxHr: 186, bottoms: null, at: 1 } })
    render(<HrZonesField />)
    expect(await screen.findByText('Your Garmin’s come first. Type a max HR above to use your own instead.')).toBeTruthy()
    cleanup()
    await db().kv.delete(GARMIN_ZONES_KEY)
    await updateProfile({ maxHr: 190 })
    render(<HrZonesField />)
    expect(await screen.findByText('Set by you · Max 190 bpm')).toBeTruthy()
    expect(screen.queryByTestId('athlete-hr-zones-choice')).toBeNull()
  })

  it('starts from a guess with nothing known, and says when the strap raised the max', () => {
    render(<HrZonesTable zones={{ maxHr: 185, bottoms: [93, 111, 130, 148, 167], source: 'guess' }} />)
    expect(screen.getByTestId('athlete-hr-zones-source').textContent).toBe('A starting guess · Max 185 bpm')
    cleanup()
    render(<HrZonesTable zones={{ maxHr: 196, bottoms: [98, 118, 138, 157, 177], source: 'set', floored: true }} />)
    expect(screen.getByTestId('athlete-hr-zones-source').textContent).toBe('Set by you · Max 196 bpm (raised to fit what your strap has seen)')
  })
})
