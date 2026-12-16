import { describe, expect, it } from 'vitest'
import { formatBytes, updateStatusText } from './update-copy'

describe('updateStatusText', () => {
  it('tells an ad-hoc build where new versions come from', () => {
    expect(updateStatusText({ state: 'unsupported', reason: 'unsigned' })).toMatch(/crankhog\.app/)
  })
  it('tells the iPhone app its updates come from the App Store, not that it updates itself like the web app', () => {
    expect(updateStatusText({ state: 'unsupported', reason: 'app-store' })).toBe('Updates come from the App Store.')
    expect(updateStatusText({ state: 'unsupported', reason: 'web' })).toMatch(/web app updates itself/)
  })
  it('shows download progress and what happens once it is ready', () => {
    expect(updateStatusText({ state: 'downloading', version: '0.5.0', percent: 42 })).toBe('Downloading CrankHog 0.5.0… 42 %')
    expect(updateStatusText({ state: 'ready', version: '0.5.0' })).toMatch(/installs when you restart CrankHog or quit it/)
  })
  it('says how big the download is, once the updater knows', () => {
    expect(updateStatusText({ state: 'downloading', version: '0.5.0', percent: 42, bytes: 182_400_000 })).toBe('Downloading CrankHog 0.5.0… 42 % of 182 MB')
    expect(updateStatusText({ state: 'available', version: '0.5.0', bytes: 182_400_000 })).toBe('CrankHog 0.5.0 is available (182 MB).')
    expect(formatBytes(1_250_000_000)).toBe('1.3 GB')
  })
  it('sends a rider whose install didn’t take, or whose app isn’t in Applications, to the site or Applications', () => {
    expect(updateStatusText({ state: 'ready', version: '0.5.0', installFailed: true })).toBe('Couldn’t install CrankHog 0.5.0. Download it from crankhog.app.')
    expect(updateStatusText({ state: 'unsupported', reason: 'location' })).toMatch(/^Move CrankHog to your Applications folder to get updates/)
  })
  it('says when only Restart to update installs it, and that it’s installing once pressed', () => {
    expect(updateStatusText({ state: 'ready', version: '0.5.0' })).toBe('CrankHog 0.5.0 is ready. It installs when you restart CrankHog or quit it.')
    expect(updateStatusText({ state: 'ready', version: '0.5.0', onQuit: false })).toBe('CrankHog 0.5.0 is ready. Restart to update installs it.')
    expect(updateStatusText({ state: 'ready', version: '0.5.0', onQuit: false, installing: true, installFailed: true })).toBe('Installing CrankHog 0.5.0. CrankHog quits and opens again in a moment.')
  })
  it('never uses an exclamation mark', () => {
    const all = [
      updateStatusText({ state: 'idle', checkedAt: null }),
      updateStatusText({ state: 'checking' }),
      updateStatusText({ state: 'up-to-date', checkedAt: 0 }),
      updateStatusText({ state: 'available', version: '0.5.0' }),
      ...(['dev', 'web', 'app-store', 'unsigned', 'platform', 'failed', 'location'] as const).map((reason) => updateStatusText({ state: 'unsupported', reason })),
    ]
    for (const line of all) expect(line).not.toContain('!')
  })
})
