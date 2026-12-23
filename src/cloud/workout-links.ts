// Links other workout apps send through (supabase/functions/workouts,
// supabase/migrations/*_workout_links.sql). A link is the function's address
// with a key after a '#', so the rider pastes one thing: made once, never
// shown again, and taken back here.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WorkoutLinkOp } from '@shared/ipc/contract'

export interface WorkoutLink {
  id: string
  name: string
  createdAt: number
  lastUsedAt: number | null
}

export class WorkoutLinksApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
    /** The project's address. */
    private readonly url: string,
  ) {}

  async list(): Promise<WorkoutLink[]> {
    const rows = (await this.check(this.client.rpc('workout_keys_mine'))) as { id: string; name: string; created_at: string; last_used_at: string | null }[] | null
    return (rows ?? []).map((r) => ({ id: r.id, name: r.name, createdAt: Date.parse(r.created_at), lastUsedAt: r.last_used_at ? Date.parse(r.last_used_at) : null }))
  }

  /** The new link, this once. */
  async create(name: string): Promise<string> {
    const key = (await this.check(this.client.rpc('workout_key_create', { p_name: name }))) as string | null
    if (!key) throw new Error('You have ten links already. Remove one you don’t use first.')
    return `${this.url.replace(/\/+$/, '')}/functions/v1/workouts#${key}`
  }

  async remove(id: string): Promise<void> {
    await this.check(this.client.rpc('workout_key_remove', { p_id: id }))
  }
}

/** One op from the 'workoutLinks' channel, for main (the Mac) and the page's own client (web and iPhone) alike. */
export async function runWorkoutLinkOp(api: WorkoutLinksApi, op: WorkoutLinkOp): Promise<unknown> {
  switch (op.op) {
    case 'list':
      return api.list()
    case 'create':
      return { link: await api.create(op.name) }
    case 'remove':
      await api.remove(op.id)
      return {}
  }
}
