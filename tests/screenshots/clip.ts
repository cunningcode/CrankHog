import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'

/**
 * Moving pictures for crankhog.app (CRANKHOG_CLIPS=1): the pictures that move in the app get a few seconds of the same
 * view as frames, from the page's own screencast, into <out>/clips/<name>/ with each frame's time, for
 * scripts/site/encode-clips.mjs to make into a clip. Off by default, so a normal run takes the stills alone.
 */
export const CLIPPING = process.env.CRANKHOG_CLIPS === '1'

export type Box = { x: number; y: number; width: number; height: number }

export async function clip(page: Page, out: string, name: string, seconds: number, view: { width: number; height: number }, box?: Box | null, keepToasts = false): Promise<void> {
  const dir = join(out, 'clips', name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  // the Play corner's game isn't on the site yet, and a note left over from the shot before shouldn't sit on a clip
  const hide = await page.addStyleTag({ content: `nav[aria-label="Play"]${keepToasts ? '' : ',[data-testid^="toast"]'}{display:none!important}` })
  const cdp = await page.context().newCDPSession(page)
  const frames: { file: string; t: number }[] = []
  cdp.on('Page.screencastFrame', (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    const file = `${String(frames.length).padStart(5, '0')}.jpg`
    writeFileSync(join(dir, file), Buffer.from(f.data, 'base64'))
    frames.push({ file, t: f.metadata.timestamp ?? Date.now() / 1000 })
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined)
  })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: view.width * 2, maxHeight: view.height * 2, everyNthFrame: 1 })
  await page.waitForTimeout(seconds * 1000)
  await cdp.send('Page.stopScreencast').catch(() => undefined)
  await cdp.detach().catch(() => undefined)
  await hide.evaluate((el) => (el as Element).remove()).catch(() => undefined)
  writeFileSync(join(dir, 'frames.json'), JSON.stringify({ name, seconds, box: box ?? null, view, frames }, null, 2))
}
