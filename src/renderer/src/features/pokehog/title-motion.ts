/**
 * Makes the Hoggeymon title screen a live picture (Ray, December 2026): rain, the barn's fire flickering with embers
 * going up, the red moon breathing, the blade's runes pulsing, their light shimmering on the water, now and then a
 * soft flash of far lightning, and the whole picture drifting in slowly. Drawn over Ray's still art on a canvas, in the
 * art's own 1280 × 720 space; the colours are the art's, not the interface's. Nothing moves under Reduce Motion.
 */

export const ART_W = 1280
/** How fast the scene plays: a little under real time (Ray: "a tiny bit slower"). */
export const PACE = 0.8
export const ART_H = 720

// where things are in the art (1280 × 720)
const FIRE = { x: 240, y: 400, r: 230 }
const EMBERS = { x0: 110, x1: 400, y0: 280, y1: 470 }
const MOON = { x: 1005, y: 190, r: 70 }
const BLADE = { x: 640, y0: 330, y1: 545 }
const HILT = { x: 640, y: 272 }
const WATER = { y0: 575, y1: 650 }

interface Drop {
  x: number
  y: number
  len: number
  speed: number
}
interface Ember {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
}

export interface TitleMotion {
  /** Draws the frame at `t` ms; returns the transform for the picture's slow drift. */
  frame: (ctx: CanvasRenderingContext2D, t: number, dt: number) => { scale: number; x: number; y: number }
}

/** A small seeded generator, so the scene is the same every time it opens. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let r = Math.imul(s ^ (s >>> 15), 1 | s)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/** Flicker: a few sines at odd rates, 0 to 1. */
const flicker = (t: number, k: number): number =>
  0.5 + 0.22 * Math.sin(t / 97 + k) + 0.16 * Math.sin(t / 53 + 2 * k) + 0.12 * Math.sin(t / 31 + 3 * k)

export function titleMotion(seed = 7): TitleMotion {
  const rand = rng(seed)
  const drops: Drop[] = Array.from({ length: 170 }, () => ({
    x: rand() * (ART_W + 200),
    y: rand() * ART_H,
    len: 14 + rand() * 22,
    speed: 0.9 + rand() * 0.7,
  }))
  const embers: Ember[] = []
  const spawn = (): Ember => {
    const max = 1800 + rand() * 2200
    return {
      x: EMBERS.x0 + rand() * (EMBERS.x1 - EMBERS.x0),
      y: EMBERS.y0 + rand() * (EMBERS.y1 - EMBERS.y0),
      vx: 0.01 + rand() * 0.03,
      vy: -(0.03 + rand() * 0.05),
      life: 0,
      max,
      size: 0.8 + rand() * 1.8,
    }
  }
  for (let i = 0; i < 40; i++) {
    const e = spawn()
    e.life = rand() * e.max
    embers.push(e)
  }
  let nextFlash = 9000 + rand() * 9000
  let flashAt = -1e9

  const glow = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    colour: string,
    alpha: number,
  ): void => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, colour)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  }

  return {
    frame(ctx, now, step) {
      const t = now * PACE
      const dt = step * PACE
      ctx.clearRect(0, 0, ART_W, ART_H)
      ctx.globalCompositeOperation = 'lighter'

      // the barn's fire: a warm glow that flickers, and its light on the water
      const f = flicker(t, 0)
      glow(ctx, FIRE.x, FIRE.y, FIRE.r, 'rgba(255,120,30,0.55)', 0.25 + 0.3 * f)
      glow(ctx, FIRE.x + 40, FIRE.y - 60, FIRE.r * 0.55, 'rgba(255,190,80,0.6)', 0.15 + 0.3 * flicker(t, 1.7))
      ctx.save()
      ctx.translate(FIRE.x, (WATER.y0 + WATER.y1) / 2)
      ctx.scale(1, 0.18)
      glow(ctx, 0, 0, 260, 'rgba(255,110,30,0.5)', 0.15 + 0.2 * f)
      ctx.restore()

      // embers going up from the barn
      embers.forEach((e, i) => {
        e.life += dt
        if (e.life > e.max) {
          embers[i] = spawn()
          return
        }
        e.x += (e.vx + 0.012 * Math.sin((t + i * 300) / 400)) * dt
        e.y += e.vy * dt
        const k = e.life / e.max
        ctx.globalAlpha = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * (0.6 + 0.4 * Math.sin(t / 60 + i))
        ctx.fillStyle = k < 0.5 ? '#ffd37a' : '#ff7a2a'
        ctx.beginPath()
        ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2)
        ctx.fill()
      })

      // the red moon breathing
      const m = 0.5 + 0.5 * Math.sin(t / 2300)
      glow(ctx, MOON.x, MOON.y, MOON.r * 2.1, 'rgba(255,40,30,0.45)', 0.2 + 0.25 * m)

      // the runes on the blade, a pulse running down it, and its light on the water
      const p = 0.5 + 0.5 * Math.sin(t / 900)
      ctx.save()
      ctx.translate(BLADE.x, (BLADE.y0 + BLADE.y1) / 2)
      ctx.scale(0.22, 1)
      glow(ctx, 0, 0, (BLADE.y1 - BLADE.y0) * 0.62, 'rgba(60,230,255,0.55)', 0.2 + 0.35 * p)
      ctx.restore()
      const run = (t / 2600) % 1
      glow(
        ctx,
        BLADE.x,
        BLADE.y0 + run * (BLADE.y1 - BLADE.y0),
        34,
        'rgba(150,250,255,0.8)',
        0.55 * Math.sin(run * Math.PI),
      )
      glow(ctx, HILT.x, HILT.y, 40, 'rgba(80,235,255,0.7)', 0.3 + 0.35 * p)
      for (let i = 0; i < 6; i++) {
        const y = WATER.y0 + 6 + i * 11
        const w = 18 + 6 * Math.sin(t / 380 + i * 1.3)
        ctx.globalAlpha = (0.18 + 0.12 * p) * (1 - i / 7)
        ctx.fillStyle = '#5ee8ff'
        ctx.fillRect(BLADE.x - w / 2 + 5 * Math.sin(t / 510 + i), y, w, 1.6)
      }

      ctx.globalCompositeOperation = 'source-over'

      // rain, slanting a little with the wind
      ctx.strokeStyle = '#cfe2ff'
      ctx.lineWidth = 1
      ctx.globalAlpha = 0.22
      ctx.beginPath()
      for (const d of drops) {
        d.y += d.speed * dt
        d.x -= d.speed * dt * 0.18
        if (d.y > ART_H) {
          d.y = -d.len
          d.x = rand() * (ART_W + 200)
        }
        ctx.moveTo(d.x, d.y)
        ctx.lineTo(d.x + d.len * 0.18, d.y - d.len)
      }
      ctx.stroke()

      // far lightning: a soft, short brightening now and then, never a strobe
      if (t > nextFlash) {
        flashAt = t
        nextFlash = t + 12000 + rand() * 14000
      }
      const since = t - flashAt
      if (since < 700) {
        const a =
          since < 90
            ? since / 90
            : since < 160
              ? 1 - (since - 90) / 140
              : since < 260
                ? 0.5 + (since - 160) / 200
                : 1 - (since - 260) / 440
        ctx.globalAlpha = 0.1 * Math.max(0, Math.min(1, a))
        ctx.fillStyle = '#dfe8ff'
        ctx.fillRect(0, 0, ART_W, ART_H * 0.55)
      }
      ctx.globalAlpha = 1

      // a slow drift in and out, 40 s there and back
      const z = 0.5 - 0.5 * Math.cos((t / 40000) * Math.PI * 2)
      return { scale: 1 + 0.035 * z, x: -6 * z, y: -4 * z }
    },
  }
}
