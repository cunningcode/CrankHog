// A track written out as a GPX 1.1 file: for a watch, a head unit or another
// app, and for taking a course into the rider's own route library through the
// same importer a GPX file goes through (parse.ts reads back exactly what this
// writes, so the same track always gets the same route id).
import type { RoutePoint } from './model'

/** What the track is for, as GPX's `<type>` says it (Garmin and Strava read it). */
export type GpxTrackType = 'cycling' | 'running'

/** Characters XML 1.0 can't hold at all (control characters other than tab and line breaks). */
const xmlSafe = (s: string): string =>
  Array.from(s)
    .filter((ch) => {
      const c = ch.codePointAt(0)!
      return c === 0x9 || c === 0xa || c === 0xd || c >= 0x20
    })
    .join('')

const escapeXml = (s: string): string => xmlSafe(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A number with at most `places` decimals and no trailing zeros (never an exponent: GPX readers want plain decimals). */
const fixed = (x: number, places: number): string => {
  const s = x
    .toFixed(places)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '')
  return s === '-0' ? '0' : s
}

/**
 * One track, one segment: positions to 1e-7 degree (about a centimetre),
 * heights to a decimetre where the track has them (none where it hasn't), no
 * times.
 */
export function gpxFile(name: string, points: readonly Pick<RoutePoint, 'lat' | 'lon' | 'ele'>[], opts: { type?: GpxTrackType } = {}): string {
  const title = escapeXml(name.trim()) || 'Route'
  const pts = points.map((p) => {
    const ele = p.ele === null || !Number.isFinite(p.ele) ? '' : `<ele>${fixed(p.ele, 1)}</ele>`
    return `<trkpt lat="${fixed(p.lat, 7)}" lon="${fixed(p.lon, 7)}">${ele}</trkpt>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="CrankHog" xmlns="http://www.topografix.com/GPX/1/1">',
    `<metadata><name>${title}</name></metadata>`,
    `<trk><name>${title}</name>${opts.type ? `<type>${opts.type}</type>` : ''}<trkseg>`,
    ...pts,
    '</trkseg></trk>',
    '</gpx>',
    '',
  ].join('\n')
}
