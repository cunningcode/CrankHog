#!/usr/bin/env node
// `npm run game:fetch`: puts Hoggeymon in game/ at the version in game-version.json, for whoever can read its private
// repository. `--if-ships` does so only once releases have it. `--ships` just says whether they do, by its exit code.
import { appendFileSync } from 'node:fs'
import { fetchGame, pinnedGame } from './game-release.mjs'

const only = process.argv.includes('--if-ships')
try {
  const { ships, commit } = pinnedGame(process.cwd())
  if (process.argv.includes('--ships')) process.exit(ships ? 0 : 1)
  if (only && !ships) {
    console.log('Releases don’t have Hoggeymon yet.')
  } else {
    fetchGame(process.cwd(), commit)
    console.log(`Hoggeymon ${commit.slice(0, 8)} is in game/.`)
  }
  // the build after this in the same workflow never goes out without it, or with it too soon
  if (only && process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `CRANKHOG_GAME=${ships ? 'on' : 'off'}\n`)
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exit(2)
}
