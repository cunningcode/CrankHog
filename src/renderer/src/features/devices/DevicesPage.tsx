import { useEffect, useState } from 'react'
import { Battery, Bluetooth, BluetoothOff, ChevronsUpDown, Cpu, Fan, FlaskConical, Gauge, HeartPulse, Link2Off, RefreshCw, RotateCw, Thermometer, Trash2, Waves, Zap } from 'lucide-react'
import { canSpinDown } from '@core/devices/driver'
import type { ManagedDevice } from '@core/devices/manager'
import { ROLE_LABEL, type DeviceRole } from '@core/devices/types'
import { getRuntime } from '../../runtime/composition'
import { onShifterPress } from '../../runtime/shifter'
import { devicesStore, useDevices } from '../../stores/devices'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Card, CardBody, CardHeader } from '../../ui/Card'
import { PageHeader } from '../../ui/PageHeader'
import { STATE_LABEL } from '../../ui/connection-state'
import { StatusDot } from '../../ui/StatusDot'
import { isNative } from '../../platform/native'
import { BLUEFY_APP_STORE_URL, isAppleMobile } from '@core/support/bluefy'
import { setDemoMode } from '../../platform/demo'
import { CaptureConsole } from './CaptureConsole'
import { SpinDownDialog } from './SpinDownDialog'

const PRIMARY: DeviceRole[] = ['trainer', 'hr']
const EXTRA: DeviceRole[] = ['shifter', 'power', 'cadence', 'coreTemp', 'smo2', 'fan']

const ROLE_ICON: Record<DeviceRole, typeof Zap> = {
  trainer: Zap,
  hr: HeartPulse,
  power: Gauge,
  cadence: RefreshCw,
  coreTemp: Thermometer,
  smo2: Waves,
  fan: Fan,
  shifter: ChevronsUpDown,
}

const ROLE_HINT: Record<DeviceRole, string> = {
  trainer: 'Wahoo KICKR or any FTMS smart trainer. Controls ERG, level and slope.',
  hr: 'Chest strap, arm band, or a Garmin watch with “Broadcast Heart Rate” on.',
  power: 'Power pedals or crank meter (Cycling Power Service). Becomes the power source.',
  cadence: 'Speed/cadence sensor.',
  coreTemp: 'CORE body temperature sensor.',
  smo2: 'Moxy muscle-oxygen monitor.',
  fan: 'Wahoo KICKR Headwind.',
  shifter: 'Zwift Click. + and − shift virtual gears with ERG off, and move the target like ↑ and ↓ in ERG.',
}

/** The web app on a browser without Web Bluetooth (every iPhone browser but Bluefy, Firefox, desktop Safari). */
function NoBluetoothNotice() {
  const apple = isAppleMobile(navigator.userAgent, navigator.maxTouchPoints)
  const [copied, setCopied] = useState(false)
  const copyLink = () => {
    void navigator.clipboard
      ?.writeText(window.location.href)
      .then(() => setCopied(true))
      .catch(() => undefined)
  }
  const demo = (
    <>
      Workouts, history and the rest still work here, or{' '}
      <button type="button" onClick={() => setDemoMode(true)} className="text-accent underline underline-offset-2">
        try demo mode
      </button>{' '}
      with a simulated trainer.
    </>
  )
  return (
    <div className="mb-4 flex gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-5 py-4 text-sm" role="note" data-testid="no-bluetooth">
      <BluetoothOff className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
      {apple ? (
        <div className="space-y-2" data-testid="no-bluetooth-ios">
          <p className="font-semibold">Browsers on iPhone and iPad can't talk to Bluetooth trainers or heart-rate straps.</p>
          <p className="text-ink-dim">
            Apple leaves Web Bluetooth out of Safari and every other iOS browser. Bluefy, a browser on the App Store, adds it: open this page in Bluefy to ride with your trainer (new, and not yet tried on every iPhone and trainer: if pairing fails, report a bug from Settings → About). {demo}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="primary">
              <a href={BLUEFY_APP_STORE_URL} target="_blank" rel="noopener noreferrer">
                Get Bluefy
              </a>
            </Button>
            <Button size="sm" onClick={copyLink}>
              {copied ? 'Link copied' : 'Copy this page’s link'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="font-semibold">This browser can't talk to Bluetooth trainers or heart-rate straps.</p>
          <p className="text-ink-dim">
            Safari and Firefox leave out Web Bluetooth. To ride with your trainer, use Chrome or Edge on a computer, Chrome on Android, Bluefy on an iPhone or iPad, or the Mac app.{' '}
            {demo}
          </p>
        </div>
      )}
    </div>
  )
}

/** Web and iPhone apps: try CrankHog with a simulated trainer and strap, or leave that again. */
function DemoModeCard({ on }: { on: boolean }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-5 py-4 text-sm" data-testid="demo-mode">
      <div className="flex min-w-0 items-start gap-3">
        <FlaskConical className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <div>
          <p className="font-semibold">{on ? 'Demo mode is on' : 'No trainer nearby?'}</p>
          <p className="text-ink-dim">
            {on
              ? 'A simulated trainer and heart-rate strap stand in for real ones. Rides you record are marked simulated: they never upload or count in your fitness.'
              : 'Try CrankHog with a simulated trainer and heart-rate strap. Workouts, journeys and the coach all work, and the rides are marked simulated.'}
          </p>
        </div>
      </div>
      <Button size="sm" variant={on ? 'secondary' : 'primary'} onClick={() => setDemoMode(!on)} data-testid="demo-mode-toggle">
        {on ? 'Leave demo mode' : 'Try demo mode'}
      </Button>
    </div>
  )
}

export function DevicesPage() {
  const devices = useDevices((s) => s.devices)
  const [showExtra, setShowExtra] = useState(devices.some((d) => EXTRA.includes(d.role)))
  const notices = useDevices((s) => s.notices)
  const rt = getRuntime()

  return (
    <div className="mx-auto max-w-6xl px-4 md:px-8 pb-10">
      <PageHeader
        title="Devices"
        subtitle={rt.sim ? 'Simulator mode: every device here is virtual.' : 'Paired devices reconnect automatically when CrankHog starts.'}
        actions={
          <Button onClick={() => void rt.autoConnect()}>
            <Bluetooth className="size-4" /> Connect remembered
          </Button>
        }
      />

      {__CRANKHOG_WEB__ && !rt.sim && !isNative() && !('bluetooth' in navigator) && <NoBluetoothNotice />}
      {__CRANKHOG_WEB__ && <DemoModeCard on={rt.sim !== null} />}

      <div className="grid gap-4 md:grid-cols-2">
        {PRIMARY.map((role) => (
          <DeviceCard key={role} role={role} device={devices.find((d) => d.role === role)} />
        ))}
      </div>

      <div className="mt-8 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">More sensors</h2>
        <Button variant="ghost" size="sm" onClick={() => setShowExtra((v) => !v)}>
          {showExtra ? 'Hide' : 'Show'}
        </Button>
      </div>
      {showExtra && (
        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {EXTRA.map((role) => (
            <DeviceCard key={role} role={role} device={devices.find((d) => d.role === role)} compact />
          ))}
        </div>
      )}

      <p className="mt-4 text-sm text-ink-dim" data-testid="climb-note">
        <span className="font-medium text-ink">Have a KICKR CLIMB?</span> It pairs with your KICKR, not with CrankHog, so it has no card here. Hold the center button on its remote for 3 seconds, then hold the remote near the KICKR until the white light stays on. Tap the center button to unlock it before each ride. It follows the grade in Road and Slope, and doesn't tilt in ERG.{' '}
        <a href="https://support.wahoofitness.com/hc/en-us/articles/115001263184-Pair-the-CLIMB-to-a-Wahoo-smart-trainer" target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
          Wahoo's steps
        </a>
      </p>

      {notices.length > 0 && (
        <Card className="mt-8">
          <CardHeader
            title="Recent device events"
            actions={
              <Button variant="ghost" size="sm" onClick={() => devicesStore.setState({ notices: [] })}>
                Clear
              </Button>
            }
          />
          <CardBody>
            <ul className="space-y-1 text-sm">
              {notices
                .slice()
                .reverse()
                .map((n) => (
                  <li key={n.id} className="flex gap-3">
                    <span className="tabular w-20 shrink-0 text-ink-faint">{new Date(n.at).toLocaleTimeString()}</span>
                    <span className="w-28 shrink-0 text-ink-dim">{ROLE_LABEL[n.role]}</span>
                    <span>{n.message}</span>
                  </li>
                ))}
            </ul>
          </CardBody>
        </Card>
      )}

      <CaptureConsole />
    </div>
  )
}

const BUTTON_WORDS: Record<string, string> = { plus: '+', minus: '−', up: '↑', down: '↓', left: '←', right: '→' }

/** "Press + or −": the last press, so a rider can see the shifter is heard. */
function ShifterTest() {
  const [last, setLast] = useState<{ words: string; n: number } | null>(null)
  useEffect(
    () =>
      onShifterPress((p) => {
        const name = BUTTON_WORDS[p.button] ?? p.button.toUpperCase()
        const what = p.direction === 'up' ? 'harder' : p.direction === 'down' ? 'easier' : 'not used yet'
        setLast((l) => ({ words: `${name} (${what})`, n: (l?.n ?? 0) + 1 }))
      }),
    [],
  )
  return (
    <div className="mt-2 text-xs text-ink-dim" data-testid="shifter-test" aria-live="polite">

      {last ? (
        <>
          Heard <span className="font-medium text-ink">{last.words}</span> · {last.n} {last.n === 1 ? 'press' : 'presses'}
        </>
      ) : (
        'Press + or − to test it.'
      )}
    </div>
  )
}

function DeviceCard({ role, device, compact }: { role: DeviceRole; device?: ManagedDevice; compact?: boolean }) {
  const rt = getRuntime()
  const connecting = useDevices((s) => s.connecting.includes(role))
  const remembered = useSettings((s) => (role === 'shifter' ? s.rememberedShifter : s.rememberedDevices.find((d) => d.role === role)))
  const Icon = ROLE_ICON[role]
  const state = device?.state ?? (connecting ? 'connecting' : 'none')
  const [error, setError] = useState<string | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  // re-read whenever the device list changes, which re-renders this card
  const calibratable = role === 'trainer' && device?.state === 'connected' && canSpinDown(rt.devices.trainer())

  const connect = async () => {
    setError(null)
    try {
      await rt.connect(role)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/cancel/i.test(msg)) setError(msg)
    }
  }

  return (
    <Card data-testid={`device-${role}`}>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Icon className="size-4 text-accent" /> {ROLE_LABEL[role]}
          </span>
        }
        subtitle={compact ? undefined : ROLE_HINT[role]}
        actions={
          <span className="flex items-center gap-2 text-xs text-ink-dim">
            <StatusDot state={state} /> {STATE_LABEL[state]}
          </span>
        }
      />
      <CardBody className="space-y-3">
        {device ? (
          <div className="rounded-xl bg-panel-2 px-4 py-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium" data-testid={`device-${role}-name`}>
                {device.name}
              </span>
              {device.battery !== undefined && (
                <span className="flex items-center gap-1 text-xs text-ink-dim">
                  <Battery className="size-3.5" /> {device.battery}%
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-faint">
              {device.info.manufacturer && <span>{device.info.manufacturer}</span>}
              {device.info.model && <span>Model {device.info.model}</span>}
              {device.info.firmware && <span>FW {device.info.firmware}</span>}
              {device.drivers.length > 0 && (
                <span className="flex items-center gap-1">
                  <Cpu className="size-3" /> {device.drivers.join(' + ').toUpperCase()}
                </span>
              )}
              {device.reconnects > 0 && <span>{device.reconnects} reconnects</span>}
            </div>
            {device.lastError && <div className="mt-2 text-xs text-bad">{device.lastError}</div>}
            {role === 'shifter' && device.state === 'connected' && <ShifterTest />}
          </div>
        ) : remembered ? (
          <div className="text-xs text-ink-dim">
            Remembered: <span className="text-ink">{remembered.name}</span>
          </div>
        ) : null}
        {error && <div className="text-xs text-bad">{error}</div>}
        <div className="flex flex-wrap gap-2">
          {device ? (
            <Button size="sm" variant="secondary" onClick={() => rt.disconnect(role)}>
              <Link2Off className="size-3.5" /> Disconnect
            </Button>
          ) : (
            <Button size="sm" variant="primary" disabled={connecting} onClick={() => void connect()} data-testid={`connect-${role}`}>
              <Bluetooth className="size-3.5" /> {remembered ? 'Reconnect' : 'Pair'}
            </Button>
          )}
          {calibratable && (
            <Button size="sm" variant="secondary" onClick={() => setCalibrating(true)} data-testid="calibrate-trainer">
              <RotateCw className="size-3.5" /> Calibrate trainer
            </Button>
          )}
          {remembered && (
            <Button size="sm" variant="ghost" onClick={() => void rt.forget(role)}>
              <Trash2 className="size-3.5" /> Forget
            </Button>
          )}
        </div>
        {role === 'trainer' && <SpinDownDialog open={calibrating} onOpenChange={setCalibrating} create={() => rt.spinDown()} />}
      </CardBody>
    </Card>
  )
}
