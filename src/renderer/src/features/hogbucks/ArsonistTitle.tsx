// The burn pile's title, Arsonist: the rider's for good once they've burned
// 10,000 in all, granted by the database from their burn rows
// (*_hogbucks_social.sql), never for sale. Before it, how much more there is to
// burn (what they've burned, from the boards' own count); after, a switch to
// wear it under their name, like any title (hogbucks_wear).
import { useEffect, useState } from 'react'
import { owns } from '@core/hogbucks/shop'
import { hogbucks } from '@core/hogbucks/ranks'
import { ARSONIST_BURN, ARSONIST_TITLE } from '@core/hogbucks/social'
import { titleText, wornIn } from '@core/hogbucks/flair'
import { useCommunity } from '../../community/runtime'
import { wearFlair } from '../../hogbucks/flair'
import { hogbucksSocial } from '../../hogbucks/social'
import { useHogbucks } from '../../hogbucks/store'
import { Switch } from '../../ui/form'
import { useNow } from '../../ui/useNow'

export function ArsonistTitle() {
  const owned = useHogbucks((s) => s.owned)
  const flair = useHogbucks((s) => s.flair)
  const me = useCommunity((s) => s.profile?.userId ?? null)
  const now = useNow(60_000)
  const mine = owns(owned, ARSONIST_TITLE, now)
  const [burned, setBurned] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const name = titleText(ARSONIST_TITLE) ?? 'Arsonist'

  // how far there is to go (re-read when what's owned changes: a burn refreshes it)
  useEffect(() => {
    if (mine || !me) return
    let live = true
    hogbucksSocial
      .boards('all')
      .then((b) => live && setBurned(b.riders.find((r) => r.userId === me)?.burned ?? 0))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [mine, me, owned])

  if (!mine) {
    const left = burned === null ? null : Math.max(1, ARSONIST_BURN - burned)
    return (
      <p className="text-xs text-ink-faint" data-testid="arsonist-to-go">
        {left === null ? `The title ${name} comes at ${hogbucks(ARSONIST_BURN)} burned in all.` : `Burn ${hogbucks(left)} more for the title ${name}.`}
      </p>
    )
  }

  const on = wornIn(flair, 'title') === ARSONIST_TITLE
  const flip = async (v: boolean) => {
    setBusy(true)
    setSaid(null)
    try {
      await wearFlair('title', v ? ARSONIST_TITLE : null)
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-1" data-testid="arsonist-title">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
        <span className="text-sm">
          <b className="font-display">{name}</b> under your name
        </span>
        <Switch checked={on} disabled={busy} onChange={(v) => void flip(v)} label={on ? 'Wearing it' : 'Off'} />
      </div>
      {said && <p className="text-sm text-bad">{said}</p>}
    </div>
  )
}
