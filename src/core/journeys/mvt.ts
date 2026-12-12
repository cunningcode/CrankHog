// A vector map tile read into plain features: the Mapbox Vector Tile format
// (version 2, github.com/mapbox/vector-tile-spec), protocol buffers read by
// hand. Course prep reads the base map's own tiles (OpenFreeMap, the
// OpenMapTiles schema) for the bridges, the water and the place names along a
// route; only the layers it asks for are decoded.

export type TileValue = string | number | boolean

export interface TileFeature {
  type: 'point' | 'line' | 'polygon'
  props: Record<string, TileValue>
  /**
   * In tile units (0 to the layer's extent, y down): a point feature's points, a line's lines, or a polygon's
   * rings (outer rings one way round, holes the other; the even-odd rule tells inside from out).
   */
  geometry: [number, number][][]
}

export interface TileLayer {
  name: string
  extent: number
  features: TileFeature[]
}

class Reader {
  pos = 0
  private view: DataView
  constructor(readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  }
  get done(): boolean {
    return this.pos >= this.buf.length
  }
  varint(): number {
    let result = 0
    let mul = 1
    for (;;) {
      if (this.pos >= this.buf.length) throw new Error('vector tile: cut short')
      const b = this.buf[this.pos++]!
      result += (b & 0x7f) * mul
      if (b < 0x80) return result
      mul *= 128
      if (mul > 2 ** 63) throw new Error('vector tile: bad varint')
    }
  }
  /** A field's key: its number and wire type. */
  key(): { field: number; wire: number } {
    const k = this.varint()
    return { field: Math.floor(k / 8), wire: k & 7 }
  }
  bytes(): Uint8Array {
    const len = this.varint()
    const end = this.pos + len
    if (end > this.buf.length) throw new Error('vector tile: cut short')
    const out = this.buf.subarray(this.pos, end)
    this.pos = end
    return out
  }
  float(): number {
    const v = this.view.getFloat32(this.pos, true)
    this.pos += 4
    return v
  }
  double(): number {
    const v = this.view.getFloat64(this.pos, true)
    this.pos += 8
    return v
  }
  skip(wire: number): void {
    if (wire === 0) this.varint()
    else if (wire === 1) this.pos += 8
    else if (wire === 2) this.pos += this.varint()
    else if (wire === 5) this.pos += 4
    else throw new Error(`vector tile: unknown wire type ${wire}`)
    if (this.pos > this.buf.length) throw new Error('vector tile: cut short')
  }
  /** A packed run of varints. */
  packed(): number[] {
    const r = new Reader(this.bytes())
    const out: number[] = []
    while (!r.done) out.push(r.varint())
    return out
  }
}

const utf8 = new TextDecoder('utf-8')
const zigzag = (n: number) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2)

function readValue(buf: Uint8Array): TileValue | null {
  const r = new Reader(buf)
  let v: TileValue | null = null
  while (!r.done) {
    const { field, wire } = r.key()
    if (field === 1 && wire === 2) v = utf8.decode(r.bytes())
    else if (field === 2 && wire === 5) v = r.float()
    else if (field === 3 && wire === 1) v = r.double()
    else if (field === 4 && wire === 0) {
      const n = r.varint()
      // int64: a negative number comes as its two's complement, 10 bytes long
      v = n >= 2 ** 63 ? n - 2 ** 64 : n
    } else if (field === 5 && wire === 0) v = r.varint()
    else if (field === 6 && wire === 0) v = zigzag(r.varint())
    else if (field === 7 && wire === 0) v = r.varint() !== 0
    else r.skip(wire)
  }
  return v
}

const TYPES = { 1: 'point', 2: 'line', 3: 'polygon' } as const

/** Points further outside the tile than this many tile widths are nonsense (a tile's buffer is a small fraction of one). */
const OUTSIDE = 1
/** Extents a tile may have: 4096 almost always, 256 to 16384 seen. */
const MAX_EXTENT = 1 << 16

/**
 * A feature's command stream (MoveTo, LineTo, ClosePath, with zigzag deltas) as its points, lines or rings. A part
 * with a point far outside the tile is left out; a stream that draws before it moves throws (the feature is skipped).
 */
function readGeometry(cmds: readonly number[], type: TileFeature['type'], extent: number): [number, number][][] {
  const lo = -OUTSIDE * extent
  const hi = (1 + OUTSIDE) * extent
  const out: [number, number][][] = []
  let x = 0
  let y = 0
  let cur: [number, number][] | null = null
  for (let i = 0; i < cmds.length; ) {
    const c = cmds[i++]!
    const id = c & 7
    const count = Math.floor(c / 8)
    if (id === 1 || id === 2) {
      for (let k = 0; k < count && i + 1 < cmds.length; k++) {
        x += zigzag(cmds[i++] ?? 0)
        y += zigzag(cmds[i++] ?? 0)
        // a MoveTo starts a new point run (points: one per MoveTo point), line or ring
        if (id === 1 && (type !== 'point' || !cur)) {
          cur = []
          out.push(cur)
        }
        if (!cur) throw new Error('vector tile: LineTo before MoveTo')
        cur.push([x, y])
      }
    } else if (id === 7) {
      if (cur && cur.length > 0) cur.push([cur[0]![0], cur[0]![1]])
    } else break
  }
  return out.filter((g) => g.length > 0 && g.every(([px, py]) => px >= lo && px <= hi && py >= lo && py <= hi))
}

function readLayer(buf: Uint8Array, wanted: ReadonlySet<string> | null): TileLayer | null {
  const r = new Reader(buf)
  let name = ''
  let extent = 4096
  const keys: string[] = []
  const values: (TileValue | null)[] = []
  const raw: Uint8Array[] = []
  while (!r.done) {
    const { field, wire } = r.key()
    if (field === 1 && wire === 2) {
      name = utf8.decode(r.bytes())
      if (wanted && !wanted.has(name)) return null
    } else if (field === 2 && wire === 2) raw.push(r.bytes())
    else if (field === 3 && wire === 2) keys.push(utf8.decode(r.bytes()))
    else if (field === 4 && wire === 2) values.push(readValue(r.bytes()))
    else if (field === 5 && wire === 0) extent = r.varint()
    else r.skip(wire)
  }
  if (wanted && !wanted.has(name)) return null
  // a layer that doesn't say how big its tile is can't be placed
  if (!Number.isInteger(extent) || extent < 1 || extent > MAX_EXTENT) return null
  const features: TileFeature[] = []
  for (const f of raw) {
    try {
      const fr = new Reader(f)
      let tags: number[] = []
      let type = 0
      let cmds: number[] = []
      while (!fr.done) {
        const { field, wire } = fr.key()
        if (field === 2 && wire === 2) tags = fr.packed()
        else if (field === 3 && wire === 0) type = fr.varint()
        else if (field === 4 && wire === 2) cmds = fr.packed()
        else fr.skip(wire)
      }
      const kind = TYPES[type as 1 | 2 | 3]
      if (!kind) continue
      const props: Record<string, TileValue> = {}
      for (let k = 0; k + 1 < tags.length; k += 2) {
        const key = keys[tags[k]!]
        const value = values[tags[k + 1]!]
        if (key !== undefined && value !== undefined && value !== null) props[key] = value
      }
      const geometry = readGeometry(cmds, kind, extent)
      if (geometry.length) features.push({ type: kind, props, geometry })
    } catch {
      // one bad feature doesn't spoil the tile
    }
  }
  return { name, extent, features }
}

/** The tile's layers by name: only `layers` when given. Throws on a tile that isn't one. */
export function decodeTile(bytes: Uint8Array, layers?: readonly string[]): Map<string, TileLayer> {
  const wanted = layers ? new Set(layers) : null
  const out = new Map<string, TileLayer>()
  const r = new Reader(bytes)
  while (!r.done) {
    const { field, wire } = r.key()
    if (field === 3 && wire === 2) {
      const layer = readLayer(r.bytes(), wanted)
      if (layer) out.set(layer.name, layer)
    } else r.skip(wire)
  }
  return out
}

/** A point in a tile (z/x/y, in tile units of `extent`) as [lon, lat]. */
export function tileToLonLat(z: number, x: number, y: number, extent: number, px: number, py: number): [number, number] {
  const n = 2 ** z
  const lon = ((x + px / extent) / n) * 360 - 180
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI
  return [lon, lat]
}

/** The tile at zoom `z` that holds (lon, lat), with the fraction across it. */
export function tileAt(z: number, lon: number, lat: number): { x: number; y: number; fx: number; fy: number } {
  const n = 2 ** z
  const tx = ((lon + 180) / 360) * n
  const ty = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n
  const x = Math.min(n - 1, Math.max(0, Math.floor(tx)))
  const y = Math.min(n - 1, Math.max(0, Math.floor(ty)))
  return { x, y, fx: tx - x, fy: ty - y }
}
