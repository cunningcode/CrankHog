// The Hogbucks shop's costumes (look.ts ShopCostume), as data every renderer
// shares: their colours, what they do to the legs, which have long sleeves, and
// the one rule for their headgear. Each renderer draws the costume itself (the
// Pixel Road in pixel-road/costumes-shop.ts and extras/costume.ts, 3D in the kit
// shader and extras-3d/costumes.ts, the avatar in avatar/costumes.ts), from
// these colours, so the three never drift apart. Nothing here is pink: Sir Loin
// is the only pink thing on the road, so the hog costume is brown.
import { SHOP_COSTUMES, type BikeLook, type CoachCostume, type JerseyLook, type Look, type PantsLook, type ShopCostume } from './look'

export const isShopCostume = (pattern: string): pattern is ShopCostume => (SHOP_COSTUMES as readonly string[]).includes(pattern)

/** The shop costume a jersey is, or null. */
export const shopCostume = (j: JerseyLook): ShopCostume | null => (isShopCostume(j.pattern) ? j.pattern : null)

/** Each costume's colours, by name (the renderers' own palettes for these pieces). */
export const COSTUME_INK = {
  tourist: { shirt: '#efe6cf', shirtD: '#cbbf9f', stripe: '#6fa8d6', hat: '#c8b48a', hatD: '#a8946a', band: '#7a5230', bag: '#1fa59a', bagD: '#137a72', camera: '#1b1d22', lens: '#6b7380', silver: '#c9ccd1', strap: '#2a2f3c', socks: '#f4f4f0', sandal: '#8a5a33' },
  farmer: { shirt: '#b8302a', shirtD: '#7a1f1a', denim: '#3d5a8a', denimD: '#2c4268', brass: '#d9a82a', straw: '#e2c46a', strawD: '#c4a24a', band: '#a8212b', wood: '#b07a45', woodD: '#7a5230', tine: '#c9ccd1', boots: '#5a3a1e' },
  suit: { jacket: '#2b3a55', jacketD: '#1e2a40', shirt: '#cfe0f2', tie: '#9b1c2c', tieD: '#6e1220', stripe: '#f2c230', trousers: '#3a3f4a', shoes: '#15161a', case: '#6b4428', caseD: '#4a2e18', clasp: '#f2c230', rack: '#9aa3ad' },
  banana: { peel: '#f5d33a', peelD: '#d4a92a', ridge: '#e0b52a', spot: '#8a5a2a', tip: '#5a3a1e', stalk: '#8a8a3a', stalkD: '#5a5a24' },
  hotdog: { bun: '#d99a4e', bunD: '#b07a38', bunL: '#f0c27a', sausage: '#b8553a', sausageD: '#8f3d28', sausageL: '#d48a55', mustard: '#f2c230', mustardD: '#c9a227' },
  dino: { green: '#3f9a4a', greenD: '#2c6e34', belly: '#b4dc78', teeth: '#f4f4f0', eye: '#f2c230', pupil: '#1b1d22', claw: '#efe6cf' },
  astro: { suit: '#eef1f5', suitD: '#c9d1dc', seam: '#9aa3ad', visor: '#d9a82a', visorL: '#fff3b0', panel: '#2456c9', light: '#37b858', tether: '#c9d1dc', boots: '#b9c0c8' },
  jester: { red: '#c8102e', redD: '#8f0b20', gold: '#f2c230', goldD: '#b8862b', green: '#2fa35a', bell: '#f2c230', bellD: '#8a6a1e' },
  hogsuit: { brown: '#8a5a3a', brownD: '#6b4428', belly: '#b07a50', snout: '#c4946a', snoutEnd: '#a87850', nostril: '#3b2518', trotter: '#3b2518' },
  chef: { white: '#f4f4f0', whiteD: '#c9d1dc', button: '#3a3d44', trousers: '#5b616b', check: '#3a3d44', whisk: '#aab3bd', handle: '#a8212b', cage: '#2a2f3c' },
  lifeguard: { top: '#f2c230', topD: '#c9a227', red: '#c42a2a', redD: '#8f1d1d', zinc: '#f4f4f0', whistle: '#d9dde3', cord: '#c42a2a' },
} as const satisfies Record<ShopCostume, Record<string, string>>

/**
 * The coach outfits' colours (look.ts CoachCostume), for every renderer. Never pink and never the rider's blue, the rule
 * for whoever rides beside them (pixel-road/colour-rules.ts `pinkJersey`): the reds are deep, well under its lightness,
 * and the toga's border purple.
 */
export const COACH_INK = {
  tracksuit: { base: '#1f7a5c', dark: '#155a43', stripe: '#f4f4f0', zip: '#c9ccd1' },
  toga: { cloth: '#f4f1e6', fold: '#d9d3c2', border: '#5b3a8c', belt: '#d9a82a', sandal: '#8a5a33' },
  santa: { red: '#8c1a10', dark: '#64120b', fur: '#f4f4f0', belt: '#1b1d22', buckle: '#f2c230', boots: '#1b1d22' },
  guard: { top: '#f2c230', topD: '#c9a227', red: '#8c1a10', whistle: '#d9dde3' },
} as const satisfies Record<CoachCostume, Record<string, string>>

/** A whole suit down to the shoes, all one colour (the knickers' socks cover the shin in every renderer). */
const whole = (c: string, shoes: string): PantsLook => ({ pattern: 'knickers', base: c, trim: c, socks: c, shoes })

/**
 * What a costume wears on the legs, in place of the rider's own pants while it's on (resolveLook): khaki shorts, white
 * socks and sandals; dungarees; trousers; a whole suit; red shorts. The hot dog keeps the rider's own.
 */
export const COSTUME_PANTS: Readonly<Partial<Record<ShopCostume, PantsLook>>> = {
  tourist: { pattern: 'knickers', base: COSTUME_INK.tourist.hat, trim: COSTUME_INK.tourist.socks, socks: COSTUME_INK.tourist.socks, shoes: COSTUME_INK.tourist.sandal },
  farmer: { pattern: 'jeans', base: COSTUME_INK.farmer.denim, trim: '#5a7aaa', socks: '#e8ecf0', shoes: COSTUME_INK.farmer.boots },
  suit: { pattern: 'tights', base: COSTUME_INK.suit.trousers, trim: COSTUME_INK.suit.trousers, socks: '#1b1d22', shoes: COSTUME_INK.suit.shoes },
  banana: whole(COSTUME_INK.banana.peel, COSTUME_INK.banana.tip),
  dino: whole(COSTUME_INK.dino.green, COSTUME_INK.dino.greenD),
  astro: whole(COSTUME_INK.astro.suit, COSTUME_INK.astro.boots),
  jester: { pattern: 'knickers', base: COSTUME_INK.jester.red, trim: COSTUME_INK.jester.gold, socks: COSTUME_INK.jester.gold, shoes: COSTUME_INK.jester.green },
  hogsuit: whole(COSTUME_INK.hogsuit.brown, COSTUME_INK.hogsuit.trotter),
  chef: { pattern: 'tights', base: COSTUME_INK.chef.trousers, trim: COSTUME_INK.chef.trousers, socks: '#1b1d22', shoes: '#1b1d22' },
  lifeguard: { pattern: 'bibs', base: COSTUME_INK.lifeguard.red, trim: COSTUME_INK.lifeguard.red, socks: '#f4f4f0' },
}

/** Whether a jersey is a costume that wears its own on the legs (so the pants chosen don't show while it's on). */
export const costumeCoversLegs = (j: JerseyLook): boolean => {
  const c = shopCostume(j)
  return c !== null && COSTUME_PANTS[c] !== undefined
}

/** The costumes with sleeves to the wrist; the lifeguard's is a vest (bare arms), the rest short. */
export const LONG_SLEEVES: ReadonlySet<ShopCostume> = new Set(['suit', 'banana', 'dino', 'astro', 'jester', 'hogsuit', 'chef'])

/**
 * Whether the costume's own headgear goes on (its hat, hood, helmet or stalk): only with no hat worn from the hat slot,
 * which wins, as two hats on one head make no sense.
 */
export const costumeHat = (look: Pick<Look, 'hat'>): boolean => look.hat.kind === 'none'

/** The frames built like the road bike: the wardrobe's own, bar the chariot, and the gold-plated bike. */
const ROAD_BUILT: ReadonlySet<BikeLook['frame']> = new Set(['road', 'steel', 'aero', 'track', 'tt', 'gravel', 'mtb', 'gold'])

/**
 * Whether a bike has the places a costume carries things on it: a rack over the back wheel (the briefcase) and a
 * bottle cage on the down tube (the whisk). Only a frame built like the road bike's does; the chariot and the shop's
 * other bikes (a penny-farthing, a unicycle, a recumbent, a trolley…) have neither, so those props stay off them.
 */
export const carriesBikeKit = (frame: BikeLook['frame']): boolean => ROAD_BUILT.has(frame)
