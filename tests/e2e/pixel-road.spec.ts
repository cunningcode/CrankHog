import { expect, test, type Page } from '@playwright/test'
import { launchApp, openFreeRide, type Launched } from './launch'

// The Pixel Road: the ride panel's 2D view, drawn every frame into a canvas,
// with the metrics floating in boxes over the sky.
let ctx: Launched

test.beforeAll(async () => {
  ctx = await launchApp({ sim: true })
})

/** Shows or hides the main window (the specs' window starts hidden, and the Pixel Road rests while nobody can see it). */
const mainWindow = (what: 'show' | 'hide') =>
  ctx.app.evaluate(({ BrowserWindow }, what) => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('minihud'))![what](), what)

/** How many times the canvas changes over a stretch, sampled every 100 ms. */
async function changesOver(page: Page, ms: number): Promise<number> {
  let last = await canvasHash(page)
  let changes = 0
  for (let t = 0; t < ms; t += 100) {
    await page.waitForTimeout(100)
    const h = await canvasHash(page)
    if (h !== last) changes++
    last = h
  }
  return changes
}
test.afterAll(async () => {
  await ctx?.close()
})

/** A cheap fingerprint of what the canvas shows right now: all of it, or its top `rows` (the sky and the far hills). */
const canvasHash = (page: Page, rows?: number) =>
  page.evaluate((rows) => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid="pixel-road"]')
    const d = c?.getContext('2d')?.getImageData(0, 0, c.width, rows ?? c.height).data
    if (!d) return 0
    let h = 0
    for (let i = 0; i < d.length; i += 97) h = (h * 31 + (d[i] ?? 0)) | 0
    return h
  }, rows)

/** The art's top rows: sky, clouds and the far range, above where any rider can be drawn. */
const SKY_ROWS = 90

/** How many times the sky band changes over a stretch, sampled every 100 ms. */
async function skyChangesOver(page: Page, ms: number): Promise<number> {
  let last = await canvasHash(page, SKY_ROWS)
  let changes = 0
  for (let t = 0; t < ms; t += 100) {
    await page.waitForTimeout(100)
    const h = await canvasHash(page, SKY_ROWS)
    if (h !== last) changes++
    last = h
  }
  return changes
}

test('a free ride on the Pixel Road: the world scrolls, the boxes float, the coach talks in a bubble, and Reduce Motion holds the scene still', async () => {
  const { page } = ctx
  await mainWindow('show')
  await openFreeRide(page)
  // a Flat ride: the Pixel Road's own made-up country
  await page.getByTestId('where-to-select').selectOption('none')
  await page.getByTestId('start-ride').click()

  // every ride opens on 3D: the Pixel Road is behind its tab, and there's no old flat ride-along anywhere
  await page.getByRole('radiogroup', { name: 'Ride view' }).getByRole('radio', { name: 'Pixel road' }).click()
  const road = page.getByTestId('pixel-road-panel')
  await expect(road).toBeVisible()
  await expect(page.getByTestId('ride-along')).toHaveCount(0)
  const canvas = page.getByTestId('pixel-road')
  await expect(canvas).toBeVisible()
  await expect(page.getByTestId('pixel-hud')).toBeVisible()
  await expect(page.getByTestId('pixel-hud-grade')).toBeVisible()
  await expect(page.getByTestId('pixel-place')).toContainText(/Meadow|Mountains|Canyon|Coast|City/)
  // the simulated trainer is pedalling, so the watts box is in a zone and says which
  await expect(page.getByTestId('pixel-hud-power3s')).toHaveAttribute('data-zone', /^Z[1-7]$/, { timeout: 15_000 })

  // the coach's ride-start line comes in a speech bubble over their sprite, not in the cue banner
  const bubble = page.getByTestId('pixel-bubble')
  await expect(bubble).not.toHaveText(/^\s*$/, { timeout: 15_000 })
  await expect(page.getByTestId('cue')).toHaveCount(0)
  // placed on the road by the next frame: inside the panel, and below the metric boxes
  const panel = await canvas.boundingBox()
  const hud = await page.getByTestId('pixel-hud').boundingBox()
  expect(panel && hud).toBeTruthy()
  await expect.poll(async () => (await bubble.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(panel!.x)
  const box = await bubble.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(panel!.x + panel!.width)
  expect(box!.y).toBeGreaterThanOrEqual(hud!.y + hud!.height)

  // it moves
  const a = await canvasHash(page)
  await expect.poll(() => canvasHash(page), { timeout: 5000 }).not.toBe(a)

  // it rests while nobody can see the window, as the ride ticks on, and picks up again when they can
  await mainWindow('hide')
  await page.waitForTimeout(300)
  expect(await changesOver(page, 1500)).toBe(0)
  await mainWindow('show')
  await expect.poll(() => changesOver(page, 500), { timeout: 5000 }).toBeGreaterThan(0)

  // Reduce Motion: a frame at most once a second (counted over a few seconds, so a redraw landing between two
  // samples can't make it flaky), where it changes every frame otherwise; and the scene holds still: the clouds and
  // the far hills stay put while the ride rolls on (one change allowed, for a step in the weather or a sunset)
  expect(await changesOver(page, 2000)).toBeGreaterThan(8)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(300)
  expect(await changesOver(page, 3000)).toBeLessThanOrEqual(4)
  expect(await skyChangesOver(page, 3000)).toBeLessThanOrEqual(1)
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  // the mute button, and folded, only the header stays
  await road.getByTestId('pixel-road-mute').click()
  await expect(road.getByTestId('pixel-road-mute')).toHaveAttribute('aria-pressed', 'true')
  await road.getByTestId('pixel-road-mute').click()
  await road.getByTestId('pixel-road-toggle').click()
  await expect(road).toHaveAttribute('data-mode', 'minimized')
  await expect(page.getByTestId('pixel-road')).toHaveCount(0)
  await road.getByTestId('pixel-road-toggle').click()

  await page.getByTestId('finish-ride').click()
  await page.getByRole('button', { name: 'Discard' }).click()
})
