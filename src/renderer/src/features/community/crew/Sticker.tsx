import { medalRuns } from '@core/awards/medal-art'
import { Link } from '@tanstack/react-router'
import { BOOK_STICKERS, STICKER_H, STICKER_PACKS, STICKER_W, STICKERS, stickerGrid, stickerLabel } from '@core/crew-race/stickers'
import { owns, shopItem } from '@core/hogbucks/shop'
import { bookShown } from '../../../community/crew-race'
import { useHogbucks } from '../../../hogbucks/store'
import { cn } from '../../../ui/cn'
import { useNow } from '../../../ui/useNow'

interface Layer {
  fill: string
  d: string
}

// Stickers repeat down the smack board, so each drawing is built once per id:
// one path per colour, a unit-high rect for each run of it along a row. Only
// known ids are kept, so the cache can't outgrow the set.
const drawn = new Map<string, Layer[]>()

function layersFor(id: string): Layer[] | null {
  const kept = drawn.get(id)
  if (kept) return kept
  const px = stickerGrid(id)
  if (!px) return null
  const paths = new Map<string, string>()
  for (const r of medalRuns({ w: STICKER_W, h: STICKER_H, px })) paths.set(r.fill, `${paths.get(r.fill) ?? ''}M${r.x} ${r.y}h${r.w}v1h${-r.w}z`)
  const layers = [...paths].map(([fill, d]) => ({ fill, d }))
  drawn.set(id, layers)
  return layers
}

/**
 * A smack-board sticker, drawn as pixel art in one SVG (core/crew-race/stickers.ts).
 * `size` is its width and height in CSS pixels: the art is 32 pixels square, so
 * 48 is 1.5× and 64 is 2×. Nothing at all for an id this version doesn't know
 * (a post from a newer one).
 */
export function Sticker({ id, size = 48, className }: { id: string; size?: number; className?: string }) {
  const label = stickerLabel(id)
  const layers = layersFor(id)
  if (!label || !layers) return null
  return (
    <svg
      viewBox={`0 0 ${STICKER_W} ${STICKER_H}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label}
      className={className}
    >
      {layers.map((l) => (
        <path key={l.fill} d={l.d} fill={l.fill} />
      ))}
    </svg>
  )
}

/**
 * Every sticker as a button, in a compact grid: the label is each one's tooltip and name. A Hogbucks sticker pack's
 * stickers follow (core/crew-race/stickers.ts STICKER_PACKS): to pick from a pack the rider owns, and otherwise shown
 * faded, with the way to the shop (the database refuses a pack's sticker from anyone who doesn't own it).
 */
export function StickerPicker({ onPick }: { onPick: (id: string) => void }) {
  const owned = useHogbucks((s) => s.owned)
  const now = useNow(60_000)
  const packs = STICKER_PACKS.filter((p) => shopItem(p.item)?.ready)
  return (
    <div className="space-y-2">
      <Everyone onPick={onPick} />
      {packs.map((p) => {
        const mine = owns(owned, p.item, now)
        return (
          <div key={p.item} className="space-y-1" data-testid={`sticker-pack-${p.item}`}>
            <div className="flex items-baseline gap-2 text-xs text-ink-faint">
              <span className="eyebrow">{shopItem(p.item)?.name ?? 'Sticker pack'}</span>
              {!mine && (
                <Link to="/trough" search={{ slot: 'profile' }} className="text-accent hover:underline">
                  In the shop
                </Link>
              )}
            </div>
            <div role="group" aria-label={shopItem(p.item)?.name ?? 'Sticker pack'} className={cn('grid grid-cols-6 gap-1', !mine && 'opacity-40')}>
              {p.stickers.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  title={mine ? st.label : `${st.label}: in a pack from the shop`}
                  aria-label={st.label}
                  disabled={!mine}
                  onClick={() => onPick(st.id)}
                  className="flex items-center justify-center rounded-lg p-1 transition-colors enabled:hover:bg-panel-2 enabled:active:bg-panel-3"
                >
                  <Sticker id={st.id} size={40} />
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Everyone({ onPick }: { onPick: (id: string) => void }) {
  return (
    <div role="group" aria-label="Stickers" className="grid grid-cols-6 gap-1">
      {/* where the book is left out, so are its stickers (one a crew-mate sent still shows) */}
      {STICKERS.filter((s) => bookShown() || !BOOK_STICKERS.has(s.id)).map((s) => (
        <button
          key={s.id}
          type="button"
          title={s.label}
          aria-label={s.label}
          onClick={() => onPick(s.id)}
          className="flex items-center justify-center rounded-lg p-1 transition-colors hover:bg-panel-2 active:bg-panel-3"
        >
          <Sticker id={s.id} size={40} />
        </button>
      ))}
    </div>
  )
}
