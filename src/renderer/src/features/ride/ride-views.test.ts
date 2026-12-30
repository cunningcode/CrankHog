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

  it('offers 3D first on every ride, then the map on a real road, then the Pixel Road', () => {
    expect(panelViews({ rideAlong: true, journey: true, road: true })).toEqual(['3d', 'map', 'road'])
    expect(panelViews({ rideAlong: false, journey: true, road: true })).toEqual(['3d', 'map'])
    // a Flat ride or a demo route: nowhere on a map, but a road all the same
    expect(panelViews({ rideAlong: true, journey: false, road: true })).toEqual(['3d', 'road'])
    // before the ride there's no road yet: the Pixel Road, or nothing at all
    expect(panelViews({ rideAlong: true, journey: false, road: false })).toEqual(['road'])
    expect(panelViews({ rideAlong: false, journey: false, road: false })).toEqual([])
  })

  it('shows the choice when it can, else the nearest thing', () => {
    expect(shownView('3d', ['road', 'map', '3d'])).toBe('3d')
    expect(shownView('road', ['road', 'map', '3d'])).toBe('road')
    // before the ride starts, 3D is the coach's road; a Flat ride has no map, so 3D
    expect(shownView('3d', ['road'])).toBe('road')
    expect(shownView('map', ['3d', 'road'])).toBe('3d')
    // the ride-along turned off in Settings: the map, in 3D when there is one
    expect(shownView('road', ['map', '3d'])).toBe('3d')
    expect(shownView('road', ['map'])).toBe('map')
    expect(shownView('map', [])).toBeNull()
  })

  it('calls the 2D view the Pixel Road, which replaced the old flat ride-along under the same stored value', () => {
    expect(VIEW_LABELS.road.label).toBe('Pixel road')
    expect(shownView('road', ['3d', 'map', 'road'])).toBe('road')
  })

  it('opens 3D to the whole window on any ride, and the map only where it’s the real one', () => {
    expect(canExpand('3d', ['3d', 'map', 'road'])).toBe(true)
    expect(canExpand('3d', ['3d', 'road'])).toBe(true)
    expect(canExpand('map', ['3d', 'map', 'road'], { tiles: true })).toBe(true)
    expect(canExpand('map', ['3d', 'map', 'road'])).toBe(false)
    expect(canExpand('map', ['3d', 'map', 'road'], { roadReady: true })).toBe(false)
    expect(canExpand(null, [])).toBe(false)
    expect(canExpand(null, [], { roadReady: true, tiles: true })).toBe(false)
  })

  it('opens the Pixel Road to the whole window on any ride, while it’s riding and open on the ride screen', () => {
    // nothing to download, so with the real map off too
    expect(canExpand('road', ['map', 'road'], { roadReady: true })).toBe(true)
    expect(canExpand('road', ['road'], { roadReady: true })).toBe(true)
    // before the ride, after it, or folded away
    expect(canExpand('road', ['3d', 'map', 'road'])).toBe(false)
    expect(canExpand('road', ['road'], { roadReady: false })).toBe(false)
    // with the coach's road off, there's no Pixel Road to open
    expect(canExpand('road', ['3d', 'map'], { roadReady: true })).toBe(false)
  })

  it('switches the whole window between the views that can open to it, in tab order', () => {
    expect(expandableViews(['3d', 'map', 'road'], { roadReady: true, tiles: true })).toEqual(['3d', 'map', 'road'])
    expect(expandableViews(['3d', 'map', 'road'], { tiles: true })).toEqual(['3d', 'map'])
    // with the real map off, 3D and the Pixel Road
    expect(expandableViews(['3d', 'map', 'road'], { roadReady: true })).toEqual(['3d', 'road'])
    expect(expandableViews(['road'], { roadReady: true })).toEqual(['road'])
  })
})
