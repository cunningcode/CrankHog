// Profiles on one device (December 2026): everyone who rides on a shared Mac,
// iPad or browser keeps their own CrankHog there, with their own rides,
// settings, keys and account. This is the list of them and which one is open,
// kept outside every profile (the Mac's `userData/profiles.json`, the web
// app's `freegaz.web.profiles`). Pure, so the Mac and the web app read and
// change it the same way.
//
// The first profile is `default`: the data that was on the device before
// profiles came, exactly where it always was, so nobody's rides move.

export const DEFAULT_PROFILE_ID = 'default'
/** More than a household needs; each one is a whole copy of CrankHog's data. */
export const MAX_PROFILES = 8
export const MAX_PROFILE_NAME = 40

export interface DeviceProfile {
  id: string
  /** What the profile is called here; null until it's named (the default profile, before its rider has a name). */
  name: string | null
  createdAt: number
}

export interface ProfileRegistry {
  version: 1
  /** The profile that opens at launch. */
  current: string
  /** `default` first, then the rest in the order they were made. */
  profiles: DeviceProfile[]
  /** Set by a switch, cleared by the launch it causes: that launch doesn't ask who's riding, they just chose. */
  switched?: boolean
}

/** Ids are folder and key names: lower-case letters, digits and dashes only. */
const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/

export function isProfileId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id)
}

export function emptyRegistry(): ProfileRegistry {
  return { version: 1, current: DEFAULT_PROFILE_ID, profiles: [{ id: DEFAULT_PROFILE_ID, name: null, createdAt: 0 }] }
}

/** A name as kept: trimmed, spaces collapsed, at most 40 characters; nothing left is null. */
export function cleanProfileName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const s = [...name.replace(/\s+/g, ' ').trim()].slice(0, MAX_PROFILE_NAME).join('').trim()
  return s || null
}

/**
 * Reads a stored registry, whatever state it's in: anything unreadable is the
 * default profile alone, a bad entry is dropped, `default` is always there and
 * first, and `current` always names a profile that exists.
 */
export function parseRegistry(raw: unknown): ProfileRegistry {
  const out = emptyRegistry()
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  const seen = new Set<string>([DEFAULT_PROFILE_ID])
  for (const p of Array.isArray(r.profiles) ? r.profiles : []) {
    if (!p || typeof p !== 'object') continue
    const e = p as Record<string, unknown>
    if (!isProfileId(e.id)) continue
    const entry: DeviceProfile = { id: e.id, name: cleanProfileName(e.name), createdAt: typeof e.createdAt === 'number' && Number.isFinite(e.createdAt) ? e.createdAt : 0 }
    if (e.id === DEFAULT_PROFILE_ID) {
      out.profiles[0] = { ...entry, createdAt: 0 }
      continue
    }
    if (seen.has(e.id) || out.profiles.length >= MAX_PROFILES) continue
    seen.add(e.id)
    out.profiles.push(entry)
  }
  out.current = typeof r.current === 'string' && seen.has(r.current) ? r.current : DEFAULT_PROFILE_ID
  if (r.switched === true) out.switched = true
  return out
}

/** "Jo Smith" → "jo-smith"; nothing usable → "rider". */
function slug(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/g, '')
  return s || 'rider'
}

export type ProfileProblem = 'name' | 'full' | 'missing' | 'default' | 'current'

export const PROFILE_PROBLEM_TEXT: Record<ProfileProblem, string> = {
  name: 'Give the profile a name.',
  full: `There can be ${MAX_PROFILES} profiles on one device.`,
  missing: 'That profile isn’t on this device any more.',
  default: 'The first profile on this device can’t be removed.',
  current: 'Switch to another profile before removing this one.',
}

export type RegistryChange = { ok: true; registry: ProfileRegistry; profile: DeviceProfile } | { ok: false; problem: ProfileProblem }

/**
 * Adds a profile. `rand` makes the id unique (a few random hex digits), so two
 * profiles with one name never share a folder.
 */
export function addProfile(reg: ProfileRegistry, name: unknown, now: number, rand: string): RegistryChange {
  const clean = cleanProfileName(name)
  if (!clean) return { ok: false, problem: 'name' }
  if (reg.profiles.length >= MAX_PROFILES) return { ok: false, problem: 'full' }
  const tail = rand.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || '0'
  let id = `${slug(clean)}-${tail}`
  for (let n = 2; reg.profiles.some((p) => p.id === id); n++) id = `${slug(clean)}-${tail}${n}`
  const profile: DeviceProfile = { id, name: clean, createdAt: now }
  return { ok: true, registry: { ...reg, profiles: [...reg.profiles, profile] }, profile }
}

export function renameProfile(reg: ProfileRegistry, id: string, name: unknown): RegistryChange {
  const clean = cleanProfileName(name)
  if (!clean) return { ok: false, problem: 'name' }
  const at = reg.profiles.findIndex((p) => p.id === id)
  if (at < 0) return { ok: false, problem: 'missing' }
  const profile = { ...reg.profiles[at]!, name: clean }
  return { ok: true, registry: { ...reg, profiles: reg.profiles.map((p, i) => (i === at ? profile : p)) }, profile }
}

/** Takes a profile off the list. Never the default (it's the data from before profiles) or the one open now. */
export function removeProfile(reg: ProfileRegistry, id: string): RegistryChange {
  if (id === DEFAULT_PROFILE_ID) return { ok: false, problem: 'default' }
  if (id === reg.current) return { ok: false, problem: 'current' }
  const profile = reg.profiles.find((p) => p.id === id)
  if (!profile) return { ok: false, problem: 'missing' }
  return { ok: true, registry: { ...reg, profiles: reg.profiles.filter((p) => p.id !== id) }, profile }
}

/** Makes `id` the profile that opens, marking the launch the switch causes as already answered. */
export function switchProfile(reg: ProfileRegistry, id: string): RegistryChange {
  const profile = reg.profiles.find((p) => p.id === id)
  if (!profile) return { ok: false, problem: 'missing' }
  return { ok: true, registry: { ...reg, current: id, switched: true }, profile }
}

/**
 * At launch: whether to ask who's riding (more than one profile, and this
 * launch wasn't caused by a switch), and the registry with the switch mark
 * cleared, to write back.
 */
export function atLaunch(reg: ProfileRegistry): { ask: boolean; registry: ProfileRegistry } {
  const { switched, ...rest } = reg
  return { ask: reg.profiles.length > 1 && !switched, registry: rest }
}

/** What to call a profile: its name, or for the unnamed default "Main profile". */
export function profileLabel(p: Pick<DeviceProfile, 'id' | 'name'>): string {
  return p.name ?? (p.id === DEFAULT_PROFILE_ID ? 'Main profile' : 'Profile')
}
