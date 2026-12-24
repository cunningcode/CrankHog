// Settings → Community → Alerts when friends ride (core/community/ride-texts.ts):
// a notification on this device (community/friend-alerts.ts: free, wherever the
// device and CrankHog's server can), and a text to a mobile number, proven with
// a code texted to it, once the server sends texts. Shown only while signed in.
// The number goes up once and only its last four digits ever come back.
import { useEffect, useRef, useState } from 'react'
import { NO_ALERTS, NO_RIDE_TEXTS, numberWords, phoneE164, type AlertsAvailable, type RideTexts } from '@core/community/ride-texts'
import { community } from '../../community/client'
import { alertsOn, alertWay, turnAlertsOff, turnAlertsOn } from '../../community/friend-alerts'
import { THIS_DEVICE } from '../../platform/where'
import { useCloud } from '../../cloud/runtime'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Field, Input, Section, Switch } from '../../ui/form'

const zone = (): string | null => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

const sayError = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That didn’t work. Try again in a minute.')

/** `startHere`: opened from WHOOP's morning text, for the number, so it's scrolled into view once it's shown. */
export function RideTextsSection({ startHere = false }: { startHere?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const signedIn = useCloud((s) => s.status.signedIn)
  const shareRides = useSettings((s) => s.community.shareRides)
  const [offered, setOffered] = useState<AlertsAvailable | null>(null)
  const [texts, setTexts] = useState<RideTexts>(NO_RIDE_TEXTS)
  const [notify, setNotify] = useState(false)
  const way = alertWay()
  const [typed, setTyped] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!signedIn) return
    let live = true
    void community
      .rideTextsAvailable()
      .catch(() => NO_ALERTS)
      .then(async (o) => {
        const [mine, on] = await Promise.all([community.rideTexts().catch(() => NO_RIDE_TEXTS), alertsOn(way).catch(() => false)])
        if (!live) return
        setOffered(o)
        setTexts(mine)
        setNotify(on)
        setCodeSent(mine.codeWaiting && !mine.verified)
      })
    return () => {
      live = false
    }
  }, [signedIn, way])

  useEffect(() => {
    if (startHere && offered) box.current?.scrollIntoView({ block: 'start' })
  }, [startHere, offered])

  if (!signedIn || !offered) return null
  const pushHere = way === 'mac' || (way === 'web' && offered.webPushKey !== null) || (way === 'apns' && offered.apns)
  const homeScreen = way === 'home-screen' && offered.webPushKey !== null
  if (!pushHere && !homeScreen && !offered.texts) return null

  const run = async (work: () => Promise<RideTexts | void>) => {
    setBusy(true)
    setError(null)
    try {
      const next = await work()
      if (next) setTexts(next)
    } catch (e) {
      setError(sayError(e))
    } finally {
      setBusy(false)
    }
  }

  const phone = phoneE164(typed)
  const setNotifyHere = (on: boolean) =>
    run(async () => {
      if (on) await turnAlertsOn(way, offered.webPushKey)
      else await turnAlertsOff(way)
      setNotify(on)
    })
  const sendCode = () =>
    run(async () => {
      if (!phone) throw new Error('Type your mobile number with its area code.')
      await community.rideTextsCode(phone)
      setCodeSent(true)
      setCode('')
    })
  const checkCode = () =>
    run(async () => {
      const next = await community.rideTextsVerify(code.trim(), zone())
      setCodeSent(false)
      setTyped('')
      return next
    })

  return (
    <div ref={box} className="scroll-mt-4">
      <Section
        title="Alerts when friends ride"
        description={
          way === 'mac'
            ? 'Hear when a friend starts riding, so you can jump on and ride with them or watch. This Mac tells you while CrankHog is open, even in the background. At most one about the same friend every 6 hours.'
            : 'Hear when a friend starts riding, so you can jump on and ride with them or watch. Never between 9 PM and 7 AM your time, at most one about the same friend every 6 hours, and 10 a day.'
        }
      >
        {pushHere && (
          <Field
            label="Notify me when friends ride"
            hint={way === 'mac' ? 'A notification on this Mac while CrankHog is open. Turn it on on your phone too to hear when it’s closed.' : `A notification on ${THIS_DEVICE}, even when CrankHog is closed. Turn it on on each device you want them on.`}
          >
            <Switch checked={notify} disabled={busy} onChange={(v) => void setNotifyHere(v)} label={notify ? 'On' : 'Off'} />
          </Field>
        )}
        {homeScreen && (
          <Field label="Notify me when friends ride" hint="On an iPhone, notifications need CrankHog on your Home Screen: tap Share, then Add to Home Screen, and open it from there.">
            <Switch checked={false} disabled onChange={() => undefined} label="Off" />
          </Field>
        )}
        {!offered.texts ? null : texts.verified ? (
          <>
            <Field
              label="Text me when friends ride"
              hint={texts.stopped ? 'You replied STOP. Text START to CrankHog’s number, then turn this on.' : `To ${numberWords(texts.phoneEnd ?? '')}.`}
            >
              <Switch checked={texts.on} disabled={busy} onChange={(v) => void run(() => community.rideTextsSet(v, null, zone()))} label={texts.on ? 'On' : 'Off'} />
            </Field>
            <Field label="Your number" hint="Forgetting it turns these texts off. You can add a number again any time.">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => community.rideTextsForget())}>
                Forget my number
              </Button>
            </Field>
          </>
        ) : (
          <Field
            label="Text me when friends ride"
            hint="Add your mobile number and we’ll text you a code to check it’s yours. US and Canadian numbers for now. Your number goes only to Twilio, which sends the texts, and friends never see it. Reply STOP to any text to stop them."
          >
            <div className="flex gap-2">
              <Input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={typed}
                onChange={(e) => setTyped(e.target.value.slice(0, 24))}
                onKeyDown={(e) => e.key === 'Enter' && void sendCode()}
                placeholder="(555) 234-5678"
                aria-label="Mobile number"
              />
              <Button size="md" variant={codeSent ? 'secondary' : 'primary'} disabled={busy || !phone} onClick={() => void sendCode()}>
                {codeSent ? 'Send again' : 'Text me a code'}
              </Button>
            </div>
            {codeSent && (
              <div className="mt-2 flex gap-2">
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                  onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && void checkCode()}
                  placeholder="6-digit code"
                  aria-label="Code"
                />
                <Button size="md" variant="primary" disabled={busy || code.length !== 6} onClick={() => void checkCode()}>
                  Check
                </Button>
              </div>
            )}
          </Field>
        )}
        <Field label="Tell my friends when I start" hint={shareRides ? 'Friends who turned these on hear when you start riding. Off: they never hear about you.' : 'Needs Share my rides with friends on.'}>
          <Switch
            checked={texts.tellFriends && shareRides}
            disabled={busy || !shareRides}
            onChange={(v) => void run(() => community.rideTextsSet(null, v, zone()))}
            label={texts.tellFriends && shareRides ? 'On' : 'Off'}
          />
        </Field>
        {error && (
          <p className="py-2 text-sm text-bad" role="alert">
            {error}
          </p>
        )}
      </Section>
    </div>
  )
}
