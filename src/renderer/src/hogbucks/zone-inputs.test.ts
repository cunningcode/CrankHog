import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { hrZonesNow, updateProfile } from '../db/athlete-repo'
import { db } from '../db/db'
import { payZonesNow, SEEN_KEY } from './zone-inputs'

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
})
