import { useState } from 'react'
import type { BoarCounts } from '@cloud/hogbucks'
import { BOAR_WHISPERER, GOLD_TUSK_ART, LIGHTNING_ROD, TUSK_ART, trophyWords, WALL_TUSKS } from '@core/hogbucks/boars'
import { EARNED_TITLES, wornIn } from '@core/hogbucks/flair'
import { wearFlair } from '../../hogbucks/flair'
import { useHogbucks } from '../../hogbucks/store'
import { PixelArt } from './HogCoin'

/**
 * Tusk trophies (core/hogbucks/boars.ts): a tusk on the wall for every boar escaped, the 25th in gold with the title Boar
 * Whisperer, then "+N"; "Boars escaped 12 · caught 3" under it, and the earned titles the database's counts give
 * (hogbucks_boar_counts: from settled chases, never the app's word; a friend's only where their meter shows). On the
 * rider's own, a title they've earned can be worn under their name (the database granted it; hogbucks_wear).
 */
export function TuskTrophies({ counts, mine, name }: { counts: BoarCounts; mine: boolean; name: string }) {
  const shown = Math.min(WALL_TUSKS, counts.escaped)
  const more = counts.escaped - shown
  const titles = EARNED_TITLES.filter((t) => (t.id === 'title-whisperer' ? counts.whisperer : counts.lightning))
  return (
    <div className="mt-3 flex flex-col gap-1.5" data-testid="tusk-trophies">
      <div className="eyebrow">Tusk trophies</div>
      {shown > 0 ? (
        <div className="flex flex-wrap items-end gap-0.5" role="img" aria-label={`${counts.escaped} tusks`}>
          {Array.from({ length: shown }, (_, i) => (
            <PixelArt key={i} px={i === WALL_TUSKS - 1 && counts.whisperer ? GOLD_TUSK_ART : TUSK_ART} size={14} />
          ))}
          {more > 0 && <span className="ml-1 font-display text-sm text-ink-dim">+{more.toLocaleString('en-US')}</span>}
        </div>
      ) : (
        <p className="text-sm text-ink-faint">{mine ? 'Escape a boar a friend sends and its tusk goes up here.' : `No boars escaped yet. Send ${name} one.`}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm text-ink-dim">
        <span data-testid="tusk-words">{trophyWords(counts.escaped, counts.caught)}</span>
        {titles.map((t) => (mine ? <WearTitle key={t.id} id={t.id} text={t.text} /> : <TitleChip key={t.id} text={t.text} />))}
        {mine && !counts.whisperer && counts.escaped > 0 && <span className="text-xs text-ink-faint">{(BOAR_WHISPERER - counts.escaped).toLocaleString('en-US')} more for Boar Whisperer</span>}
        {mine && !counts.lightning && counts.grounded > 0 && <span className="text-xs text-ink-faint">{(LIGHTNING_ROD - counts.grounded).toLocaleString('en-US')} more bolts for Lightning Rod</span>}
      </div>
    </div>
  )
}

function TitleChip({ text }: { text: string }) {
  return (
    <span className="rounded-full border border-gold-edge bg-gold/15 px-2 py-0.5 text-xs font-semibold text-ink" data-testid="earned-title">
      {text}
    </span>
  )
}

/** An earned title on the rider's own wall: tap to wear it under your name, or to take it off. */
function WearTitle({ id, text }: { id: string; text: string }) {
  const flair = useHogbucks((s) => s.flair)
  const on = wornIn(flair, 'title') === id
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)
  const flip = async () => {
    setBusy(true)
    setSaid(null)
    try {
      await wearFlair('title', on ? null : id)
    } catch (e) {
      setSaid(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        disabled={busy}
        onClick={() => void flip()}
        aria-pressed={on}
        title={on ? 'Take it off' : 'Wear it under your name'}
        className="rounded-full border border-gold-edge bg-gold/15 px-2 py-0.5 text-xs font-semibold text-ink hover:bg-gold/25 disabled:opacity-50"
        data-testid="earned-title"
      >
        {text}
        {on ? ' · worn' : ' · wear it'}
      </button>
      {said && <span className="text-xs text-bad">{said}</span>}
    </span>
  )
}
