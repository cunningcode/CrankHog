import { describe, expect, it } from 'vitest'
import { readInfo } from './info'
import { stravaRouteId, stravaRouteInFile, stravaRouteLink } from './strava'

describe('stravaRouteId', () => {
  it('reads a route from its address, however it was copied', () => {
    expect(stravaRouteId('https://www.strava.com/routes/3381380222793146826')).toBe('3381380222793146826')
    expect(stravaRouteId('strava.com/routes/3381380222793146826')).toBe('3381380222793146826')
    expect(stravaRouteId('  http://strava.com/routes/12345678?share=1  ')).toBe('12345678')
    expect(stravaRouteId('https://www.strava.com/routes/12345678/export_gpx')).toBe('12345678')
    expect(stravaRouteId('3381380222793146826')).toBe('3381380222793146826')
  })

  it('takes nothing that isn’t a Strava route', () => {
    for (const x of [
      '',
      'https://www.strava.com/activities/123456',
      'https://www.strava.com/segments/123456',
      'https://evil.example/strava.com/routes/123',
      'https://strava.com.evil.example/routes/123',
      'https://www.strava.com/routes/abc',
      'https://www.strava.com/routes/',
      '123456789012345678901',
      12345678,
      null,
    ])
      expect(stravaRouteId(x)).toBeNull()
  })
})

describe('stravaRouteInFile', () => {
  it('finds the route a Strava GPX export came from', () => {
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx creator="StravaGPX" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
 <metadata>
  <name>IRONMAN 70.3 Dallas-Little Elm - ZOOT Bike Course</name>
  <author>
   <name>IRONMAN North America Admin</name>
   <link href="https://www.strava.com/athletes/152522621"/>
  </author>
  <link href="https://www.strava.com/routes/3381380222793146826"/>
 </metadata>
 <trk>
  <name>IRONMAN 70.3 Dallas-Little Elm - ZOOT Bike Course</name>
  <link href="https://www.strava.com/routes/3381380222793146826"/>
  <trkseg><trkpt lat="33.1568" lon="-96.94373"><ele>165.9</ele></trkpt></trkseg>
 </trk>
</gpx>`
    expect(stravaRouteInFile(gpx)).toBe('3381380222793146826')
  })

  it('finds none in a file from elsewhere, or one that only names its author on Strava', () => {
    expect(stravaRouteInFile('<gpx creator="Garmin Connect"><trk><name>Course</name></trk></gpx>')).toBeNull()
    expect(stravaRouteInFile('<gpx><metadata><author><link href="https://www.strava.com/athletes/1"/></author></metadata></gpx>')).toBeNull()
  })

  it('writes a route back out as its address', () => {
    expect(stravaRouteLink('12345678')).toBe('https://www.strava.com/routes/12345678')
  })
})

describe('the facts keep each leg’s Strava route', () => {
  it('keeps the ids, from an id or an address, and drops anything else', () => {
    const i = readInfo({ strava: { swim: '3381378774581309898', bike: 'https://www.strava.com/routes/3381380222793146826', run: 'not a route' } })
    expect(i.strava).toEqual({ swim: '3381378774581309898', bike: '3381380222793146826', run: null })
  })

  it('says none when no leg has one, or the facts never had any', () => {
    expect(readInfo({ strava: { swim: null, bike: '', run: 42 } }).strava).toBeNull()
    expect(readInfo({ location: 'Little Elm, Texas' }).strava).toBeNull()
    expect(readInfo({ strava: 'https://www.strava.com/routes/1' }).strava).toBeNull()
  })
})
