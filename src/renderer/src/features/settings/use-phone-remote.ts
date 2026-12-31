import { useEffect, useState } from 'react'
import type { InvokeRes } from '@shared/ipc/contract'
import { bridge } from '../../platform/bridge'
import { track } from '../../usage/track'

type RemoteStatus = InvokeRes<'remote.status'>

/** The phone remote as main has it, read every few seconds while it's on screen, with the ways to start and stop it. */
export function usePhoneRemote() {
  const [remote, setRemote] = useState<RemoteStatus | null>(null)
  const [wanted, setWanted] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let gone = false
    const read = () =>
      void bridge()
        .invoke('remote.status', {})
        .then((r) => {
          if (!gone) setRemote(r)
        })
        .catch(() => undefined)
    read()
    const t = setInterval(read, 3000)
    return () => {
      gone = true
      clearInterval(t)
    }
  }, [])

  const run = async (ask: () => Promise<RemoteStatus>) => {
    setError(null)
    setBusy(true)
    try {
      const r = await ask()
      setRemote(r)
      return r
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      return null
    } finally {
      setBusy(false)
    }
  }

  return {
    remote,
    busy,
    error,
    /** Whether the phone's buttons work: what a running remote was started with, else what the next one will be. */
    allowControl: remote?.running ? remote.allowControl : wanted,
    setAllowControl: setWanted,
    start: async () => {
      const r = await run(() => bridge().invoke('remote.start', { allowControl: wanted }))
      if (r?.running) track('remote.start')
    },
    stop: () => run(() => bridge().invoke('remote.stop', {})),
  }
}

export type PhoneRemote = ReturnType<typeof usePhoneRemote>
