import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { launchApp } from './launch'

// Profiles on one Mac (src/main/profiles.ts): each its own userData folder, so
// a second rider's CrankHog never sees the first one's rides, settings or keys.

const userDataOf = (app: ElectronApplication) => app.evaluate(({ app }) => app.getPath('userData'))
const openProfiles = async (page: Page) => {
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  // Profiles is at the foot of Athlete & FTP
  await page.getByRole('tab', { name: /Athlete/ }).click()
  await page.getByTestId('profiles-list').scrollIntoViewIfNeeded()
}
const closed = (app: ElectronApplication) => new Promise<void>((done) => app.process().once('exit', () => done()))

test('a second profile keeps its own data, and switching opens it in its own folder', async () => {
  const first = await launchApp({ sim: true })
  const base = first.userData
  let ctx = first
  try {
    // the first rider names themselves
    await ctx.page.getByRole('link', { name: 'Settings', exact: true }).click()
    await ctx.page.getByRole('tab', { name: /Athlete/ }).click()
    await ctx.page.getByTestId('rider-name').fill('Ray')
    await ctx.page.getByTestId('rider-name').press('Enter')
    await expect(ctx.page.getByTestId('account-button')).toContainText('Ray')

    // and adds a profile for someone else
    await openProfiles(ctx.page)
    await ctx.page.getByTestId('new-profile-name').fill('Jo')
    await ctx.page.getByTestId('add-profile').click()
    const reg = JSON.parse(readFileSync(join(base, 'profiles.json'), 'utf8')) as { profiles: { id: string; name: string | null }[] }
    const jo = reg.profiles.find((p) => p.name === 'Jo')!.id
    // a link to another Settings tab works while Settings is open: Connections, then Who's riding? from the sidebar,
    // then Manage profiles lands on Athlete & FTP with Profiles in view (the sign-in question's "Add a profile for
    // them" takes the same path, `?tab=profiles`, from before Profiles was folded into Athlete & FTP)
    await ctx.page.getByRole('tab', { name: 'Connections' }).click()
    await expect(ctx.page.getByTestId('rider-name')).toHaveCount(0)
    await ctx.page.getByTestId('switch-profile').click()
    await expect(ctx.page.getByTestId('who-is-riding')).toBeVisible()
    await ctx.page.getByRole('button', { name: 'Manage profiles' }).click()
    await expect(ctx.page.getByRole('tab', { name: /Athlete/ })).toHaveAttribute('data-state', 'active')
    await expect(ctx.page.getByTestId('profiles-list')).toBeInViewport()

    // the first profile took its rider's name
    await expect.poll(() => (JSON.parse(readFileSync(join(base, 'profiles.json'), 'utf8')) as typeof reg).profiles[0]!.name).toBe('Ray')
    expect(readdirSync(join(base, 'Profiles', jo))).toContain('settings.json')

    // switching closes the app (a real one starts again by itself)
    const gone = closed(ctx.app)
    await ctx.page.getByTestId(`switch-to-${jo}`).click()
    await gone

    ctx = await launchApp({ sim: true, userData: base })
    expect(await userDataOf(ctx.app)).toBe(join(base, 'Profiles', jo))
    // Jo's own CrankHog: none of Ray's name, and no question at the launch a switch caused
    await expect(ctx.page.getByTestId('account-button')).toContainText('Jo')
    await expect(ctx.page.getByTestId('account-button')).not.toContainText('Ray')
    await expect(ctx.page.getByTestId('who-is-riding')).toHaveCount(0)
    await ctx.app.close()

    // a plain launch asks who's riding; Ray picks himself and his own data is all there
    ctx = await launchApp({ sim: true, userData: base })
    await expect(ctx.page.getByTestId('who-is-riding')).toBeVisible()
    const back = closed(ctx.app)
    await ctx.page.getByTestId('profile-choice-default').click()
    await back
    ctx = await launchApp({ sim: true, userData: base })
    expect(await userDataOf(ctx.app)).toBe(base)
    await expect(ctx.page.getByTestId('account-button')).toContainText('Ray')
  } finally {
    await ctx.close()
    await first.close()
  }
})
