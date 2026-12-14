import { useEffect, useState } from 'react'
import type { InvokeRes } from '@shared/ipc/contract'
import { Wordmark } from '../../brand/Wordmark'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { phoneFilesPlace } from '../../platform/web-profiles'
import { dataPlaces, versionLine } from './about-text'
import { Button } from '../../ui/Button'
import { openBugReport } from '../support/open'
import { BIKE_FUND_BLURB } from '@core/support/bike-fund'
import { BikeFundButtons } from '../support/BikeFund'
import { bikeFundShown } from '../support/bike-fund'
import { ContactEmail } from '../support/ContactEmail'
import { PRIVACY_URL, TERMS_URL } from '@core/support/contact'
import { Field, Section } from '../../ui/form'
import { UpdatesField } from '../updates/UpdatesField'
import { showWhatsNew } from '../whats-new/whats-new'

export function AboutSection() {
  const [info, setInfo] = useState<InvokeRes<'app.info'> | null>(null)
  useEffect(() => {
    void bridge().invoke('app.info', {}).then(setInfo)
  }, [])
  const iphone = isNative()
  const places = info ? dataPlaces(info, iphone, iphone ? phoneFilesPlace('Rides') : '') : null
  return (
    <Section title="About CrankHog" description="A personal, open-source indoor cycling trainer. MIT licensed.">
      <div className="pb-4 pt-1">
        <Wordmark className="h-14 w-auto text-ink" />
      </div>
      <Field label="Version">
        <div className="pt-2 text-sm">{info ? versionLine(info, iphone) : '…'}</div>
      </Field>
      <UpdatesField />
      <Field label="What's new" hint="The short notes for this version, as shown after the update.">
        <Button size="sm" onClick={showWhatsNew} data-testid="about-whats-new">
          Show what's new
        </Button>
      </Field>
      <Field label="Your data">
        <div className="pt-2 text-sm text-ink-dim">
          App data: <code className="text-xs">{places?.app}</code>
          <br />
          Ride files: <code className="text-xs">{places?.rides}</code>
        </div>
      </Field>
      <Field label="Source">
        <button type="button" className="pt-2 text-left text-sm text-accent underline wrap-anywhere" onClick={() => void bridge().invoke('files.openUrl', { url: 'https://github.com/raytfitzgerald/CrankHog' })}>
          github.com/raytfitzgerald/CrankHog
        </button>
      </Field>
      <Field label="Contact" hint="Questions, problems, or something to report in Community.">
        <div className="pt-2 text-sm">
          <ContactEmail subject="CrankHog" />
        </div>
      </Field>
      <Field label="Terms and privacy">
        <div className="flex flex-wrap gap-x-4 pt-2 text-sm">
          <button type="button" className="text-accent underline" onClick={() => void bridge().invoke('files.openUrl', { url: TERMS_URL })}>
            Community terms
          </button>
          <button type="button" className="text-accent underline" onClick={() => void bridge().invoke('files.openUrl', { url: PRIVACY_URL })}>
            Privacy
          </button>
        </div>
      </Field>
      <Field label="Found a bug?" hint="Opens a pre-filled GitHub issue, so it reaches the developer with the details that help.">
        <Button size="sm" onClick={openBugReport} data-testid="about-report-bug">
          Report a bug
        </Button>
      </Field>
      {bikeFundShown() && (
        <Field label="Bike fund" hint={BIKE_FUND_BLURB}>
          <div className="pt-1">
            <BikeFundButtons />
          </div>
        </Field>
      )}
      <Field label="Type">
        <div className="pt-2 text-sm text-ink-dim">
          Saira (the Saira Project Authors) and Atkinson Hyperlegible Next (the Atkinson Hyperlegible Next Project Authors), both under the SIL Open Font License 1.1.
        </div>
      </Field>
      <Field label="Natural voices">
        <div className="pt-2 text-sm text-ink-dim">
          Kokoro-82M (hexgrad, Apache-2.0), run with ONNX Runtime (Microsoft, MIT), with text handling adapted from kokoro-js (hexgrad, Apache-2.0). eSpeak NG (GPL-3) is downloaded with the voices and is not part of CrankHog.
        </div>
      </Field>
    </Section>
  )
}
