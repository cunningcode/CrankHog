import { useLiveQuery } from 'dexie-react-hooks'
import { hrZoneNow } from '@core/metrics/hr-zones5'
import { COGGAN_POWER, zoneFor } from '@core/metrics/zones'
import type { AthleteSnapshot } from '@core/ride/types'
import type { PixelLayout } from '@core/pixel-road'
import { athleteSnapshot, DEFAULT_FTP_W, DEFAULT_WEIGHT_KG } from '../../db/athlete-repo'
import { WIDGET_BY_ID, type WidgetDef } from '../../hud/catalog'
import { useWidget } from '../../hud/useHud'
import type { Place } from './use-pixel-loop'

// The Pixel Road's metrics: small boxes floating in the sky, clear of the
// riders (core's layout test proves it). They are solid panel boxes in the
// theme's tokens, like the rest of the ride screen. The watts box takes the
// colour of the rider's power zone; the number stays in ink and the zone is
// named beside it, so colour is never the only cue. The heart rate's number
// wears its own zone's colour, Garmin's, with that zone named beside it too.

const FALLBACK: AthleteSnapshot = { ftpW: DEFAULT_FTP_W, weightKg: DEFAULT_WEIGHT_KG }
/** In order of priority: boxes drop from the end when the panel is narrow. */
const BOXES: readonly { id: string; label: string }[] = [
  { id: 'power3s', label: 'watts' },
  { id: 'cadence', label: 'rpm' },
  { id: 'speed', label: '' },
  { id: 'grade', label: 'grade %' },
  { id: 'hr', label: 'bpm' },
  { id: 'moving', label: 'moving' },
  { id: 'distance', label: '' },
]
const BOX_CSS_W = { wide: 78, narrow: 54 }
const PLACE_CSS_W = { wide: 190, narrow: 120 }

export function PixelHud({ layout, place, athlete: given }: { layout: PixelLayout; place: Place | null; athlete?: AthleteSnapshot }) {
  const stored = useLiveQuery(() => athleteSnapshot(), [])
  const athlete = given ?? stored ?? FALLBACK
  const narrow = layout.hudCss.boxH < 40
  const { inset, boxH, gap } = layout.hudCss
  const room = layout.cssW - inset * 2 - (narrow ? PLACE_CSS_W.narrow : PLACE_CSS_W.wide)
  const count = Math.max(1, Math.min(BOXES.length, Math.floor((room + gap) / ((narrow ? BOX_CSS_W.narrow : BOX_CSS_W.wide) + gap))))
  return (
    <div className="pointer-events-none absolute flex items-start" style={{ left: inset, right: inset, top: inset, gap }} data-testid="pixel-hud">
      {BOXES.slice(0, count).map((b) => {
        const def = WIDGET_BY_ID.get(b.id)
        return def ? <Box key={b.id} def={def} label={b.label} athlete={athlete} height={boxH} narrow={narrow} /> : null
      })}
      {place && (
        <div className={`${BOX} ml-auto flex items-center px-2.5 font-display font-semibold text-ink-dim ${narrow ? 'text-xs' : 'text-sm'}`} style={{ height: boxH }} data-testid="pixel-place">
          <span className="truncate">
            {place.biome} · {place.weather[0]!.toUpperCase() + place.weather.slice(1)}
          </span>
        </div>
      )}
    </div>
  )
}

/** Solid panel boxes in theme tokens, as everywhere else on the ride screen: no glass, no drop shadow. */
const BOX = 'overflow-hidden rounded-lg border border-line bg-panel'

function Box({ def, label, athlete, height, narrow }: { def: WidgetDef; label: string; athlete: AthleteSnapshot; height: number; narrow: boolean }) {
  const { value, unit, tone } = useWidget(def, athlete)
  const watts = def.id === 'power3s'
  const zone = watts && typeof value === 'number' && athlete.ftpW > 0 ? zoneFor(value, COGGAN_POWER, athlete.ftpW) : null
  const zc = zone ? `var(--color-z${zone.id})` : null
  const caption = [label || unit, zone?.short].filter(Boolean).join(' · ')
  // a heart rate's zone, named in the caption in the colour its number wears
  const hrZone = tone && typeof value === 'number' ? hrZoneNow(value, athlete.hrZones?.bottoms) : null
  return (
    <div
      className={`${BOX} grid shrink-0 content-center gap-0.5 ${narrow ? 'min-w-[3.25rem] px-1.5' : 'min-w-[4.5rem] px-2.5'}`}
      style={{
        height,
        // the zone's colour as a solid tint and a bar down the left edge, the number staying in ink
        ...(zc ? { borderColor: zc, background: `color-mix(in srgb, ${zc} 22%, var(--color-panel))`, boxShadow: `inset 4px 0 0 ${zc}`, paddingLeft: narrow ? 9 : 13 } : {}),
      }}
      data-testid={`pixel-hud-${def.id}`}
      data-zone={zone?.short ?? (hrZone === null ? undefined : `Z${hrZone + 1}`)}
    >
      <span
        className={`font-display font-bold leading-none tabular-nums text-ink ${narrow ? 'text-base' : 'text-[1.35rem]'}`}
        style={tone && value !== null ? { color: tone } : undefined}
        data-testid={`pixel-value-${def.id}`}
      >
        {value ?? '–'}
      </span>
      <span className={`font-display uppercase leading-none tracking-[0.1em] ${zc ? 'text-ink' : 'text-ink-faint'} ${narrow ? 'text-[0.55rem]' : 'text-[0.68rem]'}`}>
        {caption}
        {hrZone !== null && (
          <>
            {' · '}
            <span style={{ color: tone }}>Z{hrZone + 1}</span>
          </>
        )}
      </span>
    </div>
  )
}
