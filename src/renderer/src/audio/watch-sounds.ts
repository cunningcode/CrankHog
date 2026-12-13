// The sounds of friends watching a ride (core/hogbucks): a soft chime as a
// cloud floats in, the cowbell's CLANG, the rubber chicken's squeak on every
// pedal stroke, a little coin jingle for a tip or the water bottle, and a low
// grumble of thunder from a storm cloud as its watcher cheers. Made
// with Web Audio, like the countdown beeps (beeps.ts), so there's no file to
// ship; at the beeps' volume, and only while the beeps are on (the rider's
// one switch for the app's own sounds). Dares (core/hogbucks/dares.ts) add
// the countdown's three ticks and its go, a bolt's crack, the mosquitoes'
// buzz, a camera's click, and a low tone for a dare lost. Boar chases add a
// snort from the hedge (a piglet's squeal), the Hogfather's own few bars, and
// a heartbeat once a second while a boar is close.

export type WatchSound = 'chime' | 'clang' | 'squeak' | 'coins' | 'rumble' | 'tick' | 'go' | 'crack' | 'buzz' | 'click' | 'lost' | 'snort' | 'squeal' | 'theme' | 'heart'

let ctx: AudioContext | null = null

function context(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null
  if (!ctx || ctx.state === 'closed') ctx = new AudioContext()
  return ctx
}

/** One note: a sine (or other wave) from `hz`, sliding to `to`, at `gain`, starting `at` s from now and lasting `s`. */
function note(ac: AudioContext, o: { hz: number; to?: number; s: number; gain: number; at?: number; type?: OscillatorType }): void {
  const t = ac.currentTime + (o.at ?? 0)
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = o.type ?? 'sine'
  osc.frequency.setValueAtTime(o.hz, t)
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.s)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(o.gain, t + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.s)
  osc.connect(g).connect(ac.destination)
  osc.start(t)
  osc.stop(t + o.s + 0.02)
}

const SOUNDS: Record<WatchSound, (ac: AudioContext, v: number) => void> = {
  // two soft bell notes, a fifth apart
  chime: (ac, v) => {
    note(ac, { hz: 1047, s: 0.9, gain: 0.25 * v })
    note(ac, { hz: 1568, s: 1.1, gain: 0.18 * v, at: 0.12 })
  },
  // a cowbell: two inharmonic square partials, short and loud
  clang: (ac, v) => {
    note(ac, { hz: 540, s: 0.6, gain: 0.22 * v, type: 'square' })
    note(ac, { hz: 800, s: 0.45, gain: 0.16 * v, type: 'square' })
  },
  // a rubber chicken: a quick rising squeal
  squeak: (ac, v) => note(ac, { hz: 900, to: 1700, s: 0.12, gain: 0.18 * v, type: 'triangle' }),
  coins: (ac, v) => {
    note(ac, { hz: 1976, s: 0.18, gain: 0.16 * v, type: 'triangle' })
    note(ac, { hz: 2637, s: 0.25, gain: 0.14 * v, type: 'triangle', at: 0.08 })
  },
  // distant thunder: two low, soft notes sliding down, never loud
  rumble: (ac, v) => {
    note(ac, { hz: 110, to: 62, s: 0.9, gain: 0.16 * v, type: 'triangle' })
    note(ac, { hz: 87, to: 55, s: 0.7, gain: 0.1 * v, type: 'triangle', at: 0.18 })
  },
  // a dare's countdown: a short tick for each of three, two, one; then a higher go
  tick: (ac, v) => note(ac, { hz: 660, s: 0.12, gain: 0.2 * v, type: 'square' }),
  go: (ac, v) => note(ac, { hz: 990, s: 0.3, gain: 0.22 * v, type: 'square' }),
  // a bolt's strike: a falling crack
  crack: (ac, v) => {
    note(ac, { hz: 2400, to: 120, s: 0.35, gain: 0.2 * v, type: 'sawtooth' })
    note(ac, { hz: 90, to: 40, s: 0.8, gain: 0.18 * v, type: 'triangle', at: 0.05 })
  },
  // the mosquitoes: a thin buzz
  buzz: (ac, v) => note(ac, { hz: 520, to: 560, s: 0.6, gain: 0.06 * v, type: 'sawtooth' }),
  // a camera's shutter
  click: (ac, v) => {
    note(ac, { hz: 3000, s: 0.03, gain: 0.12 * v, type: 'square' })
    note(ac, { hz: 2200, s: 0.04, gain: 0.1 * v, type: 'square', at: 0.06 })
  },
  // a dare lost: two falling notes
  lost: (ac, v) => {
    note(ac, { hz: 392, s: 0.25, gain: 0.16 * v, type: 'triangle' })
    note(ac, { hz: 294, s: 0.4, gain: 0.16 * v, type: 'triangle', at: 0.22 })
  },
  // a boar in the hedge: two low, rough snorts
  snort: (ac, v) => {
    note(ac, { hz: 140, to: 90, s: 0.18, gain: 0.18 * v, type: 'sawtooth' })
    note(ac, { hz: 150, to: 85, s: 0.22, gain: 0.16 * v, type: 'sawtooth', at: 0.24 })
  },
  // a piglet's squeal: a quick rise and fall, short of shrill
  squeal: (ac, v) => {
    note(ac, { hz: 900, to: 1500, s: 0.18, gain: 0.08 * v, type: 'triangle' })
    note(ac, { hz: 1400, to: 800, s: 0.22, gain: 0.07 * v, type: 'triangle', at: 0.16 })
  },
  // the Hogfather's theme: a slow, low minor line in the brass, a few bars for his entrance
  theme: (ac, v) => {
    const line: [number, number, number][] = [
      [196, 0, 0.5],
      [233, 0.5, 0.5],
      [262, 1.0, 0.4],
      [233, 1.4, 0.4],
      [196, 1.8, 1.0],
    ]
    for (const [hz, at, s] of line) {
      note(ac, { hz, s, gain: 0.12 * v, type: 'sawtooth', at })
      note(ac, { hz: hz / 2, s, gain: 0.08 * v, type: 'triangle', at })
    }
  },
  // the rider's heartbeat while a boar is close: lub-dub, soft and low
  heart: (ac, v) => {
    note(ac, { hz: 70, to: 50, s: 0.12, gain: 0.22 * v, type: 'sine' })
    note(ac, { hz: 62, to: 45, s: 0.14, gain: 0.16 * v, type: 'sine', at: 0.16 })
  },
}

/** Plays a watch sound at `volume` (0 to 1); silent without Web Audio, or with a context the page hasn't woken. */
export function playWatchSound(sound: WatchSound, volume: number): void {
  if (volume <= 0) return
  const ac = context()
  if (!ac) return
  if (ac.state === 'running') return SOUNDS[sound](ac, Math.min(1, volume))
  // asleep until a click or key (the countdown beeps wake theirs the same way); a late sound is dropped
  const asked = performance.now()
  void ac.resume().then(
    () => {
      if (ac.state === 'running' && performance.now() - asked < 250) SOUNDS[sound](ac, Math.min(1, volume))
    },
    () => undefined,
  )
}
