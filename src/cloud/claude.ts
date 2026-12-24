// Claude on the web and phone, signed in to the rider's CrankHog account
// (supabase/functions/claude, supabase/migrations/*_claude.sql): the address to
// add in Claude, the rider's yes when Claude asks to sign in, what it may do,
// and cutting one off. Claude's own calls never come through here: they go to
// the function, with a token no app ever sees.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClaudeOp } from '@shared/ipc/contract'

/** One Claude signed in. */
export interface ClaudeLink {
  id: string
  client: 'claude' | 'claude-code'
  connectedAt: number
  usedAt: number | null
}

export interface ClaudeStatus {
  /** What the rider adds in Claude as a custom connector. */
  address: string
  links: ClaudeLink[]
  /** Whether Claude may change things, or only read. */
  changes: boolean
}

const FUNCTION = 'claude'

export class ClaudeAccountApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
    private readonly project: string,
  ) {}

  async status(): Promise<ClaudeStatus> {
    const rows = ((await this.check(this.client.rpc('claude_mine'))) ?? []) as { id: string; client: string; created_at: string; last_used_at: string | null; changes: boolean }[]
    return {
      address: `${this.project}/functions/v1/${FUNCTION}/mcp`,
      links: rows.map((r) => ({ id: r.id, client: r.client === 'claude-code' ? 'claude-code' : 'claude', connectedAt: Date.parse(r.created_at), usedAt: r.last_used_at ? Date.parse(r.last_used_at) : null })),
      changes: rows[0]?.changes === true,
    }
  }

  /** The rider's yes: where to send the browser, back to Claude. */
  async approve(asked: string, changes: boolean, zone: string): Promise<string> {
    const { data, error } = await this.client.functions.invoke(FUNCTION, { body: { op: 'approve', asked, changes, zone } })
    if (error) {
      // the function's own words, when it answered at all
      const res = (error as { context?: unknown }).context
      const message = res instanceof Response ? await res.json().then((b: { message?: unknown }) => (typeof b.message === 'string' ? b.message : null)).catch(() => null) : null
      throw new Error(message ? `${message}.` : 'CrankHog’s server didn’t answer. Try again in a minute.')
    }
    const url = (data as { url?: unknown } | null)?.url
    if (typeof url !== 'string' || !/^(https:\/\/claude\.(ai|com)\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(url)) throw new Error('CrankHog’s server didn’t say how to get back to Claude.')
    return url
  }

  async setChanges(on: boolean): Promise<void> {
    await this.check(this.client.rpc('claude_set_changes', { p_on: on }))
  }

  /** The zone this device is in, which the rider's days go by when Claude asks. Nothing for a rider without Claude. */
  async setZone(zone: string): Promise<void> {
    await this.check(this.client.rpc('claude_set_zone', { p_zone: zone }))
  }

  async unlink(id: string): Promise<void> {
    await this.check(this.client.rpc('claude_unlink', { p_id: id }))
  }
}

/** One op from the 'claude' channel, for main (the Mac) and the page's own client (web and iPhone) alike. */
export async function runClaudeOp(api: ClaudeAccountApi, op: ClaudeOp): Promise<unknown> {
  switch (op.op) {
    case 'status':
      return api.status()
    case 'approve':
      return { url: await api.approve(op.asked, op.changes, op.zone) }
    case 'changes':
      return api.setChanges(op.on)
    case 'zone':
      return api.setZone(op.zone)
    case 'unlink':
      return api.unlink(op.id)
  }
}
