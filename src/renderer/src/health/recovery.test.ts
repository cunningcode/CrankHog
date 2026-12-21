import { beforeEach, describe, expect, it } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { forgetGarminHealth } from './garmin-health'
import { todaysReadiness } from './recovery'
import { forgetWhoopHealth, whoopHealthDays } from './whoop-health'

const NOW = new Date(2026, 11, 20, 8).getTime()
type Days = { day: string; data: Record<string, unknown> }[] | null
let asked: string[] = []

/** What each account answers: its days, or null when it isn't connected. `syncs`: whether WHOOP can be reached. */
function accounts(whoop: Days, garmin: Days, syncs = true) {
  asked = []
  forgetWhoopHealth()
  forgetGarminHealth()
  window.crankhog = {
    invoke: async (channel: string, req: { op: string }) => {
      asked.push(`${channel}.${req.op}`)
      const days = channel === 'whoop' ? whoop : garmin
      if (req.op === 'status') return { ok: true, data: { connected: days !== null, refused: false, permissions: ['HEALTH_EXPORT'], connectedAt: 0 } }
      if (req.op === 'sync') return syncs ? { ok: true, data: { read: true } } : { ok: false, error: 'WHOOP didn’t answer.' }
      return { ok: true, data: days ?? [] }
    },
    on: () => () => undefined,
    send: () => undefined,
  } as unknown as CrankHogBridge
}

const night = (day: string, data: Record<string, unknown>) => ({ day, data })

beforeEach(() => accounts(null, null))

describe('todaysReadiness', () => {
  it('goes by WHOOP when it has last night, each against its own week', async () => {
    accounts([night('2026-12-20', { recovery: 60, hrv: 80, sleepS: 27000 })], [night('2026-12-20', { hrv: 45 })])
    const r = (await todaysReadiness(NOW))!
    expect(r.source).toBe('whoop')
    expect(r.days).toHaveLength(1)
    expect(r.readiness.today.hrv).toBe(80)
  })

  it('goes by Garmin when WHOOP hasn’t scored last night, or isn’t connected', async () => {
    accounts([night('2026-12-19', { recovery: 60 })], [night('2026-12-20', { hrv: 45 })])
    expect((await todaysReadiness(NOW))!.source).toBe('garmin')
    accounts(null, [night('2026-12-20', { hrv: 45 })])
    expect((await todaysReadiness(NOW))!.source).toBe('garmin')
    accounts(null, null)
    expect(await todaysReadiness(NOW)).toBeNull()
  })
})

describe('whoopHealthDays', () => {
  it('has the server look at WHOOP first, then keeps the answer a while', async () => {
    accounts([night('2026-12-20', { recovery: 60 })], null)
    await whoopHealthDays(NOW)
    expect(asked).toEqual(['whoop.status', 'whoop.sync', 'whoop.health'])
    await whoopHealthDays(NOW + 60_000)
    expect(asked.slice(3)).toEqual(['whoop.status'])
  })

  it('still shows the days it has when WHOOP can’t be reached', async () => {
    accounts([night('2026-12-20', { recovery: 60 })], null, false)
    expect(await whoopHealthDays(NOW)).toHaveLength(1)
  })
})
