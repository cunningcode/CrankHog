import { describe, expect, it } from 'vitest'
import { bestTolerated, fuelFacts, perHour, readFuelLog, type FuelLog } from './fuel'

const H = 3600
const session = (id: string, hours: number, log: FuelLog) => ({ id, name: id, startedAt: 0, movingS: hours * H, log })

describe('a fuel log', () => {
  it('reads as so much an hour, and an empty number as unknown, never zero', () => {
    expect(perHour({ carbsG: 320, fluidMl: 2600 }, 4 * H)).toEqual({ carbsG: 80, fluidMl: 650, sodiumMg: null })
    expect(perHour({ carbsG: 0 }, H).carbsG).toBe(0)
    expect(perHour({ carbsG: 50 }, 0).carbsG).toBeNull()
  })

  it('keeps only what makes sense', () => {
    expect(readFuelLog({ carbsG: 90.4, fluidMl: -5, sodiumMg: 9e9, gut: 'odd', note: '  3 gels ' })).toEqual({ carbsG: 90, note: '3 gels' })
    expect(readFuelLog({ note: ' ' })).toBeNull()
    expect(readFuelLog('x')).toBeNull()
  })

  it('finds the most carbs an hour that sat well on a long one', () => {
    const got = bestTolerated([
      session('short', 1, { carbsG: 110, gut: 'good' }),
      session('sat well', 4, { carbsG: 300, gut: 'good' }),
      session('did not', 4, { carbsG: 400, gut: 'bad' }),
      session('said nothing', 4, { carbsG: 380 }),
    ])
    expect(got).toMatchObject({ carbsGPerH: 75, session: { id: 'sat well' } })
    expect(bestTolerated([])).toBeNull()
  })

  it('gives the coach an hour’s worth and how it sat', () => {
    expect(fuelFacts({ carbsG: 300, gut: 'off', note: 'gels' }, 4 * H)).toEqual({ carbsGPerH: 75, fluidMlPerH: undefined, sodiumMgPerH: undefined, stomach: 'off', note: 'gels' })
  })
})
