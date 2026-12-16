import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { InstallAttempt, InstallAttempts } from './update-service'

const AttemptSchema = z.object({ version: z.string().min(1), at: z.number() })

/**
 * The install "Restart to update" started, kept in `dir` across the restart it causes: the Mac's own folder, not a
 * profile's, since the app the update replaces is the same for every profile. `name` keeps another note the same way
 * (`update-after-move.json`: the version a move into Applications is installing).
 */
export function fileInstallAttempts(dir: string, name = 'update-install.json'): InstallAttempts {
  const path = join(dir, name)
  return {
    read: (): InstallAttempt | null => {
      try {
        const parsed = AttemptSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')))
        return parsed.success ? parsed.data : null
      } catch {
        return null
      }
    },
    write: (attempt) => {
      try {
        writeFileSync(path, JSON.stringify(attempt))
      } catch (err) {
        console.warn('[update] could not note the install', err)
      }
    },
    clear: () => {
      try {
        rmSync(path, { force: true })
      } catch {
        // gone already, or nothing to do about it
      }
    },
  }
}
