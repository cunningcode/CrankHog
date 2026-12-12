// Strava's own card for a public route (its route embed), the way race sites
// show their courses: the route's name, distance and climbing, its map and
// elevation, and Strava's buttons. This is the iframe Strava's embed.js would
// make, made here instead, so none of Strava's scripts run in CrankHog's page
// (the Mac app lets strava-embeds.com in as a frame only, app-protocol.ts).
// Strava draws everything inside it. It reports its height in a message tagged
// with the `ns` we give it; a card that never says so in time didn't load
// (offline, or Strava down), and the course card shows CrankHog's map instead.
import { useEffect, useMemo, useRef, useState } from 'react'
import { STRAVA_EMBEDS_ORIGIN as STRAVA_EMBEDS } from '@shared/strava-embeds'

/** How long Strava gets to say the card is up before the map takes its place. */
const LOAD_TIMEOUT_MS = 15_000
/** The card's height before it gives its own: about a bike course's, so little moves when it does. */
const FIRST_HEIGHT = 600

export function StravaRouteCard({ routeId, title, onFail }: { routeId: string; title: string; onFail: () => void }) {
  const ns = useMemo(() => crypto.randomUUID(), [])
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [height, setHeight] = useState(FIRST_HEIGHT)
  const failed = useRef(onFail)
  useEffect(() => {
    failed.current = onFail
  })
  useEffect(() => {
    const timer = setTimeout(() => failed.current(), LOAD_TIMEOUT_MS)
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== STRAVA_EMBEDS || e.source !== frame.current?.contentWindow) return
      const d: unknown = e.data
      if (!Array.isArray(d) || d[0] !== ns || d[1] !== 'BROADCAST_IFRAME_HEIGHT') return
      clearTimeout(timer)
      if (typeof d[2] === 'number' && d[2] > 100 && d[2] < 2000) setHeight(Math.round(d[2]))
    }
    window.addEventListener('message', onMessage)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
    }
  }, [ns])
  // Strava's options from the embed code it hands out (data-*): full width, the photo map with names
  const query = new URLSearchParams({ fullWidth: 'true', style: 'hybrid' })
  // what embed.js tells it about the page it's on: only the app's own origin and name, never the page's address
  const hash = new URLSearchParams({ ns, hostOrigin: location.origin, hostPath: '/', hostTitle: 'CrankHog' })
  return (
    <iframe
      ref={frame}
      src={`${STRAVA_EMBEDS}/route/${encodeURIComponent(routeId)}?${query}#${hash}`}
      title={`${title} on Strava`}
      style={{ height }}
      className="block w-full rounded-2xl border border-line bg-panel-2"
      referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      data-testid="strava-route-card"
    />
  )
}
