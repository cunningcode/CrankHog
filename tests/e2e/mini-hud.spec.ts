import { expect, test } from '@playwright/test'
import { launchApp, type Launched } from './launch'

let ctx: Launched

test.beforeAll(async () => {
  ctx = await launchApp({ env: { CRANKHOG_SHOW: '1' } })
})
test.afterAll(async () => {
  await ctx?.close()
})

test('the mini-HUD opens and closes, and CrankHog keeps its window and its Dock icon', async () => {
  const { page, app } = ctx
  const state = () =>
    app.evaluate(({ app: a, BrowserWindow }) => {
      const isHud = (w: Electron.BrowserWindow) => w.webContents.getURL().includes('minihud')
      const all = BrowserWindow.getAllWindows()
      return {
        main: all.find((w) => !isHud(w))?.isVisible() ?? false,
        hud: all.find(isHud)?.isVisible() ?? false,
        // only macOS has a Dock
        dock: a.dock?.isVisible() ?? true,
      }
    })
  await expect.poll(state).toEqual({ main: true, hud: false, dock: true })

  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('tab', { name: 'Remote & mini-HUD' }).click()
  const hud = page.getByRole('switch').first()
  await hud.click()
  await expect(hud).toBeChecked()
  await expect.poll(async () => (await state()).hud).toBe(true)
  // macOS takes a moment to drop an app's Dock icon, so look again once it would have
  await page.waitForTimeout(1500)
  expect(await state()).toEqual({ main: true, hud: true, dock: true })

  await hud.click()
  await expect(hud).not.toBeChecked()
  expect(await state()).toEqual({ main: true, hud: false, dock: true })
})
