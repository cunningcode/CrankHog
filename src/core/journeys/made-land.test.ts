import { describe, expect, it } from 'vitest'
import type { CarvePoint } from './carve'
import { madeLand } from './made-land'

const M = 111_319.49
/** A straight road east from 45, 7, `lengthM` long. */
const road = (lengthM: number, ele: (m: number) => number, bridge?: [number, number]): CarvePoint[] =>
  Array.from({ length: Math.floor(lengthM / 10) + 1 }, (_, i) => ({
    lat: 45,
    lon: 7 + (i * 10) / (M * Math.cos(Math.PI / 4)),
    ele: ele(i * 10),
    ...(bridge ? { bridge: i * 10 >= bridge[0] && i * 10 <= bridge[1] } : {}),
  }))

const tileAt = (z: number, lat: number, lon: number) => {
  const n = 2 ** z
  const fx = ((lon + 180) / 360) * n
  const fy = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n
  return { x: Math.floor(fx), y: Math.floor(fy), i: Math.floor((fx % 1) * 256), j: Math.floor((fy % 1) * 256) }
}
const heightAt = (land: ReturnType<typeof madeLand>, lat: number, lon: number, z = 14) => {
  const t = tileAt(z, lat, lon)
  return land.heights(256, z, t.x, t.y)[t.j * 256 + t.i]!
}

describe('made-up country', () => {
  it('lies at the road’s own heights along it', () => {
    const line = road(6000, (m) => 400 + m * 0.07)
    const land = madeLand(line)
    for (const k of [20, 150, 300, 450, 580]) expect(Math.abs(heightAt(land, line[k]!.lat, line[k]!.lon) - line[k]!.ele)).toBeLessThan(1.5)
  })

  it('has a hillside round a climb and low hills away from it', () => {
    const land = madeLand(road(6000, (m) => 400 + m * 0.07))
    const off = (m: number) => heightAt(land, 45 + 400 / M, 7 + m / (M * Math.cos(Math.PI / 4)))
    expect(off(5000)).toBeGreaterThan(off(1000) + 100)
    const flat = madeLand(road(6000, () => 0))
    const t = tileAt(12, 45.03, 7.04)
    const h = flat.heights(64, 12, t.x, t.y)
    expect(Math.max(...h)).toBeGreaterThan(5)
    expect(Math.max(...h)).toBeLessThanOrEqual(50)
    expect(Math.min(...h)).toBeGreaterThanOrEqual(-0.001)
  })

  it('meets its neighbours without a step', () => {
    const land = madeLand(road(6000, (m) => 400 + 60 * Math.sin(m / 700)))
    const { x, y } = tileAt(13, 45.01, 7.03)
    const [a, b] = [land.heights(256, 13, x, y), land.heights(256, 13, x + 1, y)]
    const step = (h: Float32Array, i: number, j: number) => Math.abs(h[j * 256 + i + 1]! - h[j * 256 + i]!)
    for (let j = 0; j < 256; j += 5) expect(Math.abs(b[j * 256]! - a[j * 256 + 255]!)).toBeLessThan(step(a, 254, j) + step(b, 0, j) + 0.1)
  })

  it('drops away under a bridge', () => {
    const line = road(3000, () => 200, [1400, 1600])
    expect(heightAt(madeLand(line), line[150]!.lat, line[150]!.lon)).toBeLessThan(198.5)
  })

  it('is the same every time, and not the same for another road', () => {
    const line = road(3000, () => 0)
    const { x, y } = tileAt(13, 45.01, 7.02)
    expect(madeLand(line, 5).heights(32, 13, x, y)).toEqual(madeLand(line, 5).heights(32, 13, x, y))
    expect(madeLand(line, 5).heights(32, 13, x, y)).not.toEqual(madeLand(line, 6).heights(32, 13, x, y))
  })

  it('grows grass and woods low down, and only grass and rock high up', () => {
    const box = [6.98, 44.98, 7.08, 45.02] as const
    const kinds = (ele: number) => new Set(madeLand(road(6000, () => ele), 3).cover(box).map((p) => p.cover))
    expect(kinds(300)).toEqual(new Set(['grass', 'wood']))
    expect(kinds(2600)).toEqual(new Set(['grass', 'rock']))
    for (const p of madeLand(road(6000, () => 0), 3).cover(box)) expect(p.ring[0]).toEqual(p.ring[p.ring.length - 1])
  })

  it('paints the woods where they grow', () => {
    const land = madeLand(road(6000, () => 0), 3)
    const wood = land.cover([7.02, 45, 7.04, 45.01]).find((p) => p.cover === 'wood')!
    const lon = wood.ring.slice(0, -1).reduce((a, p) => a + p[0], 0) / (wood.ring.length - 1)
    const lat = wood.ring.slice(0, -1).reduce((a, p) => a + p[1], 0) / (wood.ring.length - 1)
    const t = tileAt(15, lat, lon)
    const px = land.picture(256, 15, t.x, t.y).slice((t.j * 256 + t.i) * 4, (t.j * 256 + t.i) * 4 + 4)
    expect([...px]).toEqual([54, 74, 42, 255])
  })
})
