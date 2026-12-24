// A picture sent in the coach chat, in the built app: a real image goes through the page's own canvas, main and the
// provider to a fake Ollama server, which gets a small JPEG and answers with a workout for the calendar.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { launchApp, type Launched } from './launch'

let ctx: Launched
let server: Server
const got: { content: string; images?: string[] }[] = []
const d = new Date()
d.setDate(d.getDate() + 1)
const tomorrow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const CALL = { tool: 'propose_changes', input: { summary: 'From your picture', actions: [{ type: 'create_workout', date: tomorrow, sport: 'run', name: 'Track 400s', steps: '- 15m Z2 HR\n8x\n- 400mtr 95% Pace\n- 90s rest\n- 10m Z1 HR' }] } }

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c: Buffer) => (body += c.toString()))
    req.on('end', () => {
      if (req.url !== '/api/chat') return void res.end(JSON.stringify({ models: [{ name: 'fake-eyes' }] }))
      got.push((JSON.parse(body) as { messages: { content: string; images?: string[] }[] }).messages.at(-1)!)
      const content = `Eight by 400 on the track.\n\n\`\`\`crankhog-tool\n${JSON.stringify(CALL)}\n\`\`\``
      res.setHeader('content-type', 'application/x-ndjson')
      res.end(`${JSON.stringify({ model: 'fake-eyes', created_at: '', message: { role: 'assistant', content }, done: true, done_reason: 'stop' })}\n`)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  ctx = await launchApp()
  await ctx.page.evaluate((h) => window.crankhog.invoke('ai.configure', { provider: 'ollama', model: 'fake-eyes', ollamaHost: h }), host)
})
test.afterAll(async () => {
  await ctx?.close()
  await new Promise((resolve) => server?.close(resolve))
})

test('a screenshot of a workout becomes a card the rider applies', async () => {
  const { page } = ctx
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Coach', exact: true }).click()
  // a tall phone screenshot, as a PNG
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1200
    c.height = 2600
    const x = c.getContext('2d')!
    x.fillStyle = '#fff'
    x.fillRect(0, 0, c.width, c.height)
    x.fillStyle = '#111'
    x.font = '64px sans-serif'
    ;['Tuesday: track', '15 min easy', '8 x 400 m at 5k pace', '90 s rest', '10 min easy'].forEach((t, i) => x.fillText(t, 80, 300 + i * 130))
    return c.toDataURL('image/png').split(',')[1]!
  })
  await page.getByTestId('chat-photo-input').setInputFiles({ name: 'workout.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByAltText('A picture to send')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('coach-photo-attached.png') })
  await page.getByLabel('Message the coach').fill('Put this on for tomorrow')
  await page.getByRole('button', { name: 'Send' }).click()

  const card = page.getByTestId('coach-changes')
  await expect(card.getByTestId('coach-change-line')).toContainText('Track 400s')
  await expect(page.getByAltText('A picture you sent')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('coach-photo-card.png') })
  expect(got[0]!.content).toBe('Put this on for tomorrow')
  expect(got[0]!.images).toHaveLength(1)
  // a JPEG (whatever went in), its longest side 2,000 px, none of the file's own details
  const size = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const b = await createImageBitmap(new Blob([bytes]))
    return [bytes[0], bytes[1], b.width, b.height]
  }, got[0]!.images![0]!)
  expect(size).toEqual([0xff, 0xd8, 923, 2000])

  await card.getByTestId('coach-change-apply').click()
  await expect(card.getByTestId('coach-change-status')).toHaveText('Applied')
  // it opens large
  await page.getByRole('button', { name: 'Open the picture' }).click()
  await expect(page.getByRole('dialog', { name: 'Your picture' })).toBeVisible()
})
