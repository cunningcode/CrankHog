// Synced kv records two devices can both change without losing either's change: how to put the two copies together, by
// key (cloud/data-sync.ts). A build without the game never changes its records, so it carries them as they are.
export const GAME_MERGES: Readonly<Record<string, (local: unknown, remote: unknown) => unknown>> = {}
