import { BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import type { AppSettings } from '@shared/settings'
import { env } from '../env'
import { emit } from '../ipc/register'
import { firstLoad, loadEvents, LOAD_FAILED_PAGE, type LoadEvents } from './first-load'
import { APP_ORIGIN, isAllowedNavigation } from './navigation'
import { followTheme, windowBackground } from './theme'
import { windowSightReporter } from './window-shown'

export function createMainWindow(appearance: () => AppSettings['appearance']): BrowserWindow {
  const win = new BrowserWindow({
    title: 'CrankHog',
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: windowBackground(appearance()),
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      // A ride keeps running while you watch something else: never throttle.
      backgroundThrottling: false,
      spellcheck: false,
    },
  })

  const stopFollowing = followTheme(win, appearance)
  win.on('closed', stopFollowing)

  // the page always counts as visible (backgroundThrottling), so it's told when nobody can see it (minimized, hidden or
  // covered by other windows) and stops drawing: window-shown.ts.
  // Where a change never comes (Linux with no window manager can't minimize), the page goes on as it was told last
  const sight = windowSightReporter(
    () => (win.isDestroyed() ? null : win.isVisible() && !win.isMinimized()),
    (s) => emit(win.webContents, 'window.shown', s),
  )
  win.on('minimize', sight.changed)
  win.on('hide', sight.hidden)
  win.on('restore', sight.seen)
  win.on('show', sight.seen)
  win.on('focus', sight.seen)
  win.webContents.on('did-finish-load', sight.loaded)

  const showWindow = () => {
    if (!win.isDestroyed() && !win.isVisible() && (!env.isTest || process.env.CRANKHOG_SHOW === '1')) win.show()
  }
  win.once('ready-to-show', () => {
    showWindow()
    // a page that loaded before the window first showed was told it can't be seen: it hears otherwise now, even
    // where showing a window says nothing of it
    sight.changed()
  })

  // No in-app navigation away from the app; external links open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    // parsed, not matched as text: only a well-formed web address goes to the browser
    try {
      const u = new URL(url)
      if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) void shell.openExternal(u.href)
    } catch {
      // not an address: nothing opens
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) event.preventDefault()
  })

  // The ride engine and Bluetooth live in the renderer: if it dies, bring it
  // straight back so the journal can be recovered and devices reconnect.
  // At most three reloads a minute, so a crash loop can't spin forever.
  // the battle arena's own lines (a drawing that failed, a stage made again, graphics that came back) go to the app's
  // log too, so a black fight picture can be traced; they name the arena and the Hoggeymon kinds, nothing personal
  win.webContents.on('console-message', (event) => {
    if (event.message.startsWith('battle arena:')) console.error(`[crankhog] ${event.message.slice(0, 500)}`)
  })
  const reloads: number[] = []
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed()) return
    const now = Date.now()
    while (reloads.length > 0 && now - reloads[0]! > 60_000) reloads.shift()
    if (reloads.length >= 3) return
    reloads.push(now)
    console.error(`[crankhog] renderer gone (${details.reason}); reloading`)
    setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.reload()
    }, 300)
  })

  // a failed first load (the network process lost to an unanswered keychain prompt at launch) is tried again, and the
  // window shows whatever happens, never left hidden for want of ready-to-show (first-load.ts)
  const pageUrl = env.devServerUrl ?? `${APP_ORIGIN}/index.html`
  // how each load goes, from the page's events (first-load.ts loadEvents: an error page finishes under the app's own
  // address, and a load lost with the network process only stops)
  let events: LoadEvents | null = null
  const load = () => {
    events?.loading()
    if (!win.isDestroyed()) win.loadURL(pageUrl).catch(() => undefined)
  }
  const first = firstLoad({
    load,
    show: showWindow,
    showMessage: () => {
      events?.messaging()
      if (!win.isDestroyed()) win.loadURL(LOAD_FAILED_PAGE).catch(() => undefined)
    },
    schedule: (f, ms) => {
      const t = setTimeout(f, ms)
      return () => clearTimeout(t)
    },
    log: (line) => console.error(line),
  })
  events = loadEvents(first)
  const ev = events
  win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => ev.didFailLoad(code, description, isMainFrame))
  win.webContents.on('did-finish-load', () => ev.didFinishLoad(win.webContents.getURL()))
  win.webContents.on('did-stop-loading', () => ev.didStopLoading())
  win.on('closed', first.stop)
  load()
  return win
}
