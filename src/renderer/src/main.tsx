import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { ensureBridge } from './platform/bridge'
import { startWindowShown } from './stores/window-shown'
import { router } from './app/router'
import { startTheme } from './app/theme'
import { initRuntime, startAutoConnect } from './runtime/composition'
import { startClimb } from './runtime/climb'
import { startFanControl } from './runtime/fan'
import { startShifter } from './runtime/shifter'
import { loadSettings } from './stores/settings'
import { loadCustomCoaches } from './coach/custom'
import { startUpdateStatus } from './stores/updates'
import { startNaturalVoicesStatus } from './audio/natural-voices'
import { startWhatsNew } from './features/whats-new/whats-new'
import { startActivitySync } from './plan/intervals-activities'
import { startGarminSync } from './plan/garmin-activities'
import { startGarminAutoSend } from './plan/garmin-push'
import { startGoogleMirror } from './plan/google-mirror'
import { startClaudeTools } from './mcp/listen'
import { startClaudeZone } from './mcp/zone'
import { startCloudSync } from './cloud/runtime'
import { runSettingsUpgrades } from './stores/settings-upgrades'
import { startCommunity } from './community/runtime'
import { startFriendAlerts } from './community/friend-alerts'
import { startUsage } from './usage/track'
import { startGame } from '@game/runtime'
import { startHogbucks } from './hogbucks/runtime'
import { startWatchHost } from './community/watch-host'
import { startRideWithFriends } from './community/ride-with-friends'
import { startCoursePrep } from './routes/course-prep'
import './brand/fonts'
import { isNative, onIos, stopFocusZoom } from './platform/native'
import { startRot } from './rot/start'
import { startStaleBuildRecovery } from './app/stale-build'
import './styles.css'

// first, before anything loads a part on first use: the web app reloads for a new build when a deploy removed a file
startStaleBuildRecovery()
// on an iPhone, in the app or a browser: no zooming in on every text box the rider taps
if (onIos()) stopFocusZoom()
const bridge = ensureBridge()
// before the first await: main says whether the window can be seen once the page loads, and on every change
startWindowShown()
const info = await bridge.invoke('app.info', {})
await loadSettings()
await loadCustomCoaches()
startTheme()
startUpdateStatus()
startNaturalVoicesStatus()
const runtime = initRuntime(info)
startFanControl(runtime)
startClimb(runtime)
startShifter(runtime)

const root = document.getElementById('root')
if (!root) throw new Error('#root missing')

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)

void startAutoConnect(runtime)
void startWhatsNew(info)
startActivitySync()
startGoogleMirror()
startCommunity({ simulated: info.sim })
startFriendAlerts((path) => void router.navigate({ to: path }))
startUsage(router, { simulated: info.sim })
startHogbucks({ simulated: info.sim })
startGame()
startWatchHost({ simulated: info.sim })
startRideWithFriends({ simulated: info.sim })
startRot()
startCoursePrep()
// The one-time settings changes run once cloud sync is listening, so each counts as the rider's newest change and
// goes up over the account's older copy, instead of being pulled back to it.
void startCloudSync()
  .catch((e: unknown) => console.error('[cloud] sync did not start', e))
  .then(() => runSettingsUpgrades())
  // Garmin Connect's activities come through the rider's account, once it's known whether they're signed in
  .then(() => {
    startGarminSync()
    startGarminAutoSend()
  })
// Claude Desktop and Claude Code reach the Mac app only
if (!__CRANKHOG_WEB__) startClaudeTools()
// and on the web and the rider's phone, through their account, going by the zone this device is in
startClaudeZone()

// The installed web app works offline (the desktop app has no need).
// the iPhone app serves its files from the app bundle: no service worker there
if (__CRANKHOG_WEB__ && import.meta.env.PROD && 'serviceWorker' in navigator && !isNative()) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined)
}
