// Releases have Hoggeymon only when game-version.json says so, and then only the version it names (scripts/game-release.mjs).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fetchGame, filesUnder, GAME_MARK, gameProblem, pinnedGame } from '../../scripts/game-release.mjs'

let root: string
let app: string
let priv: string
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
const commitGame = (text: string) => {
  mkdirSync(join(priv, 'game'), { recursive: true })
  writeFileSync(join(priv, 'game/core.ts'), text)
  writeFileSync(join(priv, 'secret.txt'), 'the rest of the private repository')
  git(priv, 'add', '-A')
  git(priv, 'commit', '-qm', text)
  return git(priv, 'rev-parse', 'HEAD')
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'game-release-'))
  app = join(root, 'app')
  priv = join(root, 'private')
  for (const d of [app, priv]) {
    mkdirSync(d)
    git(d, 'init', '-q')
  }
  git(priv, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const fetch = (commit: string) => fetchGame(app, commit, { ...process.env, CRANKHOG_GAME_KEY: undefined, CRANKHOG_GAME_REPO: priv })

describe('the game a release has', () => {
  it('is said by this repository in full: whether it ships, and one whole commit', () => {
    expect(pinnedGame(process.cwd()).commit).toHaveLength(40)
    const say = (v: unknown) => writeFileSync(join(app, 'game-version.json'), JSON.stringify(v))
    say({ ships: true, commit: 'pet-battles' })
    expect(() => pinnedGame(app)).toThrow(/full commit id/)
    say({ commit: 'a'.repeat(40) })
    expect(() => pinnedGame(app)).toThrow(/true or false/)
  })

  it('is the version pinned, not the newest, and only its own folder', () => {
    const first = commitGame('first')
    const second = commitGame('second')
    fetch(first)
    expect(readFileSync(join(app, 'game/core.ts'), 'utf8')).toBe('first')
    expect(existsSync(join(app, 'secret.txt'))).toBe(false)
    // git here never offers to commit it, and none of it is in this repository
    expect(git(app, 'status', '--porcelain')).toBe('')
    expect(git(app, 'count-objects')).toMatch(/^0 objects/)
    fetch(second)
    expect(readFileSync(join(app, 'game/core.ts'), 'utf8')).toBe('second')
  })

  it('never takes the place of a folder somebody works in, and says so when it can’t be fetched', () => {
    commitGame('first')
    expect(() => fetch('0'.repeat(40))).toThrow(/Couldn’t fetch/)
    expect(existsSync(join(app, 'game'))).toBe(false)
    mkdirSync(join(app, 'game'))
    writeFileSync(join(app, 'game/core.ts'), 'mine')
    expect(() => fetch(git(priv, 'rev-parse', 'HEAD'))).toThrow(/already a game/)
    expect(readFileSync(join(app, 'game/core.ts'), 'utf8')).toBe('mine')
  })

  it('stops a build that has it too soon, and one that should and doesn’t', () => {
    mkdirSync(join(app, 'out/web'), { recursive: true })
    writeFileSync(join(app, 'out/main.js'), 'app')
    writeFileSync(join(app, 'out/web/index.js'), GAME_MARK)
    const without = filesUnder(join(app, 'out'), ['web'])
    const withIt = filesUnder(join(app, 'out'))
    expect([without.length, withIt.length]).toEqual([1, 2])
    expect([gameProblem(without, false), gameProblem(withIt, true)]).toEqual([null, null])
    expect(gameProblem(withIt, false)).toMatch(/has Hoggeymon in it/)
    expect(gameProblem(without, true)).toMatch(/should have/)
  })
})
