// Opt-in checks of the Inbox's read of what friends did on a rider's own rides (CommunityApi.inboxActivity) against a
// Supabase stack running on this machine, never the hosted project:
//
//   npx supabase start
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/inbox.live.test.ts
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { CloudApi, type CloudConfig } from './api'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE

function localStack(): CloudConfig & { mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY ?? s.ANON_KEY!, mail: s.MAILPIT_URL ?? s.INBUCKET_URL! }
}

const memoryStorage = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

async function codeFor(mail: string, email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    const list = (await res.json()) as { messages?: { ID: string; Created: string }[] }
    const fresh = (list.messages ?? []).filter((m) => Date.parse(m.Created) >= after - 10_000)
    if (fresh[0]) {
      const msg = (await (await fetch(`${mail}/api/v1/message/${fresh[0].ID}`)).json()) as { Text?: string; HTML?: string }
      const code = /\b(\d{6})\b/.exec(`${msg.Text ?? ''} ${msg.HTML ?? ''}`)?.[1]
      if (code) return code
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no code arrived for ${email}`)
}

describe.skipIf(!LIVE)('the Inbox, against a local Supabase', () => {
  const run = `i${Date.now().toString(36)}`
  const who = ['a', 'b', 'c'] as const
  type Who = (typeof who)[number]
  const emails = { a: `ana-${run}@crankhog.test`, b: `bo-${run}@crankhog.test`, c: `cy-${run}@crankhog.test` }
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const ride = (rideId: string, name: string) => ({ rideId, startedAt: Date.now() - 3_600_000, name, kind: 'workout', movingS: 3600, distanceM: 30_000, climbM: 200, kj: 700, tss: 60, avgPower: 200, np: 210, avgHr: 140, ftpW: 250, weightKg: 80, powerTrace: [180, 220, 200], detail: null, streamsPath: null })
  let since = 0
  let anaRide = ''
  let boRide = ''

  beforeAll(async () => {
    const cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const at = Date.now()
      await a.sendCode(emails[w])
      await a.verifyCode(emails[w], await codeFor(cfg.mail, emails[w], at))
      api[w] = a
      await a.community.saveProfile({ displayName: { a: 'Ana', b: 'Bo', c: 'Cy' }[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
    }
    since = Date.now() - 60_000
    // Ana asks, Bo accepts; Cy is a stranger to both
    await api.a.community.addFriend(emails.b)
    await api.b.community.answerFriend(uid.a, true)
    await api.a.community.publish([ride('a1', 'Tempo')])
    await api.b.community.publish([ride('b1', 'Hill repeats')])
    const feed = (await api.b.community.feed()).activities
    anaRide = feed.find((x) => x.userId === uid.a)!.id
    boRide = feed.find((x) => x.userId === uid.b)!.id
  }, 90_000)

  it('gives a rider the kudos, comment and reaction a friend left on their ride, named, and nothing of their own', async () => {
    await api.b.community.kudos(anaRide, true)
    await api.b.community.comment(anaRide, 'Strong one')
    await api.b.community.react(anaRide, 'fire', true)
    await api.a.community.kudos(boRide, true)
    await api.a.community.comment(anaRide, 'Thanks')
    const got = await api.a.community.inboxActivity(since)
    expect(got.onMyRides.map((r) => [r.kind, r.userId, r.activityId, r.rideName]).sort()).toEqual(
      [
        ['comment', uid.b, anaRide, 'Tempo'],
        ['kudos', uid.b, anaRide, 'Tempo'],
        ['reaction', uid.b, anaRide, 'Tempo'],
      ].sort(),
    )
    expect(got.onMyRides.find((r) => r.kind === 'comment')).toMatchObject({ body: 'Strong one' })
    expect(got.onMyRides.find((r) => r.kind === 'reaction')).toMatchObject({ reaction: 'fire' })
    // Bo's kudos to Ana are on Ana's ride, not his; Ana's on his are
    const bo = await api.b.community.inboxActivity(since)
    expect(bo.onMyRides.map((r) => [r.kind, r.userId, r.rideName])).toEqual([['kudos', uid.a, 'Hill repeats']])
  })

  it('reads one ride as the feed has it, with its comments, for the card the Inbox opens', async () => {
    const one = await api.a.community.feedRide(anaRide)
    expect(one.activities.map((x) => x.name)).toEqual(['Tempo'])
    expect(one.comments.map((c) => c.body).sort()).toEqual(['Strong one', 'Thanks'])
    expect(one.kudos.map((k) => k.userId)).toEqual([uid.b])
  })

  it('tells whoever asked that their request was accepted, and only them', async () => {
    expect((await api.a.community.inboxActivity(since)).accepted.map((f) => f.userId)).toEqual([uid.b])
    expect((await api.b.community.inboxActivity(since)).accepted).toEqual([])
  })

  it('leaves out what came before `since`', async () => {
    expect((await api.a.community.inboxActivity(Date.now() + 60_000)).onMyRides).toEqual([])
  })

  it('gives a stranger nothing of anyone’s', async () => {
    const cy = await api.c.community.inboxActivity(since)
    expect(cy).toEqual({ onMyRides: [], accepted: [] })
    expect((await api.c.community.feedRide(anaRide)).activities).toEqual([])
  })

  // last: block_rider deletes what each gave the other and ends the friendship, so this proves the deletion reaches
  // the Inbox (not the read policies alone), and leaves Ana and Bo apart
  it('shows nothing of someone once blocked: what they gave is gone with the friendship', async () => {
    await api.a.community.block(uid.b)
    expect((await api.a.community.inboxActivity(since)).onMyRides).toEqual([])
    await api.a.community.unblock(uid.b)
  })
})
