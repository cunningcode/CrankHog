// The game's parts on the app's own pages: nothing, without it.
import type { ReactNode } from 'react'

/** On the saved ride's card: what the ride earned in the game. */
export const GameRideLine = (_p: { rideId: string }): ReactNode => null
/** On the Ride page: the way back to a game being played on this ride. */
export const GameRideBar = (): ReactNode => null
/** At the top of the feed: friends' results. */
export const GameFeedCard = (_p: { me: string | null; nameOf: (id: string) => string }): ReactNode => null
/** On a friend's profile, and in how you two compare. */
export const GameProfileLine = (_p: { friend: string; name: string }): ReactNode => null
export const GameVersusLine = (_p: { friend: string; name: string }): ReactNode => null
/** In the Inbox: what waits on the rider's answer, as list items (state.ts `useGameWaiting` counts them). */
export const GameWaitingLines = (_p: { me: string | undefined; nameOf: (id: string) => string }): ReactNode => null
/** An item's picture in the Trough and what it shows, for one only the game sells; null and the app draws its own. */
export const gameItemPicture = (_id: string): { readonly paint: () => { w: number; h: number; px: Uint32Array }; readonly label: string } | null => null
/** On the admin page, under everything else: the game's own numbers, read again when the page's are (`asked`). */
export const GameAdminSection = (_p: { asked: number }): ReactNode => null
