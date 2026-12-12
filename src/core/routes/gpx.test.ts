import { describe, expect, it } from 'vitest'
import { gpxFile } from './gpx'
import { parseRouteFile } from './parse'
import { routeFromFile } from './route'
import { syntheticPoints } from './synthetic'

const POINTS = syntheticPoints({
  origin: { lat: 33.15123, lon: -96.93456 },
  segments: [
    { kind: 'flat', lengthM: 2000 },
    { kind: 'climb', lengthM: 1500, gradePct: 4 },
    { kind: 'climb', lengthM: 1500, gradePct: -4 },
  ],
  spacingM: 20,
})

describe('gpxFile', () => {
  it('reads back through the importer as the same track: positions, heights and name', () => {
    const parsed = parseRouteFile(gpxFile('Little Elm loop', POINTS, { type: 'cycling' }))
    expect(parsed.format).toBe('gpx')
    expect(parsed.name).toBe('Little Elm loop')
    expect(parsed.points).toHaveLength(POINTS.length)
    parsed.points.forEach((p, i) => {
      const q = POINTS[i]!
      expect(Math.abs(p.lat - q.lat)).toBeLessThanOrEqual(5e-8)
      expect(Math.abs(p.lon - q.lon)).toBeLessThanOrEqual(5e-8)
      expect(Math.abs(p.ele! - q.ele!)).toBeLessThanOrEqual(0.05)
    })
  })

  it('gives the same route id every time it is written and read', () => {
    const a = routeFromFile(gpxFile('A', POINTS))
    const b = routeFromFile(gpxFile('B, renamed', POINTS))
    expect(a.id).toBe(b.id)
    expect(a.id).toMatch(/^gpx-[0-9a-f]{16}$/)
  })

  it('escapes the name and drops what XML cannot hold', () => {
    const name = 'Dallas & "Little" <Elm>\u0007 70.3'
    const gpx = gpxFile(name, POINTS)
    expect(gpx).toContain('<name>Dallas &amp; &quot;Little&quot; &lt;Elm&gt; 70.3</name>')
    expect(parseRouteFile(gpx).name).toBe('Dallas & "Little" <Elm> 70.3')
  })

  it('leaves out heights the track does not have, and writes plain decimals', () => {
    const gpx = gpxFile('No heights', [
      { lat: 0.0000001, lon: -0.00000001, ele: null },
      { lat: 0.01, lon: 0.01, ele: 12.04 },
    ])
    expect(gpx).not.toMatch(/e-\d/)
    expect(gpx).toContain('<trkpt lat="0.0000001" lon="0"></trkpt>')
    expect(gpx).toContain('<trkpt lat="0.01" lon="0.01"><ele>12</ele></trkpt>')
    const parsed = parseRouteFile(gpx)
    expect(parsed.points[0]!.ele).toBeNull()
    expect(parsed.points[1]!.ele).toBe(12)
  })

  it('names an untitled track, and only says what it is for when told', () => {
    const gpx = gpxFile('  ', POINTS)
    expect(gpx).toContain('<trk><name>Route</name><trkseg>')
    expect(gpxFile('Run', POINTS, { type: 'running' })).toContain('<type>running</type>')
  })
})
