import { useId, useMemo } from 'react'
import type { Look } from '@core/wardrobe'
import { avatarHeadUrl } from './avatar-head'

// A rider's avatar as a head and shoulders for the velodrome (the crew page's
// crop, crew/LiveFigure.tsx), drawn once, standing still, into a picture the
// track's SVG shows in the head's round frame (24 units across, as RiderHead).
// A friend with no photo has a face of their own this way, not an initial.

/** The avatar's head and shoulders in a round frame, for a velodrome head; `fallback` until (or unless) it can be drawn. */
export function AvatarHead({ look, fallback }: { look: Look; fallback: React.ReactNode }) {
  const clip = useId()
  const url = useMemo(() => avatarHeadUrl(look), [look])
  if (!url) return <>{fallback}</>
  return (
    <g>
      <clipPath id={clip}>
        <circle r={12} />
      </clipPath>
      <circle r={12} fill="var(--color-azure)" />
      <image href={url} x={-12} y={-11} width={24} height={24} clipPath={`url(#${clip})`} style={{ imageRendering: 'pixelated' }} />
    </g>
  )
}
