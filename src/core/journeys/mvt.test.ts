import { describe, expect, it } from 'vitest'
import { decodeTile, tileAt, tileToLonLat } from './mvt'

// a tiny protocol-buffer writer, to build tiles the way the spec lays them out
const varint = (n: number): number[] => {
  const out: number[] = []
  let v = n
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80)
    v = Math.floor(v / 0x80)
  }
  out.push(v)
  return out
}
const key = (field: number, wire: number) => varint(field * 8 + wire)
const bytes = (field: number, b: number[]) => [...key(field, 2), ...varint(b.length), ...b]
const str = (field: number, s: string) => bytes(field, [...new TextEncoder().encode(s)])
const uint = (field: number, n: number) => [...key(field, 0), ...varint(n)]
const packed = (field: number, ns: number[]) => bytes(field, ns.flatMap(varint))
const zz = (n: number) => (n >= 0 ? n * 2 : -n * 2 - 1)
const cmd = (id: number, count: number) => id | (count << 3)
const f32 = (field: number, v: number) => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setFloat32(0, v, true)
  return [...key(field, 5), ...b]
}

const value = (v: string | number | boolean, kind?: 'sint' | 'float') =>
  typeof v === 'string' ? str(1, v) : typeof v === 'boolean' ? uint(7, v ? 1 : 0) : kind === 'sint' ? uint(6, zz(v)) : kind === 'float' ? f32(2, v) : uint(5, v)

function layer(name: string, features: number[][], keys: string[], values: number[][], extent = 4096): number[] {
  return [...uint(15, 2), ...str(1, name), ...features.flatMap((f) => bytes(2, f)), ...keys.flatMap((k) => str(3, k)), ...values.flatMap((v) => bytes(4, v)), ...uint(5, extent)]
}

describe('decodeTile', () => {
  const keys = ['class', 'brunnel', 'rank', 'name', 'ele', 'oneway']
  const values = [value('primary'), value('bridge'), value(12), value('Pont Neuf'), value(-3, 'sint'), value(true), value(1.5, 'float'), value('lake')]
  const line = [...uint(1, 7), ...packed(2, [0, 0, 1, 1, 3, 3, 4, 4]), ...uint(3, 2), ...packed(4, [cmd(1, 1), zz(10), zz(20), cmd(2, 2), zz(5), zz(0), zz(0), zz(-4)])]
  // a square with a square hole
  const polygon = [
    ...uint(3, 3),
    ...packed(2, [0, 7, 5, 6]),
    ...packed(4, [cmd(1, 1), zz(0), zz(0), cmd(2, 3), zz(100), 0, 0, zz(100), zz(-100), 0, cmd(7, 1), cmd(1, 1), zz(25), zz(-75), cmd(2, 3), 0, zz(50), zz(50), 0, 0, zz(-50), cmd(7, 1)]),
  ]
  const point = [...uint(3, 1), ...packed(2, [3, 3, 5, 5, 2, 2]), ...packed(4, [cmd(1, 1), zz(2048), zz(1024)])]
  const tile = new Uint8Array([
    ...bytes(3, layer('transportation', [line], keys, values)),
    ...bytes(3, layer('water', [polygon], keys, values, 512)),
    ...bytes(3, layer('place', [point], keys, values)),
    // a field the reader doesn't know is skipped
    ...uint(9, 1),
  ])

  it('reads lines with their tags', () => {
    const t = decodeTile(tile)
    const road = t.get('transportation')!
    expect(road.extent).toBe(4096)
    expect(road.features).toHaveLength(1)
    expect(road.features[0]).toEqual({ type: 'line', props: { class: 'primary', brunnel: 'bridge', name: 'Pont Neuf', ele: -3 }, geometry: [[[10, 20], [15, 20], [15, 16]]] })
  })

  it('closes polygon rings and keeps holes as rings', () => {
    const water = decodeTile(tile).get('water')!
    expect(water.extent).toBe(512)
    const [f] = water.features
    expect(f!.type).toBe('polygon')
    expect(f!.props).toEqual({ class: 'lake', oneway: 1.5 })
    expect(f!.geometry).toEqual([
      [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]],
      [[25, 25], [25, 75], [75, 75], [75, 25], [25, 25]],
    ])
  })

  it('reads points, booleans and whole numbers', () => {
    const place = decodeTile(tile).get('place')!.features[0]!
    expect(place.type).toBe('point')
    expect(place.props).toEqual({ name: 'Pont Neuf', oneway: true, rank: 12 })
    expect(place.geometry).toEqual([[[2048, 1024]]])
  })

  it('decodes only the layers asked for', () => {
    expect([...decodeTile(tile, ['place']).keys()]).toEqual(['place'])
  })

  it('throws on a tile cut short', () => {
    expect(() => decodeTile(tile.subarray(0, 30))).toThrow(/cut short/)
  })
})

describe('tile coordinates', () => {
  it('round-trips a position through its tile', () => {
    const lon = -96.94373
    const lat = 33.1568
    const t = tileAt(14, lon, lat)
    expect([t.x, t.y]).toEqual([3779, 6590])
    const [lo, la] = tileToLonLat(14, t.x, t.y, 4096, t.fx * 4096, t.fy * 4096)
    expect(lo).toBeCloseTo(lon, 9)
    expect(la).toBeCloseTo(lat, 9)
  })
})

describe('a broken tile', () => {
  const keys = ['class']
  const values = [value('primary')]
  const lineAt = (x: number, y: number) => [...uint(3, 2), ...packed(2, [0, 0]), ...packed(4, [cmd(1, 1), zz(x), zz(y), cmd(2, 1), zz(10), zz(0)])]

  it('skips a layer with no sensible extent', () => {
    for (const extent of [0, 1 << 20]) {
      const tile = new Uint8Array(bytes(3, layer('transportation', [lineAt(10, 10)], keys, values, extent)))
      expect(decodeTile(tile).has('transportation')).toBe(false)
    }
  })

  it('drops a line with a point far outside the tile, and keeps the rest', () => {
    const tile = new Uint8Array(bytes(3, layer('transportation', [lineAt(1e9, 5), lineAt(-5000, 5), lineAt(4200, 20)], keys, values)))
    expect(decodeTile(tile).get('transportation')!.features.map((f) => f.geometry)).toEqual([[[[4200, 20], [4210, 20]]]])
  })

  it('skips a feature that draws before it moves, and keeps the others', () => {
    const bad = [...uint(3, 2), ...packed(2, [0, 0]), ...packed(4, [cmd(2, 1), zz(5), zz(5)])]
    const tile = new Uint8Array(bytes(3, layer('transportation', [bad, lineAt(1, 1)], keys, values)))
    expect(decodeTile(tile).get('transportation')!.features).toHaveLength(1)
  })
})
