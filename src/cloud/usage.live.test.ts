// Opt-in checks of usage stats and the admin page's report (supabase/migrations/*_usage_stats.sql, *_usage_admin.sql,
// src/cloud/usage.ts) against a Supabase stack
// running on this machine, never the hosted project:
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta,realtime
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/usage.live.test.ts
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import type { UsageEvent } from '@core/usage/usage-events'
import { CloudApi, type CloudConfig } from './api'

const LIVE = !!process.env.CRANKHOG_LIVE_SUPABASE
const DB_CONTAINER = 'supabase_db_crankhog'

function localStack(): CloudConfig & { mail: string } {
  const out = execFileSync('npx', ['-y', 'supabase@3.4.0', 'status', '-o', 'json'], { encoding: 'utf8' })
  const s = JSON.parse(out.slice(out.indexOf('{'))) as Record<string, string>
  return { url: s.API_URL!, key: s.PUBLISHABLE_KEY ?? s.ANON_KEY!, mail: s.MAILPIT_URL ?? s.INBUCKET_URL! }
}

const sql = (query: string): string => execFileSync('docker', ['exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', query], { encoding: 'utf8' }).trim()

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

// every step is a docker exec or a round trip, slow on a busy Mac: 30 s a test
describe.skipIf(!LIVE)('usage stats, against a local Supabase', { timeout: 30_000 }, () => {
  let cfg: CloudConfig & { mail: string }
  const run = `u${Date.now().toString(36)}`
  const who = ['a', 'b'] as const
  type Who = (typeof who)[number]
  const emails = { a: `ana-${run}@crankhog.test`, b: `bo-${run}@crankhog.test` }
  const api: Record<Who, CloudApi> = {} as never
  const stores = { a: memoryStorage(), b: memoryStorage() }
  const uid: Record<Who, string> = {} as never
  const token = (w: Who) => (JSON.parse(stores[w].getItem('crankhog-cloud')!) as { access_token: string }).access_token
  const count = (w: Who, where = 'true') => Number(sql(`select count(*) from public.usage_events where user_id = '${uid[w]}' and (${where})`))
  const ev = (name: string, props: Record<string, unknown> = {}, at = Date.now()) => ({ name, at, props }) as unknown as UsageEvent

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, stores[w])
      const at = Date.now()
      await a.sendCode(emails[w])
      await a.verifyCode(emails[w], await codeFor(cfg.mail, emails[w], at))
      api[w] = a
      // names of this run's own: earlier runs left riders called Ana and Bo in the local stack
      await a.community.saveProfile({ displayName: `${{ a: 'Ana', b: 'Bo' }[w]} ${run}`, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
    }
  }, 90_000)

  it('counts nobody whose app never asked: their events and watch-alongs are refused', async () => {
    expect(await api.a.community.usage.track('mac', '2.3.4', 'session-1234', [ev('app.open')])).toBe(-1)
    sql(`insert into public.watch_guests (rider, watcher, key) values ('${uid.b}', '${uid.a}', 'k0')`)
    sql(`delete from public.watch_guests where rider = '${uid.b}'`)
    expect(count('a')).toBe(0)
    // the first ask writes the switch on (the default), and from then on they count
    expect(await api.a.community.usage.on()).toBe(true)
    expect(await api.b.community.usage.on()).toBe(true)
    expect(sql(`select count(*) from public.usage_prefs where user_id in ('${uid.a}', '${uid.b}') and not off`)).toBe('2')
  })

  it('keeps a batch of the rider’s own events, skipping any that aren’t one', async () => {
    const kept = await api.a.community.usage.track('mac', '2.3.4', 'session-1234', [
      ev('app.open', { coach: 'angry-goose' }),
      ev('screen', { screen: '/you', tab: 'shop' }),
      ev('Bad Name'),
      ev('shop.look', { item: 'x'.repeat(61) }),
      ev('shop.look', { Item: 'hat' }),
      ev('ride.start', { view: '3d', workout: true, nested: { no: 1 } }),
      // only the database writes watch-alongs
      ev('watch.join'),
      ev('watch.left', { s: 99999 }),
      // older than 3 days: dropped, never restamped as now
      ev('ride.end', { min: 42 }, Date.now() - 10 * 86_400_000),
      // a clock running fast is now
      ev('ride.end', { min: 30 }, Date.now() + 3_600_000),
    ])
    expect(kept).toBe(3)
    expect(count('a')).toBe(3)
    expect(count('a', `name like 'watch.%'`)).toBe(0)
    expect(sql(`select string_agg(distinct platform || ' ' || version || ' ' || session, ',') from public.usage_events where user_id = '${uid.a}'`)).toBe('mac 2.3.4 session-1234')
    expect(count('a', `name = 'ride.end' and at <= now()`)).toBe(1)
    expect(sql(`select props::text from public.usage_events where user_id = '${uid.a}' and name = 'screen'`)).toBe('{"tab": "shop", "screen": "/you"}')
  })

  it('refuses a batch over 50 whole, and a platform it doesn’t know', async () => {
    const before = count('b')
    expect(await api.b.community.usage.track('mac', '2.3.4', 'session-5678', Array.from({ length: 51 }, () => ev('app.open')))).toBe(0)
    expect(await api.b.community.usage.track('mac', '2.3.4', 'session-5678', Array.from({ length: 50 }, () => ev('app.open')))).toBe(50)
    expect(await api.b.community.usage.track('linux' as never, '2.3.4', 'session-5678', [ev('app.open')])).toBe(0)
    expect(count('b')).toBe(before + 50)
  })

  it('caps a rider at 1,000 a day by when the database took them, however they’re dated', async () => {
    // backdated events (the app's clock) still count against the day: the cap reads when they arrived
    sql(`insert into public.usage_events (user_id, at, name) select '${uid.b}', now() - interval '60 hours', 'app.open' from generate_series(1, 1000 - (select count(*) from public.usage_events where user_id = '${uid.b}' and received > now() - interval '1 day'))`)
    expect(await api.b.community.usage.track('mac', '2.3.4', 'session-5678', [ev('app.open', {}, Date.now() - 60 * 3_600_000)])).toBe(0)
    // a day on, there's room again
    sql(`update public.usage_events set received = received - interval '25 hours' where user_id = '${uid.b}'`)
    expect(await api.b.community.usage.track('mac', '2.3.4', 'session-5678', [ev('app.open')])).toBe(1)
  })

  it('is never readable by a rider, nor the stats', async () => {
    for (const path of ['usage_events?select=*', 'usage_prefs?select=*']) {
      const res = await fetch(`${cfg.url}/rest/v1/${path}`, { headers: { apikey: cfg.key, Authorization: `Bearer ${token('a')}` } })
      const body = (await res.json()) as unknown
      expect(Array.isArray(body) && body.length > 0).toBe(false)
    }
    const stats = await fetch(`${cfg.url}/rest/v1/overview?select=*`, { headers: { apikey: cfg.key, Authorization: `Bearer ${token('a')}`, 'Accept-Profile': 'stats' } })
    expect(stats.ok).toBe(false)
    // nor can a rider log for someone else: the internals aren't theirs to call
    for (const [fn, args] of [
      ['usage_log', { p_user: uid.b, p_name: 'app.open' }],
      ['usage_counted', { p_user: uid.b }],
      ['usage_watch_left', { p_watcher: uid.b, p_joined: new Date().toISOString(), p_seen: new Date().toISOString() }],
    ] as const) {
      const res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: cfg.key, Authorization: `Bearer ${token('a')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      })
      expect(res.ok).toBe(false)
    }
  })

  it('records watch-alongs itself: visits, how long, cheers; back within a minute is the same visit, 20 minutes later a new one', async () => {
    const guest = `rider = '${uid.b}' and watcher = '${uid.a}'`
    const lefts = () => sql(`select string_agg(props ->> 's', ',' order by at) from public.usage_events where user_id = '${uid.a}' and name = 'watch.left'`)
    // every time from one moment, read once: a now() per statement would put the stays a second off under load
    const t0 = sql(`select now()::text`)
    const ago = (span: string) => `'${t0}'::timestamptz - interval '${span}'`
    // a first visit: joined 40 minutes ago, last here 30 minutes ago
    sql(`insert into public.watch_guests (rider, watcher, key, joined_at, seen_at) values ('${uid.b}', '${uid.a}', 'k1', ${ago('40 minutes')}, ${ago('41 minutes')})`)
    expect(count('a', `name = 'watch.join'`)).toBe(1)
    // the ten-second "here" isn't a join
    sql(`update public.watch_guests set seen_at = ${ago('30 minutes')} where ${guest}`)
    expect(count('a', `name = 'watch.join'`)).toBe(1)
    // back 20 minutes after they were last seen (watch_join again, an upsert): a new visit, the first one dated when last seen
    sql(`update public.watch_guests set joined_at = ${ago('10 minutes')}, seen_at = ${ago('11 minutes')} where ${guest}`)
    expect(count('a', `name = 'watch.join'`)).toBe(2)
    expect(lefts()).toBe('600')
    expect(count('a', `name = 'watch.left' and at = ${ago('30 minutes')}`)).toBe(1)
    // here until 5 minutes ago, then a reload 30 s later: the same visit
    sql(`update public.watch_guests set seen_at = ${ago('300 seconds')} where ${guest}`)
    sql(`update public.watch_guests set joined_at = ${ago('270 seconds')}, seen_at = ${ago('271 seconds')} where ${guest}`)
    expect(count('a', `name = 'watch.join'`)).toBe(2)
    // here until a minute ago, and the row goes much later (the ride ends): one stay of 300 + 210 s, dated when last seen
    sql(`update public.watch_guests set seen_at = ${ago('60 seconds')} where ${guest}`)
    sql(`delete from public.watch_guests where ${guest}`)
    expect(lefts()).toBe('600,510')
    expect(count('a', `name = 'watch.left' and at = ${ago('60 seconds')}`)).toBe(1)
    sql(`insert into public.watch_cheers (rider, from_user, emote) values ('${uid.b}', '${uid.a}', 'fire')`)
    sql(`insert into public.watch_cheers (rider, from_user, body) values ('${uid.b}', '${uid.a}', 'go on')`)
    expect(sql(`select string_agg(props ->> 'kind', ',' order by id) from public.usage_events where user_id = '${uid.a}' and name = 'watch.cheer'`)).toBe('emote,words')
    // never the words
    expect(sql(`select count(*) from public.usage_events where props::text like '%go on%'`)).toBe('0')
  })

  it('answers every report in full, even with an odd event in it', () => {
    // a prop that isn't the number a view expects never breaks it
    sql(`insert into public.usage_events (user_id, name, props) values ('${uid.a}', 'watch.left', '{"s": "x"}'), ('${uid.a}', 'app.open', '{"coach": 3}')`)
    for (const view of ['overview', 'counted', 'counted_events', 'daily', 'versions', 'sittings', 'screens', 'events', 'event_props', 'hogbucks_weekly', 'spending', 'shop', 'worn', 'dares', 'watch', 'coaches', 'connections']) {
      expect(() => sql(`select * from stats.${view}`)).not.toThrow()
    }
    expect(Number(sql(`select watchers_30d from stats.overview`))).toBeGreaterThanOrEqual(1)
    expect(sql(`select count(*) from stats.screens where screen = '/you' and tab = 'shop'`)).toBe('1')
    expect(Number(sql(`select joins from stats.watch where week = date_trunc('week', now())::date`))).toBeGreaterThanOrEqual(2)
    expect(Number(sql(`select riders from stats.coaches where coach = 'angry-goose'`))).toBeGreaterThanOrEqual(1)
    // the sweep is scheduled
    expect(sql(`select count(*) from cron.job where jobname = 'usage-sweep'`)).toBe('1')
  })

  it('switched off: deletes what was recorded, records nothing more, and leaves the rider out of every report', async () => {
    expect(count('a')).toBeGreaterThan(0)
    expect(await api.a.community.usage.set(false)).toBe(false)
    expect(await api.a.community.usage.on()).toBe(false)
    expect(count('a')).toBe(0)
    expect(await api.a.community.usage.track('web', '2.3.4', 'session-1234', [ev('app.open')])).toBe(-1)
    sql(`insert into public.watch_guests (rider, watcher, key) values ('${uid.b}', '${uid.a}', 'k3')`)
    sql(`insert into public.watch_cheers (rider, from_user, emote) values ('${uid.b}', '${uid.a}', 'fire')`)
    sql(`delete from public.watch_guests where rider = '${uid.b}'`)
    expect(count('a')).toBe(0)
    expect(sql(`select count(*) from stats.counted where user_id = '${uid.a}'`)).toBe('0')
    // Hogbucks and dares too: a rider switched off is in no report, whatever table it reads
    sql(`insert into public.hogbucks_wallets (user_id, started_at) values ('${uid.a}', now()) on conflict do nothing`)
    expect(sql(`select count(*) from public.hogbucks_wallets w join stats.counted c using (user_id) where w.user_id = '${uid.a}'`)).toBe('0')
    // Bo's own still count
    expect(await api.b.community.usage.on()).toBe(true)
    expect(await api.a.community.usage.set(true)).toBe(true)
    expect(await api.a.community.usage.track('iphone', '2.3.4', 'session-1234', [ev('app.open', { coach: 'barack' })])).toBe(1)
  })

  it('gives the admin page’s report to admins only: totals of counted riders, never a name, email or id', async () => {
    // switching off earlier deleted Ana's events: a screen and a watch-along of this run's own for the report to show
    expect(await api.a.community.usage.track('iphone', '2.3.4', 'session-1234', [ev('screen', { screen: '/you', tab: 'shop' })])).toBe(1)
    sql(`insert into public.watch_guests (rider, watcher, key) values ('${uid.b}', '${uid.a}', 'k4')`)
    sql(`delete from public.watch_guests where rider = '${uid.b}'`)
    expect(await api.a.community.usage.isAdmin()).toBe(false)
    expect(await api.a.community.usage.report()).toBeNull()
    // and never to anyone signed out
    const anon = await fetch(`${cfg.url}/rest/v1/rpc/usage_report`, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: '{}' })
    expect(anon.ok && (await anon.text()) !== 'null').toBe(false)
    sql(`insert into public.usage_admins (user_id) values ('${uid.a}') on conflict do nothing`)
    expect(await api.a.community.usage.isAdmin()).toBe(true)
    expect(await api.b.community.usage.isAdmin()).toBe(false)
    expect(await api.b.community.usage.report()).toBeNull()
    const report = (await api.a.community.usage.report())!
    expect(report).not.toBeNull()
    expect(report.overview.riders).toBeGreaterThanOrEqual(2)
    expect(report.overview.accounts).toBeGreaterThanOrEqual(report.overview.riders)
    expect(report.screens.some((x) => x.screen === '/you' && x.tab === 'shop')).toBe(true)
    expect(report.events.some((e) => e.name === 'watch.join')).toBe(true)
    // at least this run's Ana (earlier runs' riders may count too)
    expect(report.coaches.find((c) => c.coach === 'barack')?.riders).toBeGreaterThanOrEqual(1)
    // totals only: nothing in it names or points at a rider, however it's read
    const whole = JSON.stringify(report)
    for (const w of who) {
      expect(whole).not.toContain(uid[w])
      expect(whole).not.toContain(emails[w])
      expect(whole).not.toContain(`${{ a: 'Ana', b: 'Bo' }[w]} ${run}`)
    }
    expect(Object.keys(report)).not.toContain('riders')
    // a rider switched off isn't in the totals, only in how many don't count
    const before = report.notCounted
    await api.b.community.usage.set(false)
    const without = (await api.a.community.usage.report())!
    expect(without.notCounted).toBe(before + 1)
    expect(without.overview.riders).toBe(report.overview.riders - 1)
    await api.b.community.usage.set(true)
    // as postgres, no admin: nothing
    expect(sql(`select (public.usage_report())::text`)).toBe('')
    const asAdmin = await fetch(`${cfg.url}/rest/v1/rpc/usage_report`, { method: 'POST', headers: { apikey: cfg.key, Authorization: `Bearer ${token('a')}`, 'Content-Type': 'application/json' }, body: '{}' })
    // and the database's own text, every field of it, not only what this app reads
    const raw = await asAdmin.text()
    expect(raw.length).toBeGreaterThan(100)
    expect(raw).not.toContain('@crankhog.test')
    for (const w of who) {
      expect(raw).not.toContain(uid[w])
      expect(raw).not.toContain(`${{ a: 'Ana', b: 'Bo' }[w]} ${run}`)
    }
    sql(`delete from public.usage_admins where user_id = '${uid.a}'`)
    expect(await api.a.community.usage.report()).toBeNull()
  })

  it('goes with the account', () => {
    sql(`delete from auth.users where id = '${uid.b}'`)
    expect(sql(`select count(*) from public.usage_events where user_id = '${uid.b}'`)).toBe('0')
  })
})
