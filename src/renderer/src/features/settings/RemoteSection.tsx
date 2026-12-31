import { useState } from 'react'
import { bridge } from '../../platform/bridge'
import { track } from '../../usage/track'
import { Field, Section, Switch } from '../../ui/form'
import { AllowControlSwitch, LocalNetworkNote, PhoneRemoteCode } from './PhoneRemote'
import { RemoteLayoutEditor } from './RemoteLayoutEditor'
import { usePhoneRemote } from './use-phone-remote'

export function RemoteSection() {
  const phone = usePhoneRemote()
  const [hud, setHud] = useState(false)
  const [clickThrough, setClickThrough] = useState(false)

  return (
    <>
      <Section title="Mini-HUD" description="A small always-on-top window with your key numbers. It floats over fullscreen Netflix, YouTube and every Space.">
        <Field label="Show mini-HUD">
          <Switch checked={hud} onChange={(v) =>
              void bridge()
                .invoke('minihud.toggle', { open: v })
                .then((r) => {
                  setHud(r.open)
                  if (r.open) track('minihud.open')
                })
            } label={hud ? 'Showing' : 'Hidden'} />
        </Field>
        <Field label="Click-through" hint="Clicks pass through to whatever is behind it (e.g. the video player).">
          <Switch
            checked={clickThrough}
            disabled={!hud}
            onChange={(v) => void bridge().invoke('minihud.setClickThrough', { on: v }).then(() => setClickThrough(v))}
            label={clickThrough ? 'On' : 'Off'}
          />
        </Field>
      </Section>

      <Section title="Phone remote" description="Put your phone on the bars: live numbers, Shift − and + that work like a Zwift Click, and pause, skip and ±1 % buttons. Works on your local Wi-Fi only, protected by a one-time secret in the QR code. Forgot before you set off? Phone, beside Pause, starts it during a ride.">
        <Field label="Allow control" hint="Off = view-only screen.">
          <AllowControlSwitch phone={phone} />
        </Field>
        <Field label="Remote">
          <PhoneRemoteCode phone={phone} />
        </Field>
        <Field label="" hint="">
          <LocalNetworkNote />
        </Field>
      </Section>

      <RemoteLayoutEditor />
    </>
  )
}
