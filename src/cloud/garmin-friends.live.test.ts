// Opt-in checks of friends seeing a rider's Garmin activities (supabase/migrations/*_garmin_friend_copies.sql,
// core/community/garmin-share.ts) against a Supabase stack running on this machine, never the hosted project:
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta,realtime
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/garmin-friends.live.test.ts
import { execFileSync } from 'node:child_process'
import { gzipSync, strToU8 } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ActivityPush } from '@core/community/activity'
import { CloudApi, type CloudConfig } from './api'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE
const DB_CONTAINER = 'supabase_db_crankhog'

function localStack(): CloudConfig & { mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY ?? s.ANON_KEY!, mail: s.MAILPIT_URL ?? s.INBUCKET_URL! }
}

const sql = (query: string): string => execFileSync('docker', ['exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-c', query], { encoding: 'utf8' }).trim()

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

describe.skipIf(!LIVE)('Garmin activities for friends, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `gf${Date.now().toString(36)}`
  const who = ['rider', 'friend', 'stranger'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const start = Date.now() - 86_400_000
  const rideId = `garmin-${start}`
  const runId = `garmin-${start + 3_600_000}`
  const copy = (what: string) => gzipSync(strToU8(JSON.stringify({ v: 1, a: { startedAt: start, sport: 'Run', movingS: 600 }, what })))
  const card = (kind: string, streamsPath: string | null): ActivityPush => ({
    garminShape: 0x17f,
    rideId,
    startedAt: start,
    name: 'Ride · Garmin Edge 840',
    kind,
    movingS: 3600,
    distanceM: 30_000,
    climbM: 200,
    kj: 0,
    tss: null,
    avgPower: 200,
    np: null,
    avgHr: 140,
    ftpW: null,
    weightKg: null,
    powerTrace: null,
    detail: null,
    streamsPath,
    extras: null,
  })
  const link = (on: boolean) =>
    on
      ? sql(`insert into public.garmin_links (user_id, garmin_user_id, permissions) values ('${uid.rider}', 'g-${run}', array['ACTIVITY_EXPORT']) on conflict (user_id) do update set permissions = excluded.permissions`)
      : sql(`delete from public.garmin_links where user_id = '${uid.rider}'`)
  /** What the webhook keeps of the ride and the run: the guards take a row only for an activity the server holds. */
  const serverHas = () =>
    sql(
      `insert into public.garmin_activities (user_id, activity_id, started_at, data) values ` +
        `('${uid.rider}', '${run}1', to_timestamp(${start} / 1000.0), '{"type":"ROAD_BIKING","device":"Edge 840"}'), ` +
        `('${uid.rider}', '${run}2', to_timestamp(${start + 3_600_000} / 1000.0), '{"type":"TRAIL_RUNNING","device":"Forerunner 265"}') on conflict do nothing`,
    )

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: w[0]!.toUpperCase() + w.slice(1), photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
    }
    await api.rider.community.addFriend(`friend-${run}@crankhog.test`)
    await api.friend.community.answerFriend(uid.rider, true)
    link(true)
    serverHas()
  }, 60_000)

  afterAll(() => {
    if (!LIVE || !uid.rider) return
    sql(`delete from public.garmin_links where user_id = '${uid.rider}'`)
  })

  it('a friend opens the ride’s and the run’s copies; someone who isn’t a friend gets neither, rows or copies', async () => {
    await api.rider.putBlob(`community/${rideId}.json.gz`, copy(rideId))
    await api.rider.putBlob(`community/${runId}.json.gz`, copy(runId))
    await api.rider.putBlob('garmin/detail/77.json.gz', copy('private'))
    await api.rider.community.publish([card('garmin', `community/${rideId}.json.gz`)])
    await api.rider.community.publishSports([{ shareId: runId, startedAt: start + 3_600_000, name: 'Run · Garmin Forerunner 265', sport: 'run', movingS: 600, distanceM: 3000, climbM: null, path: `community/${runId}.json.gz`, shape: 0x17f }])

    const feed = await api.friend.community.feed(30)
    const ride = feed.activities.find((a) => a.rideId === rideId)!
    expect(ride).toEqual(expect.objectContaining({ kind: 'garmin', hasStreams: true }))
    expect((await api.friend.community.garminShare(ride.id, 'ride'))!.bytes!.length).toBeGreaterThan(0)
    const sports = await api.friend.community.sportShares(start - 86_400_000, Date.now() + 86_400_000, uid.rider)
    // named by the database from what Garmin sent, whatever the app said
    expect(sports).toEqual([expect.objectContaining({ shareId: runId, sport: 'run', hasPage: true, name: 'Trail running · Garmin Forerunner 265' })])
    expect((await api.friend.community.garminShare(sports[0]!.id, 'sport'))!.bytes!.length).toBeGreaterThan(0)

    // the private file stays the rider's, friend or not
    const anon = (a: CloudApi) => (a as unknown as { client: { storage: { from: (b: string) => { download: (p: string) => Promise<{ data: unknown; error: unknown }> } } } }).client.storage.from('crankhog')
    expect((await anon(api.friend).download(`${uid.rider}/garmin/detail/77.json.gz`)).error).toBeTruthy()
    expect((await anon(api.stranger).download(`${uid.rider}/community/${rideId}.json.gz`)).error).toBeTruthy()
    expect(await api.stranger.community.garminShare(ride.id, 'ride')).toBeNull()
    expect(await api.stranger.community.sportShares(start - 86_400_000, Date.now() + 86_400_000, uid.rider)).toEqual([])
  })

  it('a row for an activity the server doesn’t hold never goes up', async () => {
    await api.rider.community.publish([{ ...card('garmin', null), rideId: `garmin-${start + 1}` }])
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id = 'garmin-${start + 1}'`)).toBe('0')
  })

  it('an older build’s totals never take the full row’s place', async () => {
    await api.rider.community.publish([card('synced', null)])
    expect(sql(`select kind || ':' || coalesce(streams_path, '') from public.activities where user_id = '${uid.rider}' and ride_id = '${rideId}'`)).toBe(`garmin:${uid.rider}/community/${rideId}.json.gz`)
  })

  it('each row says what its copy was made under; any device can leave older ones as their cards', async () => {
    // put up under these: what they show, and the copy's layout (core/community/garmin-share.ts garminShapeOf)
    const rows = await api.rider.community.garminRows()
    expect(rows.map((r) => [r.id, r.shape, r.copy]).sort()).toEqual([[rideId, 0x17f, true], [runId, 0x17f, true]].sort())
    expect(rows.find((r) => r.id === rideId)?.hr).toBe(true)
    // the card alone, heart rate taken off too, under the settings now
    await api.rider.community.dropGarminCopies([rideId, runId], 0x17b, true)
    expect(await api.rider.community.garminRows()).toEqual([])
    expect(sql(`select coalesce(streams_path, '-') || ':' || coalesce(avg_hr::text, '-') || ':' || garmin_shape from public.activities where user_id = '${uid.rider}' and ride_id = '${rideId}' and kind = 'garmin'`)).toBe('-:-:379')
    expect(sql(`select count(*) from public.sport_shares where user_id = '${uid.rider}' and share_id = '${runId}' and path is null and garmin_shape = 379`)).toBe('1')
    expect(sql(`select count(*) from storage.objects where name like '${uid.rider}/community/garmin-%'`)).toBe('0')
    const feed = await api.friend.community.feed(30)
    const ride = feed.activities.find((a) => a.rideId === rideId)!
    expect((await api.friend.community.garminShare(ride.id, 'ride'))?.bytes).toBeNull()
    // as they were, for what follows
    await api.rider.putBlob(`community/${rideId}.json.gz`, copy(rideId))
    await api.rider.putBlob(`community/${runId}.json.gz`, copy(runId))
    await api.rider.community.publish([card('garmin', `community/${rideId}.json.gz`)])
    await api.rider.community.publishSports([{ shareId: runId, startedAt: start + 3_600_000, name: 'Run', sport: 'run', movingS: 600, distanceM: 3000, climbM: null, path: `community/${runId}.json.gz`, shape: 0x17f }])
  })

  it('a row whose activity the server no longer holds is an orphan: dropping its copy deletes it', async () => {
    const id = `garmin-${start + 7_200_000}`
    sql(`insert into public.garmin_activities (user_id, activity_id, started_at, data) values ('${uid.rider}', '${run}3', to_timestamp(${start + 7_200_000} / 1000.0), '{"type":"ROAD_BIKING"}')`)
    await api.rider.putBlob(`community/${id}.json.gz`, copy(id))
    expect(await api.rider.community.publish([{ ...card('garmin', `community/${id}.json.gz`), rideId: id }])).toEqual([id])
    // its start edited in Garmin Connect: the server's row at that time is gone
    sql(`delete from public.garmin_activities where user_id = '${uid.rider}' and activity_id = '${run}3'`)
    expect(await api.rider.community.publish([{ ...card('garmin', `community/${id}.json.gz`), rideId: id }])).toEqual([])
    expect(await api.rider.community.dropGarminCopies([id], 0x17b, true)).toEqual([id])
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id = '${id}'`)).toBe('0')
    expect(sql(`select count(*) from storage.objects where name = '${uid.rider}/community/${id}.json.gz'`)).toBe('0')
  })

  it('the database keeps a shape only on a Garmin ride in full', async () => {
    await api.rider.community.publish([{ ...card('synced', null), rideId: `synced-${start + 5}`, name: 'Gravel ride', garminShape: 0x17f }])
    expect(sql(`select coalesce(garmin_shape::text, 'null') from public.activities where user_id = '${uid.rider}' and ride_id = 'synced-${start + 5}'`)).toBe('null')
    await api.rider.community.unpublish([`synced-${start + 5}`])
  })

  it('Rides from intervals.icu turned off never takes Garmin’s down', async () => {
    await api.rider.community.publish([{ ...card('synced', null), rideId: `synced-${start}`, name: 'Gravel ride' }])
    await api.rider.community.unpublishSynced()
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id = 'synced-${start}'`)).toBe('0')
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id = '${rideId}'`)).toBe('1')
  })

  it('turning Activities from Garmin off takes every row and copy down', async () => {
    await api.rider.community.unpublishGarmin()
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id like 'garmin-%'`)).toBe('0')
    expect(sql(`select count(*) from public.sport_shares where user_id = '${uid.rider}'`)).toBe('0')
    expect(sql(`select count(*) from storage.objects where name like '${uid.rider}/community/garmin-%'`)).toBe('0')
  })

  it('disconnecting takes the rows down, a device that hasn’t heard can’t put them back, and the sweep finds the copies left', async () => {
    await api.rider.putBlob(`community/${rideId}.json.gz`, copy(rideId))
    await api.rider.community.publish([card('garmin', `community/${rideId}.json.gz`)])
    sql(`select public.garmin_drop_activities('${uid.rider}')`)
    link(false)
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id like 'garmin-%'`)).toBe('0')
    await api.rider.community.publish([card('garmin', `community/${rideId}.json.gz`)])
    await api.rider.community.publishSports([{ shareId: runId, startedAt: start, name: 'Run · Garmin', sport: 'run', movingS: 600, distanceM: 3000, climbM: null, path: null }])
    expect(sql(`select count(*) from public.activities where user_id = '${uid.rider}' and ride_id like 'garmin-%'`)).toBe('0')
    expect(sql(`select count(*) from public.sport_shares where user_id = '${uid.rider}'`)).toBe('0')
    expect(sql(`select path from public.garmin_friend_copies_due(1000) where path like '${uid.rider}/%'`)).toBe(`${uid.rider}/community/${rideId}.json.gz`)
    expect(sql(`select has_function_privilege('authenticated', 'public.garmin_friend_copies_due(integer)', 'execute')`)).toBe('f')
  })
})
