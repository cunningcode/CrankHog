import { expect, test, type Page } from '@playwright/test'
import { launchApp, openFreeRide, type Launched } from './launch'

// 3D on the rides that aren't on the real map: over country made up on the device, with nothing downloaded.
let ctx: Launched
const outside: string[] = []

test.beforeAll(async () => {
  ctx = await launchApp({ sim: true, webgl: true })
  ctx.page.on('request', (r) => {
    if (/^(https?|wss?):/.test(r.url())) outside.push(r.url())
  })
  // the 3D view rests while its window is out of sight, as test windows are
  await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('minihud'))!.show())
  await ctx.page.getByRole('link', { name: 'Devices', exact: true }).click()
  await expect(ctx.page.getByTestId('device-trainer-name')).toHaveText('SIM KICKR 0001')
})
test.afterAll(async () => {
  await ctx?.close()
})

/** The 3D view in `where` has drawn: its canvas is there and the cover over it has gone. */
async function drawn(page: Page, where: string) {
  const view = page.getByTestId(where)
  await expect(view.locator('canvas').first()).toBeVisible()
  await expect(view.getByText(/Getting the 3D view ready|The 3D view is taking a while/)).toHaveCount(0, { timeout: 45_000 })
}

// a flat course is nowhere on a map, so it has no Map tab; a famous road has its drawn one
for (const { name, where, tabs } of [
  { name: 'a Flat ride', where: 'none', tabs: ['3D', 'Pixel road'] },
  { name: 'a famous road with Real map off', where: 'drop:eiffel-tower', tabs: ['3D', 'Map', 'Pixel road'] },
]) {
  test(`${name} has 3D, in the panel and the full window, and downloads nothing`, async () => {
    const { page } = ctx
    outside.length = 0
    await openFreeRide(page)
    await page.getByTestId('where-to-select').selectOption(where)
    await page.getByTestId('start-ride').click()
    const views = page.getByRole('radiogroup', { name: 'Ride view' }).getByRole('radio')
    await expect(views).toHaveText(tabs)
    // these rides start where they did before they had 3D; picking it once keeps it
    await views.first().click()
    await expect(views.first()).toBeChecked()
    await page.waitForTimeout(2000) // the cover says nothing for its first moment
    await drawn(page, 'journey-map')
    await page.getByTestId('ride-expand').click()
    await page.waitForTimeout(2000)
    await drawn(page, 'ride-expanded')
    await page.locator('body').press('Escape')
    await expect(page.getByTestId('ride-expanded')).toHaveCount(0)
    expect(outside).toEqual([])
    await page.getByTestId('finish-ride').click()
    await page.getByRole('button', { name: 'Discard' }).click()
  })
}
