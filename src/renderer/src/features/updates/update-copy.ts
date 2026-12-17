import type { UpdateStatus } from '@shared/ipc/contract'

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** One line for the About page: where the updater is, in plain words. */
export function updateStatusText(s: UpdateStatus): string {
  switch (s.state) {
    case 'unsupported':
      return {
        dev: 'Updates arrive in the installed app. This is a development build.',
        web: 'The web app updates itself the next time it opens online.',
        'app-store': 'Updates come from the App Store.',
        unsigned: "This build isn't signed with a Developer ID, so it can't update itself. Download new versions from crankhog.app.",
        platform: 'The Windows app has no in-app updates yet. Download new versions from the releases page on GitHub.',
        failed: "The updater couldn't start. Download new versions from crankhog.app.",
      }[s.reason]
    case 'idle':
      return s.checkedAt ? `Last checked at ${time(s.checkedAt)}.` : 'Not checked yet.'
    case 'checking':
      return 'Checking for a new version…'
    case 'up-to-date':
      return `You're up to date. Checked at ${time(s.checkedAt)}.`
    case 'available':
      if (s.installFailed) return couldNotInstall(s.version)
      return `CrankHog ${s.version} is available${s.bytes ? ` (${formatBytes(s.bytes)})` : ''}.`
    case 'downloading':
      if (s.installFailed) return couldNotInstall(s.version)
      return `Downloading CrankHog ${s.version}… ${s.percent} %${s.bytes ? ` of ${formatBytes(s.bytes)}` : ''}`
    case 'ready':
      if (s.installing) return `Installing CrankHog ${s.version}. CrankHog quits and opens again in a moment.`
      if (s.installFailed) return couldNotInstall(s.version)
      if (s.moves) return `CrankHog ${s.version} is ready. Restart to update moves CrankHog into your Applications folder and installs it.`
      if (s.onQuit === false) return `CrankHog ${s.version} is ready. Restart to update installs it.`
      return `CrankHog ${s.version} is ready. It installs when you restart CrankHog or quit it.`
    case 'error':
      return s.message
  }
}

/** Where to get a version the app couldn't install itself. */
export const DOWNLOAD_PAGE = 'https://crankhog.app'

const couldNotInstall = (version: string) => `Couldn’t install CrankHog ${version}. Download it from crankhog.app.`

/** A download's size, in megabytes as the Finder counts them. */
export function formatBytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`
}
