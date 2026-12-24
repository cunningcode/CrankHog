import { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { useCloud } from '../../cloud/runtime'
import { bridge } from '../../platform/bridge'
import { isNative } from '../../platform/native'
import { Button } from '../../ui/Button'
import { Field, Section } from '../../ui/form'
import { GoogleCalendarSection } from './GoogleCalendarSection'
import { ClaudeAccount } from './ClaudeAccount'
import { ClaudeSection } from './ClaudeSection'
import { GarminSection } from './GarminSection'
import { WhoopSection } from './WhoopSection'
import { IntervalsSection } from './IntervalsSection'
import { WorkoutLinksSection } from './WorkoutLinksSection'
import { StravaSection } from './StravaSection'

// Settings → Connections: Strava and Garmin Connect each connect with a button
// on their own page (StravaSection, GarminSection); intervals.icu, the one that
// still takes a key, folds away while Garmin Connect is connected
// (IntervalsSection); then Google Calendar and Claude's add-on (Mac only), Claude on the web and
// phone through the account (ClaudeAccount), and where
// ride files go (not in the iPhone app, whose ride files always go to the
// Files app, as About says).

export function IntegrationsSection() {
  const signedIn = useCloud((s) => s.status.available && s.status.signedIn)
  const [garmin, setGarmin] = useState(false)
  const [exportDir, setExportDir] = useState('')
  const refreshDir = () => bridge().invoke('files.exportDir', {}).then((d) => setExportDir(d.dir))
  useEffect(() => {
    let live = true
    void bridge()
      .invoke('files.exportDir', {})
      .then((d) => live && setExportDir(d.dir))
    return () => {
      live = false
    }
  }, [])

  return (
    <>
      <StravaSection />
      <GarminSection onConnected={setGarmin} />
      <WhoopSection />
      <IntervalsSection garminConnected={signedIn && garmin} />
      <WorkoutLinksSection />

      {!__CRANKHOG_WEB__ && <GoogleCalendarSection />}
      {!__CRANKHOG_WEB__ && <ClaudeSection />}
      <ClaudeAccount />

      {!isNative() && (
        <Section title="Ride files" description="Every finished ride is saved as a .fit file. Point this at iCloud Drive or Dropbox for free syncing.">
          <Field label="Save FIT files to">
            <div className="flex items-center gap-2">
              <code className="truncate rounded-lg bg-panel-2 px-3 py-2 text-xs">{exportDir}</code>
              <Button size="sm" onClick={() => void bridge().invoke('files.chooseExportDir', {}).then(refreshDir)}>
                <FolderOpen className="size-3.5" /> Change
              </Button>
            </div>
          </Field>
        </Section>
      )}
    </>
  )
}
