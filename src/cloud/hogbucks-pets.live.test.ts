// Opt-in checks of pets that grow with treats (supabase/migrations/*_hogbucks_pet_growth.sql, src/cloud/hogbucks.ts)
// against a Supabase stack running on this machine, never the hosted project: a treat spent or bought once per tap and
// refused at 50 before anything's spent, a key used for anything else never taken as a treat already given, the diet,
// the counts with the piggy bank, a watcher's toss under the sends' guards, and who may touch what.
//
//   npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
//   npx supabase@3.4.0 db reset
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run --no-file-parallelism src/cloud/hogbucks-pets.live.test.ts
//
// The checks run in order and build on each other (the dog's two treats, the crab at 49…): run the whole file, never
// one test on its own with -t.
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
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

describe.skipIf(!LIVE)('pets that grow with treats, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `p${Date.now().toString(36)}`
  const who = ['rider', 'watcher', 'blocked', 'stranger', 'poor', 'gone'] as const
  type Who = (typeof who)[number]
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  let n = 0
  const key = (s: string) => `key-${run}-${s}-${++n}`
  const hb = (w: Who) => api[w].community.hogbucks
  const balance = async (w: Who) => (await hb(w).me(false))!.balance
  const treats = (w: Who) => Number(sql(`select coalesce((select uses from public.hogbucks_owned where user_id = '${uid[w]}' and item = 'pet-treat'), 0)`))
  const fed = (w: Who, pet: string) => Number(sql(`select public.hogbucks_pet_count('${uid[w]}', '${pet}')`))
  const setFed = (w: Who, pet: string, n: number) =>
    sql(`insert into public.hogbucks_pet_fed (user_id, pet, fed) values ('${uid[w]}', '${pet}', ${n}) on conflict (user_id, pet) do update set fed = excluded.fed`)
  const buys = (w: Who) => Number(sql(`select count(*) from public.hogbucks_ledger where user_id = '${uid[w]}' and kind = 'buy' and detail ->> 'item' = 'pet-treat'`))
  const wearing = (w: Who, pet: string | null) =>
    sql(`update public.profiles set avatar = '${JSON.stringify({ v: 1, outfit: pet ? { pet } : {}, sex: 'male', skin: 'peach', hair: 'dark-brown' })}'::jsonb where user_id = '${uid[w]}'`)
  // the watcher's sends are two seconds apart at least
  const pace = () => sql(`update public.hogbucks_ledger set at = at - interval '5 seconds' where user_id = '${uid.watcher}' and kind = 'send'`)

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: w, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
      uid[w] = (await a.community.profile())!.userId
      await a.community.hogbucks.me(false)
    }
    for (const w of ['watcher', 'blocked'] as const) {
      await api.rider.community.addFriend(`${w}-${run}@crankhog.test`)
      await api[w].community.answerFriend(uid.rider, true)
    }
    for (const w of ['rider', 'watcher', 'blocked', 'stranger', 'gone'] as const)
      sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail) values ('${uid[w]}', 'adjust', 100000, 'adjust:${run}:${w}', '{}'::jsonb)`)
    wearing('rider', 'pet.goose')
    await api.rider.watch.setRoom(true, true)
    await hb('rider').watchMode('anytime')
    await hb('rider').watchTreats()
    await api.rider.community.setRiding(true)
    for (const w of ['watcher', 'blocked'] as const) await api[w].watch.join(uid.rider)
  }, 120_000)

  it('refuses a treat signed out, with a bad key, or for no pet this app knows', async () => {
    const out = new CloudApi(cfg, memoryStorage())
    await expect(out.community.hogbucks.feedPet('dog', key('out'))).rejects.toThrow()
    await expect(hb('rider').feedPet('dog', 'x')).rejects.toThrow(/Not a treat/)
    await expect(hb('rider').feedPet('robot', key('robot'))).rejects.toThrow(/isn.t a pet/)
    expect(fed('rider', 'dog')).toBe(0)
  })

  it('spends a treat in hand without buying, else buys one at the list price, once per tap', async () => {
    await hb('rider').buy('pet-treat', key('stock'))
    const [b0, t0, n0] = [await balance('rider'), treats('rider'), buys('rider')]
    expect(t0).toBe(1)
    expect((await hb('rider').feedPet('dog', key('inhand'))).fed).toBe(1)
    expect([await balance('rider'), treats('rider'), buys('rider')]).toEqual([b0, 0, n0])
    const k = key('bought')
    expect((await hb('rider').feedPet('dog', k)).fed).toBe(2)
    expect([await balance('rider'), treats('rider'), buys('rider')]).toEqual([b0 - 50, 0, n0 + 1])
    // the same tap again: said again, nothing more spent
    expect(await hb('rider').feedPet('dog', k)).toEqual({ pet: 'dog', fed: 2, again: true })
    expect([await balance('rider'), buys('rider')]).toEqual([b0 - 50, n0 + 1])
  })

  it('never takes a key used for anything else as a treat already given (a diet, the well)', async () => {
    const d = key('diet')
    await hb('rider').dietPet('dog', d)
    expect(fed('rider', 'dog')).toBe(1)
    const w = key('well')
    await hb('rider').buy('well', key('wellbuy'))
    expect(await hb('rider').use('well', w)).toBe(true)
    const b0 = await balance('rider')
    for (let i = 0; i < 3; i++) await expect(hb('rider').feedPet('dog', d)).rejects.toThrow(/Not a treat/)
    await expect(hb('rider').feedPet('dog', w)).rejects.toThrow(/Not a treat/)
    expect(fed('rider', 'dog')).toBe(1)
    expect(await balance('rider')).toBe(b0)
    // and a treat's key isn't a diet's
    const f = key('feedthen')
    await hb('rider').feedPet('dog', f)
    await expect(hb('rider').dietPet('dog', f)).rejects.toThrow(/Not a diet/)
    expect(fed('rider', 'dog')).toBe(2)
  })

  it('refuses a full pet before anything is bought or spent, with a treat in hand or not', async () => {
    setFed('rider', 'crab', 50)
    const [b0, n0] = [await balance('rider'), buys('rider')]
    await expect(hb('rider').feedPet('crab', key('full'))).rejects.toThrow(/Can.t eat another bite/)
    expect([await balance('rider'), buys('rider'), treats('rider')]).toEqual([b0, n0, 0])
    await hb('rider').buy('pet-treat', key('stock2'))
    await expect(hb('rider').feedPet('crab', key('full2'))).rejects.toThrow(/Can.t eat another bite/)
    expect(treats('rider')).toBe(1)
    expect(fed('rider', 'crab')).toBe(50)
  })

  it('ends two treats at once at 49 on one 50 and one spend', async () => {
    setFed('rider', 'pigeon', 49)
    const t0 = treats('rider')
    const b0 = await balance('rider')
    const both = await Promise.allSettled([hb('rider').feedPet('pigeon', key('race1')), hb('rider').feedPet('pigeon', key('race2'))])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(String((both.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/Can.t eat another bite/)
    expect(fed('rider', 'pigeon')).toBe(50)
    // the one treat in hand went; nothing more was bought
    expect([treats('rider'), await balance('rider')]).toEqual([t0 - 1, b0])
  })

  it('ends two treats at once at 49 with none in hand on one 50 and one buy', async () => {
    expect(treats('rider')).toBe(0)
    setFed('rider', 'ghost', 49)
    const [b0, n0] = [await balance('rider'), buys('rider')]
    const both = await Promise.allSettled([hb('rider').feedPet('ghost', key('buyrace1')), hb('rider').feedPet('ghost', key('buyrace2'))])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(String((both.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/Can.t eat another bite/)
    expect([fed('rider', 'ghost'), buys('rider'), await balance('rider'), treats('rider')]).toEqual([50, n0 + 1, b0 - 50, 0])
  })

  it('leaves the count alone when buying the treat is refused, and keeps each pet’s own', async () => {
    await expect(hb('poor').feedPet('dog', key('poor'))).rejects.toThrow(/to go/)
    expect(fed('poor', 'dog')).toBe(0)
    expect([fed('rider', 'dog'), fed('rider', 'crab'), fed('rider', 'pigeon'), fed('rider', 'ghost'), fed('rider', 'goose')]).toEqual([2, 50, 50, 50, 0])
  })

  it('puts a pet on a diet once per tap, never below 0, with nothing given back', async () => {
    const [b0, t0] = [await balance('rider'), treats('rider')]
    const k = key('d0')
    expect((await hb('rider').dietPet('shark', k)).fed).toBe(0)
    // nothing to lose: no key kept
    expect(sql(`select count(*) from public.hogbucks_use_keys where user_id = '${uid.rider}' and key = '${k}'`)).toBe('0')
    const k2 = key('d50')
    expect((await hb('rider').dietPet('crab', k2)).fed).toBe(49)
    expect(await hb('rider').dietPet('crab', k2)).toEqual({ pet: 'crab', fed: 49, again: true })
    expect([await balance('rider'), treats('rider')]).toEqual([b0, t0])
  })

  it('sends the counts with the piggy bank, only the pets with some', async () => {
    expect((await hb('rider').me(false))!.petFed).toEqual({ dog: 2, crab: 49, pigeon: 50, ghost: 50 })
    const poor = (await hb('poor').me(false))!
    expect(poor.petFed).toEqual({})
    expect(poor.balance).toBe(0)
  })

  it('lets only a guest of the room toss the rider’s pet a treat, never the rider or anyone blocked', async () => {
    await expect(hb('stranger').tossTreat(uid.rider, 50, key('s'))).rejects.toThrow(/not watching/)
    await expect(hb('rider').tossTreat(uid.rider, 50, key('self'))).rejects.toThrow(/not watching/)
    await api.rider.community.block(uid.blocked)
    await expect(hb('blocked').tossTreat(uid.rider, 50, key('b'))).rejects.toThrow(/not watching/)
  })

  it('refuses a toss with Dares off, the rider not riding, on an app that hasn’t said it plays them, or for no pet', async () => {
    await hb('rider').watchMode('off')
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('off'))).rejects.toThrow(/turned gifts and pranks off/)
    await hb('rider').watchMode('anytime')
    sql(`update public.profiles set riding_at = now() - interval '1 hour' where user_id = '${uid.rider}'`)
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('notriding'))).rejects.toThrow(/not riding/)
    await api.rider.community.setRiding(true)
    // a new room forgets the rider's app plays them, until it says so again
    await api.rider.watch.setRoom(true, true)
    await hb('rider').watchMode('anytime')
    await api.watcher.watch.join(uid.rider)
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('rekey'))).rejects.toThrow(/can.t catch treats/)
    await hb('rider').watchTreats()
    wearing('rider', null)
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('nopet'))).rejects.toThrow(/don.t have a pet/)
    wearing('rider', 'pet.none')
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('none'))).rejects.toThrow(/don.t have a pet/)
    // a pet this version doesn't know, or anything else on the card, is no pet
    wearing('rider', 'pet.robot')
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('robot'))).rejects.toThrow(/don.t have a pet/)
    wearing('rider', 'pet.pigeon')
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('full'))).rejects.toThrow(/can.t eat another bite/)
    wearing('rider', 'pet.goose')
  })

  it('refuses a toss at another price, too fast, owed or below zero', async () => {
    await expect(hb('watcher').tossTreat(uid.rider, 40, key('price'))).rejects.toThrow(/costs 50 now/)
    await hb('watcher').tossTreat(uid.rider, 50, key('first'))
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('fast'))).rejects.toThrow(/Slow down/)
    pace()
    // 300 sends a day, tosses and the tray's sends together
    sql(
      `insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail, at) select '${uid.watcher}', 'send', 0, 'send:cap-${run}-' || i, '{"item":"prank-cowbell"}'::jsonb, now() - interval '1 hour' from generate_series(1, 299) i`,
    )
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('cap'))).rejects.toThrow(/a lot of sending/)
    sql(`delete from public.hogbucks_ledger where user_id = '${uid.watcher}' and ref like 'send:cap-${run}-%'`)
    sql(`update public.hogbucks_wallets set owed = 10 where user_id = '${uid.watcher}'`)
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('owed'))).rejects.toThrow(/You owe 10/)
    sql(`update public.hogbucks_wallets set owed = 0 where user_id = '${uid.watcher}'`)
    const b = await balance('watcher')
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail) values ('${uid.watcher}', 'adjust', ${-(b + 5)}, 'adjust:${run}:sink', '{}'::jsonb)`)
    await expect(hb('watcher').tossTreat(uid.rider, 50, key('below'))).rejects.toThrow(/lost a dare/)
    sql(`insert into public.hogbucks_ledger (user_id, kind, amount, ref, detail) values ('${uid.watcher}', 'adjust', ${b + 5}, 'adjust:${run}:back', '{}'::jsonb)`)
    expect(fed('rider', 'goose')).toBe(1)
  })

  it('charges the watcher, feeds the rider’s pet without paying them, tells the stands, and says a retried tap again', async () => {
    pace()
    const [w0, r0, g0] = [await balance('watcher'), await balance('rider'), fed('rider', 'goose')]
    const k = key('toss')
    const t = await hb('watcher').tossTreat(uid.rider, 50, k)
    expect(t).toMatchObject({ pet: 'goose', fed: g0 + 1, amount: 50 })
    expect([await balance('watcher'), await balance('rider'), fed('rider', 'goose')]).toEqual([w0 - 50, r0, g0 + 1])
    expect(sql(`select count(*) from realtime.messages where event = 'treat' and topic like 'watch:${uid.rider}:%:stands' and payload ->> 'id' = '${t.id}'`)).toBe('1')
    // a retried tap: said again, with the count the toss left, even once the watcher's out of the room (re-keyed behind
    // them) and the ride's over, and nothing more charged
    setFed('rider', 'goose', 9)
    await api.rider.watch.setRoom(true, true)
    await api.rider.community.setRiding(false)
    expect(await hb('watcher').tossTreat(uid.rider, 50, k)).toMatchObject({ id: t.id, pet: 'goose', fed: g0 + 1, again: true })
    expect(await balance('watcher')).toBe(w0 - 50)
    setFed('rider', 'goose', g0 + 1)
    // back in the room
    await hb('rider').watchMode('anytime')
    await hb('rider').watchTreats()
    await api.rider.community.setRiding(true)
    await api.watcher.watch.join(uid.rider)
    // a prank's key is no toss
    pace()
    const g = key('prankkey')
    await hb('watcher').send(uid.rider, 'prank-cowbell', 5, g)
    pace()
    await expect(hb('watcher').tossTreat(uid.rider, 50, g)).rejects.toThrow(/Not a treat/)
    expect(fed('rider', 'goose')).toBe(g0 + 1)
  })

  it('ends a toss racing the rider’s own treat at 49 on one 50, charged once', async () => {
    pace()
    setFed('rider', 'goose', 49)
    const [w0, r0, n0, t0] = [await balance('watcher'), await balance('rider'), buys('rider'), treats('rider')]
    const [toss, feed] = await Promise.allSettled([hb('watcher').tossTreat(uid.rider, 50, key('race-toss')), hb('rider').feedPet('goose', key('race-feed'))])
    expect([toss, feed].filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(String(([toss, feed].find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/an.t eat another bite/)
    expect(fed('rider', 'goose')).toBe(50)
    if (toss.status === 'fulfilled') expect([await balance('watcher'), await balance('rider'), buys('rider'), treats('rider')]).toEqual([w0 - 50, r0, n0, t0])
    else expect([await balance('watcher'), await balance('rider'), buys('rider')]).toEqual([w0, r0 - 50, n0 + 1])
  })

  it('lets no app read or write the counts, call the helpers, or set the room’s treats itself', () => {
    for (const f of ['hogbucks_feed_pet(text, text)', 'hogbucks_diet_pet(text, text)', 'hogbucks_toss_treat(uuid, integer, text)', 'hogbucks_watch_treats()', 'hogbucks_pet_count(uuid, text)', 'hogbucks_pet_ok(text)'])
      expect(sql(`select has_function_privilege('anon', 'public.${f}', 'execute')`), f).toBe('f')
    for (const f of ['hogbucks_pet_count(uuid, text)', 'hogbucks_pet_ok(text)', 'hogbucks_tossed(uuid, public.hogbucks_ledger)'])
      expect(sql(`select has_function_privilege('authenticated', 'public.${f}', 'execute')`), f).toBe('f')
    for (const p of ['select', 'insert', 'update', 'delete']) expect(sql(`select has_table_privilege('authenticated', 'public.hogbucks_pet_fed', '${p}')`), p).toBe('f')
    expect(sql(`select has_column_privilege('authenticated', 'public.profiles', 'watch_treats', 'update')`)).toBe('f')
  })

  it('drops a rider’s counts with their account', () => {
    setFed('gone', 'dog', 7)
    sql(`delete from auth.users where id = '${uid.gone}'`)
    expect(sql(`select count(*) from public.hogbucks_pet_fed where user_id = '${uid.gone}'`)).toBe('0')
  })
})
