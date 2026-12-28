#!/usr/bin/env node
// Builds the release DMG signed with a Developer ID, hardened, notarized and
// stapled, so it opens without the Gatekeeper warning, plus the zip and
// latest-mac.yml the in-app updater installs from. `-- --upload` attaches
// them all to the GitHub release for this version. `npm run dist` stays the
// ad-hoc build that CI and anyone without an Apple Developer account use.
//
// Needs, once per Mac (see README → Releasing a signed build):
// - a "Developer ID Application" certificate in the login keychain;
// - notarytool credentials saved as a keychain profile, `crankhog` by default
//   (override with CRANKHOG_NOTARY_PROFILE);
// - CrankHog's Google app for Calendar sign-in, in the keychain as service
//   `crankhog-google` (see scripts/google-app.mjs). The release stops without
//   it, or riders would each have to make their own Google Cloud project.
// - CrankHog's cloud project, in the keychain as service `crankhog-supabase`
//   (see scripts/cloud-config.mjs). Without it the release builds anyway, with
//   no Account tab and no sync, and says so.
// - once game-version.json says Hoggeymon ships, a GitHub sign-in that can read
//   its private repository: the release fetches the pinned version, and stops
//   without it. Until then a release never has the game, whatever's in game/.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { withFileHash } from './feed-hash.mjs'
import { bundleCarries, KEYCHAIN_SERVICE, resolveGoogleApp } from './google-app.mjs'
import { CLOUD_KEYCHAIN_SERVICE, resolveCloudConfig } from './cloud-config.mjs'
import { fetchGame, filesUnder, gameProblem, pinnedGame } from './game-release.mjs'

const profile = process.env.CRANKHOG_NOTARY_PROFILE ?? 'crankhog'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = `release/${version}`
const app = `${dir}/mac-arm64/CrankHog.app`
const dmg = `${dir}/CrankHog-${version}-arm64.dmg`
const zip = `${dir}/CrankHog-${version}-arm64-mac.zip`
const feed = `${dir}/latest-mac.yml`
const upload = process.argv.includes('--upload')
const tag = `v${version}`

const run = (cmd, args, env) => execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } })
const read = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const fail = (msg) => {
  console.error(`\n${msg}\n`)
  process.exit(1)
}

// The identity electron-builder wants is the certificate name without its
// "Developer ID Application: " prefix, e.g. "Jane Doe (AB12CD34EF)".
const identities = read('security', ['find-identity', '-v', '-p', 'codesigning'])
const match = identities.match(/"Developer ID Application: ([^"]+)"/)
if (!match) fail('No valid "Developer ID Application" certificate in the keychain. See README → Releasing a signed build.')
const identity = match[1]

try {
  read('xcrun', ['notarytool', 'history', '--keychain-profile', profile])
} catch {
  fail(`The notarytool keychain profile "${profile}" is missing or its password no longer works. See README → Releasing a signed build.`)
}

const google = resolveGoogleApp(process.env, (account) => {
  try {
    return read('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', account, '-w'])
  } catch {
    return null
  }
})
if (!google.ok) fail(`CrankHog's Google app (Calendar sign-in) isn't set up on this Mac. ${google.error} See README → Releasing a signed build.`)
const { clientId, clientSecret } = google.app

const cloud = resolveCloudConfig(process.env, (account) => {
  try {
    return read('security', ['find-generic-password', '-s', CLOUD_KEYCHAIN_SERVICE, '-a', account, '-w'])
  } catch {
    return null
  }
})
if (!cloud.ok && !cloud.missing) fail(`CrankHog's cloud project isn't set up right on this Mac. ${cloud.error} See docs/CLOUD.md.`)
const cloudEnv = cloud.ok ? { CRANKHOG_SUPABASE_URL: cloud.config.url, CRANKHOG_SUPABASE_KEY: cloud.config.key } : {}

if (upload) {
  try {
    read('gh', ['release', 'view', tag, '--json', 'tagName'])
  } catch {
    fail(`There's no GitHub release ${tag} to upload to. Push the tag and let CI create it first.`)
  }
}

console.log(`Signing as "Developer ID Application: ${identity}", notarizing with profile "${profile}".`)
console.log(`Google app from the ${google.source}: client …${clientId.replace('.apps.googleusercontent.com', '').slice(-6)}.`)
console.log(cloud.ok ? `Cloud project from the ${cloud.source}: ${cloud.config.url}.\n` : `No cloud project (${cloud.error}) This release has no Account tab and no sync. See docs/CLOUD.md.\n`)

let game
try {
  game = pinnedGame(process.cwd())
  if (game.ships) fetchGame(process.cwd(), game.commit)
} catch (e) {
  fail(e instanceof Error ? e.message : String(e))
}
console.log(game.ships ? `With Hoggeymon ${game.commit.slice(0, 8)}.\n` : 'Without Hoggeymon (game-version.json).\n')
// the pinned game was written against some version of the app: make sure it's still one it fits
if (game.ships) run('npm', ['run', 'typecheck'])

run('npm', ['run', 'build'], { CRANKHOG_GAME: game.ships ? 'on' : 'off', CRANKHOG_GOOGLE_CLIENT_ID: clientId, CRANKHOG_GOOGLE_CLIENT_SECRET: clientSecret, ...cloudEnv })
if (!bundleCarries(readFileSync('out/main/index.js', 'utf8'), clientId)) {
  fail('The build doesn\'t carry the Google app. Check the __CRANKHOG_GOOGLE_APP__ define in electron.vite.config.ts.')
}
const wrong = gameProblem(filesUnder('out', ['web', 'ios-web']), game.ships)
if (wrong) fail(wrong)
run(
  'npx',
  [
    'electron-builder', '--mac', '--publish', 'never',
    `-c.mac.identity=${identity}`,
    '-c.mac.hardenedRuntime=true',
    '-c.mac.gatekeeperAssess=false',
    '-c.mac.entitlements=build/entitlements.mac.plist',
    '-c.mac.entitlementsInherit=build/entitlements.mac.plist',
    '-c.mac.notarize=true',
    '-c.dmg.sign=true',
  ],
  // electron-builder notarizes (and staples) the app with this profile.
  { APPLE_KEYCHAIN_PROFILE: profile, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
)

// Notarize and staple the DMG too, so the download itself passes Gatekeeper,
// offline included.
run('xcrun', ['notarytool', 'submit', dmg, '--keychain-profile', profile, '--wait'])
run('xcrun', ['stapler', 'staple', dmg])

// Check it the way Gatekeeper will.
run('xcrun', ['stapler', 'validate', dmg])
run('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', '-vv', dmg])
run('spctl', ['--assess', '--type', 'execute', '-vv', app])

// The in-app updater installs from the zip, whose app electron-builder
// stapled before zipping. Its feed, latest-mac.yml, carries the zip's hash.
for (const f of [zip, feed]) if (!existsSync(f)) fail(`${f} is missing: the updater needs it. Check the zip target and publish config in electron-builder.yml.`)

// electron-builder hashed the DMG before it was stapled, so put its stapled
// hash and size in the feed (the Mac updater never uses the DMG, but the feed
// should describe the files that are actually uploaded).
try {
  const sha512 = createHash('sha512').update(readFileSync(dmg)).digest('base64')
  writeFileSync(feed, withFileHash(readFileSync(feed, 'utf8'), basename(dmg), sha512, statSync(dmg).size))
} catch (e) {
  fail(`Couldn't put the stapled DMG's hash in ${feed}: ${e instanceof Error ? e.message : e}`)
}

console.log(`\nSigned, notarized and stapled: ${dmg}`)

if (upload) {
  // Replaces CI's ad-hoc DMG and adds the updater's files. The zip's blockmap
  // lets the updater download only what changed.
  const files = [dmg, zip, `${zip}.blockmap`, feed].filter((f) => existsSync(f))
  run('gh', ['release', 'upload', tag, ...files, '--clobber'])
  console.log(`\nUploaded to ${tag}: ${files.map((f) => f.slice(dir.length + 1)).join(', ')}`)
} else {
  console.log(`To publish: npm run dist:signed -- --upload (needs the ${tag} release on GitHub)`)
}
