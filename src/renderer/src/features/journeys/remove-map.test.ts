import { describe, expect, it } from 'vitest'
import type { Map as MapLibre } from 'maplibre-gl'
import { removeMap } from './remove-map'

/** A map with these layers that writes down what's done to it. */
function fakeMap(layers: { id: string; type: string }[], failOn?: string) {
  const calls: string[] = []
  const map = {
    style: {},
    getLayersOrder: () => layers.map((l) => l.id),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    removeLayer: (id: string) => {
      if (id === failOn) throw new Error('style not loaded')
      calls.push(`removeLayer ${id}`)
      return map
    },
    remove: () => void calls.push('remove'),
  }
  return { map: map as unknown as MapLibre, calls }
}

describe('removeMap', () => {
  it('takes the custom layers off before the map goes, so their onRemove runs (MapLibre never calls it on remove)', () => {
    const { map, calls } = fakeMap([
      { id: 'ch-road', type: 'line' },
      { id: 'ch-riders', type: 'custom' },
      { id: 'labels', type: 'symbol' },
    ])
    removeMap(map)
    expect(calls).toEqual(['removeLayer ch-riders', 'remove'])
  })

  it('removes the map even when a layer will not come off', () => {
    const { map, calls } = fakeMap([{ id: 'ch-riders', type: 'custom' }], 'ch-riders')
    expect(() => removeMap(map)).toThrow('style not loaded')
    expect(calls).toEqual(['remove'])
  })

  it('removes a map that has lost its graphics, whose style and layers have already gone', () => {
    const { map, calls } = fakeMap([{ id: 'ch-riders', type: 'custom' }])
    Object.assign(map, { style: null })
    removeMap(map)
    expect(calls).toEqual(['remove'])
  })
})
