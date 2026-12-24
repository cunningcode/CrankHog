// Hogbucks with friends in the cloud (supabase/migrations/*_hogbucks_social.sql):
// the boards, a year of Hogbucks for the year in review, and what a profile
// shows beside the meter. All worked out by the database from its own rows,
// a friend's only under the lifetime meter's switches, and never a balance;
// the readers are pure (core/hogbucks/social.ts).
import type { SupabaseClient } from '@supabase/supabase-js'
import { readHogBoards, readHogSocialCard, readHogYear, type HogBoardPeriod, type HogBoards, type HogSocialCard, type HogYear } from '@core/hogbucks/social'

export class HogbucksSocialApi {
  constructor(
    private readonly client: SupabaseClient,
    private readonly check: <T>(p: PromiseLike<{ data: T; error: unknown }>) => Promise<T>,
  ) {}

  private rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    return this.check(this.client.rpc(fn, args)) as Promise<T>
  }

  /** The rider and the friends whose Hogbucks they may see, with their number on every board: all time or this year. */
  async boards(period: HogBoardPeriod): Promise<HogBoards> {
    return readHogBoards(await this.rpc<unknown>('hogbucks_social_boards', { p_period: period }))
  }

  /** The rider and the friends whose Hogbucks they may see, with what each earned since `from` (this week's Monday). */
  async week(from: number): Promise<HogBoards> {
    return readHogBoards(await this.rpc<unknown>('hogbucks_week_track', { p_from: new Date(from).toISOString() }))
  }

  /** A year of a rider's Hogbucks (their own, or a friend's who shows their meter), or null. */
  async year(userId: string, year: number): Promise<HogYear | null> {
    return readHogYear(await this.rpc<unknown>('hogbucks_social_year', { p_user: userId, p_year: year }))
  }

  /** What a profile shows beside the meter (the boars escaped), or null when the rider doesn't show it. */
  async card(userId: string): Promise<HogSocialCard | null> {
    return readHogSocialCard(await this.rpc<unknown>('hogbucks_social_card', { p_user: userId }))
  }
}
