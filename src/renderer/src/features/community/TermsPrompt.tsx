import { useState } from 'react'
import { useStore } from 'zustand'
import { shouldAskTerms } from '@core/community/safety'
import { useCloud } from '../../cloud/runtime'
import { answerCommunityTerms } from '../../community/runtime'
import { rideStore } from '../../stores/ride'
import { useSettings } from '../../stores/settings'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { whatsNewStore } from '../whats-new/whats-new'
import { TermsList } from './TermsGate'
import { useProfiles } from '../../profiles/store'

/**
 * The Community terms, put once to a rider who was already signed in before
 * there were terms (new riders agree as they sign up). It waits for the first
 * sync of this launch, so an agreement made on another device arrives first;
 * and never comes up during a ride or over What's new. Closing it without an
 * answer asks again next time the app opens.
 */
export function TermsPrompt() {
  const signedIn = useCloud((s) => s.status.signedIn)
  const synced = useCloud((s) => s.lastSyncAt !== null)
  const ask = useSettings((s) => shouldAskTerms(s.community))
  const sharing = useSettings((s) => s.community.shareRides)
  // a rider who agreed to an earlier version is told they changed, not that there are terms now
  const changed = useSettings((s) => s.community.termsAgreed !== null || s.community.termsAccepted !== null)
  const riding = useStore(rideStore, (s) => s.active)
  const whatsNew = useStore(whatsNewStore, (s) => s.entries.length > 0)
  // after "Who's riding?": the question is for whoever's profile opens
  const askingWho = useProfiles((s) => s.asking)
  const [closed, setClosed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!signedIn || !synced || !ask || riding || whatsNew || askingWho || closed) return null

  const answer = async (agree: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await answerCommunityTerms(agree)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && setClosed(true)}
      title="Community terms"
      description={`${changed ? 'The Community terms have changed.' : 'Community now has terms.'} ${sharing ? 'Agree to keep sharing your rides with your friends.' : 'Agree to them to keep using Community.'}`}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={() => void answer(false)} data-testid="terms-not-now">
            Not now
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void answer(true)} data-testid="terms-agree">
            I agree
          </Button>
        </>
      }
    >
      <div data-testid="terms-prompt">
        <TermsList />
        <p className="mt-4 text-xs text-ink-faint">
          {sharing ? 'Not now stops sharing your rides with friends until you agree. ' : ''}You can agree any time on the Community page.
        </p>
        {error && (
          <p className="mt-3 text-sm text-bad" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
