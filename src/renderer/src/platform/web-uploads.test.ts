import { describe, expect, it } from 'vitest'
import type { OutboxItemDto } from '@shared/ipc/contract'
import type { StravaFitUpload, StravaUploadState } from '@cloud/strava'
import { StravaAccountError } from '@cloud/strava'
import { WebUploadQueue, type WebUploadDeps, type WebUploadItem } from './web-uploads'

const entry = { rideId: 'ride-1', provider: 'strava' as const, fitPath: 'Downloads/ride.fit', fileName: 'ride.fit', name: 'Morning ride', description: 'In CrankHog' }
const FIT = new Uint8Array([14, 0, 0, 0, 0, 0, 0, 0, 0x2e, 0x46, 0x49, 0x54])
const state = (over: Partial<StravaUploadState> = {}): StravaUploadState => ({ id: '9001', status: 'Your activity is still being processed.', error: null, activityId: null, ...over })

function setup(over: Partial<WebUploadDeps> & { saved?: WebUploadItem[] } = {}) {
  let t = 1_000_000
  let saved: WebUploadItem[] = over.saved ?? []
  const uploads: StravaFitUpload[] = []
  const looks: string[] = []
  const changes: OutboxItemDto[] = []
  const sent: string[] = []
  const deps: WebUploadDeps = {
    load: () => saved,
    save: (items) => {
      saved = items.map((i) => ({ ...i }))
    },
    readFit: async () => FIT,
    sent: (i) => sent.push(i.id),
    upload: async (u) => (uploads.push(u), state()),
    uploadStatus: async (id) => (looks.push(id), state({ status: 'Your activity is ready.', activityId: '555' })),
    ready: () => true,
    account: () => 'ray@example.com',
    onChange: (i) => changes.push(i),
    now: () => t,
    sleep: async (ms) => {
      t += ms
    },
    ...over,
  }
  const q = new WebUploadQueue(deps)
  return { q, uploads, looks, changes, sent, saved: () => saved, advance: (ms: number) => (t += ms), now: () => t }
}

describe('WebUploadQueue', () => {
  it("sends a ride through the account, watches Strava process it, and keeps Strava's activity", async () => {
    const s = setup()
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.uploads).toEqual([{ fit: FIT, fileName: 'ride.fit', name: 'Morning ride', description: 'In CrankHog', externalId: 'freegaz-ride-1' }])
    expect(s.looks).toEqual(['9001'])
    const [item] = s.q.list()
    expect(item).toMatchObject({ id: 'strava:ride-1', status: 'done', activityId: '555', attempts: 1 })
    expect(item).not.toHaveProperty('uploadId')
    expect(s.sent).toEqual(['strava:ride-1'])
    expect(s.changes.map((c) => c.status)).toEqual(['queued', 'uploading', 'uploading', 'done'])
    expect(s.saved()[0]!.uploadId).toBeUndefined()
  })

  it('never sends a ride twice', async () => {
    const s = setup()
    s.q.enqueue(entry)
    await s.q.run()
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.uploads).toHaveLength(1)
  })

  it('takes a duplicate as on Strava already', async () => {
    const s = setup({ upload: async () => state({ id: '1', error: 'ride.fit duplicate of activity 123456789', status: 'There was an error processing your activity.' }) })
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.q.list()[0]).toMatchObject({ status: 'done', activityId: '123456789' })
  })

  it('picks up the same upload after the page closed while Strava was processing', async () => {
    const s = setup({ saved: [{ ...entry, id: 'strava:ride-1', account: 'ray@example.com', status: 'uploading', attempts: 1, nextAttemptAt: 0, createdAt: 0, updatedAt: 0, uploadId: '777' }] })
    await s.q.run()
    expect(s.uploads).toHaveLength(0)
    expect(s.looks).toEqual(['777'])
    expect(s.q.list()[0]).toMatchObject({ status: 'done', activityId: '555' })
  })

  it("watches a new upload for a minute, then comes back with single looks further and further apart, never sending it again", async () => {
    let looks = 0
    const s = setup({ uploadStatus: async () => (looks++, state()) })
    s.q.enqueue(entry)
    await s.q.run()
    const after = s.saved()[0]!
    expect(after).toMatchObject({ status: 'queued', uploadId: '9001', watches: 1 })
    expect(after.nextAttemptAt - s.now()).toBe(60_000)
    // a minute, 3 s apart backing off to 10 s: a handful of reads of CrankHog's shared limit, not sixty
    expect(looks).toBeGreaterThan(3)
    expect(looks).toBeLessThanOrEqual(10)
    const first = looks
    const gaps: number[] = []
    for (let i = 0; i < 6; i++) {
      s.advance(s.saved()[0]!.nextAttemptAt - s.now())
      await s.q.run()
      gaps.push(s.saved()[0]!.nextAttemptAt - s.now())
    }
    // one look each time it comes back, further apart each time
    expect(looks - first).toBe(6)
    expect(gaps).toEqual([120_000, 240_000, 480_000, 960_000, 1_800_000, 1_800_000])
    expect(s.uploads).toHaveLength(1)
  })

  it('leaves a ride Strava never finishes as an error that only looks again when tried', async () => {
    const s = setup({ uploadStatus: async () => state() })
    s.q.enqueue(entry)
    for (let i = 0; i < 12; i++) {
      s.advance(31 * 60_000)
      await s.q.run()
    }
    expect(s.saved()[0]).toMatchObject({ status: 'error', uploadId: '9001' })
    expect(s.q.list()[0]!.lastError).toMatch(/hasn’t finished processing/)
    s.q.retry('strava:ride-1')
    await s.q.run()
    expect(s.uploads).toHaveLength(1)
  })

  it('stops at a refusal for good: no file on this device, Strava turning it down, Strava no longer connected', async () => {
    const noFile = setup({ readFit: async () => null })
    noFile.q.enqueue(entry)
    await noFile.q.run()
    expect(noFile.q.list()[0]).toMatchObject({ status: 'error' })
    expect(noFile.q.list()[0]!.lastError).toContain('isn’t on this device')

    const rejected = setup({ upload: async () => state({ error: 'Improperly formatted data.' }) })
    rejected.q.enqueue(entry)
    await rejected.q.run()
    expect(rejected.q.list()[0]).toMatchObject({ status: 'error', lastError: 'Strava rejected the upload: Improperly formatted data.' })

    const gone = setup({
      upload: async () => {
        throw new StravaAccountError('Strava isn’t letting CrankHog upload for you any more.', 401, null, true)
      },
    })
    gone.q.enqueue(entry)
    await gone.q.run()
    expect(gone.q.list()[0]).toMatchObject({ status: 'error', attempts: 1 })
  })

  it("waits out a busy Strava, as long as it asks, and tries again", async () => {
    let calls = 0
    const s = setup({
      upload: async () => {
        if (++calls === 1) throw new StravaAccountError('Rate Limit Exceeded.', 429, 900)
        return state({ activityId: '42' })
      },
    })
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.saved()[0]).toMatchObject({ status: 'queued', nextAttemptAt: 1_000_000 + 900_000 })
    await s.q.run()
    expect(calls).toBe(1)
    s.advance(900_000)
    await s.q.run()
    expect(s.q.list()[0]).toMatchObject({ status: 'done', activityId: '42', attempts: 2 })
  })

  it("sends nothing until the rider is signed in, then goes when kicked", async () => {
    let signedIn = false
    const s = setup({ ready: () => signedIn })
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.uploads).toHaveLength(0)
    expect(s.q.list()[0]!.status).toBe('queued')
    signedIn = true
    await s.q.run()
    expect(s.q.list()[0]!.status).toBe('done')
  })

  it('never wipes a ride another tab queued', async () => {
    // two tabs on one profile: the same storage, a queue each
    let stored: WebUploadItem[] = []
    const shared = { load: () => stored, save: (items: readonly WebUploadItem[]) => void (stored = items.map((i) => ({ ...i }))), ready: () => false }
    const a = setup(shared)
    const b = setup(shared)
    a.q.enqueue(entry)
    b.q.enqueue({ ...entry, rideId: 'ride-2' })
    a.q.retry('strava:ride-1')
    expect(stored.map((i) => i.id).sort()).toEqual(['strava:ride-1', 'strava:ride-2'])
    expect(a.q.list()).toHaveLength(2)
  })

  it('sends a ride only while the account that queued it is signed in', async () => {
    let account: string | null = 'ray@example.com'
    let go = false
    const s = setup({ account: () => account, ready: () => go })
    account = 'friend@example.com'
    s.q.enqueue({ ...entry, rideId: 'friends' })
    account = 'ray@example.com'
    s.q.enqueue(entry)
    go = true
    await s.q.run()
    expect(s.uploads.map((u) => u.externalId)).toEqual(['freegaz-ride-1'])
    expect(s.q.list().find((i) => i.rideId === 'friends')!.status).toBe('queued')
    account = 'friend@example.com'
    await s.q.run()
    expect(s.uploads.map((u) => u.externalId)).toEqual(['freegaz-ride-1', 'freegaz-friends'])
    // nobody else's account goes in what the page sees
    expect(s.q.list()[0]).not.toHaveProperty('account')
  })

  it('queues nothing with nobody signed in', async () => {
    const s = setup({ account: () => null })
    expect(s.q.enqueue(entry)).toMatchObject({ status: 'error' })
    expect(s.q.list()).toEqual([])
  })

  it('leaves a pass to the tab that has it', async () => {
    const s = setup({ exclusive: async () => undefined })
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.uploads).toHaveLength(0)
  })

  it('tries a failed ride again from the start when asked', async () => {
    let fail = true
    const s = setup({ readFit: async () => (fail ? null : FIT) })
    s.q.enqueue(entry)
    await s.q.run()
    expect(s.q.list()[0]!.status).toBe('error')
    fail = false
    s.q.retry('strava:ride-1')
    await s.q.run()
    expect(s.q.list()[0]).toMatchObject({ status: 'done', attempts: 1 })
  })
})
