import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { hrZonesNow, updateProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { rememberWhoopMax } from '../db/hr-zones'
import { PAY_ZONES_KEY, payZonesNow, SEEN_KEY } from './zone-inputs'

beforeEach(async () => {
  await db().delete()
  await db().open()
})

describe('the zones pay uses', () => {
  it('never go under a max the strap has seen twice, while the zones shown keep to the rider’s own source', async () => {
    await updateProfile({ birthYear: 1950 })
    const now = Date.now()
    await db().kv.put({ key: SEEN_KEY, value: [{ rideId: 'a', at: now - 1000, maxHr: 190 }, { rideId: 'b', at: now - 500, maxHr: 189 }] })
    expect(await hrZonesNow(now)).toMatchObject({ source: 'age' })
    const { pay } = await payZonesNow(now)
    expect(pay).toMatchObject({ maxHr: 190, source: 'age', floored: true })
  })

  it('are stored so a build from before WHOOP’s max still reads them, and its 30-day wait', async () => {
    const before = ['garmin', 'set', 'learned', 'intervals', 'age', 'guess']
    const now = Date.now()
    await updateProfile({ birthYear: 1960 })
    await rememberWhoopMax(200)
    await payZonesNow(now)
    // a lower max pays more, so when it applied is kept with it
    await rememberWhoopMax(190)
    const { pay } = await payZonesNow(now + 1000)
    expect(pay).toMatchObject({ source: 'whoop', maxHr: 190, loweredAt: now + 1000 })
    const stored = (await db().kv.get(PAY_ZONES_KEY))?.value as { source: string }
    expect(before).toContain(stored.source)
    expect(stored).toMatchObject({ source: 'set', whoop: true, maxHr: 190, loweredAt: now + 1000 })
    // read back here as the WHOOP's, and left as it is
    expect((await payZonesNow(now + 2000)).pay).toEqual(pay)
    expect((await db().kv.get(PAY_ZONES_KEY))?.value).toEqual(stored)
  })
})
