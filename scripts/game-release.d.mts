export const GAME_REPO: string
export const GAME_MARK: string
export function pinnedGame(root: string): { ships: boolean; commit: string }
export function fetchGame(root: string, commit: string, env?: Record<string, string | undefined>): void
export function filesUnder(dir: string, leaveOut?: readonly string[]): string[]
export function gameProblem(files: readonly string[], ships: boolean): string | null
