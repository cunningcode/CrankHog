import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HogbucksMe, LedgerRow } from '@cloud/hogbucks'

const DAY = 86_400_000
const NOW = Date.now()
let cloud = { signedIn: true, available: true }
const memory = vi.hoisted(() => ({ paid: new Set<string>(), twins: new Set<string>() }))
// an hour's run in Zone 2: 120 Hogbucks at 2 a minute
const run = vi.hoisted(() => ({ startedAt: 0 }))

vi.mock('../../cloud/runtime', () => ({ useCloud: <T,>(pick: (s: { status: typeof cloud }) => T) => pick({ status: cloud }) }))
vi.mock('../../hogbucks/earn-pass', () => ({
  earnedFor: async (_kind: string, key: string) => (key === 'none' ? null : { earned: { zoneS: [0, 3600, 0, 0, 0], basis: 'average' }, max: 190, activity: { id: key, startedAt: run.startedAt } }),
  knownPaid: (ref: string) => memory.paid.has(ref),
  knownTwin: (ref: string) => memory.twins.has(ref),
}))

const { hogbucksStore, EMPTY } = await import('../../hogbucks/store')
const { HogbucksBadge } = await import('./HogbucksBadge')

const me: HogbucksMe = { startedAt: NOW - 30 * DAY, balance: 0, earned: 0, earnedYear: 0, lastWorkout: null, hungryFrom: null, hungryBase: null, carryMilli: 0, owed: 0, rates: [1, 2, 3, 5, 7], ftpPerWatt: 10 }
const zones = { maxHr: 190, bottoms: [95, 114, 133, 152, 171], source: 'set' as const, at: 0, loweredAt: null }
const row = (ref: string, amount: number): LedgerRow => ({ id: 1, at: NOW, kind: 'earn', amount, earned: true, dated: NOW, ref, detail: null })
const signIn = (ledger: LedgerRow[] = []) => hogbucksStore.setState({ ...EMPTY, me, payZones: zones, ledger, loaded: true })

afterEach(() => {
  cleanup()
  cloud = { signedIn: true, available: true }
  memory.paid.clear()
  memory.twins.clear()
  run.startedAt = 0
  hogbucksStore.setState(EMPTY)
})

describe('the Hogbucks chip in a workout’s corner', () => {
  it('shows what the database paid when the list has it', async () => {
    run.startedAt = NOW - DAY
    signIn([row('workout:db:activities:icu-1', 84)])
    render(<HogbucksBadge activity={{ id: 'icu-1', source: 'intervals' }} />)
    const chip = await screen.findByTestId('hogbucks-badge')
    expect(chip.textContent).toContain('+84')
    expect(chip.getAttribute('title')).toBe('Hogbucks this workout earned')
  })

  it('works it out until it’s paid, and says so', async () => {
    run.startedAt = NOW - DAY
    signIn()
    render(<HogbucksBadge activity={{ id: 'icu-2', source: 'intervals' }} />)
    const chip = await screen.findByTestId('hogbucks-badge')
    // an estimate is never shown as the paid figure
    expect(chip.textContent).toContain('≈+120')
    expect(chip.getAttribute('title')).toBe('About 120 Hogbucks, paid once it syncs')
  })

  it('says "about" for a paid workout whose row isn’t in the list yet', async () => {
    run.startedAt = NOW - DAY
    memory.paid.add('workout:db:activities:icu-6')
    signIn()
    render(<HogbucksBadge activity={{ id: 'icu-6', source: 'intervals' }} />)
    const chip = await screen.findByTestId('hogbucks-badge')
    expect(chip.getAttribute('title')).toBe('About 120 Hogbucks, worked out here: the piggy bank lists what was paid')
  })

  it('shows a Garmin row its own payment, and the one moved to it from intervals.icu’s copy', async () => {
    run.startedAt = NOW - DAY
    signIn([row('workout:db:garminActivities:garmin-1', 95)])
    render(<HogbucksBadge activity={{ id: 'garmin-1', source: 'garmin' }} />)
    expect((await screen.findByTestId('hogbucks-badge')).textContent).toContain('+95')
    cleanup()
    signIn([{ ...row('workout:db:activities:icu-7', 77), detail: { moved: 'workout:db:garminActivities:garmin-2' } }])
    const { rerender } = render(<HogbucksBadge activity={{ id: 'garmin-2', source: 'garmin' }} />)
    const chip = await screen.findByTestId('hogbucks-badge')
    expect(chip.textContent).toContain('+77')
    expect(chip.getAttribute('title')).toBe('Hogbucks this workout earned')
    // and intervals.icu's copy, whose payment moved, isn't shown it
    rerender(<HogbucksBadge activity={{ id: 'icu-7', source: 'intervals' }} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByTestId('hogbucks-badge').textContent).not.toContain('+77')
  })

  it('shows nothing signed out, before the rider began earning, for a twin, or with nothing to go on', async () => {
    run.startedAt = NOW - DAY
    cloud = { signedIn: false, available: true }
    signIn()
    const { rerender } = render(<HogbucksBadge activity={{ id: 'icu-3', source: 'intervals' }} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('hogbucks-badge')).toBeNull()

    cloud = { signedIn: true, available: true }
    run.startedAt = NOW - 60 * DAY
    rerender(<HogbucksBadge activity={{ id: 'icu-4', source: 'intervals' }} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('hogbucks-badge')).toBeNull()

    run.startedAt = NOW - DAY
    memory.twins.add('workout:db:activities:icu-5')
    rerender(<HogbucksBadge activity={{ id: 'icu-5', source: 'intervals' }} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('hogbucks-badge')).toBeNull()

    rerender(<HogbucksBadge activity={{ id: 'none', source: 'intervals' }} />)
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('hogbucks-badge')).toBeNull()
  })
})
