import { CROWN_COLOURS, CROWN_H, CROWN_ROWS, CROWN_W } from '@core/crew-race/scenes'
import { cn } from '../../ui/cn'

// Hog of the week's crown (core/crew-race/scenes.ts), the same pixels the
// crew's banner sits on the winner's helmet, as a small picture for the crew
// page's hog of the week card. Outlined in the Pixel Road's night.

/** The crown's pixels as runs of one colour, row by row, outline included (one pixel round it). */
const RUNS = (() => {
  const W = CROWN_W + 2
  const H = CROWN_H + 2
  const at = (x: number, y: number) => (y >= 1 && y <= CROWN_H && x >= 1 && x <= CROWN_W ? (CROWN_ROWS[y - 1]![x - 1] ?? '.') : '.')
  const grid: string[][] = []
  for (let y = 0; y < H; y++) {
    const row: string[] = []
    for (let x = 0; x < W; x++) {
      const c = at(x, y)
      if (c !== '.') row.push(c)
      else row.push(at(x - 1, y) !== '.' || at(x + 1, y) !== '.' || at(x, y - 1) !== '.' || at(x, y + 1) !== '.' ? 'outline' : '')
    }
    grid.push(row)
  }
  const out: { x: number; y: number; w: number; fill: string }[] = []
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x]!
      let w = 1
      while (row[x + w] === c) w++
      if (c) out.push({ x, y, w, fill: CROWN_COLOURS[c]! })
      x += w
    }
  })
  return { out, W, H }
})()

export function PixelCrown({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 0 ${RUNS.W} ${RUNS.H}`} shapeRendering="crispEdges" className={cn('h-4 w-auto shrink-0', className)} aria-hidden data-testid="pixel-crown">
      {RUNS.out.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </svg>
  )
}
