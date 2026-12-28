// CrankHog without Hoggeymon. The game lives in a private repository, in a `game/` folder a release puts beside `src/`;
// where that folder isn't there, `@game/…` is these files (scripts/game-dir.ts), which add nothing and say it's coming
// soon. Each file here is one door between the app and the game, and the only ones: the app imports the game through
// `@game/…` and nowhere else. Give a new door a stand-in here first; `npm run check` in the private repository fails
// when the two differ.
//
// This one is what the pure core needs (no DOM, no React): what the game adds to the shop and to the usage stats.
import type { ShopItem } from '@core/hogbucks/shop'

/** Whether this build has the game. */
export const GAME_HERE: boolean = false

/** What it sells in the Hogbucks shop. */
export const GAME_SHOP: readonly ShopItem[] = []

/** Its usage events and the props each may carry (core/usage/usage-events.ts), and how the admin page words them. */
export const GAME_EVENTS = {} as const
export const GAME_EVENT_WORDS = {} as const
export const GAME_PROP_WORDS = {} as const

/** Its screens' names on the admin page, by path. */
export const GAME_SCREENS: Readonly<Record<string, string>> = {}

/** What the stats count of its feature folders (core/usage/coverage.ts). */
export const GAME_FEATURES = {} as const
