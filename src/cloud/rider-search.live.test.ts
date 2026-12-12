// Opt-in checks of finding riders by name (supabase/migrations/*_rider_search.sql)
// against a Supabase stack running on this machine, never the hosted project:
//
//   npx supabase start
//   CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/rider-search.live.test.ts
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

describe.skipIf(!LIVE)('finding riders by name, against a local Supabase', () => {
  let cfg: CloudConfig & { mail: string }
  const run = `s${Date.now().toString(36)}`
  // a word in every name only this run has, so riders from earlier runs never come up
  const tag = `Zq${run}`
  const who = ['a', 'b', 'c', 'd', 'e', 'f'] as const
  type Who = (typeof who)[number]
  const names: Record<Who, string> = { a: `Ana ${tag}`, b: `Bo ${tag}`, c: `Cy ${tag}`, d: `Di ${tag}`, e: `Ed ${tag}`, f: `Flo O'${tag}` }
  // Ana, Bo, Cy and Flo let others find them; Di doesn't; Ed is on an older version, which never says
  const findable: Record<Who, boolean | undefined> = { a: true, b: true, c: true, d: false, e: undefined, f: true }
  const api: Record<Who, CloudApi> = {} as never
  const uid: Record<Who, string> = {} as never
  const search = async (w: Who, q: string) => (await api[w].community.searchRiders(q)).map((r) => r.name)

  beforeAll(async () => {
    cfg = localStack()
    for (const w of who) {
      const a = new CloudApi(cfg, memoryStorage())
      const email = `${w}-${run}@crankhog.test`
      const at = Date.now()
      await a.sendCode(email)
      await a.verifyCode(email, await codeFor(cfg.mail, email, at))
      api[w] = a
      await a.community.saveProfile({ displayName: names[w], photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null, findable: findable[w] })
      uid[w] = (await a.community.profile())!.userId
    }
  }, 90_000)

  it('finds riders who let themselves be found, by the start of any word of their name', async () => {
    expect(await search('a', tag)).toEqual([names.b, names.c, names.f])
    expect(await search('a', `bo ${tag.slice(0, 5).toLowerCase()}`)).toEqual([names.b])
    // a word starts after an apostrophe; a letter mid-word finds nobody
    expect(await search('a', `o'${tag}`)).toEqual([names.f])
    expect(await search('a', tag.slice(1))).toEqual([])
    // nobody findable called "Rider", and too short a search isn't run
    expect(await search('a', 'z')).toEqual([])
    // like and regex characters are matched as themselves
    expect(await search('a', `${tag}%`)).toEqual([])
    expect(await search('a', `${tag}.*`)).toEqual([])
  })

  it('finds a rider who can’t be found by name for those who know them, and lets only them ask', async () => {
    // Di is nobody's to find, nor to ask, until she and Ana share a crew
    expect(await search('a', `di ${tag}`)).toEqual([])
    expect(await api.a.community.askRider(uid.d)).toBe('not_found')
    // Ed's older app never said: he can't be found
    expect(await search('a', `ed ${tag}`)).toEqual([])
    const crew = await api.d.community.createCrew('Search crew')
    await api.a.community.joinCrewByCode((await api.d.community.crewCode(crew))!)
    const [di] = await api.a.community.searchRiders(`di ${tag}`)
    expect(di).toMatchObject({ name: names.d, relation: 'none', sharesCrew: true, friendsInCommon: 0 })
    expect(await api.a.community.askRider(uid.d)).toBe('requested')
    expect((await api.d.community.searchRiders(`ana ${tag}`))[0]).toMatchObject({ relation: 'incoming' })
    expect((await api.a.community.searchRiders(`di ${tag}`))[0]).toMatchObject({ relation: 'outgoing' })
    // Di asking back says yes, and friends come first
    expect(await api.d.community.askRider(uid.a)).toBe('accepted')
    expect((await api.d.community.searchRiders(tag))[0]).toMatchObject({ name: names.a, relation: 'friend' })
    // leaving the crew, Di is still Ana's to find: they're friends
    await api.a.community.leaveCrew(crew)
    expect(await search('a', `di ${tag}`)).toEqual([names.d])
  })

  it('counts friends in common', async () => {
    // Ana and Bo are friends, and Di is Ana's: Di sees one friend in common with Bo
    expect(await api.a.community.askRider(uid.b)).toBe('requested')
    expect(await api.b.community.askRider(uid.a)).toBe('accepted')
    const bo = (await api.d.community.searchRiders(`bo ${tag}`))[0]
    expect(bo).toMatchObject({ name: names.b, relation: 'none', friendsInCommon: 1, sharesCrew: false })
  })

  it('leaves out anyone kept apart, either way, and anyone who turns it off', async () => {
    await api.c.community.block(uid.f)
    expect(await search('f', tag)).not.toContain(names.c)
    expect(await search('c', tag)).not.toContain(names.f)
    expect(await api.f.community.askRider(uid.c)).toBe('not_found')
    expect(await api.c.community.askRider(uid.f)).toBe('blocked')
    // Bo turns it off: gone for Cy (a stranger), still there for Ana (a friend)
    await api.b.community.saveProfile({ displayName: names.b, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null, findable: false })
    expect(await search('c', tag)).not.toContain(names.b)
    expect(await search('a', tag)).toContain(names.b)
    expect(await api.c.community.askRider(uid.b)).toBe('not_found')
    // a profile saved without the switch (an older app) leaves it as it was
    await api.b.community.saveProfile({ displayName: names.b, photo: null, ftpW: 250, weightKg: 75, shareRides: true, status: null, card: null })
    expect(sql(`select findable from public.profiles where user_id = '${uid.b}'`)).toBe('f')
  })

  it('finds nobody for an account with no profile (never in Community), and counts nothing', async () => {
    const g = new CloudApi(cfg, memoryStorage())
    const email = `g-${run}@crankhog.test`
    const at = Date.now()
    await g.sendCode(email)
    await g.verifyCode(email, await codeFor(cfg.mail, email, at))
    expect(await g.community.searchRiders(tag)).toEqual([])
    expect(sql(`select count(*) from public.community_limits l join auth.users u on u.id = l.user_id where u.email = '${email}'`)).toBe('0')
    // once it's in Community, it finds them
    await g.community.saveProfile({ displayName: `Gus ${tag}`, photo: null, ftpW: null, weightKg: null, shareRides: true, status: null, card: null })
    expect(await g.community.searchRiders(`ana ${tag}`)).toHaveLength(1)
  })

  it('counts 300 searches a day, and only searches it runs', async () => {
    sql(`insert into public.community_limits (user_id, what, n) values ('${uid.e}', 'rider_search', 299)`)
    expect(await search('e', 'x')).toEqual([])
    expect(await search('e', tag)).toContain(names.a)
    await expect(api.e.community.searchRiders(tag)).rejects.toThrow(/a lot of searching/)
  })

  it('counts asks with crew-mates’ asks, fifty new requests a day', async () => {
    sql(`insert into public.community_limits (user_id, what, n) values ('${uid.f}', 'friend_ask', 50)`)
    await expect(api.f.community.askRider(uid.a)).rejects.toThrow(/a lot of friend requests/)
  })

  it('keeps the functions from anyone signed out', () => {
    expect(sql(`select has_function_privilege('anon', 'public.search_riders(text)', 'execute')`)).toBe('f')
    expect(sql(`select has_function_privilege('anon', 'public.ask_rider(uuid)', 'execute')`)).toBe('f')
    expect(sql(`select has_function_privilege('authenticated', 'public.search_riders(text)', 'execute')`)).toBe('t')
    expect(sql(`select has_function_privilege('authenticated', 'public.ask_rider(uuid)', 'execute')`)).toBe('t')
  })
})
