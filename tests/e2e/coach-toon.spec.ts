import { expect, test, type Page } from '@playwright/test'
import { launchApp, openFreeRide, type Launched } from './launch'

// The Bibi caricature: a bobblehead that swaps photos with each line and rides
// onto the ride screen with his lines.
let ctx: Launched

/** A silent stand-in for the Mac's voice: it reports each word, then finishes. */
const silenceVoice = (page: Page) =>
  page.evaluate(() => {
    speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      const words = u.text.split(/\s+/).length
      let i = 0
      const id = setInterval(() => {
        if (i++ < words) u.onboundary?.({ name: 'word' } as SpeechSynthesisEvent)
        else {
          clearInterval(id)
          u.onend?.({} as SpeechSynthesisEvent)
        }
      }, 120)
    }
    speechSynthesis.cancel = () => undefined
  })

test.beforeAll(async () => {
  ctx = await launchApp({ sim: true })
})
test.afterAll(async () => {
  await ctx?.close()
})

test('Settings: Bibi is a caricature that swaps photos with every sample', async () => {
  const { page } = ctx
  // the specs' window starts hidden, and the caricature stands still while nobody can see it
  await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('minihud'))!.show())
  await silenceVoice(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Coach' }).click()
  await page.getByTestId('coach-pick').click()
  // every photo layer of Bibi's icon in the picker actually loads
  await expect(page.getByTestId('persona-bibi')).toBeVisible()
  const loaded = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('[data-testid="persona-bibi"] img')] as HTMLImageElement[]
    await Promise.all(imgs.map((i) => i.decode()))
    return imgs.map((i) => i.naturalWidth)
  })
  expect(loaded).toEqual([288, 288])
  await page.getByTestId('persona-bibi').click()
  const toon = page.getByRole('img', { name: /Bibi, riding a bike/ })
  await expect(toon).toBeVisible()

  const heads = [await toon.getAttribute('data-head')]
  for (let i = 0; i < 3; i++) {
    await page.getByTestId('coach-preview').click()
    await expect(toon).not.toHaveAttribute('data-head', heads.at(-1)!)
    heads.push(await toon.getAttribute('data-head'))
  }
  expect(new Set(heads).size).toBe(3)
  // it talks: the jaw drops while the line is being said (moved down by a transform, from 0 at rest)
  await page.getByTestId('coach-preview').click()
  await expect
    .poll(
      () =>
        page.evaluate(() => Number(/translate\(0 ([-\d.]+)\)/.exec(document.querySelector('[data-testid="coach-toon"] [data-part="jaw"]')?.getAttribute('transform') ?? '')?.[1] ?? NaN)),
      { timeout: 3000, intervals: [30] },
    )
    .toBeGreaterThan(0.5)
})

test('ride: Bibi says his lines with his talking head over the Pixel Road, and stands still when the Mac asks for less motion', async () => {
  const { page } = ctx
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openFreeRide(page)
  await page.getByTestId('where-to-select').selectOption('none')
  await page.getByTestId('start-ride').click()
  await page.getByRole('radiogroup', { name: 'Ride view' }).getByRole('radio', { name: 'Pixel road' }).click()
  const road = page.getByTestId('pixel-road-panel')
  await expect(road.getByTestId('pixel-road')).toBeVisible()
  // the ride-start line comes within a couple of seconds, in the banner with his caricature: a coach with a
  // talking head says his lines there, not in a speech bubble on the road
  const cue = page.getByTestId('cue')
  await expect(cue.getByRole('img', { name: /Bibi, riding a bike/ })).toBeVisible({ timeout: 15_000 })
  await expect(cue).not.toHaveText(/^\s*$/)
  await expect(page.getByTestId('pixel-bubble')).toHaveCount(0)
  const pose = () =>
    page.evaluate(() => {
      const svg = document.querySelector('[data-testid="cue"] [data-testid="coach-toon"] svg')
      return [svg?.querySelector('[data-part="root"]')?.getAttribute('transform'), svg?.querySelector('[data-part="jaw"]')?.getAttribute('transform')]
    })
  const first = await pose()
  // standing still at rest: the banner's caricature takes the still pose under Reduce Motion
  expect(first).toEqual(['translate(0.00 0.00)', 'translate(0 0.00)'])
  await page.waitForTimeout(400)
  expect(await pose()).toEqual(first)

  // the mute button silences him for the ride, and says so
  await road.getByTestId('pixel-road-mute').click()
  await expect(road.getByTestId('pixel-road-mute')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('cue')).toContainText('Coach muted')
  await page.getByTestId('mute-coach').click()
  await expect(page.getByTestId('mute-coach')).toHaveAttribute('aria-pressed', 'false')

  // folded, the strip keeps the gap and the controls
  await road.getByTestId('pixel-road-toggle').click()
  await expect(road).toHaveAttribute('data-mode', 'minimized')
  await expect(road.getByTestId('ride-along-gap')).toBeVisible()
  await expect(page.getByTestId('pixel-road')).toHaveCount(0)
  await road.getByTestId('pixel-road-toggle').click()
  await page.getByTestId('finish-ride').click()
  await page.getByRole('button', { name: 'Discard' }).click()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
})

test('Settings: The Donald has his own caricature, four photos and a long red tie', async () => {
  const { page } = ctx
  await silenceVoice(page)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Coach' }).click()
  await page.getByTestId('coach-pick').click()
  await page.getByTestId('persona-trump').click()
  const toon = page.getByRole('img', { name: /The Donald, riding a bike/ })
  await expect(toon).toBeVisible()
  await expect(toon.locator('[data-part="tie"]')).toHaveAttribute('fill', '#d7263d')
  const heads = [await toon.getAttribute('data-head')]
  for (let i = 0; i < 4; i++) {
    await page.getByTestId('coach-preview').click()
    await expect(toon).not.toHaveAttribute('data-head', heads.at(-1)!)
    heads.push(await toon.getAttribute('data-head'))
  }
  expect(new Set(heads).size).toBe(4)
  // both layers showing, head and jaw, are his photos (small ones are inlined as data URIs; every photo of the set is
  // drawn, the others hidden, so a new line never waits for one to load)
  const layers = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="coach-toon"] image')]
      .filter((i) => i.getAttribute('visibility') !== 'hidden')
      .map((i) => i.getAttribute('href') ?? '')
      .filter((h) => /trump-.*\.webp$/.test(h) || h.startsWith('data:image/webp')).length,
  )
  expect(layers).toBe(2)
})
