import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CrankHogBridge } from '@shared/ipc/contract'
import { db } from '../db/db'
import { removeRouteFromGarmin } from './garmin-course-push'

const invoke = vi.fn()

beforeEach(async () => {
  await db().delete()
  await db().open()
  invoke.mockReset()
  invoke.mockResolvedValue({ ok: true, data: { removed: true } })
  window.crankhog = { invoke, on: () => () => undefined, send: () => undefined } as unknown as CrankHogBridge
})

describe('removeRouteFromGarmin', () => {
  it('takes a deleted route’s course out of Garmin Connect, and asks nothing for one never sent', async () => {
    await db().routes.bulkPut([{ id: 'route:a', name: 'Loop', garminCourseId: 77 } as never, { id: 'route:b', name: 'Other' } as never])
    await removeRouteFromGarmin('route:a')
    await removeRouteFromGarmin('route:b')
    expect(invoke.mock.calls).toEqual([['garmin', { op: 'removeCourse', courseId: 77 }]])
  })

  it('never stops a delete here when Garmin can’t be reached', async () => {
    await db().routes.put({ id: 'route:a', name: 'Loop', garminCourseId: 77 } as never)
    invoke.mockResolvedValue({ ok: false, error: 'offline' })
    await expect(removeRouteFromGarmin('route:a')).resolves.toBeUndefined()
  })
})
