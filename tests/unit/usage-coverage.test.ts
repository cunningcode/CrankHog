// Keeps the usage stats up with CrankHog: anything new must say what the stats count of it (core/usage/coverage.ts).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COUNTED_SETTINGS, FEATURES, UNCOUNTED_SETTINGS } from '@core/usage/coverage'
import { screenLabel, serviceLabel } from '@core/usage/report'
import { SCREEN_TABS, USAGE_EVENTS } from '@core/usage/usage-events'
import { DEFAULT_SETTINGS } from '@shared/settings'

const ROOT = process.cwd()
const PAGE = join(ROOT, 'src/renderer/src')
/** The app's own page, and Hoggeymon's where its folder is here. */
const PAGES = [PAGE, join(ROOT, 'game/src/renderer')].filter((p) => existsSync(p))
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const dirs = (path: string) => readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)

/** Every setting by its path: `journeys.flatCourse`. */
function leaves(o: object, at = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) => {
    const path = at ? `${at}.${k}` : k
    return v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length > 0 ? leaves(v as object, path) : [path]
  })
}

const source = PAGES.flatMap((page) => readdirSync(page, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => readFileSync(join(page, f), 'utf8')))
  .join('\n')

describe('the usage stats keep up with the app', () => {
  it('say what they count of every feature folder (core/usage/coverage.ts FEATURES)', () => {
    expect(Object.keys(FEATURES).sort()).toEqual([...new Set(PAGES.flatMap((p) => dirs(join(p, 'features'))))].sort())
  })

  it('say of every setting whether they count what riders pick (COUNTED_SETTINGS or UNCOUNTED_SETTINGS)', () => {
    expect([...Object.keys(COUNTED_SETTINGS), ...UNCOUNTED_SETTINGS].sort()).toEqual(leaves(DEFAULT_SETTINGS).sort())
  })

  it('send every event they name', () => {
    const silent = Object.keys(USAGE_EVENTS).filter((name) => !source.includes(`track('${name}'`))
    expect(silent).toEqual([])
  })

  it('name every screen', () => {
    const paths = [...read('src/renderer/src/app/router.tsx').matchAll(/\bpath: '([^']+)'/g)].map((m) => m[1]!)
    expect(paths.length).toBeGreaterThan(20)
    expect(paths.filter((p) => screenLabel(p, null) === p)).toEqual([])
  })

  it('know every tab of Settings and Community', () => {
    const settings = read('src/renderer/src/features/settings/SettingsPage.tsx')
    const ids = [...settings.slice(settings.indexOf('const ALL_TABS')).matchAll(/\bid: '([^']+)'/g)].map((m) => m[1]!)
    expect(ids.length).toBeGreaterThan(8)
    expect(ids.filter((id) => !SCREEN_TABS['/settings']!.includes(id))).toEqual([])
    const community = /const TABS = \[([^\]]+)\]/.exec(read('src/renderer/src/features/community/CommunityPage.tsx'))![1]!
    expect([...community.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...SCREEN_TABS['/community']!])
  })

  it('count every service riders connect to their account (stats.connections), and name it', () => {
    const files = readdirSync(join(ROOT, 'supabase/migrations')).sort()
    const all = files.map((f) => read(`supabase/migrations/${f}`))
    const tables = new Set(all.flatMap((sql) => [...sql.matchAll(/create table (?:if not exists )?public\.(\w+_(?:links|keys))\b/g)].map((m) => m[1]!)))
    // spending twice is refused by key: not something a rider connects
    tables.delete('hogbucks_use_keys')
    expect(tables.size).toBeGreaterThanOrEqual(6)
    const view = all.flatMap((sql) => [...sql.matchAll(/create view stats\.connections [\s\S]*?;\n\n/g)].map((m) => m[0])).at(-1)!
    expect([...tables].filter((t) => !view.includes(`public.${t}`))).toEqual([])
    const services = [...view.matchAll(/\('([a-z-]+)', (?:true|false)\)/g)].map((m) => m[1]!)
    expect(services.length).toBeGreaterThan(8)
    // its id made into a sentence would mean nobody gave it a name
    const unnamed = services.filter((s) => s !== 'claude' && serviceLabel(s) === s[0]!.toUpperCase() + s.slice(1).replace(/-/g, ' '))
    expect(unnamed).toEqual([])
  })
})
