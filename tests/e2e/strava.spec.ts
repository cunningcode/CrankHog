import { expect, test } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { launchApp, type Launched } from './launch'

// Strava in Settings with CrankHog's own Strava app: one Connect with Strava
// button, the sign-in code swapped on CrankHog's token server (a stand-in
// here, playing the strava-oauth Edge Function), and Disconnect revoking
// there. The browser step is played by main: shell.openExternal follows the
// authorize link straight back to the app's loopback redirect with a code.
let ctx: Launched
let server: Server
const calls: { op: string; apikey: string }[] = []

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      if (req.url !== '/functions/v1/strava-oauth') {
        // the rest of the stand-in cloud: nobody is signed in, so nothing else should matter
        res.statusCode = 404
        res.end('{}')
        return
      }
      const p = JSON.parse(body) as { op: string }
      calls.push({ op: p.op, apikey: String(req.headers.apikey) })
      if (p.op === 'revoke') return res.end('{}')
      res.end(JSON.stringify({ access_token: 'a1', refresh_token: 'r1', expires_at: Math.floor(Date.now() / 1000) + 6 * 3600, athlete: { id: 7, firstname: 'Jess', lastname: 'K' } }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  ctx = await launchApp({ env: { CRANKHOG_CLOUD_URL: url, CRANKHOG_CLOUD_KEY: 'sb_publishable_e2e' } })
})
test.afterAll(async () => {
  await ctx?.close()
  await new Promise<void>((r) => server?.close(() => r()))
})

test('Settings: Connect with Strava goes through CrankHog’s app, with no API app of the rider’s own', async () => {
  const { app, page } = ctx
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      const u = new URL(url)
      if (u.searchParams.get('client_id') !== '283634') throw new Error(`wrong app: ${u.searchParams.get('client_id')}`)
      const back = new URL(u.searchParams.get('redirect_uri')!)
      back.searchParams.set('code', 'e2e-code')
      back.searchParams.set('state', u.searchParams.get('state')!)
      await fetch(back)
    }
  })
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Connections' }).click()
  const connect = page.getByTestId('strava-connect')
  // Strava's own button is an image: its name is the image's alt text
  await expect(connect).toHaveAccessibleName('Connect with Strava')
  await expect(page.getByPlaceholder('123456')).toHaveCount(0) // no API app boxes
  await expect(page.getByTestId('strava-own-app')).toHaveCount(0) // nor the way to them, until Strava turns CrankHog's app away
  await connect.scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('strava-connect.png') })

  await connect.click()
  await expect(page.getByText(/Connected as Jess K\. Rides now upload when you finish/)).toBeVisible()
  await expect(page.getByText(/^Through CrankHog’s Strava app\./)).toBeVisible()
  expect(calls).toEqual([{ op: 'exchange', apikey: 'sb_publishable_e2e' }])
  await page.screenshot({ path: test.info().outputPath('strava-connected.png') })

  // the tokens never reach the page
  const status = await page.evaluate(() => window.crankhog.invoke('strava.status', {}))
  expect(status).toMatchObject({ connected: true, via: 'crankhog', shared: true })
  expect(JSON.stringify(status)).not.toMatch(/a1|r1/)

  await page.getByRole('button', { name: 'Disconnect' }).first().click()
  await expect(connect).toBeVisible()
  expect(calls.map((c) => c.op)).toEqual(['exchange', 'revoke'])
})
