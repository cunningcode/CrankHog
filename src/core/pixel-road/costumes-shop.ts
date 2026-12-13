// The Hogbucks shop's costumes on the Pixel Road's rider: the colour of each
// stand-in pixel of the jersey (the torso, its shade line and the sleeve), in
// the seated rider's space, the way the minutes ladder's costumes are painted
// (sprites-wardrobe.ts `costume`). Their props (hats, a camera, a pitchfork, the
// tie, the tail...) are drawn round the sprite with the extras (extras/costume.ts),
// and their legs are the look's pants (core/wardrobe/costumes.ts).
import { COSTUME_INK, darken, type ShopCostume } from '../wardrobe'
import { mhash } from './extras/pen'
import type { CostumePart } from './sprites-wardrobe'

/** Up the spine from the hip (0) to the shoulder (12.8), seated. */
const along = (x: number, y: number): number => (x + 5) * 0.78 - (y + 23) * 0.625
/** Across the torso: the back negative, the chest and belly positive (the shade line is at about 2.2). */
const across = (x: number, y: number): number => (x + 5) * 0.62 + (y + 23) * 0.78
const mod = (n: number, m: number): number => ((n % m) + m) % m

/**
 * A shop costume's colour at a stand-in pixel: on the torso (seated rider space) or its shade line, or on a sleeve (the
 * upper arm, and the forearm too for long sleeves, wherever the arm is: no detail on a sleeve depends on where it is, as
 * the shop's bikes put the arms anywhere). The far sleeve is darkened after.
 */
export function shopCostumeColour(pattern: ShopCostume, x: number, y: number, part: CostumePart, skin: string): string {
  const u = along(x, y)
  const d = across(x, y)
  const sh = part === 'shade'
  const arm = part === 'sleeve' || part === 'far-sleeve'
  switch (pattern) {
    case 'tourist': {
      // a cream shirt with thin blue hoops (the bucket hat, camera and bum bag are props)
      const k = COSTUME_INK.tourist
      if (arm) return mod(y, 3) === 0 ? k.stripe : k.shirt
      if (sh) return k.shirtD
      return mod(Math.round(u), 3) === 1 ? k.stripe : k.shirt
    }
    case 'farmer': {
      // a red check shirt under denim dungarees: the bib up the chest, a strap over the shoulder, a brass button
      const k = COSTUME_INK.farmer
      const check = mod(x, 3) === 0 || mod(y, 3) === 0 ? k.shirtD : k.shirt
      if (arm) return check
      if (u <= 1.6) return sh ? k.denimD : k.denim
      if (d >= 0.3 && u <= 8.2) {
        if (Math.round(u) === 7 && Math.round(d) === 1) return k.brass
        return sh ? k.denimD : k.denim
      }
      if (u > 7.6 && Math.abs(d - (0.6 - (u - 7.6) * 0.5)) < 0.65) return k.denim
      return sh ? k.shirtD : check
    }
    case 'suit': {
      // a navy blazer open over a pale blue shirt, the tie's knot at the collar (the tie itself flaps, a prop)
      const k = COSTUME_INK.suit
      if (arm) return k.jacket
      if (u >= 11.4 && d > 0.5) return k.tie
      if (d > 0.9 && u > 5.5) return k.shirt
      return sh ? k.jacketD : k.jacket
    }
    case 'banana': {
      // the peel, a ridge down it, brown freckles, and its dark end at the hip
      const k = COSTUME_INK.banana
      if (arm) return mhash(x + 31, y + 5) < 0.08 ? k.spot : k.peel
      if (u < 1.2 && d < 0.6) return k.tip
      if (sh) return k.peelD
      if (mhash(x + 11, y + 7) < 0.07) return k.spot
      return Math.abs(d + 0.6) < 0.4 ? k.ridge : k.peel
    }
    case 'hotdog': {
      // the sausage down the front, in the bun round the back (the bun's hump and the mustard are props)
      const k = COSTUME_INK.hotdog
      if (arm) return k.bun
      if (d > 0.5) return sh ? k.sausageD : k.sausage
      return d < -1.3 ? k.bunL : k.bun
    }
    case 'dino': {
      // green, a pale belly down the front, a few darker spots
      const k = COSTUME_INK.dino
      if (arm) return k.green
      if (sh) return darken(k.belly, 0.8)
      if (d > 1.1) return k.belly
      return mhash(x + 3, y + 40) < 0.1 ? k.greenD : k.green
    }
    case 'astro': {
      // the white suit, seams round it, a blue control panel on the chest with its green light
      const k = COSTUME_INK.astro
      if (arm) return k.suit
      if (sh) return k.suitD
      if (u > 5.5 && u < 9 && d > 0.6) return Math.round(u) === 7 && Math.round(d) === 1 ? k.light : k.panel
      return Math.round(u) === 3 || Math.round(u) === 10 ? k.seam : k.suit
    }
    case 'jester': {
      // red and gold diamonds; one sleeve gold, the other red
      const k = COSTUME_INK.jester
      if (arm) return part === 'sleeve' ? k.gold : k.red
      const red = mod(Math.floor((x + y) / 2) + Math.floor((x - y) / 2), 2) === 0
      return sh ? (red ? k.redD : k.goldD) : red ? k.red : k.gold
    }
    case 'hogsuit': {
      // brown, never pink, a paler belly down the front
      const k = COSTUME_INK.hogsuit
      if (arm) return k.brown
      if (sh) return k.brownD
      return d > 1.1 ? k.belly : k.brown
    }
    case 'chef': {
      // a white double-breasted jacket: two rows of buttons, a stand-up collar (the apron is a prop)
      const k = COSTUME_INK.chef
      if (arm) return k.white
      if (sh) return k.whiteD
      if (u >= 12) return k.whiteD
      if ((Math.round(d) === 0 || Math.round(d) === 2) && [4, 7, 10].includes(Math.round(u))) return k.button
      return k.white
    }
    case 'lifeguard': {
      // a yellow vest, red at the neck; bare arms
      const k = COSTUME_INK.lifeguard
      if (arm) return skin
      if (u >= 11.8) return k.red
      return sh ? k.topD : k.top
    }
  }
}
