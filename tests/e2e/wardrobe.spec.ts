import { expect, test, type Page } from '@playwright/test'
import { launchApp, openFreeRide, type Launched } from './launch'

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp({ sim: true })
})

/** Shows the main window: the specs' window starts hidden, and the Pixel Road rests while nobody can see it. */
const showWindow = () => ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('minihud'))!.show())
test.afterAll(async () => {
  await ctx?.close()
})

/** Three real rides of an hour and 30 km, and an FTP test: enough for the first colours and the leather hairnet. */
async function seed(page: Page) {
  await page.evaluate(async () => {
    const DAY = 86_400_000
    // at midday, so neither the early-bird nor the night-owl jersey opens with them, whatever time the test runs
    const noon = new Date(Date.now() - 10 * DAY)
    noon.setHours(12, 0, 0, 0)
    const at = noon.getTime()
    const ride = (id: string, kind: string, startedAt: number) => ({
      id, name: id, kind, simulated: false, startedAt, endedAt: startedAt + 3_600_000, movingS: 3600, elapsedS: 3600, distanceM: 30_000, elevationGainM: 200,
      kj: 600, tss: 60, intensityFactor: 0.75, np: 190, avgPower: 180, mmp: [], laps: [], powerZonesS: [], hrZonesS: [], athlete: { ftpW: 250, weightKg: 72 }, createdAt: startedAt, updatedAt: startedAt,
    })
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('freegaz')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['rides'], 'readwrite')
      for (const [i, kind] of ['free', 'free', 'workout', 'ftp-test'].entries()) tx.objectStore('rides').put(ride(`wardrobe-${i}`, kind, at + i * DAY))
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })
  // the wardrobe reads the rides when the app starts
  await page.reload()
}

/** How many pixels on the Pixel Road's canvas are exactly this colour. */
const pixelsOf = (page: Page, rgb: [number, number, number]) =>
  page.getByTestId('pixel-road').evaluate((c, [r, g, b]) => {
    const cv = c as HTMLCanvasElement
    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] === r && d[i + 1] === g && d[i + 2] === b) n++
    return n
  }, rgb)

test('rides open the wardrobe, the rider dresses, SPQR brings out the Roman set, and the Pixel Road wears it', async () => {
  const { page } = ctx
  await seed(page)
  // four rides opened fifteen items (the first colours, the hairnet, two pairs of shades, the jeans, and the minutes
  // ladder's first five: dust puffs, bar streamers, a moustache, a party hat, a card in the spokes), counted on the
  // rider's name at the foot of the sidebar until they're seen; it opens the You page, the Locker a tab of it
  const you = page.getByTestId('account-button')
  await expect(you.getByLabel('15 new')).toBeVisible()
  await you.click()
  await page.getByRole('radio', { name: /^Locker/ }).click()
  await expect(page.getByTestId('wardrobe-page')).toBeVisible()
  // a part with new items has a dot until the rider has looked at it (the parts sit round the rider, as buttons)
  // the whole name, so Bike is never a tile with Bike in its name
  const tab = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}( \\(new\\))?$`) })
  await expect(tab('Pants')).toHaveAccessibleName(/^Pants \(new\)$/)
  await expect(tab('Bike')).toHaveAccessibleName(/^Bike$/)

  // it opens on the bike; open items can be worn, and locked ones say how to earn them and how far along the rider is
  await expect(tab('Bike')).toHaveAttribute('aria-pressed', 'true')
  await tab('Helmet').click()
  const leather = page.locator('[data-item="helmet.leather"]')
  await expect(leather).toBeEnabled()
  await expect(leather).toContainText('New')
  const aero = page.locator('[data-item="helmet.aero"]')
  await expect(aero).toBeDisabled()
  await expect(aero).toContainText('Ride 100 h in total. 4 of 100 h')
  await leather.click()
  await expect(leather).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-item="helmet.crested"]')).toHaveCount(0)

  // the word, typed on the page
  for (const k of 'spqr') await page.keyboard.press(k)
  await expect(page.getByTestId('wardrobe-notice')).toHaveText('Something old turned up at the back of the locker.')
  await expect(tab('Bike')).toHaveAccessibleName(/^Bike \(new\)$/)
  await expect(tab('Helmet')).toHaveAccessibleName(/^Helmet$/)
  await tab('Jersey').click()
  await page.locator('[data-item="jersey.cuirass"]').click()
  await expect(tab('Jersey')).toHaveAccessibleName(/^Jersey$/)
  await tab('Bike').click()
  const chariot = page.locator('[data-item="bike.chariot"]')
  await chariot.click()
  await expect(chariot).toHaveAttribute('aria-pressed', 'true')
  await expect(tab('Bike')).toHaveAccessibleName(/^Bike$/)
  await tab('Pants').click()
  await expect(tab('Pants')).toHaveAccessibleName(/^Pants$/)
  await expect(tab('Shades')).toHaveAccessibleName(/^Shades \(new\)$/)
  await tab('Shades').click()
  await expect(tab('Shades')).toHaveAccessibleName(/^Shades$/)
  // the word brings a shield for the back too
  await expect(tab('Back')).toHaveAccessibleName(/^Back \(new\)$/)
  await tab('Back').click()
  await expect(page.locator('[data-item="back.shield"]')).toBeEnabled()
  await expect(tab('Back')).toHaveAccessibleName(/^Back$/)
  // the minutes ladder: four hours on the bike earn a party hat, which goes on over the helmet
  for (const t of ['Face', 'Bits', 'Trail', 'Hat']) {
    await expect(tab(t)).toHaveAccessibleName(new RegExp(`^${t} \\(new\\)$`))
    await tab(t).click()
    await expect(tab(t)).toHaveAccessibleName(new RegExp(`^${t}$`))
  }
  const party = page.locator('[data-item="hat.party"]')
  await party.click()
  await expect(party).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-item="hat.cone"]')).toContainText('Ride 1,000 min in total. 240 of 1,000 min')

  // once the rider leaves, what they saw in each tab stops counting as new
  await openFreeRide(page)
  await expect(you.getByLabel(/new$/)).toHaveCount(0)

  // the cape's red on the Pixel Road, where the plain rider has none
  await showWindow()
  await page.getByTestId('where-to-select').selectOption('none')
  await page.getByTestId('start-ride').click()
  await page.getByRole('radiogroup', { name: 'Ride view' }).getByRole('radio', { name: 'Pixel road' }).click()
  await expect(page.getByTestId('pixel-road')).toBeVisible()
  await expect.poll(() => pixelsOf(page, [168, 33, 43]), { timeout: 10_000 }).toBeGreaterThan(20)
})
