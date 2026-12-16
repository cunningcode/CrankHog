import { describe, expect, it } from 'vitest'
import type { UpdateStatus } from '@shared/ipc/contract'
import type { UpdatePrefs } from '@shared/settings'
import {
  AFTER_MOVE_CHECK_MS,
  describeError,
  FIRST_CHECK_DELAY_MS,
  INSTALL_WATCHDOG_MS,
  MOVE_FRESH_MS,
  RECHECK_EVERY_MS,
  UpdateService,
  whyNoUpdater,
  type InstallAttempt,
  type InstallAttempts,
  type Updater,
} from './update-service'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- one store for listeners of every event shape
type Listener = (arg: any) => void

class FakeUpdater implements Updater {
  autoDownload = true
  autoInstallOnAppQuit = false
  allowPrerelease = false
  allowDowngrade = true
  checks = 0
  downloads = 0
  installs = 0
  checkFails: Error | null = null
  private listeners = new Map<string, Listener[]>()

  on(event: string, listener: Listener): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
    return this
  }
  fire(event: string, arg?: unknown): void {
    for (const l of this.listeners.get(event) ?? []) l(arg)
  }
  async checkForUpdates(): Promise<unknown> {
    this.checks++
    if (this.checkFails) throw this.checkFails
    this.fire('checking-for-update')
    return null
  }
  async downloadUpdate(): Promise<unknown> {
    this.downloads++
    return null
  }
  quitAndInstall(): void {
    this.installs++
  }
}

/** The install-attempt file, in memory. */
class MemoryAttempts implements InstallAttempts {
  constructor(public saved: InstallAttempt | null = null) {}
  read(): InstallAttempt | null {
    return this.saved
  }
  write(attempt: InstallAttempt): void {
    this.saved = attempt
  }
  clear(): void {
    this.saved = null
  }
}

function setup(
  opts: {
    prefs?: Partial<UpdatePrefs>
    updater?: FakeUpdater | null
    version?: string
    attempts?: MemoryAttempts
    beforeInstall?: (version: string) => Promise<boolean | 'moving'>
    installOnQuit?: boolean
    moves?: boolean
    afterMove?: MemoryAttempts
    riding?: () => boolean
    now?: number
  } = {},
) {
  const updater = opts.updater === undefined ? new FakeUpdater() : opts.updater
  const prefs: UpdatePrefs = { auto: true, prereleases: true, ...opts.prefs }
  const statuses: UpdateStatus[] = []
  const timers: { fn: () => void; ms: number; repeat: boolean }[] = []
  const service = new UpdateService({
    updater,
    unsupportedReason: 'unsigned',
    prefs: () => prefs,
    onStatus: (s) => statuses.push(s),
    version: opts.version ?? '0.4.0',
    attempts: opts.attempts,
    beforeInstall: opts.beforeInstall,
    installOnQuit: opts.installOnQuit,
    moves: opts.moves,
    afterMove: opts.afterMove,
    riding: opts.riding,
    now: () => opts.now ?? 1_000,
    setTimer: (fn, ms) => timers.push({ fn, ms, repeat: false }),
    setRepeat: (fn, ms) => timers.push({ fn, ms, repeat: true }),
  })
  return { service, updater, prefs, statuses, timers }
}

describe('UpdateService', () => {
  it('says why a build without an updater never checks', async () => {
    const { service, timers } = setup({ updater: null })
    expect(service.get()).toEqual({ state: 'unsupported', reason: 'unsigned' })
    service.start()
    expect(timers).toHaveLength(0)
    expect(await service.check()).toEqual({ state: 'unsupported', reason: 'unsigned' })
    expect(await service.install()).toBe(false)
  })

  it('installs on quit, never downgrades, and follows the prerelease setting', async () => {
    const { service, updater, prefs } = setup({ prefs: { prereleases: false } })
    expect(updater?.autoInstallOnAppQuit).toBe(true)
    expect(updater?.allowDowngrade).toBe(false)
    await service.check()
    expect(updater?.allowPrerelease).toBe(false)
    prefs.prereleases = true
    updater?.fire('update-not-available', { version: '0.4.0' })
    await service.check()
    expect(updater?.allowPrerelease).toBe(true)
  })

  it('checks a little after launch and every six hours, only with automatic updates on', () => {
    const { service, updater, prefs, timers } = setup()
    service.start()
    expect(timers.map((t) => [t.ms, t.repeat])).toEqual([
      [FIRST_CHECK_DELAY_MS, false],
      [RECHECK_EVERY_MS, true],
    ])
    timers[0]?.fn()
    expect(updater?.checks).toBe(1)
    updater?.fire('update-not-available', { version: '0.4.0' })
    prefs.auto = false
    timers[1]?.fn()
    expect(updater?.checks).toBe(1)
  })

  it('walks from checking through downloading to ready', async () => {
    const { service, updater, statuses } = setup()
    await service.check()
    updater?.fire('update-available', { version: '0.5.0' })
    updater?.fire('download-progress', { percent: 41.6 })
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(statuses).toEqual([
      { state: 'checking' },
      { state: 'downloading', version: '0.5.0', percent: 0 },
      { state: 'downloading', version: '0.5.0', percent: 42 },
      { state: 'ready', version: '0.5.0' },
    ])
    expect(await service.install()).toBe(true)
    expect(updater?.installs).toBe(1)
  })

  it('reports up to date with the time of the check', async () => {
    const { service, updater } = setup()
    await service.check()
    updater?.fire('update-not-available', { version: '0.4.0' })
    expect(service.get()).toEqual({ state: 'up-to-date', checkedAt: 1_000 })
  })

  it('with automatic updates off, finds an update and waits for the rider to download it', async () => {
    const { service, updater } = setup({ prefs: { auto: false } })
    await service.check()
    expect(updater?.autoDownload).toBe(false)
    updater?.fire('update-available', { version: '0.5.0' })
    expect(service.get()).toEqual({ state: 'available', version: '0.5.0' })
    await service.download()
    expect(updater?.downloads).toBe(1)
    expect(service.get()).toEqual({ state: 'downloading', version: '0.5.0', percent: 0 })
  })

  it("won't install until an update is downloaded, or start a second check mid-download", async () => {
    const { service, updater } = setup()
    expect(await service.install()).toBe(false)
    await service.check()
    updater?.fire('update-available', { version: '0.5.0' })
    await service.check()
    expect(updater?.checks).toBe(1)
    expect(updater?.installs).toBe(0)
  })

  it('keeps a downloaded update installable after an error, but no longer in the way of rides or Community', async () => {
    const { service, updater } = setup()
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    // nothing checks while one is ready, so this is Squirrel failing to install it
    updater?.fire('error', new Error('Could not locate update bundle'))
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', installFailed: true })
    expect(await service.install()).toBe(true)
    expect(updater?.installs).toBe(1)
  })

  it('notes what "Restart to update" installs before quitting', async () => {
    const attempts = new MemoryAttempts()
    const { service, updater } = setup({ attempts })
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    await service.install()
    expect(attempts.saved).toEqual({ version: '0.5.0', at: 1_000 })
  })

  it('back on the old version after an install, lets that version go but not a newer one', async () => {
    const attempts = new MemoryAttempts({ version: '0.5.0', at: 500 })
    const { service, updater, statuses } = setup({ version: '0.4.0', attempts })
    await service.check()
    updater?.fire('update-available', { version: '0.5.0' })
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(statuses.slice(1)).toEqual([
      { state: 'downloading', version: '0.5.0', percent: 0, installFailed: true },
      { state: 'ready', version: '0.5.0', installFailed: true },
    ])
    // the note stays until a launch on that version or later
    expect(attempts.saved).not.toBeNull()

    const next = setup({ version: '0.4.0', attempts })
    await next.service.check()
    next.updater?.fire('update-available', { version: '0.5.1' })
    expect(next.service.get()).toEqual({ state: 'downloading', version: '0.5.1', percent: 0 })
  })

  it('forgets the note once the install took', () => {
    const attempts = new MemoryAttempts({ version: '0.5.0', at: 500 })
    setup({ version: '0.5.0', attempts })
    expect(attempts.saved).toBeNull()
  })

  it('clears the way before Restart to update installs, and installs once it is clear', async () => {
    const order: string[] = []
    const attempts = new MemoryAttempts()
    const { service, updater } = setup({
      attempts,
      beforeInstall: async () => {
        order.push(`ask, ${attempts.saved ? 'noted' : 'not noted'}`)
        return true
      },
    })
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(await service.install()).toBe(true)
    expect(order).toEqual(['ask, not noted'])
    expect(attempts.saved).toEqual({ version: '0.5.0', at: 1_000 })
    expect(updater?.installs).toBe(1)
  })

  it('where the rider says no to the password, installs nothing and stops holding rides up, but the same button tries again', async () => {
    let answer: boolean | Error = false
    let asks = 0
    const attempts = new MemoryAttempts()
    const { service, updater } = setup({
      attempts,
      beforeInstall: async () => {
        asks++
        if (answer instanceof Error) throw answer
        return answer
      },
    })
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(await service.install()).toBe(false)
    expect(updater?.installs).toBe(0)
    expect(attempts.saved).toBeNull()
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', installFailed: true })

    answer = new Error('osascript went missing')
    expect(await service.install()).toBe(false)

    answer = true
    expect(await service.install()).toBe(true)
    expect(asks).toBe(3)
    expect(updater?.installs).toBe(1)
  })

  it('where installing needs a password, keeps the update from Squirrel until Restart to update, and says so', async () => {
    let letGo: (ok: boolean) => void = () => {}
    const { service, updater, statuses } = setup({ installOnQuit: false, beforeInstall: () => new Promise<boolean>((done) => (letGo = done)) })
    // Squirrel settles on root, and asks, the moment it's handed an update: never at the download here
    expect(updater?.autoInstallOnAppQuit).toBe(false)
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false })
    const pressed = service.install()
    // the button says it's working from the press, through the password, until the app quits
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false, installing: true })
    letGo(true)
    expect(await pressed).toBe(true)
    expect(updater?.installs).toBe(1)
    // Squirrel failing after the press puts the button back, out of the way of rides
    updater?.fire('error', new Error('Code signature at URL did not pass validation'))
    expect(statuses.at(-1)).toEqual({ state: 'ready', version: '0.5.0', onQuit: false, installFailed: true })
  })

  it('switching profiles installs only where no password is needed, so it never asks', async () => {
    let asks = 0
    const beforeInstall = async () => (asks++, true)
    const locked = setup({ installOnQuit: false, beforeInstall })
    await locked.service.check()
    locked.updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(await locked.service.install({ ask: false })).toBe(false)
    expect(asks).toBe(0)
    expect(locked.updater?.installs).toBe(0)
    expect(locked.service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false })

    const open = setup({ beforeInstall })
    await open.service.check()
    open.updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(await open.service.install({ ask: false })).toBe(true)
    expect(open.updater?.installs).toBe(1)
  })

  it('gives the button back, out of the way of rides, when the app is still here two minutes after the press', async () => {
    const { service, updater, timers } = setup()
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(await service.install()).toBe(true)
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', installing: true })
    const watchdog = timers.find((t) => t.ms === INSTALL_WATCHDOG_MS)
    watchdog?.fn()
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', installFailed: true })
  })

  it('on a disk image or a translocated download, moves into Applications first and notes what that copy installs', async () => {
    const afterMove = new MemoryAttempts()
    const attempts = new MemoryAttempts()
    const asked: string[] = []
    const { service, updater, timers } = setup({
      installOnQuit: false,
      moves: true,
      afterMove,
      attempts,
      beforeInstall: async (version) => {
        // noted before the move starts, as the move quits the app
        asked.push(`${version}, ${afterMove.saved ? 'noted' : 'not noted'}`)
        return 'moving'
      },
    })
    expect(updater?.autoInstallOnAppQuit).toBe(false)
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false, moves: true })
    expect(await service.install()).toBe(true)
    expect(asked).toEqual(['0.5.0, noted'])
    expect(afterMove.saved).toEqual({ version: '0.5.0', at: 1_000 })
    // Squirrel can't swap the app where it is: the copy in Applications installs it
    expect(updater?.installs).toBe(0)
    expect(attempts.saved).toBeNull()
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false, moves: true, installing: true })
    // a move that never quit lets go, and the copy that opens next doesn't install by itself
    timers.find((t) => t.ms === INSTALL_WATCHDOG_MS)?.fn()
    expect(afterMove.saved).toBeNull()
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false, moves: true, installFailed: true })
  })

  it('forgets the note when the move is cancelled', async () => {
    const afterMove = new MemoryAttempts()
    const { service, updater } = setup({ installOnQuit: false, moves: true, afterMove, beforeInstall: async () => false })
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    expect(await service.install()).toBe(false)
    expect(afterMove.saved).toBeNull()
    expect(service.get()).toEqual({ state: 'ready', version: '0.5.0', onQuit: false, moves: true, installFailed: true })
  })

  it('opened in Applications by the move, checks at once and installs the update the rider asked for, with no second press', async () => {
    const afterMove = new MemoryAttempts({ version: '0.5.0', at: 500 })
    // automatic updates off: the rider asked for this one
    const { service, updater, timers } = setup({ afterMove, prefs: { auto: false } })
    expect(afterMove.saved).toBeNull()
    service.start()
    const soon = timers.find((t) => !t.repeat)
    expect(soon?.ms).toBe(AFTER_MOVE_CHECK_MS)
    soon?.fn()
    await Promise.resolve()
    expect(updater?.checks).toBe(1)
    expect(updater?.autoDownload).toBe(true)
    updater?.fire('update-available', { version: '0.5.0' })
    updater?.fire('update-downloaded', { version: '0.5.0' })
    await Promise.resolve()
    await Promise.resolve()
    expect(updater?.installs).toBe(1)
  })

  it('after a move, leaves the install to the button when a ride is on, and ignores an old or spent note', async () => {
    const riding = setup({ afterMove: new MemoryAttempts({ version: '0.5.0', at: 500 }), riding: () => true })
    await riding.service.check()
    riding.updater?.fire('update-downloaded', { version: '0.5.0' })
    await Promise.resolve()
    expect(riding.updater?.installs).toBe(0)

    const stale = setup({ afterMove: new MemoryAttempts({ version: '0.5.0', at: 0 }), now: MOVE_FRESH_MS + 1 })
    stale.service.start()
    expect(stale.timers.find((t) => !t.repeat)?.ms).toBe(FIRST_CHECK_DELAY_MS)

    // the version it was moving to is already here
    const done = setup({ afterMove: new MemoryAttempts({ version: '0.5.0', at: 500 }), version: '0.5.0' })
    done.service.start()
    expect(done.timers.find((t) => !t.repeat)?.ms).toBe(FIRST_CHECK_DELAY_MS)
  })

  it('asks for the password once however many times Restart to update is pressed meanwhile', async () => {
    let letGo: (ok: boolean) => void = () => {}
    let asks = 0
    const { service, updater } = setup({
      beforeInstall: () => {
        asks++
        return new Promise<boolean>((done) => (letGo = done))
      },
    })
    await service.check()
    updater?.fire('update-downloaded', { version: '0.5.0' })
    const first = service.install()
    const second = service.install()
    letGo(true)
    expect(await Promise.all([first, second])).toEqual([true, true])
    expect(asks).toBe(1)
    expect(updater?.installs).toBe(1)
  })

  it('says how big the download is, from the zip or the download itself', async () => {
    const { service, updater } = setup()
    await service.check()
    updater?.fire('update-available', {
      version: '0.5.0',
      files: [
        { url: 'CrankHog-0.5.0-arm64.dmg', size: 190_000_000 },
        { url: 'CrankHog-0.5.0-arm64-mac.zip', size: 182_000_000 },
      ],
    })
    expect(service.get()).toEqual({ state: 'downloading', version: '0.5.0', percent: 0, bytes: 182_000_000 })
    updater?.fire('download-progress', { percent: 10, total: 181_500_000 })
    expect(service.get()).toEqual({ state: 'downloading', version: '0.5.0', percent: 10, bytes: 181_500_000 })
  })

  it('turns a failed check into a plain error', async () => {
    const updater = new FakeUpdater()
    updater.checkFails = new Error('getaddrinfo ENOTFOUND api.github.com')
    const { service } = setup({ updater })
    expect(await service.check()).toEqual({ state: 'error', message: "Couldn't reach GitHub. Check your connection and try again." })
  })
})

describe('whyNoUpdater', () => {
  const mac = { platform: 'darwin', packaged: true, signed: async () => true }

  it('updates a signed app wherever it is and whoever owns it (Restart to update moves it or makes it the rider’s)', async () => {
    expect(await whyNoUpdater(mac)).toBeNull()
  })

  it('checks the signature first, and dev and test builds before that', async () => {
    expect(await whyNoUpdater({ ...mac, signed: async () => false })).toBe('unsigned')
    expect(await whyNoUpdater({ ...mac, packaged: false })).toBe('dev')
    expect(await whyNoUpdater({ ...mac, platform: 'linux' })).toBe('platform')
  })
})

describe('describeError', () => {
  it('explains a release without update files', () => {
    expect(describeError(new Error('Cannot find latest-mac.yml in the latest release artifacts'))).toMatch(/doesn't include an update/)
  })
  it('explains a signature mismatch', () => {
    expect(describeError(new Error('Code signature at URL did not pass validation'))).toMatch(/signature didn't match/)
  })
  it('keeps the first line of anything else', () => {
    expect(describeError(new Error('Something odd\nstack…'))).toBe('Something odd')
  })
})
