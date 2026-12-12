import { net, protocol } from 'electron'
import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MAP_TILE_ORIGINS } from '@shared/map-tiles'
import { STRAVA_EMBEDS_ORIGIN } from '@shared/strava-embeds'

// Production builds are served from app://freegaz/ rather than file://.
// IndexedDB, localStorage and Web Bluetooth permissions are all keyed by this
// origin, so it must NEVER change once users have data.
//
// The host stays `freegaz` after the CrankHog rename on purpose: it is the one
// brand string users never see, and renaming it would orphan every ride
// recorded before 0.6.0. Leave it alone.
export const APP_SCHEME = 'app'
export const APP_HOST = 'freegaz'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

// The journey map's tiles (src/shared/map-tiles.ts) are the only outside hosts the page itself asks, and Strava's route
// card the only page it may frame (a crew race's course on Strava, crew/StravaRouteCard.tsx).
const MAP_HOSTS = MAP_TILE_ORIGINS.join(' ')

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${MAP_HOSTS}`,
  "font-src 'self' data:",
  `connect-src 'self' ${MAP_HOSTS}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  `frame-src ${STRAVA_EMBEDS_ORIGIN}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

/** Must run before `app.ready`. */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
    },
  ])
}

/** Serves files from the built renderer directory with a strict CSP. */
export function handleAppScheme(rendererDir: string): void {
  const root = normalize(rendererDir + sep)
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url)
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 })

    let pathname = decodeURIComponent(url.pathname)
    if (pathname === '/' || pathname === '') pathname = '/index.html'
    const filePath = normalize(join(root, pathname))
    if (!filePath.startsWith(root)) return new Response('Forbidden', { status: 403 })

    const upstream = await net.fetch(pathToFileURL(filePath).toString())
    const headers = new Headers(upstream.headers)
    if (filePath.endsWith('.html')) {
      headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
      headers.set('X-Content-Type-Options', 'nosniff')
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  })
}
