import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { coachContext } from '../../ai/client'
import { db } from '../../db/db'
import { healthMissing, healthToAskAbout } from '../../health/coach-health'
import { forgetGarminHealth } from '../../health/garmin-health'
import { WHOOP_COACH_KEY, whoopConsent } from '../../health/whoop-consent'
import { forgetWhoopHealth } from '../../health/whoop-health'
import { GARMIN_COACH_KEY, garminConsent, garminConsentAnswered, setGarminConsent } from '../../plan/garmin-consent'
import { ShareHealthCard } from './ShareHealthCard'

/** An account with these connected, each with last night's numbers unless `nights` is false. */
function account(on: { garmin?: string[]; whoop?: boolean; nights?: boolean }) {
  const day = new Date().toLocaleDateString('en-CA')
  window.crankhog = {
    invoke: async (c: string, req: { op: string }) => {
      if (req?.op === 'status') return { ok: true, data: { connected: c === 'whoop' ? !!on.whoop : !!on.garmin, refused: false, permissions: on.garmin ?? [], connectedAt: 0 } }
      if (req?.op === 'health') return { ok: true, data: on.nights === false ? [] : [{ day, data: { hrv: 61, sleepS: 26000 } }] }
      return { ok: true, data: { read: true } }
    },
    on: () => () => undefined,
    send: () => undefined,
  } as never
}

beforeEach(async () => {
  await db().delete()
  await db().open()
  forgetGarminHealth()
  forgetWhoopHealth()
})
afterEach(() => cleanup())

describe('the coach chat’s question about sleep and recovery', () => {
  it('asks a rider with Garmin nights once, and sends nothing before the yes', async () => {
    account({ garmin: ['HEALTH_EXPORT'] })
    render(<ShareHealthCard />)
    await screen.findByText('Let your coach see your Garmin data?')
    expect(await garminConsent(GARMIN_COACH_KEY)).toBe(false)
    fireEvent.click(screen.getByText('Allow'))
    await waitFor(async () => expect(await garminConsent(GARMIN_COACH_KEY)).toBe(true))
    expect(screen.queryByTestId('share-health')).toBeNull()
    expect(await healthToAskAbout()).toBeNull()
  })

  it('keeps No thanks as a no, and leaves a rider who had turned it off alone', async () => {
    account({ garmin: ['HEALTH_EXPORT'] })
    render(<ShareHealthCard />)
    fireEvent.click(await screen.findByText('No thanks'))
    await waitFor(async () => expect(await garminConsentAnswered(GARMIN_COACH_KEY)).toBe(true))
    expect(await garminConsent(GARMIN_COACH_KEY)).toBe(false)
    expect(await healthToAskAbout()).toBeNull()
  })

  it('asks about one at a time, WHOOP first, each for itself', async () => {
    account({ garmin: ['HEALTH_EXPORT'], whoop: true })
    render(<ShareHealthCard />)
    await screen.findByText('Let your coach see your WHOOP data?')
    fireEvent.click(screen.getByText('Allow'))
    await screen.findByText('Let your coach see your Garmin data?')
    expect(await whoopConsent(WHOOP_COACH_KEY)).toBe(true)
    expect(await garminConsent(GARMIN_COACH_KEY)).toBe(false)
  })

  it('asks nothing with nothing to share', async () => {
    account({})
    expect(await healthToAskAbout()).toBeNull()
    account({ garmin: ['ACTIVITY_EXPORT'] })
    expect(await healthToAskAbout()).toBeNull()
  })
})

describe('what the coach is told when it has no sleep or recovery', () => {
  it('names the source and where to put it right', async () => {
    account({})
    expect(await healthMissing()).toMatch(/^No Garmin or WHOOP is connected.*Settings → Connections/)
    account({ garmin: ['ACTIVITY_EXPORT'] })
    expect(await healthMissing()).toMatch(/turns on Health for CrankHog in Garmin Connect/)
    account({ garmin: ['HEALTH_EXPORT'] })
    expect(await healthMissing()).toMatch(/Let my coach see Garmin data/)
    account({ garmin: ['HEALTH_EXPORT'], nights: false })
    await setGarminConsent(GARMIN_COACH_KEY, true)
    forgetGarminHealth()
    expect(await healthMissing()).toMatch(/no nights/)
    account({ whoop: true })
    expect(await healthMissing()).toMatch(/Let my coach see WHOOP data/)
    window.crankhog = { invoke: async () => ({ ok: false, error: 'no' }), on: () => () => undefined, send: () => undefined } as never
    expect(await healthMissing()).toMatch(/couldn’t check/)
  })

  it('goes only where the chat asks, never a number in it, and not once there are nights', async () => {
    account({ garmin: ['HEALTH_EXPORT'] })
    const ctx = async (opts: Parameters<typeof coachContext>[3]) => JSON.parse(await coachContext(Date.now(), undefined, undefined, opts))
    expect((await ctx({})).recoveryMissing).toBeUndefined()
    const off = await ctx({ garmin: false, whoop: true, health: true })
    expect(off.recovery).toBeUndefined()
    expect(off.recoveryMissing).toMatch(/Garmin/)
    expect(off.recoveryMissing).not.toMatch(/\d/)
    const on = await ctx({ garmin: true, whoop: true, health: true })
    expect(on.recovery.nights[0]).toMatchObject({ hrv: 61 })
    expect(on.recoveryMissing).toBeUndefined()
  })
})
