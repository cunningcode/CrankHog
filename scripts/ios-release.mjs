#!/usr/bin/env node
// `npm run ios:release`: the iPhone app's App Store build. It needs CrankHog's
// cloud project, since the iPhone app needs an account (its sign-in fails open
// in a build without one, which would ship with no account at all), so it
// stops unless it has one: CRANKHOG_SUPABASE_URL and CRANKHOG_SUPABASE_KEY, or
// the login keychain's `crankhog-supabase` service (scripts/cloud-config.mjs),
// as `npm run dist:signed` reads it. Then it builds the web app into
// out/ios-web, checks the build carries the project, syncs it into the Xcode
// project and bumps the build number (scripts/ios-version.mjs). The key is
// public by design, but it's never printed.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CLOUD_KEYCHAIN_SERVICE, requireCloudConfig } from './cloud-config.mjs'

const read = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } })
const fail = (msg) => {
  console.error(`\n${msg}\n`)
  process.exit(1)
}

let cloud
try {
  cloud = requireCloudConfig(process.env, (account) => {
    try {
      return read('security', ['find-generic-password', '-s', CLOUD_KEYCHAIN_SERVICE, '-a', account, '-w'])
    } catch {
      return null
    }
  })
} catch (e) {
  fail(e instanceof Error ? e.message : String(e))
}
console.log(`Cloud project from the ${cloud.source}: ${cloud.config.url}.`)

run('npm', ['run', 'build:ios'], { CRANKHOG_SUPABASE_URL: cloud.config.url, CRANKHOG_SUPABASE_KEY: cloud.config.key })

// the page reads the project from the __CRANKHOG_CLOUD__ define (vite.web.config.ts): make sure it's in there
const assets = join('out', 'ios-web', 'assets')
const carries = readdirSync(assets).some((f) => f.endsWith('.js') && readFileSync(join(assets, f), 'utf8').includes(cloud.config.url))
if (!carries) fail('The iPhone build doesn’t carry the cloud project. Check the __CRANKHOG_CLOUD__ define in vite.web.config.ts.')

run('npx', ['cap', 'sync', 'ios'])
run('node', ['scripts/ios-version.mjs', '--bump'])
