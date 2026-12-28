// Hogbucks: the shop (Ray's picks, December 2026). Silly things only: nothing
// in it changes physics, power, speed, race lines or FTP, ever, and the minutes
// ladder, the dragon egg and the secrets are never sold (they stay earned).
// Prices follow Ray's plan: under 1,000 as the mockup had them, 1,000 to 10,000
// half again, over 10,000 doubled. The database holds the same prices
// (`hogbucks_prices`, supabase/migrations/*_hogbucks_shop.sql, checked by a
// test) and is what charges; these are what the shop shows until it reads them.
//
// An item is one of:
// - wear: a wardrobe item (its `wardrobe` id), bought once and worn from the
//   Wardrobe like anything else there;
// - keep: bought once and kept (a cloud to watch from, a road pack, a title);
// - use: bought and spent, one at a time (a pet treat, the hype man);
// - timed: lasts `days` from when it's bought (a gold name);
// - burn: any amount, set on fire for nothing.
// An item shows only once it's `ready` in this build (drawn in 2D and 3D and
// working), so the stack can land a shelf at a time; 2.x.0 ships with all of
// them ready (a test lists what isn't).
import { GAME_SHOP } from '@game/core'

export type Shelf = 'bikes' | 'kit' | 'riders' | 'cloud' | 'road' | 'coach' | 'profile' | 'pets' | 'dares' | 'silly'
export type ShopKind = 'wear' | 'keep' | 'use' | 'timed' | 'burn'

export interface ShopItem {
  /** Persisted key (the database's item and ownership rows): never rename. */
  id: string
  shelf: Shelf
  name: string
  /** A line for its card. */
  blurb: string
  /** Hogbucks; null for any amount. */
  price: number | null
  kind: ShopKind
  /** The wardrobe item it opens (wear). */
  wardrobe?: string
  /** How long it lasts (timed). */
  days?: number
  /** Not in the iPhone build. */
  noPhone?: true
  /** Only once this secret is found (and kept out of notes, What's new and the README). */
  secret?: 'mog'
  /** Drawn and working in this build: for sale (the database's `active`, which a test keeps the same). */
  ready: boolean
}

const S = (shelf: Shelf, id: string, name: string, price: number | null, kind: ShopKind, blurb: string, more: Partial<ShopItem> = {}): ShopItem => ({ id, shelf, name, price, kind, blurb, ready: false, ...more })

export const SHELVES: readonly { id: Shelf; name: string; blurb: string }[] = [
  { id: 'bikes', name: 'Bikes', blurb: 'Ride something stupid. Nothing here is any faster.' },
  { id: 'kit', name: 'Kit', blurb: 'Costumes and bits. A separate shelf from the minutes ladder, which stays earned.' },
  { id: 'riders', name: 'Riders', blurb: 'Be someone else entirely.' },
  { id: 'cloud', name: 'Your cloud', blurb: 'What you watch your friends from.' },
  { id: 'road', name: 'Your road', blurb: 'Weather and scenery for your own rides.' },
  { id: 'coach', name: 'Coach', blurb: 'For the coach, and for bothering it.' },
  { id: 'profile', name: 'Profile', blurb: 'What friends see.' },
  { id: 'pets', name: 'Pets', blurb: 'For the pet that follows you.' },
  { id: 'dares', name: 'Dares', blurb: 'Friends send the dares while they watch you ride. These are your counters: each one is used up on its own, the next time it’s needed.' },
  { id: 'silly', name: 'Silly', blurb: 'Hogbucks for nothing at all.' },
]

export const SHOP: readonly ShopItem[] = [
  // bikes: 2D and 3D, the rider's pose to match
  S('bikes', 'bike-penny', 'Penny-farthing', 6_000, 'wear', 'A huge front wheel and a tiny back one. You sit up high.', { wardrobe: 'bike.penny', ready: true }),
  S('bikes', 'bike-tandem', 'Tandem', 9_000, 'wear', 'An empty back seat. Your pet rides it.', { wardrobe: 'bike.tandem', ready: true }),
  S('bikes', 'bike-bmx', 'BMX', 3_750, 'wear', 'A tiny bike, knees up. Hops at the top of every climb.', { wardrobe: 'bike.bmx', ready: true }),
  S('bikes', 'bike-cruiser', 'Beach cruiser', 4_500, 'wear', 'Swept-back bars and a basket carrying your pet or a baguette.', { wardrobe: 'bike.cruiser', ready: true }),
  S('bikes', 'bike-recumbent', 'Recumbent', 5_250, 'wear', 'Lying back, feet first, a little flag on a pole.', { wardrobe: 'bike.recumbent', ready: true }),
  S('bikes', 'bike-unicycle', 'Unicycle', 7_500, 'wear', 'No handlebars, so the arms are out for balance.', { wardrobe: 'bike.unicycle', ready: true }),
  S('bikes', 'bike-cart', 'Shopping cart', 4_500, 'wear', 'Sitting in the trolley, pedalling a bodged crank. One wheel squeaks.', { wardrobe: 'bike.cart', ready: true }),
  S('bikes', 'bike-chair', 'Office chair', 5_250, 'wear', 'A rolling desk chair, pushed along in time with your cadence.', { wardrobe: 'bike.chair', ready: true }),
  S('bikes', 'bike-bigwheel', 'Big Wheel', 3_750, 'wear', 'A plastic trike, knees to chin.', { wardrobe: 'bike.bigwheel', ready: true }),
  S('bikes', 'bike-mower', 'Ride-on mower', 9_000, 'wear', 'Leaves a freshly cut stripe in the verge.', { wardrobe: 'bike.mower', ready: true }),
  S('bikes', 'bike-horse', 'Horse', 12_000, 'wear', 'The gallop follows your cadence and the mane streams.', { wardrobe: 'bike.horse', ready: true }),
  S('bikes', 'bike-hover', 'Hoverboard', 13_500, 'wear', 'Floats with a faint glow while your legs pump at thin air.', { wardrobe: 'bike.hover', ready: true }),
  S('bikes', 'bike-rocket', 'Rocket bike', 24_000, 'wear', 'The flame grows with your power and smokes over FTP.', { wardrobe: 'bike.rocket', ready: true }),
  S('bikes', 'bike-tub', 'Bathtub on wheels', 10_500, 'wear', 'Trails bubbles, with a rubber duck on the rim.', { wardrobe: 'bike.tub', ready: true }),
  // Ray's call (December 2026): on sale, and while it's worn his racing and stunting self stays away (mascot/hog.ts)
  S('bikes', 'bike-rickshaw', 'Rickshaw with Sir Loin', 13_500, 'wear', 'Sir Loin rides in the back, waving at the crowds.', { wardrobe: 'bike.rickshaw', ready: true }),
  S('bikes', 'bike-gold', 'Gold-plated bike', 50_000, 'wear', 'Does nothing. Shines.', { wardrobe: 'bike.gold', ready: true }),
  S('bikes', 'bike-warhog', 'Ride the Hog', 250_000, 'wear', 'A giant war hog instead of a bike. The top flex.', { wardrobe: 'bike.warhog', ready: true }),
  // kit: costumes are jersey patterns painted over the rider; the rest are extras
  S('kit', 'kit-tourist', 'Tourist', 3_750, 'wear', 'Bum bag, socks with sandals, a bucket hat and a camera.', { wardrobe: 'jersey.tourist', ready: true }),
  S('kit', 'kit-farmer', 'Farmer', 3_750, 'wear', 'Dungarees, a straw hat and a pitchfork on the back.', { wardrobe: 'jersey.farmer', ready: true }),
  S('kit', 'kit-suit', 'Business casual', 3_750, 'wear', 'A tie that flaps in the wind and a briefcase on the rack.', { wardrobe: 'jersey.suit', ready: true }),
  S('kit', 'kit-banana', 'Banana suit', 2_250, 'wear', 'Full peel, the stalk sticking out of the helmet.', { wardrobe: 'jersey.banana', ready: true }),
  S('kit', 'kit-hotdog', 'Hot dog suit', 2_250, 'wear', 'Bun and mustard. The mustard drips in the red line.', { wardrobe: 'jersey.hotdog', ready: true }),
  S('kit', 'kit-dino', 'Inflatable dinosaur', 4_500, 'wear', 'The tiny arms can’t reach the bars, so they flap.', { wardrobe: 'jersey.dino', ready: true }),
  S('kit', 'kit-astro', 'Astronaut', 6_000, 'wear', 'Visor, backpack, a tether trailing behind.', { wardrobe: 'jersey.astro', ready: true }),
  S('kit', 'kit-jester', 'Jester', 3_750, 'wear', 'Bells that bob in time with your cadence.', { wardrobe: 'jersey.jester', ready: true }),
  S('kit', 'kit-hogsuit', 'Hog costume', 4_500, 'wear', 'Dress as a hog. Brown, because only Sir Loin is pink.', { wardrobe: 'jersey.hogsuit', ready: true }),
  S('kit', 'kit-chef', 'Chef', 3_000, 'wear', 'A tall hat, an apron and a whisk in the bottle cage.', { wardrobe: 'jersey.chef', ready: true }),
  S('kit', 'kit-lifeguard', 'Lifeguard', 2_700, 'wear', 'Whistle, red shorts, zinc on the nose.', { wardrobe: 'jersey.lifeguard', ready: true }),
  S('kit', 'kit-cape', 'Superhero cape', 900, 'wear', 'Billows harder the faster you go.', { wardrobe: 'back.hero-cape', ready: true }),
  S('kit', 'kit-duckhat', 'Rubber duck on the helmet', 400, 'wear', 'Wobbles on every bump.', { wardrobe: 'hat.duck', ready: true }),
  S('kit', 'kit-propeller', 'Propeller beanie', 500, 'wear', 'A big striped beanie whose propeller spins with speed.', { wardrobe: 'hat.beanie', ready: true }),
  S('kit', 'kit-googly', 'Googly eyes', 300, 'wear', 'Stuck on the helmet. They roll around on every bump.', { wardrobe: 'hat.googly', ready: true }),
  S('kit', 'kit-foamfinger', 'Giant foam finger', 600, 'wear', 'Waves at your watchers instead of a hand.', { wardrobe: 'bits.foam-finger', ready: true }),
  // riders
  S('riders', 'body-clav', 'Clav as your rider', 6_767, 'wear', 'The dumbest purchase in the app.', { wardrobe: 'jersey.clav', secret: 'mog', noPhone: true, ready: true }),
  S('riders', 'body-skeleton', 'Skeleton rider', 7_500, 'wear', 'All bones. The jaw rattles on bumps.', { wardrobe: 'jersey.skeleton', ready: true }),
  S('riders', 'body-hog', 'Hog rider', 12_000, 'wear', 'You become a brown hog on a bike.', { wardrobe: 'jersey.hog-rider', ready: true }),
  // your cloud, while you watch (core/hogbucks/sky.ts): one ride and one entrance at a time, on everyone's screen
  S('cloud', 'cloud-storm', 'Storm cloud', 500, 'keep', 'Your watching cloud turns grey and rumbles when you cheer.', { ready: true }),
  S('cloud', 'cloud-tub', 'Hot tub', 3_000, 'keep', 'Watch from a bubbling hot tub in the sky.', { ready: true }),
  S('cloud', 'cloud-blimp', 'Blimp', 3_750, 'keep', 'A little blimp with your name on the side.', { ready: true }),
  S('cloud', 'cloud-ufo', 'UFO', 6_000, 'keep', 'Gifts come down a tractor beam.', { ready: true }),
  S('cloud', 'cloud-throne', 'Floating throne', 11_250, 'keep', 'For people who watch more than they ride.', { ready: true }),
  // Ray's ask (December 2026): not in the iPhone build, for App Review (sky.ts draws it there as a plain cloud)
  S('cloud', 'cloud-chair', 'Cuck chair', 4_500, 'keep', 'A leather armchair in the corner, and a lamp. You just watch.', { noPhone: true, ready: true }),
  S('cloud', 'entrance-lightning', 'Lightning entrance', 600, 'keep', 'You arrive on a bolt of lightning.', { ready: true }),
  S('cloud', 'entrance-parachute', 'Parachute entrance', 600, 'keep', 'You float down under a canopy.', { ready: true }),
  S('cloud', 'entrance-rocket', 'Rocket entrance', 600, 'keep', 'You blast in on a rocket.', { ready: true }),
  S('cloud', 'entrance-rainbow', 'Rainbow entrance', 600, 'keep', 'You slide in down a rainbow (blue, not pink).', { ready: true }),
  // your road: from 1,000 (Ray's call, 13 December 2026)
  S('road', 'road-snow', 'Snow', 1_000, 'keep', 'Snow on your own road.', { ready: true }),
  S('road', 'road-rain', 'Rain', 1_000, 'keep', 'Rain on your own road.', { ready: true }),
  S('road', 'road-fog', 'Fog', 1_000, 'keep', 'Fog on your own road.', { ready: true }),
  S('road', 'road-sandstorm', 'Sandstorm', 1_000, 'keep', 'A sandstorm on your own road.', { ready: true }),
  S('road', 'road-meteors', 'Meteor shower', 1_000, 'keep', 'A meteor shower over your own road.', { ready: true }),
  S('road', 'road-sunset', 'Forever sunset', 1_500, 'keep', 'Golden hour all ride long.', { ready: true }),
  S('road', 'road-crowd', 'Crowds on the climbs', 2_250, 'keep', 'Fans on the steep bits, with signs naming your friends.', { ready: true }),
  S('road', 'road-mariachi', 'Mariachi band', 1_800, 'keep', 'They play you over every summit.', { ready: true }),
  S('road', 'road-fireworks', 'Fireworks', 1_000, 'keep', 'A burst over the road for every work interval you finish.', { ready: true }),
  S('road', 'road-moon', 'Moon surface', 3_000, 'keep', 'Craters, Earth in the sky, slow-motion dust.', { ready: true }),
  // coach
  S('coach', 'coach-bribe', 'Bribe your coach', 500, 'use', 'The coach skips today’s workout, and tells your crew you paid.', { ready: true }),
  S('coach', 'coach-tracksuit', 'Coach tracksuit', 500, 'keep', 'Stripes down the sides. Your coach wears it on Home, in Settings and on the road.', { ready: true }),
  S('coach', 'coach-toga', 'Coach toga', 500, 'keep', 'A laurel wreath and one bare shoulder, on Home, in Settings and on the road.', { ready: true }),
  S('coach', 'coach-santa', 'Coach Santa suit', 500, 'keep', 'The hat, the belt, the lot. Your coach wears it on Home, in Settings and on the road.', { ready: true }),
  S('coach', 'coach-lifeguard', 'Coach lifeguard', 500, 'keep', 'Whistle and zinc. Your coach wears it on Home, in Settings and on the road.', { ready: true }),
  S('coach', 'coach-golfcart', 'Coach’s golf cart', 2_250, 'keep', 'The infield coach drives about in it.', { ready: true }),
  S('coach', 'coach-hotdogcart', 'Coach’s hot dog cart', 2_250, 'keep', 'The infield coach sells hot dogs from it.', { ready: true }),
  S('coach', 'coach-segway', 'Coach’s Segway', 2_250, 'keep', 'The infield coach glides about on it.', { ready: true }),
  S('coach', 'coach-hype', 'Hype man', 100, 'use', 'Your coach shouts twice as much for one ride.', { ready: true }),
  S('coach', 'coach-roast', 'Coach roast', 200, 'use', 'Your coach roasts a friend mid-ride, and they see who paid.', { ready: true }),
  // profile
  S('profile', 'title-duke', 'Title: Duke of Zone 2', 1_500, 'keep', 'Under your name, where friends see it.', { ready: true }),
  S('profile', 'title-certified', 'Title: Certified Hog', 1_500, 'keep', 'Under your name, where friends see it.', { ready: true }),
  S('profile', 'title-sir', 'Title: Sir Pedals-a-Lot', 1_500, 'keep', 'Under your name, where friends see it.', { ready: true }),
  S('profile', 'frame-gold', 'Gold frame', 2_250, 'keep', 'Round your face and your avatar, wherever friends see them.', { ready: true }),
  S('profile', 'frame-wood', 'Wood frame', 2_250, 'keep', 'Round your face and your avatar, wherever friends see them.', { ready: true }),
  S('profile', 'frame-fire', 'Pixel fire frame', 2_250, 'keep', 'Round your face and your avatar, wherever friends see them.', { ready: true }),
  S('profile', 'gold-name', 'Gold name', 3_000, 'timed', 'Your name in gold everywhere friends see it, for 30 days.', { days: 30, ready: true }),
  S('profile', 'wave-dab', 'Wave: dab', 400, 'keep', 'How you wave at friends: on their wave note, your profile, your crew’s banner and your bike.', { ready: true }),
  S('profile', 'wave-salute', 'Wave: salute', 400, 'keep', 'How you wave at friends: on their wave note, your profile, your crew’s banner and your bike.', { ready: true }),
  S('profile', 'wave-flex', 'Wave: flex', 400, 'keep', 'How you wave at friends: on their wave note, your profile, your crew’s banner and your bike.', { ready: true }),
  S('profile', 'wave-moonwalk', 'Wave: moonwalk', 400, 'keep', 'How you wave at friends: on their wave note, your profile, your crew’s banner and your bike.', { ready: true }),
  S('profile', 'wave-fingerguns', 'Wave: finger guns', 400, 'keep', 'How you wave at friends: on their wave note, your profile, your crew’s banner and your bike.', { ready: true }),
  S('profile', 'stickers-1', 'Sticker pack', 300, 'keep', 'Six pixel stickers for your crew’s smack board: the coin, a boar, a bolt and more.', { ready: true }),
  // the crew banner's upgrades are bought from the crew pot by its captain: core/hogbucks/crew-pot.ts
  // pets
  // pets (the pet the rider wears, wardrobe's pet slot): drawn on the Pixel Road, in 3D and with the avatar
  S('pets', 'pet-treat', 'Pet treat', 50, 'use', 'Your pet does a happy trick for it now, and again at the start of your next ride, and grows a little. Fifty fill it up, and it gets a crown.', { ready: true }),
  S('pets', 'pet-tricks', 'Pet tricks', 800, 'keep', 'Backflips, fetch and a victory howl at the end of intervals.', { ready: true }),
  S('pets', 'pet-hat', 'Pet hat', 300, 'keep', 'A tiny helmet for the dog, a crown for the dragon. Pick one for any pet.', { ready: true }),
  // dares: counters, used up by the database as a dare lands (supabase/migrations/*_hogbucks_dares.sql), never by hand
  S('dares', 'counter-rod', 'Lightning rod', 150, 'use', 'The next bolt anyone sends you hits the rod and goes straight back to zap them. They lose their stake to you.', { noPhone: true, ready: true }),
  S('dares', 'counter-umbrella', 'Umbrella', 100, 'use', 'Blocks the next headwind. It turns inside out once, then holds. Both stakes go back.', { noPhone: true, ready: true }),
  S('dares', 'counter-decoy', 'Bacon decoy', 200, 'use', 'The next boar anyone sends you chases a rasher of bacon off the road instead. Both stakes go back.', { noPhone: true, ready: true }),
  // silly
  S('silly', 'burn', 'The burn pile', null, 'burn', 'Set Hogbucks on fire for nothing.', { ready: true }),
  // fed through hogbucks_big_hog_feed (core/hogbucks/big-hog.ts), never bought
  S('silly', 'big-hog', 'Feed the Big Hog', null, 'burn', 'The whole community feeds one giant hog, any amount. It grows with everything everyone gives it, and big enough, everyone unlocks something.', { ready: true }),
  // the silly shelf: what friends see is shown only while it's owned (supabase/migrations/*_hogbucks_shop_silly.sql)
  S('silly', 'well', 'Wishing well', 25, 'use', 'Toss in a coin and your coach reads you a fortune.', { ready: true }),
  S('silly', 'star', 'Name a star', 15_000, 'keep', 'A star with your name in the Pixel Road’s night sky, for you and your friends.', { ready: true }),
  S('silly', 'statue', 'A statue of you', 100_000, 'keep', 'Your rider in bronze, at a spot on a journey your friends ride past, and on your profile.', { ready: true }),
  S('silly', 'billboard', 'Billboard on a friend’s road', 500, 'timed', 'Your words on their Pixel Road for a week. Word filter, reportable, removable.', { days: 7, ready: true }),
  S('silly', 'hill', 'Name a hill', 3_000, 'keep', 'Name a climb on a journey, for you and your friends.', { ready: true }),
  S('silly', 'toilet', 'Golden toilet trophy', 30_000, 'keep', 'Sits in your profile’s trophy case. It means nothing.', { ready: true }),
  // Hoggeymon's own, where the build has it
  ...GAME_SHOP,
]

export const shopItem = (id: string): ShopItem | undefined => SHOP.find((i) => i.id === id)

/** The shop item that opens a wardrobe item, if any. */
export const shopItemForWardrobe = (wardrobeId: string): ShopItem | undefined => SHOP.find((i) => i.wardrobe === wardrobeId)

/** What the rider owns, as the database says (hogbucks_owned). */
export interface Owned {
  item: string
  /** Uses left (use items). */
  uses: number
  /** When it runs out, ms (timed items). */
  until: number | null
}

/** Whether `item` is the rider's now: bought once, uses left, or still running. */
export function owns(owned: readonly Owned[], item: string, now: number): boolean {
  const o = owned.find((x) => x.item === item)
  if (!o) return false
  const i = shopItem(item)
  if (i?.kind === 'use') return o.uses > 0
  if (i?.kind === 'timed') return o.until !== null && o.until > now
  return true
}

/**
 * What stops a purchase, in the shop's words, or null when it can go ahead. Never below zero from buying (Ray's rule),
 * and nothing while a deleted workout is still owed for (`owed`: it isn't the rider's to spend).
 */
export function buyProblem(item: ShopItem, price: number | null, balance: number, owned: readonly Owned[], now: number, owed = 0): string | null {
  if (owed > 0) return `You owe ${owed.toLocaleString('en-US')} from a deleted workout. Your next workouts pay it off first.`
  if (item.kind === 'burn') return null
  if (price === null) return 'That isn’t for sale.'
  if ((item.kind === 'wear' || item.kind === 'keep') && owns(owned, item.id, now)) return 'Already yours.'
  if (balance < 0) return 'You lost a dare. Earn it back before you buy anything.'
  if (balance < price) return `${(price - balance).toLocaleString('en-US')} to go`
  return null
}

/** Items the shop shows: ready, the secret found where there is one, and not on the iPhone where they're left off it. */
export function shopShows(i: ShopItem, opts: { phone: boolean; secrets: readonly string[] }): boolean {
  if (!i.ready) return false
  if (i.noPhone && opts.phone) return false
  if (i.secret && !opts.secrets.includes(i.secret)) return false
  return true
}

/** The prices the database sent, by item, over the shop's own. */
export function readPrices(rows: unknown): Map<string, number | null> {
  const out = new Map<string, number | null>(SHOP.map((i) => [i.id, i.price]))
  if (!Array.isArray(rows)) return out
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const { item, price } = r as { item?: unknown; price?: unknown }
    if (typeof item === 'string' && out.has(item) && (price === null || (typeof price === 'number' && Number.isFinite(price) && price >= 0))) out.set(item, price as number | null)
  }
  return out
}
