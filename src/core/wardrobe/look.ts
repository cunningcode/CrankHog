// What the rider wears on the road, as data every rider draws from: the 2D
// ride-along cyclist, the 3D one, and the avatar on the profile. Each piece
// names a shape or a pattern and its colours; the renderers know how to draw
// every shape and pattern, so they can't drift apart. Colours are #rrggbb, or
// ACCENT for the theme's accent (today's jersey), swapped in by resolveLook.
// The body (sex, skin, hair) isn't worn: it's chosen, all of it free.
//
// The extras (December 2026: a hat over the helmet, something on the face or
// the back, bits on the bike, the wheels, a trail, a pet and an aura) are one
// drawing each, so their looks are just which one, and a number for the three
// that grow with the minutes trained (the ducklings, the beard, the egg's
// cracks). Each has a 'none' that draws nothing.

export type Slot = 'helmet' | 'jersey' | 'pants' | 'bike' | 'eyewear' | ExtraSlot
/** The slots that came with the minutes ladder, each kept as its own field of `settings.wardrobe`. */
export type ExtraSlot = 'hat' | 'face' | 'back' | 'bits' | 'wheels' | 'trail' | 'pet' | 'aura'
export const EXTRA_SLOTS: readonly ExtraSlot[] = ['hat', 'face', 'back', 'bits', 'wheels', 'trail', 'pet', 'aura']
export const SLOTS: readonly Slot[] = ['helmet', 'jersey', 'pants', 'bike', 'eyewear', ...EXTRA_SLOTS]

/** Stands for the theme accent until resolveLook swaps it for a colour. */
export const ACCENT = 'accent'

/** The rider's skin before they choose one (body.ts has the rest), the same on every rider. */
export const SKIN = '#efb98f'
/** Mitts, the same with every kit (bare hands under armour). */
export const GLOVES = '#17191e'

export interface HelmetLook {
  /**
   * cap is a cotton cycling cap, its short peak flipped up; mtb is a trail helmet with a visor peak over the eyes;
   * propeller is a beanie with a propeller on top that spins with speed.
   */
  shape: 'road' | 'aero' | 'leather' | 'visor' | 'crested' | 'cap' | 'mtb' | 'propeller'
  shell: string
  /**
   * The stripe on a road helmet, the straps on a leather one, the visor's lens, the crested helm's rims, the band
   * round a cap (and its peak), a trail helmet's peak, the propeller beanie's button and stripe.
   */
  trim: string
  /** The crested helm's plume, front to back over the top; the propeller's blades. */
  crest?: string
  /** Dots of the trim colour all over the shell. */
  dots?: boolean
}

export interface JerseyLook {
  /**
   * cuirass is a bronze breastplate, sculpted like a chest, with bare arms. stripes run up and down, thin; chevron is a
   * V across the chest, point down; halves splits the jersey down the middle (front and back from the side); fade runs
   * from the base at the waist to the trim at the shoulders; checker is a chequered flag; flames lick up from the hem.
   */
  pattern: 'plain' | 'band' | 'hoops' | 'sash' | 'dots' | 'lanes' | 'cuirass' | 'stripes' | 'chevron' | 'halves' | 'fade' | 'checker' | 'flames' | CostumePattern | RiderPattern
  base: string
  /**
   * The pattern's colours, in order (lanes use four: top to bottom, like the track). halves: the back (or right) half;
   * fade: the shoulders' colour; checker: the other squares; flames: the outer flame, then its hot middle.
   */
  trim: readonly string[]
  /** A cape from the shoulders, streaming behind. */
  cape?: string
}

/**
 * The costumes from the minutes ladder, each with its own drawing: a hi-vis vest with silver bands, a Hawaiian shirt,
 * a muscle suit (painted abs, bare-looking arms), a tuxedo with a bow tie, and a knight's surcoat with a gold chevron over
 * chainmail sleeves.
 */
export type CostumePattern = 'hivis' | 'hawaiian' | 'muscles' | 'tux' | 'surcoat' | ShopCostume | CoachCostume
/**
 * The Hogbucks shop's costumes (core/hogbucks/shop.ts), bought, never earned. Each paints the jersey (and the legs it
 * covers, costumes.ts) and brings its own props, drawn with it wherever the costume is drawn: a tourist with a bucket hat,
 * camera and bum bag; a farmer in dungarees with a straw hat and a pitchfork on the back; business casual, its tie
 * flapping, a briefcase on the rack; a banana suit, the stalk out of the helmet; a hot dog in its bun; an inflatable
 * dinosaur with tiny flapping arms; an astronaut with a visor, a backpack and a tether; a jester with bells that bob with
 * the pedals; a hog (brown, never pink); a chef with a tall hat, an apron and a whisk in the bottle cage; a lifeguard
 * with a whistle, red shorts and zinc on the nose.
 */
export type ShopCostume = 'tourist' | 'farmer' | 'suit' | 'banana' | 'hotdog' | 'dino' | 'astro' | 'jester' | 'hogsuit' | 'chef' | 'lifeguard'
export const SHOP_COSTUMES: readonly ShopCostume[] = ['tourist', 'farmer', 'suit', 'banana', 'hotdog', 'dino', 'astro', 'jester', 'hogsuit', 'chef', 'lifeguard']
/**
 * The Hogbucks shop's coach outfits (core/hogbucks/coach-shop.ts): worn only by the rider's coach, never by a rider (no
 * wardrobe item opens them). A tracksuit with stripes down the sides and a zip, a toga with a purple border and a gold
 * belt over one bare shoulder, Santa's red suit with its white fur and black belt, and a lifeguard's yellow vest with a
 * whistle on a cord (`guard`: the shop's own lifeguard costume is a red the coach's rule counts as pink, so the coach's
 * is a deep red).
 */
export type CoachCostume = 'tracksuit' | 'toga' | 'santa' | 'guard'
export const COACH_COSTUMES: readonly CoachCostume[] = ['tracksuit', 'toga', 'santa', 'guard']
export const COSTUME_PATTERNS: readonly CostumePattern[] = ['hivis', 'hawaiian', 'muscles', 'tux', 'surcoat', ...SHOP_COSTUMES, ...COACH_COSTUMES]

/**
 * The Hogbucks shop's riders (core/hogbucks/shop.ts), worn in the jersey slot: a whole other body, not a costume over
 * the rider's. A skeleton (all bones, a black suit printed with them, the skull under the helmet), a brown hog (the
 * hide all over, a hog's head under the helmet, never pink) and a secret one in the brainrot set's kit with the approved
 * photo head. What each puts over the rest of the outfit is riders.ts's.
 */
export type RiderPattern = 'skeleton' | 'hog-rider' | 'clav'
export const RIDER_PATTERNS: readonly RiderPattern[] = ['skeleton', 'hog-rider', 'clav']

export interface PantsLook {
  /**
   * bibs stop above the knee; tights reach the ankle; warmers cover the knee; knickers stop below it, over long socks;
   * greaves are bronze shin guards; baggies are loose trail shorts to just below the knee; jeans reach the ankle with
   * the cuff rolled up, the socks showing under it.
   */
  pattern: 'bibs' | 'panel' | 'tights' | 'knickers' | 'warmers' | 'greaves' | 'baggies' | 'jeans'
  base: string
  /** The side panel, the argyle on knicker socks, the greaves' bronze, the baggies' side pocket, the jeans' rolled cuff. */
  trim: string
  socks: string
  /** The shoes, when they aren't the usual navy (a shop costume's sandals, boots or trotters, costumes.ts). */
  shoes?: string
}

export interface BikeLook {
  /**
   * mtb is a mountain bike: flat bars, a suspension fork and fat knobbly tyres. The rest are the Hogbucks shop's
   * (core/hogbucks/shop.ts, bike-kinds.ts): a penny-farthing, a tandem, a BMX, a beach cruiser, a recumbent, a
   * unicycle, a shopping cart, an office chair, a Big Wheel trike, a ride-on mower, a horse, a hoverboard, a rocket
   * bike, a bathtub on wheels, a rickshaw with Sir Loin in the back, a gold-plated road bike and a war hog.
   */
  frame: 'road' | 'steel' | 'aero' | 'track' | 'tt' | 'gravel' | 'chariot' | 'mtb' | ShopFrame
  colour: string
  /** Lugs, decals, the chariot's bronze. */
  trim: string
  wheels: 'spoked' | 'deep' | 'disc'
  /** The spokes' colour, when they aren't the usual steel. */
  spokes?: string
}

/** The Hogbucks shop's bikes (bike-kinds.ts says how each is ridden). */
export type ShopFrame =
  | 'penny'
  | 'tandem'
  | 'bmx'
  | 'cruiser'
  | 'recumbent'
  | 'unicycle'
  | 'cart'
  | 'chair'
  | 'bigwheel'
  | 'mower'
  | 'horse'
  | 'hover'
  | 'rocket'
  | 'tub'
  | 'rickshaw'
  | 'gold'
  | 'warhog'

export interface EyewearLook {
  /** none is bare eyes; wrap is sports shades round the face; round is small round specs; shield one wide lens; goggles old racing goggles on a strap. */
  shape: 'none' | 'wrap' | 'round' | 'shield' | 'goggles'
  frame: string
  lens: string
}

// The last of each list (cappuccino, tape, bat, plate67, sixseven, shark and croc, farming) are the brainrot set's, a
// secret found by typing the word anywhere (core/rot/trigger.ts).
// Hogbucks' shop adds its own (core/hogbucks/shop.ts): googly eyes stuck on the helmet, a rubber duck sitting on it and a
// striped propeller beanie pulled over it; a superhero cape; a giant foam finger held up off the bars.
export type HatKind = 'none' | 'party' | 'cone' | 'foil' | 'viking' | 'mullet' | 'chef' | 'devil' | 'top' | 'unicorn' | 'wizard' | 'crown' | 'halo' | 'cappuccino' | 'googly' | 'duck' | 'beanie'
export type FaceKind = 'none' | 'handlebar' | '3d' | 'monocle' | 'beard' | 'lasers' | 'tape'
export type BackKind = 'none' | 'baguette' | 'shell' | 'sword-wood' | 'sword' | 'cape' | 'jetpack' | 'twin' | 'egg' | 'greatsword' | 'wings' | 'legend' | 'bat' | 'hero-cape' | 'shield'
export type BitsKind = 'none' | 'streamers' | 'card' | 'flag' | 'balloon' | 'chicken' | 'cat' | 'stabilisers' | 'boombox' | 'pirate' | 'plate67' | 'foam-finger'
export type WheelsKind = 'none' | 'neon' | 'flames' | 'hover'
export type TrailKind = 'none' | 'dust' | 'bubbles' | 'rainbow' | 'flames' | 'lightning' | 'afterimage' | 'sixseven'
export type PetKind = 'none' | 'pigeon' | 'dog' | 'crab' | 'goose' | 'ducks' | 'drone' | 'ghost' | 'hatchling' | 'ufo' | 'drake' | 'geese' | 'dragon' | 'elder' | 'phoenix' | 'shark' | 'croc'
export type AuraKind = 'none' | 'raincloud' | 'gold' | 'ascended' | 'farming'

/** One of the extras: which drawing, and for the few that grow with the minutes trained, how far (0 when just earned). */
export interface ExtraLook<K extends string> {
  kind: K
  grow?: number
}
export type HatLook = ExtraLook<HatKind>
/** The beard grows: `grow` is the pixels it's gained. */
export type FaceLook = ExtraLook<FaceKind>
/** The egg cracks: `grow` is how many cracks it has. */
export type BackLook = ExtraLook<BackKind>
export type BitsLook = ExtraLook<BitsKind>
export type WheelsLook = ExtraLook<WheelsKind>
export type TrailLook = ExtraLook<TrailKind>
/**
 * The ducks: `grow` is the ducklings behind their mother. `hat` is a hat from the Hogbucks shop (pet-hats.ts), and `fed`
 * the treats it has had (pet-growth.ts), layers on the pet rather than slots of their own, so an outfit from before them
 * is still whole.
 */
export type PetLook = ExtraLook<PetKind> & {
  hat?: PetHatKind
  /** Treats it has had (pet-growth.ts: bigger with each, full with a crown at 50); left out at none. */
  fed?: number
}
/** The Hogbucks shop's pet hats (core/hogbucks/shop.ts `pet-hat`): a tiny cycling helmet, a crown, a party hat, a top hat. */
export type PetHatKind = 'helmet' | 'crown' | 'party' | 'top'
export type AuraLook = ExtraLook<AuraKind>

/** The rider's own body: chosen, not earned (body.ts). Colours here are always #rrggbb. */
export interface BodyLook {
  sex: 'male' | 'female'
  skin: string
  hair: string
}

export interface Look {
  helmet: HelmetLook
  jersey: JerseyLook
  pants: PantsLook
  bike: BikeLook
  eyewear: EyewearLook
  hat: HatLook
  face: FaceLook
  back: BackLook
  bits: BitsLook
  wheels: WheelsLook
  trail: TrailLook
  pet: PetLook
  aura: AuraLook
  body: BodyLook
  /**
   * A handlebar mustache drawn on in marker pen by a friend watching the ride (a Hogbucks prank, core/hogbucks/tray.ts):
   * for 24 hours, over whatever's worn on the face, on the Pixel Road, in 3D and on the avatar. Never chosen, never
   * saved with the outfit: the rider's app adds it while the database says it's on.
   */
  mustache?: boolean
}

export type LookOf<S extends Slot> = Look[S]

/** Nothing in any of the extra slots: for a look built by hand (a drawn coach's), never from the catalogue. */
export const NO_EXTRAS: Pick<Look, ExtraSlot> = {
  hat: { kind: 'none' },
  face: { kind: 'none' },
  back: { kind: 'none' },
  bits: { kind: 'none' },
  wheels: { kind: 'none' },
  trail: { kind: 'none' },
  pet: { kind: 'none' },
  aura: { kind: 'none' },
}
