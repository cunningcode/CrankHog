// The attention-span saver: a tiny endless runner that plays itself in the rail, a brainrot riding three lanes
// toward the horizon, dodging cones and picking up 67s. Its own drawing; one frame and no loop when held still.
import { useEffect, useRef } from 'react'
import { randomCast } from './art'
import { dropFrame, nextFrame } from '../features/journeys/next-frame'

const W = 156
const H = 100
const HORIZON = 30

interface Thing {
  lane: number
  z: number
  kind: 'cone' | 'coin'
}

export function Runner({ still }: { still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const g = canvas.current?.getContext('2d')
    if (!g) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.current!.width = W * dpr
    canvas.current!.height = H * dpr
    g.scale(dpr, dpr)
    let img = new Image()
    img.src = randomCast().src
    let swap = 0
    let lane = 0
    let x = 0
    let dash = 0
    let score = 67
    let things: Thing[] = []
    let spawn = 0
    const project = (l: number, z: number) => {
      const near = 1 - z
      return { x: W / 2 + l * (14 + near * 34), y: HORIZON + near * (H - HORIZON - 8), s: 6 + near * 20 }
    }
    const draw = () => {
      const sky = g.createLinearGradient(0, 0, 0, HORIZON)
      sky.addColorStop(0, '#2b0046')
      sky.addColorStop(1, '#ff2bd6')
      g.fillStyle = sky
      g.fillRect(0, 0, W, HORIZON)
      g.fillStyle = '#fffb00'
      g.beginPath()
      g.arc(W / 2, HORIZON, 12, Math.PI, 0)
      g.fill()
      g.fillStyle = '#1b6b2a'
      g.fillRect(0, HORIZON, W, H - HORIZON)
      g.fillStyle = '#3a3a4a'
      g.beginPath()
      g.moveTo(W / 2 - 22, HORIZON)
      g.lineTo(W / 2 + 22, HORIZON)
      g.lineTo(W + 20, H)
      g.lineTo(-20, H)
      g.closePath()
      g.fill()
      g.strokeStyle = '#ffffff'
      g.lineWidth = 1
      for (const l of [-0.5, 0.5]) {
        for (let k = 0; k < 6; k++) {
          const z0 = ((k / 6 + dash) % 1) as number
          const a = project(l, 1 - z0)
          const b = project(l, Math.max(0, 1 - z0 - 0.07))
          g.beginPath()
          g.moveTo(a.x, a.y)
          g.lineTo(b.x, b.y)
          g.stroke()
        }
      }
      for (const t of [...things].sort((p, q) => q.z - p.z)) {
        const p = project(t.lane, t.z)
        g.font = `${p.s}px sans-serif`
        g.textAlign = 'center'
        g.fillText(t.kind === 'cone' ? '🚧' : '6️⃣7️⃣', p.x, p.y)
      }
      const me = project(x, 0.08)
      if (img.complete && img.naturalWidth) g.drawImage(img, me.x - 15, me.y - 30, 30, 30)
      g.fillStyle = '#ffffff'
      g.font = 'bold 9px "Comic Sans MS", cursive'
      g.textAlign = 'left'
      g.fillText(`score ${score}`, 4, 10)
    }
    if (still) {
      things = [{ lane: -1, z: 0.6, kind: 'cone' }, { lane: 1, z: 0.4, kind: 'coin' }]
      draw()
      return
    }
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      dash = (dash + dt * 0.9) % 1
      spawn -= dt
      swap += dt
      if (swap > 8) {
        swap = 0
        img = new Image()
        img.src = randomCast().src
      }
      if (spawn <= 0) {
        spawn = 0.5 + Math.random() * 0.6
        things.push({ lane: Math.floor(Math.random() * 3) - 1, z: 1, kind: Math.random() < 0.35 ? 'coin' : 'cone' })
      }
      for (const t of things) t.z -= dt * 0.75
      // dodge the nearest cone in this lane, or go for a coin
      const threat = things.find((t) => t.kind === 'cone' && t.lane === lane && t.z < 0.45 && t.z > 0.05)
      if (threat) {
        const free = [-1, 0, 1].filter((l) => !things.some((t) => t.kind === 'cone' && t.lane === l && t.z < 0.45 && t.z > 0.02))
        if (free.length) lane = free.reduce((a, b) => (Math.abs(b - lane) < Math.abs(a - lane) ? b : a))
      }
      x += (lane - x) * Math.min(1, dt * 12)
      things = things.filter((t) => {
        if (t.z > 0.12) return true
        if (t.kind === 'coin' && t.lane === lane) {
          score += 67
          return false
        }
        return t.z > -0.1
      })
      draw()
      raf = nextFrame(loop)
    }
    raf = nextFrame(loop)
    return () => dropFrame(raf)
  }, [still])
  return (
    <div className="rot-runner">
      <div className="rot-eyebrow">attention span saver</div>
      <canvas ref={canvas} style={{ width: W, height: H }} aria-hidden />
    </div>
  )
}
