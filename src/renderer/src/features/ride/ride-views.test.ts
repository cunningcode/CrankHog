import { describe, expect, it } from 'vitest'
import { canExpand, expandableViews, panelViews, realMapAllowed, shownView, VIEW_LABELS } from './ride-views'

describe('ride panel views', () => {
  it('gives famous journeys the real map, and imported routes only when asked', () => {
    expect(realMapAllowed('famous', 'stelvio')).toBe(true)
    expect(realMapAllowed('famous', 'route:abc')).toBe(false)
    expect(realMapAllowed('all', 'route:abc')).toBe(true)
    expect(realMapAllowed('off', 'stelvio')).toBe(false)
  })

  it('gives a public imported course (a crew race’s) the real map under the default too, never with it off', () => {
    expect(realMapAllowed('famous', 'route:race', true)).toBe(true)
    expect(realMapAllowed('all', 'route:race', true)).toBe(true)
    expect(realMapAllowed('off', 'route:race', true)).toBe(false)
    // the rider's own, by default not public
    expect(realMapAllowed('famous', 'route:mine', false)).toBe(false)
    expect(realMapAllowed('famous', 'route:mine')).toBe(false)
  })

  it('offers 3D first when the real map is on, then the map, then the Pixel Road', () => {
    expect(panelViews({ rideAlong: true, journey: true, tiles: true })).toEqual(['3d', 'map', 'road'])
    expect(panelViews({ rideAlong: true, journey: true, tiles: false })).toEqual(['map', 'road'])
    expect(panelViews({ rideAlong: false, journey: true, tiles: true })).toEqual(['3d', 'map'])
    // no journey: the Pixel Road, or nothing at all
    expect(panelViews({ rideAlong: true, journey: false, tiles: true })).toEqual(['road'])
    expect(panelViews({ rideAlong: false, journey: false, tiles: false })).toEqual([])
  })

  it('shows the choice when it can, else the nearest thing', () => {
    expect(shownView('3d', ['road', 'map', '3d'])).toBe('3d')
    expect(shownView('road', ['road', 'map', '3d'])).toBe('road')
    // 3D with the real map off is the flat map; with no journey it's the coach's road
    expect(shownView('3d', ['road', 'map'])).toBe('map')
    expect(shownView('3d', ['road'])).toBe('road')
    // the ride-along turned off in Settings: the map, in 3D when there is one
    expect(shownView('road', ['map', '3d'])).toBe('3d')
    expect(shownView('road', ['map'])).toBe('map')
    expect(shownView('map', [])).toBeNull()
  })

  it('calls the 2D view the Pixel Road, which replaced the old flat ride-along under the same stored value', () => {
    expect(VIEW_LABELS.road.label).toBe('Pixel road')
    expect(shownView('road', ['3d', 'map', 'road'])).toBe('road')
  })

  it('opens the map and 3D to the whole window only on the real map, so Real map off never downloads it', () => {
    expect(canExpand('3d', ['3d', 'map', 'road'])).toBe(true)
    expect(canExpand('map', ['3d', 'map', 'road'])).toBe(true)
    expect(canExpand('map', ['map', 'road'])).toBe(false)
    expect(canExpand('map', ['map', 'road'], true)).toBe(false)
    expect(canExpand(null, [])).toBe(false)
    expect(canExpand(null, [], true)).toBe(false)
  })

  it('opens the Pixel Road to the whole window on any ride, while it’s riding and open on the ride screen', () => {
    // nothing to download, so with the real map off too
    expect(canExpand('road', ['map', 'road'], true)).toBe(true)
    expect(canExpand('road', ['road'], true)).toBe(true)
    // before the ride, after it, or folded away
    expect(canExpand('road', ['3d', 'map', 'road'])).toBe(false)
    expect(canExpand('road', ['road'], false)).toBe(false)
    // with the coach's road off, there's no Pixel Road to open
    expect(canExpand('road', ['3d', 'map'], true)).toBe(false)
  })

  it('switches the whole window between the views that can open to it, in tab order', () => {
    expect(expandableViews(['3d', 'map', 'road'], true)).toEqual(['3d', 'map', 'road'])
    expect(expandableViews(['3d', 'map', 'road'], false)).toEqual(['3d', 'map'])
    // with the real map off, only the Pixel Road: no switcher
    expect(expandableViews(['map', 'road'], true)).toEqual(['road'])
    expect(expandableViews(['road'], true)).toEqual(['road'])
  })
})
