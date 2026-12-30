import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import FitParser from 'fit-file-parser'
import { launchApp, openFreeRide, type Launched } from './launch'

// Journeys against the simulator at 30× time warp: a free ride dropped at
// the Eiffel Tower moves a dot up a real road, and the FIT file carries it.
let ctx: Launched

test.beforeAll(async () => {
  ctx = await launchApp({ sim: true, warp: 30 })
  await ctx.page.getByRole('link', { name: 'Devices', exact: true }).click()
  await expect(ctx.page.getByTestId('device-trainer-name')).toHaveText('SIM KICKR 0001')
})
test.afterAll(async () => {
  await ctx?.close()
})

test('a free ride dropped at the Eiffel Tower goes somewhere, and the FIT file has the map', async () => {
  const { page } = ctx
  // on by default: a rider who doesn't choose is dropped somewhere famous at random
  await openFreeRide(page)
  await expect(page.getByTestId('where-to-select')).toHaveValue('drop:*')
  await expect(page.getByTestId('where-to')).toContainText('A famous start, picked at random')

  await page.getByTestId('where-to-select').selectOption('drop:eiffel-tower')
  await expect(page.getByTestId('where-to')).toContainText('Versailles')
  await page.getByTestId('start-ride').click()

  const map = page.getByTestId('journey-map')
  await expect(map).toBeVisible()
  await page.getByRole('radiogroup', { name: 'Ride view' }).getByRole('radio', { name: 'Map' }).click()
  await expect(page.getByTestId('journey-name')).toHaveText('Eiffel Tower to Rambouillet')
  await expect(page.getByTestId('journey-dot')).toBeVisible()
  const km = async () => Number((await page.getByTestId('journey-progress').textContent())!.match(/[\d.]+/)![0])
  await expect.poll(km, { timeout: 30_000 }).toBeGreaterThan(1)
  await expect(page.getByTestId('journey-next')).toContainText(/in [\d.]+ km/)
  await map.getByRole('radio', { name: 'Journey' }).click()

  // one panel, three views: the coach's road behind its tab, and back to the map (3D is there with the real map off too)
  const views = () => page.getByRole('radiogroup', { name: 'Ride view' })
  await expect(views().getByRole('radio')).toHaveText(['3D', 'Map', 'Pixel road'])
  await views().getByRole('radio', { name: 'Pixel road' }).click()
  await expect(page.getByTestId('pixel-road')).toBeVisible()
  await expect(map).toBeHidden()
  await views().getByRole('radio', { name: 'Map' }).click()
  await expect(map).toBeVisible()
  await expect(page.getByTestId('pixel-road')).toBeHidden()
  // the drawn map has no full window: with the real map off, neither the button nor F opens it from there
  await expect(page.getByTestId('ride-expand')).toHaveCount(0)
  await page.locator('body').press('f')
  await page.waitForTimeout(300)
  await expect(page.getByTestId('ride-expanded')).toHaveCount(0)

  await page.getByTestId('finish-ride').click()
  await page.getByTestId('confirm-finish').click()
  await expect(page.getByTestId('saved-ride')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('saved-ride')).toContainText('Eiffel Tower to Rambouillet')
  await expect(page.getByTestId('saved-journey')).toContainText(/Eiffel Tower to Rambouillet · [\d.]+ km ridden/)

  const dir = join(ctx.userData, 'Documents', 'CrankHog', 'Rides')
  const file = readdirSync(dir).find((f) => f.includes('Eiffel Tower to Rambouillet') && f.endsWith('.fit'))!
  expect(file).toBeDefined()
  const fit = (await new FitParser({ mode: 'list', force: true }).parseAsync(readFileSync(join(dir, file)))) as unknown as {
    records: { position_lat?: number; position_long?: number; distance?: number }[]
  }
  const gps = fit.records.filter((r) => typeof r.position_lat === 'number')
  expect(gps.length).toBe(fit.records.length)
  // it starts at the tower, and the ride's distance matches its map
  expect(gps[0]!.position_lat).toBeCloseTo(48.858, 2)
  expect(gps[0]!.position_long).toBeCloseTo(2.294, 2)
  expect(fit.records.at(-1)!.distance).toBeGreaterThan(1000)
})

test('a grand journey started on a simulated ride is saved, but the simulator never moves it', async () => {
  const { page } = ctx
  await openFreeRide(page)
  await page.getByTestId('where-to-select').selectOption('start:lejog')
  await expect(page.getByTestId('where-to')).toContainText('Cornwall')
  await page.getByTestId('start-ride').click()
  await expect(page.getByTestId('journey-name')).toHaveText('Land’s End → John o’ Groats')
  await expect.poll(async () => Number((await page.getByTestId('journey-progress').textContent())!.match(/[\d.]+/)![0]), { timeout: 30_000 }).toBeGreaterThan(0.5)
  await page.getByTestId('finish-ride').click()
  await page.getByTestId('confirm-finish').click()
  await expect(page.getByTestId('saved-journey')).toContainText('day 1')
  await expect(page.getByTestId('saved-journey')).toContainText("simulated, so the journey didn't move")

  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Journeys' }).click()
  const row = page.getByTestId('journey-row').filter({ hasText: 'Land’s End → John o’ Groats' })
  await expect(row).toContainText(/0(\.0)? km of 1,?\d{3} km · 0 rides/)
  await expect(row).toContainText('Next ride')
})

/** What the ride and the trainer are doing now, read from the running app. */
const now = (page: Page) =>
  page.evaluate(() => {
    const rt = (window as unknown as { __crankhogTest: { runtime: Record<string, unknown> } }).__crankhogTest.runtime as unknown as {
      controller: { snapshot: { desired: { mode: string; gradePct?: number } } }
      rides: { session: { movingSeconds: number; currentState: string; planTick: { speed?: number; journey?: { gradePct: number; positionM: number; trainerOnRoad?: boolean } } } | null }
      sim: { trainer: { mode: string; gradePct: number }; setBehavior(b: unknown): void }
    }
    const s = rt.rides.session
    return {
      desired: rt.controller.snapshot.desired,
      simTrainer: { mode: rt.sim.trainer.mode, gradePct: rt.sim.trainer.gradePct },
      state: s?.currentState ?? null,
      movingS: s?.movingSeconds ?? 0,
      speed: s?.planTick.speed ?? null,
      journey: s?.planTick.journey ?? null,
    }
  })
const simRider = (page: Page, behavior: unknown) =>
  page.evaluate((b) => {
    ;(window as unknown as { __crankhogTest: { runtime: { sim: { setBehavior(b: unknown): void } } } }).__crankhogTest.runtime.sim.setBehavior(b)
  }, behavior)

test("in Road on Mont Ventoux the trainer gets the road's grade where the dot is, and ↑ drops to Slope from it", async () => {
  const { page } = ctx
  await openFreeRide(page)
  // on a journey a free ride starts in Road
  const modes = page.getByRole('radiogroup', { name: 'Trainer mode' })
  await expect(modes.getByRole('radio', { name: 'Road' })).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('where-to-select').selectOption('drop:ventoux')
  await page.getByTestId('start-ride').click()
  await expect(page.getByTestId('journey-name')).toContainText('Ventoux')

  // up the first ramps: the trainer's grade is the road's under the dot, all the way to the simulated KICKR
  await expect.poll(async () => (await now(page)).journey?.gradePct ?? 0, { timeout: 60_000 }).toBeGreaterThan(4)
  const climbing = await now(page)
  expect(climbing.journey!.trainerOnRoad).toBe(true)
  expect(climbing.desired).toEqual({ mode: 'sim', gradePct: climbing.journey!.gradePct })
  await expect.poll(async () => (await now(page)).simTrainer.mode).toBe('sim')
  await expect.poll(async () => (await now(page)).simTrainer.gradePct, { timeout: 5_000 }).toBeGreaterThan(3.5)
  await expect(page.getByTestId('target-panel')).toContainText('Road gradient')
  await expect(page.getByTestId('target-panel')).toContainText(/Trainer (at|feels) \d/)

  // ↑ drops to Slope at the grade the rider is on, 0.2 % harder, and it stays there while the road goes on
  const before = (await now(page)).desired.gradePct!
  await page.locator('body').press('ArrowUp')
  await expect(modes.getByRole('radio', { name: 'Slope' })).toHaveAttribute('aria-checked', 'true')
  const slope = Number(await page.getByTestId('target-value').textContent())
  expect(Math.abs(slope - (before + 0.2))).toBeLessThanOrEqual(0.2)
  await page.waitForTimeout(1500)
  expect((await now(page)).desired).toEqual({ mode: 'sim', gradePct: slope })
  expect((await now(page)).journey!.trainerOnRoad).toBe(false)
  // and Road takes it back
  await modes.getByRole('radio', { name: 'Road' }).click()
  await expect.poll(async () => (await now(page)).journey?.trainerOnRoad).toBe(true)
  // a ↑ again leaves this ride in Slope to the end; the next free ride still starts in Road (the next test)
  await page.locator('body').press('ArrowUp')
  await expect(modes.getByRole('radio', { name: 'Slope' })).toHaveAttribute('aria-checked', 'true')

  await page.getByTestId('finish-ride').click()
  await page.getByTestId('confirm-finish').click()
  await expect(page.getByTestId('saved-ride')).toBeVisible({ timeout: 15_000 })
})

test("coasting down Table Mountain's descent at 0 W in Road never pauses the ride, and every second is recorded", async () => {
  const { page } = ctx
  await openFreeRide(page)
  // the last ride's ↑ out of Road was for that ride only
  await expect(page.getByRole('radiogroup', { name: 'Trainer mode' }).getByRole('radio', { name: 'Road' })).toHaveAttribute('aria-checked', 'true')
  await page.getByTestId('where-to-select').selectOption('drop:table-mountain')
  await page.getByTestId('start-ride').click()
  await expect(page.getByTestId('ride-state')).toHaveText('Recording', { timeout: 15_000 })
  await expect.poll(async () => (await now(page)).movingS, { timeout: 15_000 }).toBeGreaterThan(20)

  // the rider stops pedalling at the top of the descent: 0 W, 0 rpm from the trainer
  await simRider(page, { kind: 'coast' })
  const start = await now(page)
  expect(start.journey!.gradePct).toBeLessThan(-3)
  // two minutes of the descent (at 30×) without a pedal stroke: still recording, rolling faster than pedalling took it
  await expect.poll(async () => (await now(page)).movingS, { timeout: 30_000 }).toBeGreaterThan(start.movingS + 120)
  const down = await now(page)
  expect(down.state).toBe('riding')
  await expect(page.getByTestId('ride-state')).toHaveText('Recording')
  expect(down.speed!).toBeGreaterThan(12)
  expect(down.desired).toEqual({ mode: 'sim', gradePct: down.journey!.gradePct })
  expect(down.journey!.gradePct).toBeLessThan(-3)

  // at the bottom the road flattens: the dot rolls to a crawl, and only then does the ride pause
  await expect(page.getByTestId('ride-state')).toHaveText('Paused', { timeout: 60_000 })
  const stopped = await now(page)
  expect(stopped.journey!.positionM).toBeGreaterThan(3_500)
  expect(stopped.speed!).toBeLessThan(1)

  await simRider(page, { kind: 'auto' })
  await page.getByTestId('finish-ride').click()
  await page.getByTestId('confirm-finish').click()
  await expect(page.getByTestId('saved-ride')).toBeVisible({ timeout: 15_000 })

  // the FIT file has the coast: a second for every moving second, at 0 W and down the hill
  const dir = join(ctx.userData, 'Documents', 'CrankHog', 'Rides')
  const file = readdirSync(dir).find((f) => f.includes('Table Mountain') && f.endsWith('.fit'))!
  const fit = (await new FitParser({ mode: 'list', force: true }).parseAsync(readFileSync(join(dir, file)))) as unknown as {
    records: { power?: number; enhanced_speed?: number; grade?: number }[]
  }
  const coast = fit.records.filter((r) => r.power === 0 && (r.enhanced_speed ?? 0) > 10 && (r.grade ?? 0) < -3)
  expect(coast.length).toBeGreaterThan(120)
})

test('the page hears when its window is out of sight, so the 3D view can rest while the ride ticks on', async () => {
  const { app, page } = ctx
  const win = (what: 'show' | 'minimize' | 'restore' | 'hide') =>
    app.evaluate(({ BrowserWindow }, what) => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('minihud'))![what](), what)
  // background throttling is off, so the page itself always counts as visible: main has to say. What it says:
  await app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('minihud'))!.webContents
    const g = globalThis as unknown as { __shownSent: boolean[] }
    g.__shownSent = []
    const send = wc.send.bind(wc)
    wc.send = (channel: string, ...args: unknown[]) => {
      if (channel === 'window.shown') g.__shownSent.push((args[0] as { shown: boolean }).shown)
      send(channel, ...args)
    }
  })
  const sent = () => app.evaluate(() => (globalThis as unknown as { __shownSent: boolean[] }).__shownSent)

  // a page that loads while nobody can see it (the specs' window starts hidden), or reloads after a crash, is told so
  // at once, not on the next change
  await page.reload()
  await expect.poll(sent).toEqual([false])
  // and what the page hears from then on
  await page.evaluate(() => {
    const w = window as unknown as { __shown: boolean[]; crankhog: { on(e: 'window.shown', l: (p: { shown: boolean }) => void): void } }
    w.__shown = []
    w.crankhog.on('window.shown', (p) => w.__shown.push(p.shown))
  })
  const heard = () => page.evaluate(() => (window as unknown as { __shown: boolean[] }).__shown)
  await win('show')
  await expect.poll(sent).toEqual([false, true])
  await expect.poll(heard).toEqual([true])

  // minimizing and hiding need a window manager, which Linux CI's xvfb hasn't got (there the view just keeps drawing)
  if (process.platform === 'darwin') {
    await win('minimize')
    await expect.poll(heard).toEqual([true, false])
    await win('restore')
    await expect.poll(heard).toEqual([true, false, true])
    await win('hide')
    await expect.poll(heard).toEqual([true, false, true, false])
    // minimizing hides the window too: each change is told once
    expect(await sent()).toEqual([false, true, false, true, false])
    // all the while the page itself thought it was in plain sight
    expect(await page.evaluate(() => document.visibilityState)).toBe('visible')
  } else await win('hide')
})
