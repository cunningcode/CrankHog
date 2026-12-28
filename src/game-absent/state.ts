// What the rest of the page asks the game about as it draws. Light on purpose: the ride screen, the sidebar and
// Community all read it, so it never pulls the game itself in.

/** How many of the game's things wait on this rider's answer: in the Inbox, and on its card in the sidebar. */
export const gameWaiting = (_me: string | undefined): number => 0
export const useGameWaiting = (_me: string | undefined): number => 0
/** Those, in words, for a screen reader. */
export const gameWaitingWords = (_n: number): string => ''

/** The game has the trainer now: friends' dares wait, as in a hard interval. */
export const gameOnTheBike = (): boolean => false

/** Why the shop won't sell one of the game's items yet, or null when it will. */
export const useGameItemLock = (_item: string): string | null => null

/** What finishing the ride now would do to the game being played on it, for the question before it; null when nothing. */
export const useGameFinishNote = (): { readonly title: string; readonly note: string } | null => null

/** What the piggy bank calls a bonus the game paid, by its ref; null when it isn't the game's. */
export const gameBonusWords = (_ref: string): string | null => null
