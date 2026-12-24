// Operation Hoarfrost in the app: getting the footage, starting the mission as
// a workout ride, and the host that runs the director alongside it (the clock,
// the power, Snowcap on the radio in the coach's voice, a lap at each scene).
// The screen (features/missions/HoarfrostScreen.tsx) plays what the host says.
import { createStore, useStore } from 'zustand'
import { PRIORITY } from '@core/persona'
import { WorkoutPlan } from '@core/ride/workout-plan'
import {
  footageFiles,
  HoarfrostDirector,
  hoarfrostWorkout,
  LAP_LABELS,
  missionComplete,
  SCENES,
  type ClipId,
  type DirectorView,
} from '@core/missions/hoarfrost'
import type { MissionFootageStatus } from '@shared/ipc/contract'
import { athleteSnapshot } from '../db/athlete-repo'
import { bridge } from '../platform/bridge'
import { getRuntime } from '../runtime/composition'
import { liveStore } from '../stores/live'
import { rideStore } from '../stores/ride'
import { requiredUpdateNow } from '../stores/updates'
import { chooseRide } from '../features/ride/setup'
import { isNative } from '../platform/native'

export interface HoarfrostState {
  /** The launch dialog is open. */
  asked: boolean
  footage: MissionFootageStatus | null
  /** The mission's clock, s, and what the director says, while a mission ride runs. */
  t: number
  view: DirectorView | null
  /** Snowcap's latest line on the radio, as a subtitle. */
  radio: { text: string; at: number } | null
  /** The FTP the mission rides to (the depot's quiet line is 60 % of it). */
  ftpW: number
}

export const hoarfrostStore = createStore<HoarfrostState>(() => ({ asked: false, footage: null, t: 0, view: null, radio: null, ftpW: 0 }))

export function useHoarfrost<T>(selector: (s: HoarfrostState) => T): T {
  return useStore(hoarfrostStore, selector)
}

/** The hidden mission is left out of the iPhone build: App Review takes no hidden features (guideline 2.3.1). */
export const missionsShown = (): boolean => !isNative()

/** Opens the mission's briefing (the ice axe, or the shifter held). Never while a ride records. */
export function askForHoarfrost(): void {
  if (!missionsShown()) return
  if (rideStore.getState().active) return
  hoarfrostStore.setState({ asked: true })
  void refreshFootage()
}

export function closeHoarfrost(): void {
  hoarfrostStore.setState({ asked: false })
}

export async function refreshFootage(): Promise<MissionFootageStatus> {
  const footage = await bridge().invoke('mission.footage', { op: 'status' })
  hoarfrostStore.setState({ footage })
  return footage
}

/** Fetches the footage (or picks up where it stopped), following its progress until it's in or fails. */
export async function downloadFootage(): Promise<MissionFootageStatus> {
  let s = await bridge().invoke('mission.footage', { op: 'download' })
  hoarfrostStore.setState({ footage: s })
  while (s.state === 'downloading') {
    await new Promise((r) => setTimeout(r, 400))
    s = await bridge().invoke('mission.footage', { op: 'status' })
    hoarfrostStore.setState({ footage: s })
  }
  return s
}

// ---------- the clips, as blobs the screen plays ----------

const clipUrls = new Map<ClipId, string>()

/** Every clip this build plays, read and checked, as an object URL (kept until the mission ride ends). A clip left out has none, and the screen holds the last frame. */
export async function loadClips(): Promise<void> {
  for (const f of footageFiles(isNative())) {
    if (clipUrls.has(f.clip)) continue
    const { bytes } = await bridge().invoke('mission.clip', { clip: f.clip })
    clipUrls.set(f.clip, URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })))
  }
}

export const clipUrl = (clip: ClipId): string | null => clipUrls.get(clip) ?? null

function releaseClips(): void {
  for (const url of clipUrls.values()) URL.revokeObjectURL(url)
  clipUrls.clear()
}

// ---------- the ride ----------

let host: HoarfrostHost | null = null

/** Starts the mission as a ride: the footage has to be in. */
export async function startHoarfrost(): Promise<void> {
  const rt = getRuntime()
  if (rt.rides.active) throw new Error('Finish the ride in progress first.')
  if (requiredUpdateNow()) {
    closeHoarfrost()
    return chooseRide(null)
  }
  host?.stop()
  await loadClips()
  const { ftpW } = await athleteSnapshot()
  host = new HoarfrostHost(ftpW)
  await rt.rides.start({
    plan: new WorkoutPlan(hoarfrostWorkout(), { ftpW }),
    mission: {
      id: 'hoarfrost',
      lapLabels: LAP_LABELS,
      complete: () => {
        const s = rideStore.getState()
        return missionComplete(s.plan?.positionS, s.planFinished)
      },
    },
  })
  hoarfrostStore.setState({ asked: false, ftpW })
  host.start()
}

/** The player's clip came to its end. */
export function hoarfrostClipEnded(seq: number): void {
  host?.clipEnded(seq)
}

const TICK_MS = 100

/** Runs the director beside the ride, from its clock and the rider's power. */
class HoarfrostHost {
  private readonly director = new HoarfrostDirector()
  private timer: ReturnType<typeof setInterval> | null = null
  private offRide: (() => void) | null = null
  private lastWall = 0
  private lastPos = -1
  private posAt = 0
  private lastT = 0

  constructor(private readonly ftpW: number) {}

  start(): void {
    this.lastWall = performance.now()
    this.timer = setInterval(() => this.tick(), TICK_MS)
    this.tick()
    // the ride ended (saved or thrown away): the mission goes with it
    this.offRide = rideStore.subscribe((s) => {
      if (!s.active || s.mission !== 'hoarfrost') this.stop()
    })
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.offRide?.()
    this.offRide = null
    if (host === this) host = null
    hoarfrostStore.setState({ view: null, t: 0, radio: null })
    releaseClips()
  }

  /** The mission's clock: the workout's position, eased between engine ticks so the fades and countdowns run smooth. */
  private clock(now: number, paused: boolean): number {
    const pos = rideStore.getState().plan?.positionS ?? 0
    if (pos !== this.lastPos) {
      this.lastPos = pos
      this.posAt = now
    }
    const t = paused ? pos : pos + Math.min(1, (now - this.posAt) / 1000)
    // never back across what's been shown (the easing runs ahead of a pause by up to a second)
    this.lastT = Math.max(this.lastT, t)
    return this.lastT
  }

  private tick(): void {
    const now = performance.now()
    const dtS = (now - this.lastWall) / 1000
    this.lastWall = now
    const state = rideStore.getState().snapshot?.state
    const paused = state !== 'riding'
    const t = this.clock(now, paused)
    const view = this.director.tick({ t, dtS, powerW: liveStore.getState().power, ftpW: this.ftpW, paused })
    this.handleEvents()
    hoarfrostStore.setState({ t, view })
  }

  clipEnded(seq: number): void {
    const view = this.director.clipEnded(seq)
    this.handleEvents()
    hoarfrostStore.setState({ view })
  }

  private handleEvents(): void {
    for (const e of this.director.drain()) {
      if (e.type === 'radio') {
        hoarfrostStore.setState({ radio: { text: e.text, at: performance.now() } })
        // in the rider's own coach's voice, ahead of the coach's banter (nothing said with the coach off or muted)
        getRuntime().coach.speak(e.text, PRIORITY.cue)
      } else {
        // a line belongs to its scene: the next one opens with no subtitle left over
        hoarfrostStore.setState({ radio: null })
        // each scene its own lap in the saved ride (the first starts with the ride)
        if (SCENES.find((s) => s.id === e.scene)?.lap && e.scene !== 'climb') getRuntime().rides.command({ type: 'lap' })
      }
    }
  }
}
