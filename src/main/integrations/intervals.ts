// intervals.icu: personal API key (Basic auth, username "API_KEY").
// Athlete id "0" means "the owner of this key".
import { DATE, checkRange, plannedBody, readActivities, readPlanned, type IntervalsActivity, type PlannedWorkoutEvent, type PlannedWorkoutOut } from '@core/sport/intervals-wire'
import type { SecretStore } from '../secrets/secret-store'
import { HttpError, requestBytes, requestJson, requestText } from './http'

export const INTERVALS_API = 'https://intervals.icu/api/v1'
const SECRET = 'intervals.config'

export interface IntervalsConfig {
  apiKey: string
  athleteId: string
}

export class IntervalsClient {
  constructor(
    private readonly secrets: SecretStore,
    private readonly api = INTERVALS_API,
  ) {}

  configure(cfg: IntervalsConfig): void {
    this.secrets.setJson(SECRET, cfg)
  }

  clear(): void {
    this.secrets.delete(SECRET)
  }

  status(): { configured: boolean; athleteId?: string } {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    return { configured: !!c, athleteId: c?.athleteId }
  }

  /**
   * The workouts planned on the athlete's calendar from `oldest` to `newest`
   * (local dates, both included). With ext=zwo each one comes with a Zwift
   * file of its structure; CrankHog parses that, or the text description.
   */
  async plannedWorkouts(oldest: string, newest: string): Promise<PlannedWorkoutEvent[]> {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    if (!c) throw new Error('intervals.icu is not configured')
    checkRange(oldest, newest)
    const url = new URL(`${this.api}/athlete/${encodeURIComponent(c.athleteId || '0')}/events`)
    url.searchParams.set('oldest', oldest)
    url.searchParams.set('newest', newest)
    url.searchParams.set('category', 'WORKOUT')
    url.searchParams.set('ext', 'zwo')
    return readPlanned(await requestJson<unknown>(url.toString(), { headers: { authorization: basicAuth(c.apiKey) } }), (b64) => Buffer.from(b64, 'base64').toString('utf8'))
  }

  /**
   * One activity as a FIT file, the one intervals.icu makes of it (always
   * FIT, whatever was uploaded): a past race's bike leg, for the rider's
   * pace by grade (Race predictions → Advanced). An activity it got from
   * Strava, or one it may not pass on, comes back refused.
   */
  async activityFit(id: string): Promise<Uint8Array<ArrayBuffer>> {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    if (!c) throw new Error('intervals.icu is not configured')
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error('Not an activity id')
    try {
      return await requestBytes(`${this.api}/activity/${encodeURIComponent(id)}/fit-file`, { headers: { authorization: basicAuth(c.apiKey) }, maxBytes: 30_000_000 })
    } catch (e) {
      if (e instanceof HttpError && (e.status === 403 || e.status === 404 || e.status === 422)) throw new Error('intervals.icu won’t pass this ride’s file on (one it got from Strava, or from Garmin, which it may not share).', { cause: e })
      if (e instanceof HttpError && e.status === 401) throw new Error('intervals.icu didn’t take your API key: check it in Settings → Connections.', { cause: e })
      if (e instanceof HttpError && e.status === 429) throw new Error('intervals.icu is busy with too many requests just now: try again in a few minutes.', { cause: e })
      throw e
    }
  }

  /**
   * Completed activities from `oldest` to `newest` (local dates, both
   * included). Activities intervals.icu got from Strava come back without
   * their data (Strava doesn't let it pass them on); those are only counted,
   * so the rider can be told to connect Garmin to intervals.icu directly.
   */
  async activities(oldest: string, newest: string): Promise<{ activities: IntervalsActivity[]; fromStrava: number }> {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    if (!c) throw new Error('intervals.icu is not configured')
    checkRange(oldest, newest)
    const url = new URL(`${this.api}/athlete/${encodeURIComponent(c.athleteId || '0')}/activities`)
    url.searchParams.set('oldest', oldest)
    url.searchParams.set('newest', newest)
    return readActivities(await requestJson<unknown>(url.toString(), { headers: { authorization: basicAuth(c.apiKey) } }))
  }

  /**
   * Puts a planned workout on the athlete's intervals.icu calendar, or
   * updates the one sent before (`eventId`). The description is the workout
   * in intervals.icu's text; intervals.icu reads it into steps and, if the
   * athlete allows it, sends it on to their Garmin. Returns the event's id.
   * An event deleted on intervals.icu since is created again.
   */
  async putPlannedWorkout(w: PlannedWorkoutOut, eventId?: string): Promise<{ eventId: string }> {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    if (!c) throw new Error('intervals.icu is not configured')
    if (!DATE.test(w.date)) throw new Error('Not a date')
    const base = `${this.api}/athlete/${encodeURIComponent(c.athleteId || '0')}/events`
    const body = JSON.stringify(plannedBody(w))
    const headers = { authorization: basicAuth(c.apiKey), 'content-type': 'application/json' }
    if (eventId) {
      try {
        const res = await requestJson<{ id?: number | string }>(`${base}/${encodeURIComponent(eventId)}`, { method: 'PUT', headers, body })
        return { eventId: String(res.id ?? eventId) }
      } catch (e) {
        if (!(e instanceof HttpError) || e.status !== 404) throw e
      }
    }
    const res = await requestJson<{ id?: number | string }>(base, { method: 'POST', headers, body })
    if (res.id === undefined || res.id === null) throw new Error('intervals.icu did not return an event id')
    return { eventId: String(res.id) }
  }

  /** Takes a workout CrankHog sent off the athlete's intervals.icu calendar. One already gone counts as done. */
  async deletePlannedWorkout(eventId: string): Promise<void> {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    if (!c) throw new Error('intervals.icu is not configured')
    try {
      await requestText(`${this.api}/athlete/${encodeURIComponent(c.athleteId || '0')}/events/${encodeURIComponent(eventId)}`, { method: 'DELETE', headers: { authorization: basicAuth(c.apiKey) } })
    } catch (e) {
      if (!(e instanceof HttpError) || e.status !== 404) throw e
    }
  }

  async uploadFit(upload: { bytes: Uint8Array; fileName: string; name: string; description?: string; externalId: string }): Promise<{ activityId: string }> {
    const c = this.secrets.getJson<IntervalsConfig>(SECRET)
    if (!c) throw new Error('intervals.icu is not configured')
    const url = new URL(`${this.api}/athlete/${encodeURIComponent(c.athleteId || '0')}/activities`)
    url.searchParams.set('name', upload.name)
    if (upload.description) url.searchParams.set('description', upload.description)
    url.searchParams.set('external_id', upload.externalId)
    const form = new FormData()
    form.set('file', new Blob([upload.bytes.slice()], { type: 'application/octet-stream' }), upload.fileName)
    const res = await requestJson<{ id?: string; icu_athlete_id?: string } | { id: string }[]>(url.toString(), {
      method: 'POST',
      headers: { authorization: basicAuth(c.apiKey) },
      body: form,
    })
    const id = Array.isArray(res) ? res[0]?.id : res.id
    if (!id) throw new Error('intervals.icu did not return an activity id')
    return { activityId: String(id) }
  }
}

const basicAuth = (apiKey: string) => `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`
