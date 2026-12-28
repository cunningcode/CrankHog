import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CATALOG, computeUnlocks, itemById, unlockLabel } from '../wardrobe'
import { buyProblem, owns, readPrices, SHELVES, SHOP, shopItem, shopItemForWardrobe, shopShows } from './shop'

const NOW = Date.UTC(2026, 11, 13)
const DAY = 86_400_000
const migration = readFileSync(new URL('../../../supabase/migrations/20261223010000_hogbucks_shop.sql', import.meta.url), 'utf8')
// prices changed by later migrations, in order: `update public.hogbucks_prices set price = N where item in (…)`
const MIGRATIONS = new URL('../../../supabase/migrations/', import.meta.url)
const repriced = new Map<string, number>()
// Hoggeymon's own, where its folder is here
const GAME_MIGRATIONS = new URL('../../../game/supabase/migrations/', import.meta.url)
const LATER = [MIGRATIONS, GAME_MIGRATIONS].filter((dir) => existsSync(dir))
  .flatMap((dir) => readdirSync(dir).map((n) => ({ n, url: new URL(n, dir) })))
  .filter(({ n }) => n > '20261223010000_hogbucks_shop.sql' && n.endsWith('.sql')).sort((a, b) => (a.n < b.n ? -1 : 1)).map((f) => f.url)
// items added to the shop by later migrations: their `insert into public.hogbucks_prices` rows, in the first one's shape
const added = LATER.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/insert into public\.hogbucks_prices[^;]*;/g)].map((m) => m[0])).join('\n')
for (const f of LATER) {
  for (const m of readFileSync(f, 'utf8').matchAll(/update public\.hogbucks_prices set price = (\d+) where item in \(([^)]*)\)/g)) {
    for (const id of m[2]!.matchAll(/'([a-z0-9-]+)'/g)) repriced.set(id[1]!, Number(m[1]))
  }
}

describe('the shop’s catalogue', () => {
  it('has unique ids the database will take, on known shelves', () => {
    const ids = SHOP.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const i of SHOP) {
      expect(i.id).toMatch(/^[a-z][a-z0-9-]{1,39}$/)
      expect(SHELVES.some((s) => s.id === i.shelf)).toBe(true)
    }
  })

  it('charges what the database charges, and sells only what’s drawn: the migration seeds every item the same', () => {
    const shop = new Set(SHOP.map((i) => i.id))
    const seeded = (sql: string) => [...sql.matchAll(/\('([a-z0-9-]+)', (null|\d+), '([a-z]+)', (null|\d+), (true|false), (true|false)\)/g)]
    // the first migration's rows, and the shop's items later ones add (not the dares' boars or the earned titles)
    const rows = [...seeded(migration), ...seeded(added).filter((m) => shop.has(m[1]!))].map((m) => ({
      id: m[1]!,
      price: repriced.get(m[1]!) ?? (m[2] === 'null' ? null : Number(m[2])),
      kind: m[3]!,
      days: m[4] === 'null' ? undefined : Number(m[4]),
      active: m[5] === 'true',
      secret: m[6] === 'true',
    }))
    expect(rows.map((r) => r.id).sort()).toEqual(SHOP.map((i) => i.id).sort())
    for (const r of rows) {
      const i = shopItem(r.id)!
      // for sale (active) exactly when it's ready; secret exactly when it's behind a secret
      expect([r.id, r.price, r.kind, r.days, r.active, r.secret]).toEqual([i.id, i.price, i.kind, i.days, i.ready, !!i.secret])
    }
  })

  it('follows Ray’s price plan: under 1,000 kept, 1,000 to 10,000 half again, over 10,000 doubled', () => {
    expect(shopItem('kit-googly')!.price).toBe(300)
    expect(shopItem('bike-penny')!.price).toBe(6_000)
    expect(shopItem('bike-gold')!.price).toBe(50_000)
    expect(shopItem('bike-warhog')!.price).toBe(250_000)
    expect(shopItem('statue')!.price).toBe(100_000)
    // the pets and silly shelves, by the plan: 10,000 for a star is half again, 15,000 for the toilet doubled
    expect(['pet-treat', 'pet-tricks', 'pet-hat', 'well', 'star', 'hill', 'toilet', 'billboard'].map((id) => shopItem(id)!.price)).toEqual([50, 800, 300, 25, 15_000, 3_000, 30_000, 500])
    expect(shopItem('billboard')!.days).toBe(7)
    // the joke price stays the joke
    expect(shopItem('body-clav')!.price).toBe(6_767)
    // and the road packs start at 1,000 (Ray, 13 December 2026)
    expect(Math.min(...SHOP.filter((i) => i.shelf === 'road').map((i) => i.price ?? 0))).toBe(1_000)
  })

  it('ties every wearable to a wardrobe item, and every drawn one opens only by buying it, at its price', () => {
    for (const i of SHOP.filter((x) => x.kind === 'wear')) {
      expect(i.wardrobe, i.id).toBeTruthy()
      const w = itemById(i.wardrobe!)
      if (i.ready) expect(w, `${i.id} is ready but ${i.wardrobe} isn't in the wardrobe`).toBeTruthy()
      if (w) expect(w.unlock).toEqual({ kind: 'bought', price: i.price })
    }
    // and nothing in the wardrobe is bought without a shop item behind it
    for (const w of CATALOG.filter((x) => x.unlock.kind === 'bought')) expect(shopItemForWardrobe(w.id), w.id).toBeTruthy()
  })

  it('never sells the minutes ladder, the egg or the secrets', () => {
    for (const w of CATALOG) if (w.unlock.kind === 'minutes' || w.unlock.kind === 'hatch' || w.unlock.kind === 'secret') expect(shopItemForWardrobe(w.id)).toBeUndefined()
  })

  it('keeps Clav to riders who found mog mode, and off the iPhone', () => {
    const clav = shopItem('body-clav')!
    expect(clav.ready).toBe(true)
    expect(shopShows(clav, { phone: false, secrets: [] })).toBe(false)
    expect(shopShows(clav, { phone: false, secrets: ['mog'] })).toBe(true)
    expect(shopShows(clav, { phone: true, secrets: ['mog'] })).toBe(false)
    expect(shopShows({ ...shopItem('kit-googly')!, ready: false }, { phone: false, secrets: [] })).toBe(false)
  })
})

describe('buying', () => {
  const beanie = shopItem('kit-propeller')!
  const treat = shopItem('pet-treat')!
  const gold = shopItem('gold-name')!
  it('says how far there is to go, and never lets buying go below zero', () => {
    expect(buyProblem(beanie, 500, 1_240, [], NOW)).toBeNull()
    expect(buyProblem(beanie, 500, 260, [], NOW)).toBe('240 to go')
    expect(buyProblem(shopItem('bike-penny')!, 6_000, 1_240, [], NOW)).toBe('4,760 to go')
  })
  it('refuses everything while a lost dare has the piggy bank below zero (Ray’s rule), or a deleted workout is owed for', () => {
    expect(buyProblem(treat, 50, -10, [], NOW)).toMatch(/lost a dare/)
    expect(buyProblem(treat, 50, 5_000, [], NOW, 120)).toMatch(/You owe 120/)
    expect(buyProblem(shopItem('burn')!, null, 5_000, [], NOW, 120)).toMatch(/You owe 120/)
  })
  it('won’t sell what’s kept for good twice, but sells more of a use item and more days of a timed one', () => {
    expect(buyProblem(beanie, 500, 5_000, [{ item: 'kit-propeller', uses: 0, until: null }], NOW)).toBe('Already yours.')
    expect(buyProblem(treat, 50, 5_000, [{ item: 'pet-treat', uses: 3, until: null }], NOW)).toBeNull()
    expect(buyProblem(gold, 3_000, 5_000, [{ item: 'gold-name', uses: 0, until: NOW + DAY }], NOW)).toBeNull()
  })
  it('knows what’s still the rider’s', () => {
    expect(owns([{ item: 'pet-treat', uses: 0, until: null }], 'pet-treat', NOW)).toBe(false)
    expect(owns([{ item: 'gold-name', uses: 0, until: NOW - 1 }], 'gold-name', NOW)).toBe(false)
    expect(owns([{ item: 'gold-name', uses: 0, until: NOW + 1 }], 'gold-name', NOW)).toBe(true)
    expect(owns([{ item: 'kit-propeller', uses: 0, until: null }], 'kit-propeller', NOW)).toBe(true)
  })
  it('takes the database’s prices over its own, ignoring nonsense', () => {
    const p = readPrices([{ item: 'kit-googly', price: 350 }, { item: 'nope', price: 1 }, { item: 'bike-bmx', price: -4 }])
    expect(p.get('kit-googly')).toBe(350)
    expect(p.get('bike-bmx')).toBe(3_750)
    expect(p.has('nope')).toBe(false)
  })
})

describe('the wardrobe’s bought unlock', () => {
  it('opens a bought item only when the rider owns it, and says where to get it', () => {
    const bought = CATALOG.find((w) => w.unlock.kind === 'bought')
    expect(unlockLabel({ kind: 'bought', price: 6_000 }, 'metric')).toBe('In the shop for 6,000 Hogbucks')
    if (!bought) return
    const base = { rides: [], achievements: new Set<string>(), journeysFinished: 0, secrets: [] }
    expect(computeUnlocks(base).unlocked.has(bought.id)).toBe(false)
    expect(computeUnlocks({ ...base, bought: new Set([bought.id]) }).unlocked.has(bought.id)).toBe(true)
  })
})
