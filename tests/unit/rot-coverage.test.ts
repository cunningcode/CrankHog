// Keeps the secret mode up with the app: a tab or part added to CrankHog gets its word in core/rot/lexicon.ts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HR_ZONE_NAMES } from '@core/metrics/hr-zones5'
import { rotLabel } from '@core/rot/lexicon'

const PAGE = join(process.cwd(), 'src/renderer/src')

/** Every `label: '…'` a file gives its tabs. */
function labels(path: string): string[] {
  return [...readFileSync(join(PAGE, path), 'utf8').matchAll(/\blabel: '([^']+)'/g)].map((m) => m[1]!)
}

const missing = (words: readonly string[]) => words.filter((w) => rotLabel(w) === null)

describe('the secret mode keeps up with the app', () => {
  it.each([
    ['the sidebar', 'app/nav.ts', 12],
    ['Settings', 'features/settings/SettingsPage.tsx', 12],
    ['the You page', 'features/you/YouPage.tsx', 3],
  ])('has a word for every tab of %s', (_, path, least) => {
    const words = labels(path)
    expect(words.length).toBeGreaterThanOrEqual(least)
    expect(missing(words)).toEqual([])
  })

  it('has a word for every part of the Locker and the Trough', () => {
    const words = [...readFileSync(join(PAGE, 'features/wardrobe/WardrobePage.tsx'), 'utf8').matchAll(/\bpart: '[a-z]+'(?: as const)?, label: '([^']+)'/g)].map((m) => m[1]!)
    expect(words.length).toBeGreaterThanOrEqual(20)
    expect(missing(words)).toEqual([])
  })

  it('has a word for every heart-rate zone, with its number or without', () => {
    expect(missing(HR_ZONE_NAMES.flatMap((n, i) => [n, `Z${i + 1} ${n}`]))).toEqual([])
  })
})
