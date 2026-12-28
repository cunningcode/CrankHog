/**
 * Whether an address is one of the game's own pages, where a phone held sideways gives the whole screen to the game and
 * leaves the sidebar out (Ray, December 2026). Its front door (`/pokehog`) isn't one: leaving the game lands there, with
 * the sidebar back.
 */
export const isGamePage = (path: string): boolean => /^\/pokehog\/(campaign|town)\/?$/.test(path)

/**
 * Whether it's the town, which fills the window: on a phone too small for the sidebar (under 768 px wide sideways) the
 * top and tab bars are left out there too, as they covered the foot of the picture. The campaign lays itself out
 * between those bars, so it keeps them.
 */
export const isTownPage = (path: string): boolean => /^\/pokehog\/town\/?$/.test(path)
