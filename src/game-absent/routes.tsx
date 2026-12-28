// Hoggeymon's pages. Without the game: its front door and the campaign's title screen, both saying it's coming soon.
import { lazyRouteComponent } from '@tanstack/react-router'

export const GAME_HOME = lazyRouteComponent(() => import('@renderer/features/pokehog/PokeHogHome'), 'PokeHogHome')
export const GAME_CAMPAIGN = lazyRouteComponent(() => import('@renderer/features/pokehog/PokeHogPage'), 'PokeHogPage')

/** Pages of its own, beside those two. */
export const GAME_ROUTES = [] as const
