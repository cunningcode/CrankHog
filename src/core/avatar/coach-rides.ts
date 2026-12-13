// The Hogbucks shop's rides for the coach on the Home infield
// (core/hogbucks/coach-shop.ts), face on like the coach: a golf cart they sit
// in and drive about, a hot dog cart they push and stand behind, and a Segway
// they glide about on. Drawn in the avatar's pixels with the Night outline, in
// two layers: behind the coach and in front of them (the cart's bonnet, the
// Segway's stem). A canopy or an umbrella goes over a pixel coach only: a
// bobblehead's photo head stands too tall under one. Nothing pink.
import { hex, mix, type Pixel } from '../pixel-road/color'
import { BRAND } from '../pixel-road/palettes'
import type { CoachRide } from '../hogbucks/coach-shop'
import { Art } from './art'

const NIGHT = hex(BRAND.night)
const P = hex
const shade = (c: Pixel, t = 0.25): Pixel => mix(c, NIGHT, t)

const INK = {
  tyre: P('#1b1d22'),
  hub: P('#9aa3ad'),
  cream: P('#efe6cf'),
  green: P('#2a7a35'),
  lamp: P('#fff3b0'),
  steel: P('#c9ccd1'),
  steelD: P('#8d949c'),
  panel: P('#f4f4f0'),
  bun: P('#d99a4e'),
  sausage: P('#a85a2a'),
  mustard: P('#f2c230'),
  canopy: P('#f2a33a'),
  stem: P('#5b616b'),
  deck: P('#3a3d44'),
} as const

/** How far the ride puts the coach's feet from the ground, art px: up on a Segway's deck, down in a golf cart's seat. */
export function rideLift(ride: CoachRide | null): number {
  return ride === 'segway' ? 3 : ride === 'golfcart' ? -7 : 0
}

/** Whether the coach glides on the ride (no steps): everything but the cart they push. */
export const rideGlides = (ride: CoachRide | null): boolean => ride === 'segway' || ride === 'golfcart'

function wheel(a: Art, x: number, y: number, r: number): void {
  a.ellipse(x, y, r, r, INK.tyre)
  a.ellipse(x, y, Math.max(1, r - 2.5), Math.max(1, r - 2.5), INK.hub)
}

/**
 * The ride's layer behind the coach (`back`) or in front (`front`), on an art the size of the coach's scene, the coach
 * standing at `cx` with their feet on `g`; `roof` for a coach whose head can go under a canopy or an umbrella (a pixel coach).
 */
export function drawRide(ride: CoachRide, layer: 'back' | 'front', w: number, h: number, cx: number, g: number, roof: boolean): Art {
  const a = new Art(w, h)
  switch (ride) {
    case 'segway': {
      if (layer === 'back') break
      // two wheels beside the feet, the deck under them, the stem up to a bar at the chest
      wheel(a, cx - 10, g - 2, 4)
      wheel(a, cx + 10, g - 2, 4)
      a.rect(cx - 8, g - 4, 17, 2, INK.deck)
      a.rect(cx - 1, g - 31, 2, 27, INK.stem)
      a.rect(cx - 7, g - 33, 15, 2, INK.stem)
      a.rect(cx - 8, g - 33, 2, 2, INK.tyre)
      a.rect(cx + 7, g - 33, 2, 2, INK.tyre)
      a.dot(cx, g - 20, INK.lamp)
      break
    }
    case 'golfcart': {
      if (layer === 'back') {
        // the canopy on its posts, over the seat
        if (!roof) break
        a.rect(cx - 21, g - 76, 2, 58, INK.steelD)
        a.rect(cx + 20, g - 76, 2, 58, INK.steelD)
        a.rect(cx - 25, g - 79, 51, 4, INK.cream)
        a.rect(cx - 25, g - 76, 51, 1, INK.green)
        break
      }
      // the bonnet, its green stripe and headlights, the wheels under it and the steering wheel
      wheel(a, cx - 17, g - 3, 4)
      wheel(a, cx + 17, g - 3, 4)
      // the seat's footwell is closed in, so nothing of the sitting coach shows under the bonnet
      a.rect(cx - 12, g - 6, 25, 5, shade(INK.cream, 0.3))
      a.rect(cx - 23, g - 21, 47, 16, INK.cream)
      a.rect(cx - 23, g - 21, 47, 2, shade(INK.cream, 0.12))
      a.rect(cx - 23, g - 15, 47, 2, INK.green)
      a.rect(cx - 24, g - 6, 49, 2, INK.tyre)
      a.ellipse(cx - 15, g - 10, 2, 2, INK.lamp)
      a.ellipse(cx + 15, g - 10, 2, 2, INK.lamp)
      a.ring(cx, g - 25, 4, INK.tyre)
      a.rect(cx, g - 25, 1, 5, INK.tyre)
      break
    }
    case 'hotdogcart': {
      if (layer === 'back') {
        // the umbrella over the cart, off to one side of the coach's head
        if (!roof) break
        a.rect(cx + 21, g - 70, 1, 44, INK.steelD)
        for (let i = 0; i < 7; i++) a.rect(cx + 7 + i * 4, g - 73 + Math.abs(i - 3), 4, 3 + (3 - Math.abs(i - 3)), i % 2 ? INK.panel : INK.canopy)
        break
      }
      // the cart at the coach's waist: a steel counter, a white panel with a hot dog on it, two big wheels
      wheel(a, cx - 14, g - 5, 5)
      wheel(a, cx + 14, g - 5, 5)
      a.rect(cx - 21, g - 29, 43, 3, INK.steelD)
      a.rect(cx - 20, g - 26, 41, 17, INK.steel)
      a.rect(cx - 12, g - 24, 25, 12, INK.panel)
      // the hot dog: the bun, the sausage poking out each end, a zigzag of mustard
      a.ellipse(cx, g - 18, 9, 3, INK.bun)
      a.rect(cx - 10, g - 19, 21, 2, INK.sausage)
      for (let i = -8; i <= 8; i += 2) a.dot(cx + i, g - 19 - (i % 4 === 0 ? 1 : 0), INK.mustard)
      a.rect(cx + 21, g - 27, 6, 1, INK.steelD)
      break
    }
  }
  a.outline(NIGHT)
  return a
}
