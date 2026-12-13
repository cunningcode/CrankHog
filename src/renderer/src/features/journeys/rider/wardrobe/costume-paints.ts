import * as THREE from 'three'
import { COACH_INK, COSTUME_INK, LONG_SLEEVES, type CoachCostume, type ShopCostume } from '@core/wardrobe'

// The Hogbucks shop's costumes in the kit shader: a `costume(p)` for each, the
// colour at a rest-pose point on the male's frame (kit-paint.ts), with the same
// colours the Pixel Road and the avatar use (core/wardrobe/costumes.ts). The
// torso is the jersey; past |x| 0.21 is the arm (upper arm, and the forearm too
// for long sleeves); below the hips (y < 0.98) are the legs, for the costumes
// that paint them (`COSTUME_LEGS`). Their props are models (extras-3d/costumes.ts).
// Rest pose: metres, Y up, facing +Z; waist 1.07, chest 1.31, shoulders 1.46.

/** A colour as a GLSL vec3, in the renderer's working (linear) space. */
const lin = (hex: string): string => {
  const c = new THREE.Color(hex)
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`
}
const K = COSTUME_INK

/** The costumes whose paint reaches down the legs (the jester's motley, the chef's apron and checked trousers). */
export const COSTUME_LEGS: ReadonlySet<ShopCostume> = new Set(['jester', 'chef'])
export { LONG_SLEEVES }

export const SHOP_COSTUME_GLSL: Record<ShopCostume, string> = {
  tourist: `vec3 costume(vec3 p){ float ax = abs(p.x);
    float s = ax > 0.21 ? fract(ax * 14.0) : fract(p.y * 14.0);
    return s < 0.2 ? ${lin(K.tourist.stripe)} : ${lin(K.tourist.shirt)}; }`,
  farmer: `vec3 costume(vec3 p){ float ax = abs(p.x); vec3 denim = ${lin(K.farmer.denim)};
    vec3 check = (fract((ax > 0.21 ? ax : p.x) * 18.0) < 0.25 || fract(p.y * 18.0) < 0.25) ? ${lin(K.farmer.shirtD)} : ${lin(K.farmer.shirt)};
    if (ax > 0.21) return check;
    if (p.y < 1.04) return denim;
    if (p.z > 0.0) {
      if (length(vec2(ax - 0.08, p.y - 1.3)) < 0.012) return ${lin(K.farmer.brass)};
      if (ax < 0.11 && p.y < 1.33) return denim;
      if (ax > 0.075 && ax < 0.115) return denim;
      return check; }
    if (abs(ax - (1.44 - p.y) * 0.32) < 0.02) return denim;
    return check; }`,
  suit: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return ax > 0.68 ? ${lin(K.suit.shirt)} : ${lin(K.suit.jacket)};
    if (p.z > 0.03 && p.y > 1.15 && ax < (p.y - 1.15) * 0.42) return ${lin(K.suit.shirt)};
    if (p.z > 0.03 && p.y > 1.15 && ax < (p.y - 1.15) * 0.42 + 0.012) return ${lin(K.suit.jacketD)};
    return ${lin(K.suit.jacket)}; }`,
  banana: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (jh(floor(vec2(p.x + p.z, p.y) * 70.0)) < 0.035) return ${lin(K.banana.spot)};
    if (ax > 0.21) return ${lin(K.banana.peel)};
    if (fract(atan(p.x, p.z + 0.01) * 0.796 + 0.5) < 0.06) return ${lin(K.banana.ridge)};
    return ${lin(K.banana.peel)}; }`,
  hotdog: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return ${lin(K.hotdog.bun)};
    if (p.z > 0.0 && ax < 0.13) {
      if (p.y > 1.02 && p.y < 1.44 && abs(p.x - 0.035 * sin(p.y * 55.0)) < 0.012) return ${lin(K.hotdog.mustard)};
      return p.x < -0.07 ? ${lin(K.hotdog.sausageL)} : ${lin(K.hotdog.sausage)}; }
    return ${lin(K.hotdog.bun)}; }`,
  dino: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return ${lin(K.dino.green)};
    if (p.z > 0.04 && ax < 0.1) return fract(p.y * 20.0) < 0.15 ? ${lin(K.dino.greenD)} * 0.4 + ${lin(K.dino.belly)} * 0.6 : ${lin(K.dino.belly)};
    if (p.z < 0.0 && jh(floor(vec2(p.x, p.y) * 25.0)) < 0.14) return ${lin(K.dino.greenD)};
    return ${lin(K.dino.green)}; }`,
  astro: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return (abs(ax - 0.46) < 0.012 || ax > 0.68) ? ${lin(K.astro.seam)} : ${lin(K.astro.suit)};
    if (abs(p.y - 1.12) < 0.008 || abs(p.y - 1.4) < 0.008) return ${lin(K.astro.seam)};
    if (p.z > 0.05 && ax < 0.07 && p.y > 1.2 && p.y < 1.32) return length(vec2(p.x - 0.035, p.y - 1.29)) < 0.012 ? ${lin(K.astro.light)} : ${lin(K.astro.panel)};
    return ${lin(K.astro.suit)}; }`,
  jester: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (p.y < 0.98) return p.x < 0.0 ? ${lin(K.jester.gold)} : ${lin(K.jester.red)};
    if (ax > 0.21) return p.x < 0.0 ? ${lin(K.jester.red)} : ${lin(K.jester.gold)};
    vec2 q = vec2(atan(p.x, p.z + 0.01) * 0.22, p.y);
    float a = floor((q.x + q.y) * 12.0) + floor((q.x - q.y) * 12.0);
    return mod(a, 2.0) < 0.5 ? ${lin(K.jester.red)} : ${lin(K.jester.gold)}; }`,
  hogsuit: `vec3 costume(vec3 p){ float ax = abs(p.x);
    float fur = jh(floor(vec2(p.x + p.z, p.y) * 90.0));
    if (ax > 0.21) return (ax > 0.66 && ax < 0.69) ? ${lin(K.hogsuit.brownD)} : fur < 0.18 ? ${lin(K.hogsuit.brownD)} : ${lin(K.hogsuit.brown)};
    if (p.z > 0.0 && ax < 0.005 && p.y > 1.08) return ${lin(K.hogsuit.nostril)};
    if (p.z > 0.03 && ax < 0.12 && p.y < 1.4) return fur < 0.12 ? ${lin(K.hogsuit.snoutEnd)} : ${lin(K.hogsuit.snout)};
    return fur < 0.18 ? ${lin(K.hogsuit.brownD)} : ${lin(K.hogsuit.brown)}; }`,
  chef: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (p.y < 0.98) {
      if (p.z > -0.06 && p.y > 0.56) return abs(p.y - 0.58) < 0.008 ? ${lin(K.chef.whiteD)} : ${lin(K.chef.white)};
      return mod(floor(p.x * 60.0) + floor(p.y * 60.0), 2.0) < 0.5 ? ${lin(K.chef.check)} : ${lin('#8a919c')}; }
    if (ax > 0.21) return ${lin(K.chef.white)};
    if (p.y > 1.5 && ax < 0.1) return ${lin(K.chef.whiteD)};
    if (abs(p.y - 1.06) < 0.007) return ${lin(K.chef.whiteD)};
    if (p.z > 0.05 && (abs(p.y - 1.15) < 0.011 || abs(p.y - 1.23) < 0.011 || abs(p.y - 1.31) < 0.011) && abs(ax - 0.05) < 0.011) return ${lin(K.chef.button)};
    return ${lin(K.chef.white)}; }`,
  lifeguard: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21 || (ax > 0.15 && p.y > 1.38)) return SKIN_TONE;
    if (p.y > 1.47 || (ax > 0.13 && p.y > 1.36)) return ${lin(K.lifeguard.red)};
    return ${lin(K.lifeguard.top)}; }`,
}

const C = COACH_INK

/**
 * The coach outfits (the Hogbucks shop's, core/wardrobe/costumes.ts COACH_INK): a tracksuit with a stripe along each arm
 * and down each side and a zip; a toga over the left shoulder, the right bare, a purple border along the drape and a gold
 * belt; Santa's red with white fur, a black belt and its buckle.
 */
export const COACH_COSTUME_GLSL: Record<CoachCostume, string> = {
  tracksuit: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return p.y > 1.478 ? ${lin(C.tracksuit.stripe)} : ${lin(C.tracksuit.base)};
    if (p.y < 1.0 || p.y > 1.5) return ${lin(C.tracksuit.dark)};
    if (abs(p.z) < 0.018 && ax > 0.1) return ${lin(C.tracksuit.stripe)};
    if (p.z > 0.0 && ax < 0.006) return ${lin(C.tracksuit.zip)};
    return ${lin(C.tracksuit.base)}; }`,
  toga: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return p.x > 0.0 ? ${lin(C.toga.cloth)} : SKIN_TONE;
    float edge = -0.2 + (p.y - 1.0) * 0.55;
    if (p.y > 1.03 && p.x < edge - 0.028) return SKIN_TONE;
    if (p.y > 1.03 && p.x < edge) return ${lin(C.toga.border)};
    if (abs(p.y - 1.07) < 0.012) return ${lin(C.toga.belt)};
    return fract(p.x * 20.0) < 0.15 ? ${lin(C.toga.fold)} : ${lin(C.toga.cloth)}; }`,
  santa: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21) return ${lin(C.santa.red)};
    if (p.y < 1.02 || p.y > 1.48) return ${lin(C.santa.fur)};
    if (abs(p.y - 1.09) < 0.018) return (p.z > 0.0 && ax < 0.035) ? ${lin(C.santa.buckle)} : ${lin(C.santa.belt)};
    if (p.z > 0.0 && ax < 0.022) return ${lin(C.santa.fur)};
    return ${lin(C.santa.red)}; }`,
  guard: `vec3 costume(vec3 p){ float ax = abs(p.x);
    if (ax > 0.21 || (ax > 0.15 && p.y > 1.38)) return SKIN_TONE;
    if (p.y > 1.46) return ${lin(C.guard.red)};
    if (p.z > 0.0 && length(vec2(ax, p.y - 1.29)) < 0.016) return ${lin(C.guard.whistle)};
    if (p.z > 0.0 && p.y > 1.30 && abs(ax - (p.y - 1.30) * 0.5) < 0.006) return ${lin(C.guard.red)};
    return ${lin(C.guard.top)}; }`,
}
