import { app, BrowserWindow, safeStorage, shell } from 'electron'
import { join } from 'node:path'
import { configureUserData, env } from './env'
import { handleAppScheme, registerAppScheme } from './app-protocol'
import { createMainWindow } from './windows/main-window'
import { applyAppearance } from './windows/theme'
import { registerAppHandlers } from './ipc/app-handlers'
import { registerDeviceHandlers } from './ipc/device-handlers'
import { defaultExportDir, registerRideHandlers } from './ipc/ride-handlers'
import { registerIntegrationHandlers } from './ipc/integration-handlers'
import { registerGoogleHandlers } from './ipc/google-handlers'
import { registerAiHandlers } from './ipc/ai-handlers'
import { registerHudHandlers } from './ipc/hud-handlers'
import { registerUpdateHandlers } from './ipc/update-handlers'
import { registerMcpHandlers } from './ipc/mcp-handlers'
import { registerGroupRideHandlers } from './ipc/group-ride-handlers'
import { registerCloudHandlers } from './ipc/cloud-handlers'
import { registerWatchHandlers } from './ipc/watch-handlers'
import { registerVoiceHandlers } from './ipc/voice-handlers'
import { holdForRide } from './voices/natural-voices'
import { CloudService } from './cloud/service'
import { cloudConfig } from './cloud/config'
import { tokenServer as stravaTokenServer } from './integrations/strava'
import { SecretStore, type Cipher } from './secrets/secret-store'
import { JournalStore } from './ride/journal-store'
import { emit } from './ipc/register'
import { BluetoothChooser } from './ble/chooser'
import { SettingsStore } from './store/settings-store'
import { runSelfTestIfRequested } from './selftest'
import { UpdateService } from './updater/update-service'
import { loadUpdater } from './updater/electron-updater'
import { fileInstallAttempts } from './updater/install-attempts'
import { crankhogDocuments, profilesBase } from './profiles'
import { registerProfileHandlers } from './ipc/profile-handlers'

// ---- pre-ready setup -------------------------------------------------------
app.setName('CrankHog')
// Windows shows notifications, and groups the taskbar, by this: electron-builder.yml's appId, which the installer's shortcut carries
if (process.platform === 'win32') app.setAppUserModelId('io.github.raytfitzgerald.freegaz')
configureUserData()
registerAppScheme()

// Rides must keep ticking while the window is hidden, occluded or behind
// fullscreen Netflix. backgroundThrottling:false covers timers in the page;
// these switches cover the renderer process and occlusion detection.
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')

if (!env.isTest && !app.requestSingleInstanceLock()) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

// ---- ready -------------------------------------------------------------------
void app.whenReady().then(() => {
  handleAppScheme(join(__dirname, '../renderer'))
  const settings = SettingsStore.inDir(app.getPath('userData'))
  // Before any window exists, so the first paint is already in the right theme.
  applyAppearance(settings.get().appearance)
  settings.onChange((s) => applyAppearance(s.appearance))
  const chooser = new BluetoothChooser(
    (state) => mainWindow && emit(mainWindow.webContents, 'ble.chooser', state),
    (info) => mainWindow && emit(mainWindow.webContents, 'ble.chosen', info),
  )
  registerAppHandlers()
  registerDeviceHandlers({ settings, chooser })
  const journal = new JournalStore(app.getPath('userData'))
  registerRideHandlers({ journal, settings })
  // Keychain-backed encryption; E2E runs use a plain cipher so tests never touch the Keychain.
  const cipher: Cipher = env.isTest
    ? { isAvailable: () => true, encrypt: (s) => Buffer.from(s, 'utf8'), decrypt: (b) => b.toString('utf8') }
    : { isAvailable: () => safeStorage.isEncryptionAvailable(), encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b) }
  const secrets = SecretStore.inDir(app.getPath('userData'), cipher)
  // Cloud sync: main holds the session and syncs keys, tokens and files; the page syncs its database through it.
  const cloud = new CloudService({
    config: cloudConfig(),
    secrets,
    settings,
    userData: app.getPath('userData'),
    documents: crankhogDocuments,
    exportDir: () => settings.get().exportDir ?? defaultExportDir(),
    trash: (path) => shell.trashItem(path),
    onStatus: (status) => mainWindow && emit(mainWindow.webContents, 'cloud.status', status),
  })
  registerCloudHandlers(cloud)
  const watching = registerWatchHandlers(cloud, () => mainWindow)
  void cloud.start()
  registerIntegrationHandlers({
    secrets,
    userData: app.getPath('userData'),
    exportDir: () => settings.get().exportDir ?? defaultExportDir(),
    onStravaConnected: () => settings.patch({ autoUpload: { ...settings.get().autoUpload, strava: true } }),
    onIntervalsConfigured: () => settings.patch({ autoUpload: { ...settings.get().autoUpload, intervals: true }, intervalsSync: { ...settings.get().intervalsSync, activities: true } }),
    onStravaRefreshRefused: () => cloud.syncSecrets(),
    stravaServer: stravaTokenServer(cloudConfig()),
  })
  registerGoogleHandlers({
    secrets,
    syncEnabled: () => settings.get().googleCalendar.enabled,
    onConnected: () => settings.patch({ googleCalendar: { ...settings.get().googleCalendar, enabled: true } }),
  })
  registerAiHandlers({ secrets, cloud })
  registerHudHandlers(() => mainWindow)
  const mcp = registerMcpHandlers({ settings, window: () => mainWindow, userData: app.getPath('userData') })
  const groupRides = registerGroupRideHandlers({ settings, window: () => mainWindow })
  const updates = loadUpdater()
    .catch((err: unknown) => {
      console.error('[update] the updater failed to start', err)
      return { updater: null, reason: 'failed' as const, beforeInstall: undefined, installOnQuit: undefined, moves: undefined }
    })
    .then(({ updater, reason, beforeInstall, installOnQuit, moves }) => {
      const service = new UpdateService({
        updater,
        unsupportedReason: reason,
        prefs: () => settings.get().updates,
        onStatus: (status) => mainWindow && emit(mainWindow.webContents, 'update.status', status),
        version: app.getVersion(),
        // the app is the same for every profile, so is whether its last install took
        attempts: fileInstallAttempts(profilesBase()),
        beforeInstall,
        installOnQuit,
        moves,
        afterMove: fileInstallAttempts(profilesBase(), 'update-after-move.json'),
        riding: () => journal.riding,
      })
      service.start()
      return service
    })
  registerUpdateHandlers(updates)
  registerProfileHandlers({ settings, riding: () => journal.riding, installUpdate: () => updates.then((u) => u.install({ ask: false })) })
  registerVoiceHandlers({
    // one download for every profile on this Mac
    userData: profilesBase(),
    onStatus: (status) => mainWindow && emit(mainWindow.webContents, 'voices.status', status),
    // a ride's journal is open from its start to its finish (and closed if the page goes away)
    hold: () => holdForRide(journal.riding, settings.get().coach),
  })
  mainWindow = createMainWindow(() => settings.get().appearance)
  chooser.attach(mainWindow.webContents)
  // A renderer that crashed or reloaded left its ride's journal open; close it
  // so the new page offers the ride for recovery.
  mainWindow.webContents.on('render-process-gone', () => {
    journal.closeAll()
    mcp.pageReset()
    groupRides.pageReset()
    watching.pageReset()
  })
  mainWindow.webContents.on('did-navigate', () => {
    journal.closeAll()
    mcp.pageReset()
    groupRides.pageReset()
    watching.pageReset()
  })
  runSelfTestIfRequested(mainWindow)
  mainWindow.on('closed', () => {
    // out of any watch room and seat, so friends' screens hear the ride end rather than wait for it
    watching.pageReset()
    mainWindow = null
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow(() => settings.get().appearance)
  })
})

app.on('window-all-closed', () => {
  // A desktop trainer app quits when its window closes, even on macOS.
  app.quit()
})
