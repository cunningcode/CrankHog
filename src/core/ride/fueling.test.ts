import { describe, expect, it } from 'vitest'
import { carbsPerHour, eatGrams, FLASH_PERIOD_MS, FuelAlarmQueue, FuelingTimer, fuelingWords } from './fueling'

const prefs = { enabled: true, carbsPerHourG: 60, eatEveryMin: 20, eatG: null, drinkEveryMin: 15, drinkMl: 0 }

const ride = (t: FuelingTimer, toS: number) => {
  const out: string[] = []
  for (let s = 1; s <= toS; s++) for (const r of t.due(s)) out.push(`${s}:${r.kind === 'eat' ? `eat${r.grams}` : 'drink'}`)
  return out
}

describe('FuelingTimer', () => {
  it('reminds to drink every N minutes and to eat every 20 minutes from minute 30', () => {
    const t = new FuelingTimer({ ...prefs, enabled: true, carbsPerHourG: 60, drinkEveryMin: 15 })
    expect(ride(t, 3600)).toEqual(['900:drink', '1800:drink', '1800:eat20', '2700:drink', '3000:eat20', '3600:drink'])
  })

  it('sizes snacks from the hourly target and skips them at 0 g', () => {
    expect(ride(new FuelingTimer({ ...prefs, enabled: true, carbsPerHourG: 90, drinkEveryMin: 60 }), 1800)).toEqual(['1800:eat30'])
    expect(ride(new FuelingTimer({ ...prefs, enabled: true, carbsPerHourG: 0, drinkEveryMin: 60 }), 3600)).toEqual(['3600:drink'])
  })

  it("takes the rider's own times and amounts, the first food never before minute 30", () => {
    const own = { ...prefs, eatEveryMin: 10, eatG: 35, carbsPerHourG: carbsPerHour(10, 35), drinkEveryMin: 60, drinkMl: 200 }
    expect(ride(new FuelingTimer(own), 3000)).toEqual(['1800:eat35', '2400:eat35', '3000:eat35'])
    expect(ride(new FuelingTimer({ ...own, eatEveryMin: 45, carbsPerHourG: carbsPerHour(45, 35) }), 5400)).toEqual(['2700:eat35', '3600:drink', '5400:eat35'])
    expect(ride(new FuelingTimer({ ...own, eatG: 0, carbsPerHourG: 0 }), 3600)).toEqual(['3600:drink'])
    expect(new FuelingTimer({ ...own, drinkEveryMin: 5 }).due(300)).toEqual([{ kind: 'drink', ml: 200 }])
  })

  it('keeps an hourly target from before amounts could be picked', () => {
    expect(eatGrams({ ...prefs, carbsPerHourG: 90 })).toBe(30)
    expect(eatGrams({ ...prefs, carbsPerHourG: 90, eatEveryMin: 30 })).toBe(45)
    expect(eatGrams({ ...prefs, carbsPerHourG: carbsPerHour(20, 25), eatG: 25 })).toBe(25)
    // past what the target can say, the rider's number still stands
    expect(eatGrams({ ...prefs, eatEveryMin: 5, carbsPerHourG: carbsPerHour(5, 100), eatG: 100 })).toBe(100)
  })

  it('follows an hourly target changed since by an older version, which knows no amounts', () => {
    const own = { ...prefs, eatG: 25, carbsPerHourG: carbsPerHour(20, 25) }
    expect(eatGrams({ ...own, carbsPerHourG: 90 })).toBe(30)
    expect(eatGrams({ ...own, carbsPerHourG: 0 })).toBe(0)
    expect(eatGrams({ ...own, eatG: 0, carbsPerHourG: 60 })).toBe(20)
  })

  it('takes new times mid-ride without bringing back ones gone by', () => {
    const t = new FuelingTimer(prefs)
    t.due(1000)
    t.prefs = { ...prefs, drinkEveryMin: 5 }
    expect(t.due(1001)).toEqual([])
    expect(t.due(1200)).toEqual([{ kind: 'drink', ml: 0 }])
  })

  it('stays quiet when disabled, and never repeats after a jump back in time', () => {
    expect(ride(new FuelingTimer({ ...prefs, enabled: false, carbsPerHourG: 60, drinkEveryMin: 15 }), 3600)).toEqual([])
    const t = new FuelingTimer({ ...prefs, enabled: true, carbsPerHourG: 60, drinkEveryMin: 15 })
    expect(t.due(901)).toEqual([{ kind: 'drink', ml: 0 }])
    expect(t.due(899)).toEqual([])
    expect(t.due(902)).toEqual([])
  })
})

describe('the flashing alarm', () => {
  const drink = { kind: 'drink', ml: 0 } as const
  const eat = (grams: number) => ({ kind: 'eat', grams }) as const

  it('flashes no more than three times a second, for photosensitive epilepsy', () => {
    expect(1000 / FLASH_PERIOD_MS).toBeLessThanOrEqual(3)
  })

  it('shows what falls due together as one alarm', () => {
    const q = new FuelAlarmQueue()
    expect(q.next([], false)).toBeNull()
    expect(q.next([drink, eat(20)], false)).toEqual([drink, eat(20)])
    expect(q.next([], false)).toBeNull()
  })

  it('waits out an FTP-test effort, then shows the latest of each kind once', () => {
    const q = new FuelAlarmQueue()
    expect(q.next([drink], true)).toBeNull()
    expect(q.next([eat(20)], true)).toBeNull()
    expect(q.next([drink], true)).toBeNull()
    expect(q.next([], false)).toEqual([eat(20), drink])
    expect(q.next([], false)).toBeNull()
  })

  it('shows an alarm that made way again, a newer one of its kind first', () => {
    const q = new FuelAlarmQueue()
    q.next([eat(30)], true)
    q.putBack([eat(20), drink])
    expect(q.next([], true)).toBeNull()
    expect(q.next([], false)).toEqual([drink, eat(30)])
    expect(q.next([], false)).toBeNull()
  })

  it('drops what was waiting when the alarm is switched off', () => {
    const q = new FuelAlarmQueue()
    q.next([drink], true)
    expect(q.next(null, false)).toBeNull()
    expect(q.next([], false)).toBeNull()
  })

  it('says what to take', () => {
    expect(fuelingWords([drink], false).title).toBe('Drink')
    expect(fuelingWords([eat(20)], false)).toEqual({ title: 'Eat about 20 g of carbs', body: 'A gel, a bar or a banana.' })
    expect(fuelingWords([drink, eat(25)], false)).toEqual({ title: 'Eat about 25 g of carbs', body: 'A gel, a bar or a banana, and a few good sips.' })
    const sips = { kind: 'drink', ml: 237 } as const
    expect(fuelingWords([sips], false).title).toBe('Drink about 237 ml')
    expect(fuelingWords([sips], true).title).toBe('Drink about 8 fl oz')
    expect(fuelingWords([sips, eat(50)], true)).toEqual({ title: 'Eat about 50 g of carbs', body: 'More than one gel, bar or banana, and about 8 fl oz to drink.' })
  })
})
