export declare const CLOUD_KEYCHAIN_SERVICE: string

export type CloudConfigResult = { ok: true; source: 'environment' | 'keychain'; config: { url: string; key: string } } | { ok: false; missing: boolean; error: string }

export declare function resolveCloudConfig(env: Record<string, string | undefined>, readKeychain: (account: string) => string | null): CloudConfigResult

/** The project a build can't do without (the iPhone release): throws, never naming the key, when there's none. */
export declare function requireCloudConfig(env: Record<string, string | undefined>, readKeychain: (account: string) => string | null): Extract<CloudConfigResult, { ok: true }>
