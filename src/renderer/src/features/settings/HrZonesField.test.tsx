import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { updateProfile } from '../../db/athlete-repo'
import { db } from '../../db/db'
import { GARMIN_ZONES_KEY, OWN_MAX_FIRST_KEY, rememberWhoopMax, ZONE_CHOICE_KEY } from '../../db/hr-zones'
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

  it('lets the rider switch between every source they have', async () => {
    await updateProfile({ maxHr: 190, birthYear: new Date().getUTCFullYear() - 36 })
    await rememberWhoopMax(193)
    await db().kv.put({ key: GARMIN_ZONES_KEY, value: { lthr: null, maxHr: 186, bottoms: [95, 112, 125, 149, 167], at: 1 } })
    render(<HrZonesField />)
    expect(await screen.findByText('From your Garmin · Max 186 bpm')).toBeTruthy()
    const picker = within(screen.getByTestId('athlete-hr-zones-choice'))
    expect(picker.getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['Garminmax 186 bpm', 'WHOOPmax 193 bpm', 'The max HR I typedmax 190 bpm', 'My age (220 minus age)max 184 bpm'])
    expect((picker.getByLabelText(/Garmin/) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(picker.getByLabelText(/WHOOP/))
    expect(await screen.findByText('From your WHOOP · Max 193 bpm')).toBeTruthy()
    expect((await db().kv.get(ZONE_CHOICE_KEY))?.value).toBe('whoop')
    // their own max is kept where older versions read it too
    fireEvent.click(picker.getByLabelText(/I typed/))
    expect(await screen.findByText('Set by you · Max 190 bpm')).toBeTruthy()
    expect(rows()[2]).toBe('Z3 Aerobic133–151 bpm')
    expect((await db().kv.get(OWN_MAX_FIRST_KEY))?.value).toBe(true)
    // back to the best: no choice is kept
    fireEvent.click(picker.getByLabelText(/Garmin/))
    expect(await screen.findByText('From your Garmin · Max 186 bpm')).toBeTruthy()
    expect(await db().kv.get(ZONE_CHOICE_KEY)).toBeUndefined()
  })

  it('has no picker with one source, and says how to use their own where it isn’t that', async () => {
    await db().kv.put({ key: GARMIN_ZONES_KEY, value: { lthr: null, maxHr: 186, bottoms: null, at: 1 } })
    render(<HrZonesField />)
    expect(await screen.findByText('Type a max HR above to use your own instead.')).toBeTruthy()
    expect(screen.queryByTestId('athlete-hr-zones-choice')).toBeNull()
    cleanup()
    await db().kv.delete(GARMIN_ZONES_KEY)
    await updateProfile({ maxHr: 190 })
    render(<HrZonesField />)
    expect(await screen.findByText('Set by you · Max 190 bpm')).toBeTruthy()
    expect(screen.queryByText('Type a max HR above to use your own instead.')).toBeNull()
  })

  it('starts from a guess with nothing known, and says when the strap raised the max', () => {
    render(<HrZonesTable zones={{ maxHr: 185, bottoms: [93, 111, 130, 148, 167], source: 'guess' }} />)
    expect(screen.getByTestId('athlete-hr-zones-source').textContent).toBe('A starting guess · Max 185 bpm')
    cleanup()
    render(<HrZonesTable zones={{ maxHr: 196, bottoms: [98, 118, 138, 157, 177], source: 'set', floored: true }} />)
    expect(screen.getByTestId('athlete-hr-zones-source').textContent).toBe('Set by you · Max 196 bpm (raised to fit what your strap has seen)')
  })
})
