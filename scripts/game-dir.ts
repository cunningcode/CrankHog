// Where `@game/…` comes from: Hoggeymon itself when its folder is here (`game/`, which lives in a private repository
// and never in the public one), else the stand-ins that say it's coming soon (`src/game-absent/`). TypeScript makes the
// same choice by itself, from the two paths `@game/*` has in tsconfig.base.json.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export function gameDir(root: string, wanted: string | undefined = process.env.CRANKHOG_GAME): string {
  const here = resolve(root, 'game')
  const absent = resolve(root, 'src/game-absent')
  if (wanted === 'off') return absent
  const found = existsSync(resolve(here, 'core.ts'))
  // a release that means to have the game never goes out without it
  if (wanted === 'on' && !found) throw new Error('CRANKHOG_GAME=on, but Hoggeymon isn’t in game/.')
  return found ? here : absent
}
