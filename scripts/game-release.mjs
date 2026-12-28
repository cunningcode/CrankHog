// Which Hoggeymon a release has, if any. The game's code is in a private repository; this one only says whether
// releases have it (game-version.json, `ships`) and at which commit, and fetches that commit's game/ folder when it's
// time to build. dist-signed.mjs (the Mac app) and pages.yml (the web app) use it. The iPhone app never has the game.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export const GAME_REPO = 'raytfitzgerald/CrankHog-Hoggeymon'
/** The game's own call to the cloud: in every build with the game, and in none without. */
export const GAME_MARK = 'petBoutsMine'
/** Says a game/ folder was fetched, and which commit it is, so one somebody works in is never replaced. */
const STAMP = '.fetched'

/** What game-version.json says. */
export function pinnedGame(root) {
  const { ships, commit } = JSON.parse(readFileSync(join(root, 'game-version.json'), 'utf8'))
  if (typeof ships !== 'boolean') throw new Error('game-version.json: `ships` has to be true or false.')
  // a whole commit, never a branch: the same release builds the same game tomorrow
  if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) throw new Error('game-version.json: `commit` has to be a full commit id.')
  return { ships, commit }
}

/**
 * Puts the game at `commit` in game/. Signs in as git does on this computer, or with the deploy key in
 * CRANKHOG_GAME_KEY. Nothing it prints names the game's files: the web app's build log is public.
 */
export function fetchGame(root, commit, env = process.env) {
  const to = resolve(root, 'game')
  if (existsSync(to) && !existsSync(join(to, STAMP))) {
    throw new Error('There’s already a game/ folder here that this script didn’t fetch. Release from a clean checkout of the public repository.')
  }
  const work = mkdtempSync(join(tmpdir(), 'crankhog-game-'))
  const key = env.CRANKHOG_GAME_KEY
  const from = env.CRANKHOG_GAME_REPO ?? (key ? `git@github.com:${GAME_REPO}.git` : `https://github.com/${GAME_REPO}.git`)
  // an empty one of its own, so nothing of the private repository is ever in this one's history
  const git = (args, cwd = work) => execFileSync('git', args, { cwd, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 })
  const gitEnv = { ...env, GIT_TERMINAL_PROMPT: '0' }
  if (key) {
    const file = join(work, 'key')
    writeFileSync(file, `${key.trim()}\n`, { mode: 0o600 })
    gitEnv.GIT_SSH_COMMAND = `ssh -i "${file}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`
  }
  try {
    try {
      git(['init', '-q', 'repo'])
      git(['fetch', '-q', '--depth', '1', from, commit], join(work, 'repo'))
    } catch {
      throw new Error(`Couldn’t fetch Hoggeymon ${commit.slice(0, 8)} from its private repository. Check the commit in game-version.json, and that this computer’s GitHub sign-in (or CRANKHOG_GAME_KEY) can read ${GAME_REPO}.`)
    }
    const tar = join(work, 'game.tar')
    git(['archive', '-o', tar, commit, 'game'], join(work, 'repo'))
    rmSync(to, { recursive: true, force: true })
    execFileSync('tar', ['-xf', tar, '-C', resolve(root)])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  if (!existsSync(join(to, 'core.ts'))) throw new Error(`Hoggeymon ${commit.slice(0, 8)} has no game/core.ts: it’s from before the game had a folder of its own.`)
  writeFileSync(join(to, STAMP), `${commit}\n`)
  // git here never offers to commit it. Not in .gitignore, which the game's own repository shares
  const exclude = resolve(root, execFileSync('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: root, encoding: 'utf8' }).trim())
  if (!existsSync(exclude) || !readFileSync(exclude, 'utf8').split('\n').includes('/game/')) appendFileSync(exclude, '\n/game/\n')
}

/** Every script a build made under `dir`, leaving out the folders named, which are other builds'. */
export function filesUnder(dir, leaveOut = []) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (leaveOut.includes(d.name)) return []
    const path = join(dir, d.name)
    return d.isDirectory() ? filesUnder(path) : /\.m?js$/.test(d.name) ? [path] : []
  })
}

/** What's wrong with a finished build: the game in one that shouldn't have it, or not in one that should. */
export function gameProblem(files, ships) {
  const has = files.some((f) => readFileSync(f, 'utf8').includes(GAME_MARK))
  if (has && !ships) return 'This build has Hoggeymon in it, and game-version.json says releases don’t yet. Nothing was signed or published.'
  if (!has && ships) return 'This build should have Hoggeymon in it, and doesn’t. Nothing was signed or published.'
  return null
}
